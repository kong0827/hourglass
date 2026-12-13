package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.ChainHealthResponse;
import com.hourglass.dto.HealthCaseRow;
import com.hourglass.dto.HealthDemandRow;
import com.hourglass.dto.HealthTaskRow;
import com.hourglass.dto.HealthVersionRow;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Requirement;
import com.hourglass.mapper.HealthMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.VersionProjectMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 链路缺口体检：只读核对「需求 → 工作项 → 用例 → 测试计划 → 发布证据」。
 *
 * <p>刻意不做预测、不自动写数据：每一类缺口都能回到具体对象，用户才敢按它排期。
 * 版本范围与发布检查同口径（版本任务 + 覆盖项目），项目范围只看本项目。
 */
@Service
public class ChainHealthService {

    public static final String CAT_NO_TASK = "no-task";
    public static final String CAT_NO_CASE = "no-case";
    public static final String CAT_NO_PLAN = "no-plan";
    public static final String CAT_NO_EVIDENCE = "no-evidence";

    /** 首屏每类只带 20 行，展开时按 cat 单独分页 */
    private static final int PAGE = 20;
    private static final int MAX_PAGE = 100;
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final HealthMapper healthMapper;
    private final ProjectVersionMapper versionMapper;
    private final VersionProjectMapper versionProjects;
    private final RequirementMapper requirementMapper;
    private final ProjectAccessService access;

    public ChainHealthService(HealthMapper healthMapper, ProjectVersionMapper versionMapper,
                              VersionProjectMapper versionProjects, RequirementMapper requirementMapper,
                              ProjectAccessService access) {
        this.healthMapper = healthMapper;
        this.versionMapper = versionMapper;
        this.versionProjects = versionProjects;
        this.requirementMapper = requirementMapper;
        this.access = access;
    }

    public ChainHealthResponse health(String userId, String workspaceId, String reqId, String versionId) {
        Scope scope = resolve(userId, workspaceId, reqId, versionId);
        ChainHealthResponse res = new ChainHealthResponse();
        res.setScope(scope.version == null ? "project" : "version");
        res.setReqId(scope.reqId);
        res.setReqName(scope.reqName);
        if (scope.version != null) {
            res.setVersionId(scope.version.getId());
            res.setVersionName(scope.version.getName());
            res.setVersionStatus(scope.version.getStatus());
        }
        res.setCheckedAt(LocalDateTime.now().format(STAMP));

        String ws = workspaceId, pid = scope.reqId, vid = scope.version == null ? null : scope.version.getId();
        ChainHealthResponse.Totals totals = res.getTotals();
        totals.setDemands(healthMapper.countDemands(ws, pid, vid));
        totals.setTasks(healthMapper.countTasks(ws, pid, vid));
        totals.setCases(healthMapper.countCases(ws, pid, vid));
        totals.setPlans(healthMapper.countPlans(ws, pid, vid));
        totals.setReleasedVersions(healthMapper.countReleasedVersions(ws, pid, vid));

        int noTask = healthMapper.countNoTask(ws, pid, vid);
        int noCase = healthMapper.countNoCase(ws, pid, vid);
        int noPlan = healthMapper.countNoPlan(ws, pid, vid);
        int noEvidence = healthMapper.countNoEvidence(ws, pid, vid);
        int totalGaps = noTask + noCase + noPlan + noEvidence;

        Map<String, Integer> counts = res.getCounts();
        counts.put(CAT_NO_TASK, noTask);
        counts.put(CAT_NO_CASE, noCase);
        counts.put(CAT_NO_PLAN, noPlan);
        counts.put(CAT_NO_EVIDENCE, noEvidence);
        res.setTotalGaps(totalGaps);
        res.setCompleteness(completeness(totals, totalGaps));

        res.setNoTask(healthMapper.selectNoTask(ws, pid, vid, 0, PAGE));
        res.setNoCase(healthMapper.selectNoCase(ws, pid, vid, 0, PAGE));
        res.setNoPlan(healthMapper.selectNoPlan(ws, pid, vid, 0, PAGE));
        List<HealthVersionRow> noEvidenceRows = healthMapper.selectNoEvidence(ws, pid, vid, 0, PAGE);
        for (HealthVersionRow row : noEvidenceRows) {
            row.setReason(evidenceReason(row));
        }
        res.setNoEvidence(noEvidenceRows);

        Map<String, Boolean> hasMore = res.getHasMore();
        hasMore.put(CAT_NO_TASK, noTask > PAGE);
        hasMore.put(CAT_NO_CASE, noCase > PAGE);
        hasMore.put(CAT_NO_PLAN, noPlan > PAGE);
        hasMore.put(CAT_NO_EVIDENCE, noEvidence > PAGE);

        res.setNotes(notes(scope, totals, totalGaps));
        return res;
    }

    /** 展开某一类缺口：首屏之后的明细单独分页，避免整页重算 */
    public Map<String, Object> gaps(String userId, String workspaceId, String reqId, String versionId,
                                    String cat, int offset, int limit) {
        Scope scope = resolve(userId, workspaceId, reqId, versionId);
        String key = cat == null ? "" : cat.trim();
        if (!CAT_NO_TASK.equals(key) && !CAT_NO_CASE.equals(key)
                && !CAT_NO_PLAN.equals(key) && !CAT_NO_EVIDENCE.equals(key)) {
            throw AppException.badRequest("未知的体检缺口类型：" + cat);
        }
        int safeLimit = limit <= 0 ? PAGE : Math.min(limit, MAX_PAGE);
        int safeOffset = Math.max(0, offset);
        String ws = workspaceId, pid = scope.reqId, vid = scope.version == null ? null : scope.version.getId();

        int total;
        List<?> rows;
        if (CAT_NO_TASK.equals(key)) {
            total = healthMapper.countNoTask(ws, pid, vid);
            rows = healthMapper.selectNoTask(ws, pid, vid, safeOffset, safeLimit);
        } else if (CAT_NO_CASE.equals(key)) {
            total = healthMapper.countNoCase(ws, pid, vid);
            rows = healthMapper.selectNoCase(ws, pid, vid, safeOffset, safeLimit);
        } else if (CAT_NO_PLAN.equals(key)) {
            total = healthMapper.countNoPlan(ws, pid, vid);
            rows = healthMapper.selectNoPlan(ws, pid, vid, safeOffset, safeLimit);
        } else {
            total = healthMapper.countNoEvidence(ws, pid, vid);
            List<HealthVersionRow> versions = healthMapper.selectNoEvidence(ws, pid, vid, safeOffset, safeLimit);
            for (HealthVersionRow row : versions) {
                row.setReason(evidenceReason(row));
            }
            rows = versions;
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("cat", key);
        out.put("total", total);
        out.put("offset", safeOffset);
        out.put("limit", safeLimit);
        out.put("rows", rows);
        out.put("hasMore", safeOffset + rows.size() < total);
        return out;
    }

    /** 完整度：四段分母里有多少段已经接上；没有可核对象时视为 100% */
    private int completeness(ChainHealthResponse.Totals totals, int gaps) {
        int segments = totals.getDemands() + totals.getTasks() + totals.getCases() + totals.getReleasedVersions();
        if (segments <= 0) {
            return 100;
        }
        int done = Math.max(0, segments - gaps);
        return (int) Math.round(done * 100.0 / segments);
    }

    private String evidenceReason(HealthVersionRow row) {
        int plans = row.getPlanCount() == null ? 0 : row.getPlanCount();
        int executed = row.getExecutedCount() == null ? 0 : row.getExecutedCount();
        if (plans == 0) {
            return "没有关联任何非草稿测试计划";
        }
        if (executed == 0) {
            return "测试计划还没有执行结果";
        }
        return "发布快照未记录测试证据";
    }

    private List<String> notes(Scope scope, ChainHealthResponse.Totals totals, int totalGaps) {
        List<String> notes = new ArrayList<String>();
        if (scope.version == null) {
            notes.add("范围：" + scope.reqName + " 的可见需求、工作项与用例；工作项无用例只看已开始或已完成（不含待处理）。");
        } else {
            notes.add("范围：版本「" + scope.version.getName() + "」的工作项与关联需求"
                    + (scope.coverageProjects.size() > 1 ? "（含 " + scope.coverageProjects.size() + " 个覆盖项目）" : "")
                    + "；与发布检查同口径。");
        }
        notes.add("工作项无用例按「已开始或已完成」统计；待处理里的工作项通常在拆解阶段，不计入缺口。");
        if (totals.getReleasedVersions() == 0) {
            notes.add("还没有已发布的版本；记录一次成功的生产发布后，发布证据才会进入核对。");
        }
        if (totalGaps == 0) {
            notes.add("需求、工作项、用例、计划与发布证据五段目前都对得上。");
        }
        return notes;
    }

    /** 统一解析范围并做可见性校验：版本要求全部覆盖项目可见（与发布检查一致） */
    private Scope resolve(String userId, String workspaceId, String reqId, String versionId) {
        Scope scope = new Scope();
        String vid = trim(versionId);
        if (vid != null) {
            ProjectVersion version = versionMapper.selectById(vid);
            if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
                throw AppException.notFound("版本不存在");
            }
            List<String> projectIds = coverageProjectIds(workspaceId, version);
            for (String projectId : projectIds) {
                try {
                    access.assertView(workspaceId, userId, projectId);
                } catch (AppException ex) {
                    if (ex.getCode() == 404) {
                        throw AppException.notFound("该版本覆盖的项目中有你无权查看的项目；链路体检仅对可见全部覆盖项目的成员开放");
                    }
                    throw ex;
                }
            }
            scope.version = version;
            scope.reqId = version.getReqId();
            scope.coverageProjects = projectIds;
        } else {
            String pid = trim(reqId);
            if (pid == null) {
                throw AppException.badRequest("请指定项目或版本");
            }
            access.assertView(workspaceId, userId, pid);
            scope.reqId = pid;
            scope.coverageProjects.add(pid);
        }
        Requirement project = requirementMapper.selectById(scope.reqId);
        if (project == null || !workspaceId.equals(project.getWorkspaceId())) {
            throw AppException.notFound("项目不存在");
        }
        scope.reqName = project.getName();
        return scope;
    }

    private List<String> coverageProjectIds(String workspaceId, ProjectVersion version) {
        List<String> out = new ArrayList<String>();
        out.add(version.getReqId());
        List<String> covered = versionProjects.selectProjectIds(workspaceId, version.getId());
        if (covered != null) {
            for (String id : covered) {
                if (trim(id) != null && !out.contains(id)) {
                    out.add(id);
                }
            }
        }
        return out;
    }

    private static String trim(String value) {
        if (value == null) {
            return null;
        }
        String v = value.trim();
        return v.isEmpty() ? null : v;
    }

    private static class Scope {
        private ProjectVersion version;
        private String reqId;
        private String reqName;
        private List<String> coverageProjects = new ArrayList<String>();
    }
}

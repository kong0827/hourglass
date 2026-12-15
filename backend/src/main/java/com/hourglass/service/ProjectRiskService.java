package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.Texts;
import com.hourglass.dto.ProjectRiskSaveRequest;
import com.hourglass.dto.ProjectRiskView;
import com.hourglass.entity.Demand;
import com.hourglass.entity.ProjectRisk;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ProjectRiskMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.VersionProjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 风险 / 问题登记：轻量闭环，不做评分公式、审批流或 ITSM。
 *
 * <p>状态只保留 open（待处理）/ monitoring（跟进中）/ closed（已关闭）三档；
 * 高风险、复盘逾期、长期未更新都是按字段实时推导的提示，不落库。</p>
 */
@Service
public class ProjectRiskService {

    public static final String STATUS_OPEN = "open";
    public static final String STATUS_MONITORING = "monitoring";
    public static final String STATUS_CLOSED = "closed";

    public static final String SOURCE_MANUAL = "manual";

    private static final Set<String> STATUSES = new HashSet<String>(Arrays.asList(STATUS_OPEN, STATUS_MONITORING, STATUS_CLOSED));
    private static final Set<String> LEVELS = new HashSet<String>(Arrays.asList("low", "medium", "high"));
    private static final Set<String> SOURCES = new HashSet<String>(Arrays.asList(SOURCE_MANUAL, "overdue", "blocked", "stagnant"));
    private static final int STALE_DAYS = 14;
    private static final int DUE_SOON_DAYS = 7;

    private final ProjectRiskMapper riskMapper;
    private final RequirementMapper reqMapper;
    private final ProjectVersionMapper versionMapper;
    private final DemandMapper demandMapper;
    private final TaskMapper taskMapper;
    private final ProjectAccessService projectAccess;
    /** 集级版本经 version_project 覆盖多项目：风险可关联覆盖该项目的版本 */
    @Autowired(required = false)
    private VersionProjectMapper versionProjects;

    public ProjectRiskService(ProjectRiskMapper riskMapper, RequirementMapper reqMapper,
                              ProjectVersionMapper versionMapper, DemandMapper demandMapper,
                              TaskMapper taskMapper, ProjectAccessService projectAccess) {
        this.riskMapper = riskMapper;
        this.reqMapper = reqMapper;
        this.versionMapper = versionMapper;
        this.demandMapper = demandMapper;
        this.taskMapper = taskMapper;
        this.projectAccess = projectAccess;
    }

    public Map<String, Object> list(String workspaceId, String userId, String reqId, String status, String ownerUserId) {
        return listInternal(workspaceId, userId, reqId, status, ownerUserId, null, null, false);
    }

    /** 分页列表：counts 仍按筛选范围内全量统计，items 按 offset/limit 返回（默认每页 20）。 */
    public Map<String, Object> list(String workspaceId, String userId, String reqId, String status,
                                    String ownerUserId, Integer offset, Integer limit) {
        return listInternal(workspaceId, userId, reqId, status, ownerUserId, offset, limit, true);
    }

    private Map<String, Object> listInternal(String workspaceId, String userId, String reqId, String status,
                                             String ownerUserId, Integer offset, Integer limit, boolean paged) {
        String scopeReq = Texts.trimToNull(reqId);
        if (scopeReq != null) {
            requireProject(workspaceId, scopeReq);
            projectAccess.assertView(workspaceId, userId, scopeReq);
        }
        Set<String> hidden = scopeReq != null ? Collections.<String>emptySet()
                : projectAccess.hiddenProjectIds(workspaceId, userId);
        String scopeStatus = normalizeStatusFilter(status);
        /* 先取范围内全部再按状态筛：KPI 要能同时给出未关闭 / 待处理 / 跟进中 / 已关闭，
           不能因为当前只看「已关闭」就把其他分档的计数清零 */
        List<ProjectRiskView> all = riskMapper.selectList(workspaceId, scopeReq, null, Texts.trimToNull(ownerUserId));
        LocalDate today = LocalDate.now();
        LocalDateTime now = LocalDateTime.now();
        Map<String, Object> counts = counts();
        List<ProjectRiskView> rows = new java.util.ArrayList<ProjectRiskView>();
        for (ProjectRiskView v : all) {
            if (hidden.contains(v.getReqId())) {
                continue;
            }
            decorate(v, today, now);
            if (!STATUS_CLOSED.equals(v.getStatus())) {
                counts.put("active", asInt(counts.get("active")) + 1);
            }
            if (STATUS_OPEN.equals(v.getStatus())) {
                counts.put(STATUS_OPEN, asInt(counts.get(STATUS_OPEN)) + 1);
            } else if (STATUS_MONITORING.equals(v.getStatus())) {
                counts.put(STATUS_MONITORING, asInt(counts.get(STATUS_MONITORING)) + 1);
            } else if (STATUS_CLOSED.equals(v.getStatus())) {
                counts.put(STATUS_CLOSED, asInt(counts.get(STATUS_CLOSED)) + 1);
            }
            if (v.isHigh()) {
                counts.put("high", asInt(counts.get("high")) + 1);
            }
            if (v.isReviewOverdue()) {
                counts.put("reviewOverdue", asInt(counts.get("reviewOverdue")) + 1);
            }
            if (v.isDueSoon()) {
                counts.put("dueSoon", asInt(counts.get("dueSoon")) + 1);
            }
            if (v.isStale()) {
                counts.put("stale", asInt(counts.get("stale")) + 1);
            }
            if (matchesStatus(v.getStatus(), scopeStatus)) {
                rows.add(v);
            }
        }
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("today", today.toString());
        int total = rows.size();
        int off = com.hourglass.common.Paging.offset(offset);
        int lim = paged ? com.hourglass.common.Paging.limit(limit) : Math.max(total, 0);
        List<ProjectRiskView> page = paged
                ? com.hourglass.common.Paging.slice(rows, off, lim)
                : rows;
        result.put("items", page);
        result.put("counts", counts);
        result.put("scope", scopeOf(scopeReq, scopeStatus, ownerUserId));
        result.put("total", total);
        result.put("offset", paged ? off : 0);
        result.put("limit", paged ? lim : total);
        result.put("hasMore", paged && off + page.size() < total);
        return result;
    }

    public Map<String, Object> options(String workspaceId, String userId, String reqId) {
        return options(workspaceId, userId, reqId, null, null, false);
    }

    /** 风险表单下拉候选分页：版本 / 需求各自独立分页，total 为各自全量条数。 */
    public Map<String, Object> options(String workspaceId, String userId, String reqId, Integer offset, Integer limit) {
        return options(workspaceId, userId, reqId, offset, limit, true);
    }

    private Map<String, Object> options(String workspaceId, String userId, String reqId,
                                        Integer offset, Integer limit, boolean paged) {
        Requirement project = requireProject(workspaceId, Texts.trimToNull(reqId));
        projectAccess.assertView(workspaceId, userId, project.getId());
        List<Map<String, Object>> versionOptions = new java.util.ArrayList<Map<String, Object>>();
        for (ProjectVersion v : versionMapper.selectByReqCovering(workspaceId, project.getId())) {
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("id", v.getId());
            item.put("name", v.getName());
            item.put("status", v.getStatus());
            versionOptions.add(item);
        }
        List<Map<String, Object>> demandOptions = new java.util.ArrayList<Map<String, Object>>();
        for (Demand d : demandMapper.selectByReq(workspaceId, project.getId())) {
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("id", d.getId());
            item.put("title", d.getTitle());
            item.put("status", d.getStatus());
            demandOptions.add(item);
        }
        int versionTotal = versionOptions.size();
        int demandTotal = demandOptions.size();
        int off = com.hourglass.common.Paging.offset(offset);
        int lim = paged ? com.hourglass.common.Paging.limit(limit) : 0;
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("versions", paged ? com.hourglass.common.Paging.slice(versionOptions, off, lim) : versionOptions);
        result.put("demands", paged ? com.hourglass.common.Paging.slice(demandOptions, off, lim) : demandOptions);
        result.put("versionTotal", versionTotal);
        result.put("demandTotal", demandTotal);
        result.put("offset", paged ? off : 0);
        result.put("limit", paged ? lim : Math.max(versionTotal, demandTotal));
        result.put("versionHasMore", paged && off + Math.min(lim, Math.max(0, versionTotal - off)) < versionTotal);
        result.put("demandHasMore", paged && off + Math.min(lim, Math.max(0, demandTotal - off)) < demandTotal);
        return result;
    }

    public ProjectRiskView detail(String workspaceId, String userId, String id) {
        ProjectRisk risk = riskMapper.selectById(workspaceId, id);
        if (risk == null) {
            throw AppException.notFound("风险不存在：" + id);
        }
        projectAccess.assertView(workspaceId, userId, risk.getReqId());
        ProjectRiskView view = toView(risk);
        decorate(view, LocalDate.now(), LocalDateTime.now());
        return view;
    }

    @Transactional
    public ProjectRiskView create(String userId, String workspaceId, ProjectRiskSaveRequest request) {
        String reqId = Texts.trimToNull(request.getReqId());
        Requirement project = requireProject(workspaceId, reqId);
        projectAccess.assertWrite(workspaceId, userId, reqId);
        validateRelated(workspaceId, project, request);

        String status = normalizeStatus(request.getStatus(), STATUS_OPEN);
        String closeNote = Texts.trimToNull(request.getCloseNote());
        if (STATUS_CLOSED.equals(status) && closeNote == null) {
            throw AppException.badRequest("关闭风险时请填写关闭说明");
        }
        ProjectRisk risk = new ProjectRisk();
        risk.setId(Ids.gen("RK"));
        risk.setWorkspaceId(workspaceId);
        risk.setReqId(reqId);
        risk.setVersionId(Texts.trimToNull(request.getVersionId()));
        risk.setDemandId(Texts.trimToNull(request.getDemandId()));
        risk.setTaskId(Texts.trimToNull(request.getTaskId()));
        risk.setTitle(Texts.cut(Texts.trimToNull(request.getTitle()), 200));
        risk.setDescription(Texts.trimToNull(request.getDescription()));
        risk.setProbability(normalizeLevel(request.getProbability(), "probability"));
        risk.setImpact(normalizeLevel(request.getImpact(), "impact"));
        risk.setOwnerUserId(Texts.trimToNull(request.getOwnerUserId()));
        risk.setResponse(Texts.trimToNull(request.getResponse()));
        risk.setReviewDate(request.getReviewDate());
        risk.setStatus(status);
        risk.setCloseNote(STATUS_CLOSED.equals(status) ? closeNote : null);
        risk.setSource(SOURCE_MANUAL);
        risk.setCreatedBy(Texts.trimToNull(userId));
        risk.setClosedAt(STATUS_CLOSED.equals(status) ? LocalDateTime.now() : null);
        risk.setRevision(0L);
        riskMapper.insert(risk);
        return detail(workspaceId, userId, risk.getId());
    }

    @Transactional
    public ProjectRiskView update(String userId, String workspaceId, String id, ProjectRiskSaveRequest request) {
        ProjectRisk existing = riskMapper.selectByIdForUpdate(workspaceId, id);
        if (existing == null) {
            throw AppException.notFound("风险不存在：" + id);
        }
        String targetReq = Texts.trimToNull(request.getReqId());
        Requirement project = requireProject(workspaceId, targetReq);
        projectAccess.assertWrite(workspaceId, userId, existing.getReqId());
        if (!existing.getReqId().equals(targetReq)) {
            projectAccess.assertWrite(workspaceId, userId, targetReq);
        }
        if (request.getRevision() != null && !request.getRevision().equals(existing.getRevision())) {
            throw AppException.conflict("风险已被其他人修改，请刷新后重试");
        }
        validateRelated(workspaceId, project, request);

        String status = normalizeStatus(request.getStatus(), existing.getStatus());
        String closeNote = Texts.trimToNull(request.getCloseNote());
        if (STATUS_CLOSED.equals(status)) {
            if (closeNote == null) {
                closeNote = Texts.trimToNull(existing.getCloseNote());
            }
            if (closeNote == null) {
                throw AppException.badRequest("关闭风险时请填写关闭说明");
            }
        }
        LocalDateTime closedAt = STATUS_CLOSED.equals(status)
                ? (existing.getClosedAt() != null ? existing.getClosedAt() : LocalDateTime.now())
                : null;

        existing.setReqId(targetReq);
        existing.setVersionId(Texts.trimToNull(request.getVersionId()));
        existing.setDemandId(Texts.trimToNull(request.getDemandId()));
        existing.setTaskId(Texts.trimToNull(request.getTaskId()));
        existing.setTitle(Texts.cut(Texts.trimToNull(request.getTitle()), 200));
        existing.setDescription(Texts.trimToNull(request.getDescription()));
        existing.setProbability(normalizeLevel(request.getProbability(), "probability"));
        existing.setImpact(normalizeLevel(request.getImpact(), "impact"));
        existing.setOwnerUserId(Texts.trimToNull(request.getOwnerUserId()));
        existing.setResponse(Texts.trimToNull(request.getResponse()));
        existing.setReviewDate(request.getReviewDate());
        existing.setStatus(status);
        existing.setCloseNote(STATUS_CLOSED.equals(status) ? closeNote : null);
        existing.setClosedAt(closedAt);
        if (riskMapper.update(existing) == 0) {
            throw AppException.conflict("风险已被其他人修改，请刷新后重试");
        }
        return detail(workspaceId, userId, id);
    }

    @Transactional
    public Map<String, Object> fromTask(String userId, String workspaceId, String taskId, String kind) {
        Task task = taskMapper.selectById(taskId);
        if (task == null || !workspaceId.equals(task.getWorkspaceId())) {
            throw AppException.notFound("工作项不存在：" + taskId);
        }
        String taskReqId = Texts.trimToNull(task.getReqId());
        if (taskReqId == null) {
            throw AppException.badRequest("工作项未归属项目，不能登记为项目风险");
        }
        projectAccess.assertWrite(workspaceId, userId, taskReqId);
        String source = normalizeSource(kind);
        ProjectRisk open = riskMapper.selectOpenByTask(workspaceId, taskId);
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        if (open != null) {
            result.put("created", false);
            result.put("item", detail(workspaceId, userId, open.getId()));
            return result;
        }
        ProjectRisk risk = new ProjectRisk();
        risk.setId(Ids.gen("RK"));
        risk.setWorkspaceId(workspaceId);
        risk.setReqId(taskReqId);
        risk.setTaskId(taskId);
        risk.setTitle(Texts.cut(task.getTitle(), 200));
        risk.setDescription(signalDescription(task, source));
        boolean severe = "overdue".equals(source) || "blocked".equals(source);
        risk.setProbability(severe ? "high" : "medium");
        risk.setImpact(severe ? "high" : "medium");
        risk.setOwnerUserId(task.getOwnerUserId());
        risk.setStatus(STATUS_OPEN);
        risk.setSource(source);
        risk.setCreatedBy(Texts.trimToNull(userId));
        risk.setRevision(0L);
        riskMapper.insert(risk);
        result.put("created", true);
        result.put("item", detail(workspaceId, userId, risk.getId()));
        return result;
    }

    @Transactional
    public void delete(String userId, String workspaceId, String id) {
        ProjectRisk existing = riskMapper.selectById(workspaceId, id);
        if (existing == null) {
            throw AppException.notFound("风险不存在：" + id);
        }
        projectAccess.assertWrite(workspaceId, userId, existing.getReqId());
        riskMapper.delete(workspaceId, id);
    }

    private String signalDescription(Task task, String source) {
        if ("overdue".equals(source)) {
            return "由逾期信号转入：工作项截止日 " + (task.getDueDate() == null ? "未设置" : task.getDueDate().toString())
                    + (Texts.trimToNull(task.getBlockedReason()) != null ? "；阻塞原因：" + task.getBlockedReason() : "");
        }
        if ("blocked".equals(source)) {
            return "由阻塞信号转入：" + (Texts.trimToNull(task.getBlockedReason()) != null ? task.getBlockedReason() : "等待解除阻塞");
        }
        return "由停滞信号转入：" + (task.getUpdatedAt() == null ? "长期未更新" : "最近更新 " + task.getUpdatedAt().toLocalDate());
    }

    private void decorate(ProjectRiskView v, LocalDate today, LocalDateTime now) {
        boolean closed = STATUS_CLOSED.equals(v.getStatus());
        v.setHigh("high".equals(v.getProbability()) && "high".equals(v.getImpact()));
        if (!closed && v.getReviewDate() != null) {
            v.setReviewOverdue(v.getReviewDate().isBefore(today));
            v.setDueSoon(!v.getReviewDate().isBefore(today) && !v.getReviewDate().isAfter(today.plusDays(DUE_SOON_DAYS)));
        }
        v.setStale(!closed && v.getUpdatedAt() != null && v.getUpdatedAt().isBefore(now.minusDays(STALE_DAYS)));
    }

    private ProjectRiskView toView(ProjectRisk risk) {
        ProjectRiskView v = new ProjectRiskView();
        v.setId(risk.getId());
        v.setReqId(risk.getReqId());
        v.setVersionId(risk.getVersionId());
        v.setDemandId(risk.getDemandId());
        v.setTaskId(risk.getTaskId());
        v.setTitle(risk.getTitle());
        v.setDescription(risk.getDescription());
        v.setProbability(risk.getProbability());
        v.setImpact(risk.getImpact());
        v.setOwnerUserId(risk.getOwnerUserId());
        v.setResponse(risk.getResponse());
        v.setReviewDate(risk.getReviewDate());
        v.setStatus(risk.getStatus());
        v.setCloseNote(risk.getCloseNote());
        v.setSource(risk.getSource());
        v.setClosedAt(risk.getClosedAt());
        v.setRevision(risk.getRevision());
        v.setCreatedAt(risk.getCreatedAt());
        v.setUpdatedAt(risk.getUpdatedAt());
        return v;
    }

    private void validateRelated(String workspaceId, Requirement project, ProjectRiskSaveRequest request) {
        String versionId = Texts.trimToNull(request.getVersionId());
        if (versionId != null) {
            ProjectVersion version = versionMapper.selectById(versionId);
            if (version == null || !workspaceId.equals(version.getWorkspaceId())
                    || !versionCoversProject(workspaceId, version, project.getId())) {
                throw AppException.badRequest("关联版本不属于该项目");
            }
        }
        String demandId = Texts.trimToNull(request.getDemandId());
        if (demandId != null) {
            Demand demand = demandMapper.selectById(demandId);
            if (demand == null || !workspaceId.equals(demand.getWorkspaceId())
                    || !project.getId().equals(demand.getReqId())) {
                throw AppException.badRequest("关联需求不属于该项目");
            }
        }
        String taskId = Texts.trimToNull(request.getTaskId());
        if (taskId != null) {
            Task task = taskMapper.selectById(taskId);
            if (task == null || !workspaceId.equals(task.getWorkspaceId())
                    || !project.getId().equals(task.getReqId())) {
                throw AppException.badRequest("关联工作项不属于该项目");
            }
        }
    }

    private boolean versionCoversProject(String workspaceId, ProjectVersion version, String projectId) {
        if (projectId.equals(version.getReqId())) {
            return true;
        }
        if (versionProjects == null) {
            return false;
        }
        List<String> covered = versionProjects.selectProjectIds(workspaceId, version.getId());
        return covered != null && covered.contains(projectId);
    }

    private Requirement requireProject(String workspaceId, String reqId) {
        if (reqId == null) {
            throw AppException.badRequest("请选择所属项目");
        }
        Requirement req = reqMapper.selectById(reqId);
        if (req == null || !workspaceId.equals(req.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + reqId);
        }
        return req;
    }

    private static String normalizeStatus(String value, String fallback) {
        String s = Texts.trimToNull(value);
        if (s == null) {
            return fallback;
        }
        if (!STATUSES.contains(s)) {
            throw AppException.badRequest("风险状态只能是 open / monitoring / closed");
        }
        return s;
    }

    private static boolean matchesStatus(String status, String filter) {
        if (filter == null) {
            return true;
        }
        if ("active".equals(filter)) {
            return !STATUS_CLOSED.equals(status);
        }
        return filter.equals(status);
    }

    private static String normalizeStatusFilter(String value) {
        String s = Texts.trimToNull(value);
        if (s == null || "all".equals(s)) {
            return null;
        }
        if (!"active".equals(s) && !STATUSES.contains(s)) {
            throw AppException.badRequest("风险状态筛选只能是 active / open / monitoring / closed");
        }
        return s;
    }

    private static String normalizeLevel(String value, String label) {
        String s = Texts.trimToNull(value);
        String name = "probability".equals(label) ? "概率" : "影响";
        if (s == null || !LEVELS.contains(s)) {
            throw AppException.badRequest("风险的" + name + "只能是 low / medium / high");
        }
        return s;
    }

    private static String normalizeSource(String value) {
        String s = Texts.trimToNull(value);
        if (s == null || !SOURCES.contains(s)) {
            throw AppException.badRequest("风险来源只能是 overdue / blocked / stagnant");
        }
        return s;
    }

    private static Map<String, Object> counts() {
        Map<String, Object> counts = new LinkedHashMap<String, Object>();
        counts.put("active", 0);
        counts.put(STATUS_OPEN, 0);
        counts.put(STATUS_MONITORING, 0);
        counts.put(STATUS_CLOSED, 0);
        counts.put("high", 0);
        counts.put("reviewOverdue", 0);
        counts.put("dueSoon", 0);
        counts.put("stale", 0);
        return counts;
    }

    private static int asInt(Object value) {
        return value instanceof Number ? ((Number) value).intValue() : 0;
    }

    private static Map<String, Object> scopeOf(String reqId, String status, String ownerUserId) {
        Map<String, Object> scope = new HashMap<String, Object>();
        scope.put("reqId", reqId);
        scope.put("status", status);
        scope.put("ownerUserId", Texts.trimToNull(ownerUserId));
        return scope;
    }
}
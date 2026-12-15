package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Consts;
import com.hourglass.common.Texts;
import com.hourglass.dto.CrossProjectVersionRow;
import com.hourglass.dto.PhaseMemberTask;
import com.hourglass.dto.PhaseMemberTaskPage;
import com.hourglass.dto.PhaseMemberTaskSummary;
import com.hourglass.dto.PhaseStatsResponse;
import com.hourglass.dto.ReleaseNoteResponse;
import com.hourglass.dto.UserDayRow;
import com.hourglass.dto.VersionOverviewResponse;
import com.hourglass.dto.VersionStatsResponse;
import com.hourglass.dto.VersionTestPlanSummary;
import com.hourglass.dto.VersionTestSubmissionSummary;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.entity.VersionRelease;
import com.hourglass.entity.VersionReleaseItem;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.DevBranchMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.ReleaseMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TimeLogMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.VersionTaskMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * M1 版本阶段视图统计（T1.3 / T1.4 / T1.6）。
 *
 * <p>三块口径：
 * <ul>
 * <li>版本卡 —— 项目任务按 version_task 归入版本，需求按 demand.version_id 归入；</li>
 * <li>阶段卡 —— 首版/迭代由「完成日（未完成按开始日）vs 首版上线日」自动归组，工时按 time_log 自然日归组；</li>
 * <li>发布说明 —— 发布版本下绑定的任务 + 指向该版本的需求清单。</li>
 * </ul>
 */
@Service
public class VersionPhaseService {

    private static final Logger log = LoggerFactory.getLogger(VersionPhaseService.class);

    private final ProjectVersionMapper versionMapper;
    private final VersionTaskMapper versionTaskMapper;
    private final RequirementMapper reqMapper;
    private final DemandMapper demandMapper;
    private final TimeLogMapper timeLogMapper;
    private final UserMapper userMapper;
    private final ProjectAccessService projectAccess;
    private final DevBranchMapper branchMapper;
    private final ReleasePermissionService permissions;
    private final ReleaseMapper releaseMapper;
    private final com.hourglass.mapper.VersionCommitmentMapper commitmentMapper;
    /** 项目集级版本：跨项目清单补覆盖项目；缺省时按旧口径只覆盖 reqId。 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.VersionProjectMapper versionProjects;
    /** 版本列表的提测摘要：可缺省（手工构造服务实例的单测），为空时不补提测字段。 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.VersionTestSubmissionMapper testSubmissions;
    /** 版本列表的测试计划摘要：可缺省（手工构造服务实例的单测），为空时按提测与否回退阶段。 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.TestPlanMapper testPlans;
    /** 版本关注关系：列表批量回填星标状态，缺省时 watching 留空。 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.VersionWatchMapper versionWatchMapper;
    @org.springframework.beans.factory.annotation.Autowired
    private TaskPublicationService publications;

    public VersionPhaseService(ProjectVersionMapper versionMapper, VersionTaskMapper versionTaskMapper,
                               RequirementMapper reqMapper, DemandMapper demandMapper,
                               TimeLogMapper timeLogMapper, UserMapper userMapper,
                               ProjectAccessService projectAccess, DevBranchMapper branchMapper,
                               ReleasePermissionService permissions, ReleaseMapper releaseMapper,
                               com.hourglass.mapper.VersionCommitmentMapper commitmentMapper) {
        this.versionMapper = versionMapper;
        this.versionTaskMapper = versionTaskMapper;
        this.reqMapper = reqMapper;
        this.demandMapper = demandMapper;
        this.timeLogMapper = timeLogMapper;
        this.userMapper = userMapper;
        this.projectAccess = projectAccess;
        this.branchMapper = branchMapper;
        this.permissions = permissions;
        this.releaseMapper = releaseMapper;
        this.commitmentMapper = commitmentMapper;
    }

    /** T1.3：按版本聚合（含待规划任务桶与需求池排期计数） */
    public VersionStatsResponse versionStats(String workspaceId, String reqId) {
        return versionStats(workspaceId, reqId, null);
    }

    public VersionStatsResponse versionStats(String workspaceId, String reqId, String userId) {
        return versionStats(workspaceId, reqId, userId, false);
    }

    /**
     * includeCovering=true：版本列表与工作项/需求统计补上覆盖本项目的集级版本。
     * 覆盖项目成员即使看不到版本所属容器，也能读到其可见项目的那部分数据。
     */
    public VersionStatsResponse versionStats(String workspaceId, String reqId, String userId, boolean includeCovering) {
        Requirement req = requireProject(workspaceId, reqId);
        if (!includeCovering) {
            projectAccess.assertView(workspaceId, userId, reqId);
            return versionStats(workspaceId, req, versionMapper.selectByReq(workspaceId, reqId),
                    versionTaskMapper.selectStatsByReq(workspaceId, reqId),
                    demandMapper.selectByReq(workspaceId, reqId), branchBriefs(workspaceId), userId);
        }
        List<ProjectVersion> versions = versionMapper.selectByReqCovering(workspaceId, reqId);
        List<String> coverage = new ArrayList<String>();
        coverage.add(reqId);
        List<String> versionIds = new ArrayList<String>();
        for (ProjectVersion version : versions) {
            versionIds.add(version.getId());
            if (versionProjects != null) {
                List<String> ids = versionProjects.selectProjectIds(workspaceId, version.getId());
                if (ids != null) {
                    for (String projectId : ids) {
                        if (!coverage.contains(projectId)) {
                            coverage.add(projectId);
                        }
                    }
                }
            }
        }
        projectAccess.assertViewAny(workspaceId, userId, coverage, "项目不存在或你没有访问权限");
        List<Task> tasks = new ArrayList<Task>(versionTaskMapper.selectStatsByReq(workspaceId, reqId));
        if (!versionIds.isEmpty()) {
            for (Task task : versionTaskMapper.selectStatsByVersions(workspaceId, versionIds)) {
                if (task.getReqId() == null || task.getReqId().equals(reqId)
                        || projectAccess.canView(workspaceId, userId, task.getReqId())) {
                    tasks.add(task);
                }
            }
        }
        List<Demand> demands = new ArrayList<Demand>();
        if (!versionIds.isEmpty()) {
            for (Demand demand : demandMapper.selectByVersions(workspaceId, versionIds)) {
                if (demand.getReqId() == null || demand.getReqId().equals(reqId)
                        || projectAccess.canView(workspaceId, userId, demand.getReqId())) {
                    demands.add(demand);
                }
            }
        }
        return versionStats(workspaceId, req, versions, tasks, demands, branchBriefs(workspaceId), userId);
    }

    /** 总览复用：项目、版本、任务数据由调用方一次取好，避免逐视图重复查询；分支简表也由总览一次取好共用 */
    private VersionStatsResponse versionStats(String workspaceId, Requirement req,
                                              List<ProjectVersion> versions, List<Task> tasks,
                                              List<Demand> demands,
                                              Map<String, DevBranch> branchBriefs, String userId) {
        String reqId = req.getId();
        versionTaskMapper.enrichTasks(workspaceId, tasks);
        publications.enrichTasks(workspaceId, tasks);
        Map<String, Agg> byVersion = new HashMap<String, Agg>();
        Agg unbound = new Agg();
        java.util.Set<String> seen = new java.util.HashSet<String>();
        for (Task t : tasks) {
            if (!seen.add(t.getId())) continue;
            if (t.getVersionIds().isEmpty()) unbound.tasks.add(t);
            for (String versionId : t.getVersionIds()) aggOf(byVersion, versionId).tasks.add(t);
        }

        Map<String, int[]> demandCounts = new HashMap<String, int[]>();
        for (Demand d : demands) {
            if (d.getVersionId() == null || "closed".equals(d.getStatus())
                    || "rej".equals(d.getStatus()) || "canceled".equals(d.getStatus())) {
                continue;
            }
            int[] c = demandCounts.get(d.getVersionId());
            if (c == null) {
                c = new int[2];
                demandCounts.put(d.getVersionId(), c);
            }
            c[0]++;
            /* 已完成仍算排期落入该版本，避免版本进度因需求完成而倒退 */
            if ("plan".equals(d.getStatus()) || "done".equals(d.getStatus())) {
                c[1]++;
            }
        }

        VersionStatsResponse resp = new VersionStatsResponse();
        fillBucket(resp.getUnbound(), unbound);
        resp.getUnbound().setBranches(branchStatsOf(unbound.tasks, branchBriefs));
        boolean identified = userId != null && !userId.trim().isEmpty();
        /* 版本归属项目可能不是当前查看项目（集级版本挂在容器项目下），按归属逐项取发布记录与承诺基线 */
        List<String> ownerReqIds = new ArrayList<String>();
        for (ProjectVersion version : versions) {
            String owner = version.getReqId() == null ? reqId : version.getReqId();
            if (!ownerReqIds.contains(owner)) ownerReqIds.add(owner);
        }
        if (ownerReqIds.isEmpty()) ownerReqIds.add(reqId);
        List<VersionRelease> projectRecords = new ArrayList<VersionRelease>();
        Map<String, List<VersionRelease>> recordsByVersion = new HashMap<String, List<VersionRelease>>();
        Map<String, List<com.hourglass.entity.VersionCommitmentTask>> commitmentByVersion =
                new HashMap<String, List<com.hourglass.entity.VersionCommitmentTask>>();
        for (String ownerReqId : ownerReqIds) {
            List<VersionRelease> ownerRecords = versionTaskMapper.selectReleaseRecordsByReq(workspaceId, ownerReqId);
            if (ownerRecords != null) {
                projectRecords.addAll(ownerRecords);
                for (VersionRelease record : ownerRecords)
                    recordsByVersion.computeIfAbsent(record.getVersionId(), key -> new ArrayList<VersionRelease>()).add(record);
            }
            List<com.hourglass.entity.VersionCommitmentTask> ownerCommitments =
                    commitmentMapper.selectByReq(workspaceId, ownerReqId);
            if (ownerCommitments != null) {
                for (com.hourglass.entity.VersionCommitmentTask row : ownerCommitments) {
                    commitmentByVersion.computeIfAbsent(row.getVersionId(), key -> new ArrayList<>()).add(row);
                }
            }
        }
        Map<String, Boolean> manageableByOwner = new HashMap<String, Boolean>();
        for (ProjectVersion version : versions) {
            VersionStatsResponse.VersionStat stat = new VersionStatsResponse.VersionStat();
            stat.setId(version.getId());
            stat.setName(version.getName());
            stat.setDescription(version.getDescription());
            stat.setStatus(version.getStatus());
            stat.setStartDate(version.getStartDate());
            stat.setTargetDate(version.getTargetDate());
            stat.setReleasedAt(version.getReleasedAt());
            stat.setEndedAt(version.getEndedAt());
            stat.setEndReason(version.getEndReason());
            stat.setRevision(version.getRevision());
            List<VersionRelease> records = recordsByVersion.getOrDefault(version.getId(), java.util.Collections.emptyList());
            VersionRelease latest = latestSuccess(records);
            stat.setReleaseEvidenceKind(latest == null ? "planned_scope" : "release_snapshot");
            stat.setContentLocked(latest != null || "released".equals(version.getStatus()));
            stat.setReleaseRecordId(latest == null ? null : latest.getId());
            stat.setReleaseEventCount(records.size());
            int successCount = 0, published = 0, excluded = 0;
            java.util.Set<String> productionTasks = new java.util.HashSet<String>();
            for (VersionRelease record : records) {
                if (!"success".equals(record.getResult())) continue;
                successCount++;
                for (VersionReleaseItem item : record.getItems()) {
                    if ("published".equals(item.getDisposition())) {
                        published++;
                        if ("production".equals(record.getEnvironment()) && !"rollback".equals(record.getOperation()))
                            productionTasks.add(item.getTaskId());
                    } else excluded++;
                }
            }
            stat.setSuccessfulReleaseEventCount(successCount);
            stat.setPublishedTaskCount(published);
            stat.setExcludedTaskCount(excluded);
            stat.setUniqueProductionTaskCount(productionTasks.size());
            int effective = 0;
            for (String taskId : productionTasks) {
                TaskPublicationService.PublicationSummary summary = publications.project(taskId, projectRecords);
                if ("effective".equals(summary.getPublicationState()) && summary.getLatestEffectiveRecord() != null
                        && version.getId().equals(summary.getLatestEffectiveRecord().getVersionId())) effective++;
            }
            stat.setEffectiveProductionTaskCount(effective);
            boolean ended = "closed".equals(version.getStatus()) || "canceled".equals(version.getStatus());
            String ownerReqId = version.getReqId() == null ? reqId : version.getReqId();
            Boolean ownerManageable = manageableByOwner.get(ownerReqId);
            if (ownerManageable == null) {
                ownerManageable = identified && permissions.canManageRelease(userId, workspaceId, ownerReqId);
                manageableByOwner.put(ownerReqId, ownerManageable);
            }
            stat.setCanManageReleasePlan(ownerManageable && !ended);
            stat.setCanPublish(ownerManageable && !ended);
            stat.setPreLaunchCount(0);
            Agg agg = aggOf(byVersion, version.getId());
            stat.setTaskCount(agg.tasks.size());
            fillDoneStats(stat, agg.tasks);
            stat.setBranches(branchStatsOf(agg.tasks, branchBriefs));
            int[] c = demandCounts.get(version.getId());
            stat.setDemandCount(c == null ? 0 : c[0]);
            stat.setScheduledDemandCount(c == null ? 0 : c[1]);
            fillCommitment(stat, version, commitmentByVersion.get(version.getId()), agg.tasks);
            resp.getVersions().add(stat);
        }
        return resp;
    }

    /** T1.4：首版/迭代阶段双统计（成员工时 + 新增需求/缺陷维护拆分） */
    public PhaseStatsResponse phaseStats(String workspaceId, String reqId) {
        return phaseStats(workspaceId, reqId, null);
    }

    public PhaseStatsResponse phaseStats(String workspaceId, String reqId, String userId) {
        Requirement req = requireProject(workspaceId, reqId);
        projectAccess.assertView(workspaceId, userId, reqId);
        return phaseStats(workspaceId, req, versionTaskMapper.selectStatsByReq(workspaceId, reqId),
                userId, null);
    }

    /** 总览复用：任务数据与成员名称缓存由调用方传入，成员名称跨项目只查一次 */
    private PhaseStatsResponse phaseStats(String workspaceId, Requirement req, List<Task> tasks,
                                          String userId, Map<String, String> userNameCache) {
        String reqId = req.getId();
        LocalDate firstReleased = req.getFirstReleasedAt();

        List<Task> mvpTasks = new ArrayList<Task>();
        List<Task> postTasks = new ArrayList<Task>();
        for (Task t : tasks) {
            LocalDate day = groupDay(t);
            if (firstReleased != null && day != null && day.isAfter(firstReleased)) {
                postTasks.add(t);
            } else {
                mvpTasks.add(t);
            }
        }

        PhaseStatsResponse resp = new PhaseStatsResponse();
        resp.setReqId(reqId);
        resp.setReqName(req.getName());
        resp.setFirstReleasedAt(firstReleased);
        fillPhase(resp.getMvp(), mvpTasks);
        fillPhase(resp.getPost(), postTasks);

        /* 工时按 time_log 自然日归组（与任务归组口径独立：只看发生日 vs 上线日） */
        Map<String, Integer> mvpHours = new HashMap<String, Integer>();
        Map<String, Integer> postHours = new HashMap<String, Integer>();
        for (UserDayRow row : timeLogMapper.sumUserDayMinutesByReq(workspaceId, reqId)) {
            if (row.getUserId() == null || row.getTotalMinutes() == null) {
                continue;
            }
            boolean post = firstReleased != null && row.getDay() != null && row.getDay().isAfter(firstReleased);
            Map<String, Integer> target = post ? postHours : mvpHours;
            Integer old = target.get(row.getUserId());
            target.put(row.getUserId(), (old == null ? 0 : old) + row.getTotalMinutes());
        }
        applyMemberHours(resp.getMvp(), mvpHours, userNameCache);
        applyMemberHours(resp.getPost(), postHours, userNameCache);
        return resp;
    }

    /** 跨项目版本清单：只列当前用户可见的项目，并标出能否创建发布计划。 */
    public List<CrossProjectVersionRow> crossProjectVersions(String workspaceId, String userId) {
        return crossProjectVersions(workspaceId, userId, null);
    }

    /** 项目集聚合视图：在跨项目清单上按项目集收窄，可见性与权限口径完全复用。 */
    public List<CrossProjectVersionRow> crossProjectVersions(String workspaceId, String userId, String setId) {
        Set<String> hidden = projectAccess.hiddenProjectIds(workspaceId, userId);
        List<CrossProjectVersionRow> rows = new ArrayList<CrossProjectVersionRow>();
        List<CrossProjectVersionRow> source = setId == null
                ? versionMapper.selectCrossProjectRows(workspaceId, null)
                : versionMapper.selectCrossProjectRowsBySet(workspaceId, setId);
        for (CrossProjectVersionRow row : source) {
            if (hidden.contains(row.getReqId())) {
                continue;
            }
            rows.add(row);
        }
        decorateCrossProjectRows(workspaceId, userId, rows);
        return rows;
    }

    /** 跨项目版本清单分页：隐藏项目在 SQL 侧排除，避免分页后再过滤导致页大小失真。 */
    public com.hourglass.dto.PageResult<CrossProjectVersionRow> crossProjectVersionsPage(
            String workspaceId, String userId, String setId, Integer offset, Integer limit) {
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        List<String> hiddenIds = new ArrayList<String>(projectAccess.hiddenProjectIds(workspaceId, userId));
        int total = versionMapper.countCrossProjectRows(workspaceId, setId, hiddenIds);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(Collections.<CrossProjectVersionRow>emptyList(),
                    total, safeOffset, safeLimit);
        }
        List<CrossProjectVersionRow> rows = setId == null
                ? versionMapper.selectCrossProjectRowsPage(workspaceId, null, hiddenIds, safeOffset, safeLimit)
                : versionMapper.selectCrossProjectRowsBySetPage(workspaceId, setId, hiddenIds, safeOffset, safeLimit);
        decorateCrossProjectRows(workspaceId, userId, rows);
        return com.hourglass.dto.PageResult.of(rows, total, safeOffset, safeLimit);
    }

    /** 跨项目版本行补齐管理权限、待办数、覆盖项目、提测/测试阶段与关注状态（只看传进来的这批行）。 */
    private void decorateCrossProjectRows(String workspaceId, String userId, List<CrossProjectVersionRow> rows) {
        if (rows == null || rows.isEmpty()) {
            return;
        }
        Map<String, Boolean> canManage = new HashMap<String, Boolean>();
        for (CrossProjectVersionRow row : rows) {
            Boolean manage = canManage.get(row.getReqId());
            if (manage == null) {
                manage = permissions.canManageRelease(userId, workspaceId, row.getReqId());
                canManage.put(row.getReqId(), manage);
            }
            row.setCanManage(manage);
            row.setTodoCount(listTodoCount(row));
        }
        if (versionProjects != null) {
            List<String> ids = new ArrayList<String>();
            for (CrossProjectVersionRow row : rows) ids.add(row.getVersionId());
            Map<String, List<com.hourglass.dto.VersionCoverageView>> grouped =
                    new HashMap<String, List<com.hourglass.dto.VersionCoverageView>>();
            for (com.hourglass.dto.VersionCoverageView view : versionProjects.selectCoverageViews(workspaceId, ids)) {
                grouped.computeIfAbsent(view.getVersionId(), key -> new ArrayList<com.hourglass.dto.VersionCoverageView>()).add(view);
            }
            for (CrossProjectVersionRow row : rows) {
                List<com.hourglass.dto.VersionCoverageView> coverage = grouped.get(row.getVersionId());
                List<com.hourglass.dto.VersionCoverageView> visible = new ArrayList<com.hourglass.dto.VersionCoverageView>();
                if (coverage != null) {
                    for (com.hourglass.dto.VersionCoverageView view : coverage) {
                        if (projectAccess.canView(workspaceId, userId, view.getProjectId())) {
                            visible.add(view);
                        }
                    }
                }
                row.setCoverageProjects(visible);
            }
        }
        /* 提测只读最近一轮：列表列做追溯与催办，接收状态不参与发布卡点 */
        List<String> ids = new ArrayList<String>();
        for (CrossProjectVersionRow row : rows) ids.add(row.getVersionId());
        if (testSubmissions != null) {
            Map<String, VersionTestSubmissionSummary> latest = new HashMap<String, VersionTestSubmissionSummary>();
            for (VersionTestSubmissionSummary summary : testSubmissions.selectLatestSummaries(workspaceId, ids)) {
                latest.put(summary.getVersionId(), summary);
            }
            for (CrossProjectVersionRow row : rows) {
                VersionTestSubmissionSummary summary = latest.get(row.getVersionId());
                row.setTestRoundNo(summary == null ? 0 : summary.getRoundNo());
                row.setTestSubmissionNo(summary == null ? null : summary.getSubmissionNo());
                row.setTestRecipientCount(summary == null ? 0 : summary.getRecipientCount());
                row.setTestReceivedCount(summary == null ? 0 : summary.getReceivedCount());
            }
        }
        /* 测试计划只读最新一条：执行进度与失败/阻塞用于区分「测试中/待回归/测试完成」 */
        Map<String, VersionTestPlanSummary> plans = new HashMap<String, VersionTestPlanSummary>();
        if (testPlans != null) {
            for (VersionTestPlanSummary summary : testPlans.selectLatestSummaries(workspaceId, ids)) {
                plans.put(summary.getVersionId(), summary);
            }
        }
        for (CrossProjectVersionRow row : rows) {
            VersionTestPlanSummary plan = plans.get(row.getVersionId());
            boolean submitted = row.getTestRoundNo() != null && row.getTestRoundNo() > 0;
            row.setTestStage(deriveTestStage(plan, submitted));
            row.setTestCaseCount(plan == null || plan.getCaseCount() == null ? 0 : plan.getCaseCount());
            row.setTestExecutedCount(plan == null || plan.getExecutedCount() == null ? 0 : plan.getExecutedCount());
            row.setTestFailedCount(plan == null || plan.getFailedCount() == null ? 0 : plan.getFailedCount());
            row.setTestBlockedCount(plan == null || plan.getBlockedCount() == null ? 0 : plan.getBlockedCount());
        }
        if (userId != null && versionWatchMapper != null) {
            java.util.Set<String> watched = new java.util.HashSet<String>(
                    versionWatchMapper.selectWatchedVersionIds(workspaceId, userId));
            for (CrossProjectVersionRow row : rows) {
                row.setWatching(watched.contains(row.getVersionId()));
            }
        }
    }

    /**
     * 版本提测阶段：计划已 done 为测试完成；有失败/阻塞为待回归；否则按执行进度分测试中/完成；
     * 没有计划时按是否发起过提测回退到已提测/未提测。提测接收不影响该阶段。
     */
    static String deriveTestStage(VersionTestPlanSummary plan, boolean submitted) {
        if (plan != null) {
            int cases = plan.getCaseCount() == null ? 0 : plan.getCaseCount();
            int executed = plan.getExecutedCount() == null ? 0 : plan.getExecutedCount();
            int failed = plan.getFailedCount() == null ? 0 : plan.getFailedCount();
            int blocked = plan.getBlockedCount() == null ? 0 : plan.getBlockedCount();
            if ("done".equals(plan.getStatus())) return "TEST_DONE";
            if (failed > 0 || blocked > 0) return "REGRESSION_PENDING";
            if (cases > 0 && executed >= cases) return "TEST_DONE";
            if ("running".equals(plan.getStatus()) || executed > 0) return "TESTING";
        }
        return submitted ? "SUBMITTED" : "UNSUBMITTED";
    }

    /** 版本列表的「下一步」只给数量：规则与版本详情一致，终态版本不再提示。 */
    private static int listTodoCount(CrossProjectVersionRow row) {
        String status = row.getVersionStatus();
        if (!"planned".equals(status) && !"active".equals(status)) {
            return 0;
        }
        int count = 0;
        if (row.getNextPlanAt() != null && intOf(row.getProductionSuccessCount()) == 0) {
            count++;
        }
        if ("draft".equals(row.getNextPlanStatus())) {
            count++;
        }
        if (intOf(row.getUnestimatedTaskCount()) > 0) {
            count++;
        }
        if (intOf(row.getDemandCount()) > intOf(row.getCoveredDemandCount())) {
            count++;
        }
        return count;
    }

    private static int intOf(Integer value) {
        return value == null ? 0 : value;
    }

    /**
     * 全部项目的版本总览（管理端）：逐项目复用阶段/版本统计，汇总首版与迭代的投入、准时率和版本节奏。
     */
    public VersionOverviewResponse overview(String workspaceId) {
        return overview(workspaceId, null);
    }

    public VersionOverviewResponse overview(String workspaceId, String userId) {
        VersionOverviewResponse out = new VersionOverviewResponse();
        VersionOverviewResponse.Totals totals = out.getTotals();
        totals.setProjectCount(0);
        totals.setVersionCount(0);
        totals.setReleasedCount(0);
        totals.setActiveCount(0);
        totals.setPlannedCount(0);
        totals.setMvpWorkMinutes(0);
        totals.setIterationWorkMinutes(0);
        totals.setTotalWorkMinutes(0);
        totals.setMvpDoneTasks(0);
        totals.setIterationDoneTasks(0);
        int mvpOnTimeSum = 0, mvpOnTimeN = 0, postOnTimeSum = 0, postOnTimeN = 0;
        int mvpDevSum = 0, mvpDevN = 0, postDevSum = 0, postDevN = 0;

        java.util.Set<String> hidden = projectAccess.hiddenProjectIds(workspaceId, userId);
        /* 成员名称跨项目复用缓存；每个项目的任务只查一次，阶段/版本两路统计共用；分支简表同理 */
        Map<String, String> userNameCache = new HashMap<String, String>();
        Map<String, DevBranch> branchBriefs = branchBriefs(workspaceId);
        for (Requirement p : reqMapper.selectAll(workspaceId)) {
            if (hidden.contains(p.getId())) {
                continue;
            }
            List<Task> projectTasks = versionTaskMapper.selectStatsByReq(workspaceId, p.getId());
            PhaseStatsResponse ps = phaseStats(workspaceId, p, projectTasks, userId, userNameCache);
            /* 管理总览按项目贡献口径：只算本项目任务与需求，不并入覆盖项目 */
            VersionStatsResponse vs = versionStats(workspaceId, p,
                    versionMapper.selectByReq(workspaceId, p.getId()), projectTasks,
                    demandMapper.selectByReq(workspaceId, p.getId()), branchBriefs, userId);

            VersionOverviewResponse.ProjectOverview po = new VersionOverviewResponse.ProjectOverview();
            po.setReqId(p.getId());
            po.setReqName(p.getName());
            po.setFirstReleasedAt(ps.getFirstReleasedAt());
            po.setMvpWorkMinutes(nz(ps.getMvp().getWorkMinutes()));
            po.setMvpDoneTasks(nz(ps.getMvp().getDoneTasks()));
            po.setMvpOnTimePct(ps.getMvp().getOnTimePct());
            po.setMvpDeviationPct(ps.getMvp().getDeviationPct());
            po.setIterationWorkMinutes(nz(ps.getPost().getWorkMinutes()));
            po.setIterationDoneTasks(nz(ps.getPost().getDoneTasks()));
            po.setIterationOnTimePct(ps.getPost().getOnTimePct());
            po.setIterationDeviationPct(ps.getPost().getDeviationPct());
            po.setTotalWorkMinutes(po.getMvpWorkMinutes() + po.getIterationWorkMinutes());

            int released = 0, active = 0, planned = 0;
            VersionStatsResponse.VersionStat latest = null;
            for (VersionStatsResponse.VersionStat v : vs.getVersions()) {
                /* 关闭/取消是终态，不计入「已发布 / 进行中 / 计划中」的节奏统计；历史仍留在版本列表 */
                if ("released".equals(v.getStatus())) {
                    released++;
                } else if ("active".equals(v.getStatus())) {
                    active++;
                } else if ("planned".equals(v.getStatus())) {
                    planned++;
                }
                if (!"canceled".equals(v.getStatus()) && (latest == null || newerVersion(v, latest))) {
                    latest = v;
                }
            }
            int versionCount = vs.getVersions().size();
            po.setVersionCount(versionCount);
            po.setReleasedCount(released);
            po.setActiveCount(active);
            po.setPlannedCount(planned);
            if (latest != null) {
                po.setLatestVersionName(latest.getName());
                po.setLatestVersionStatus(latest.getStatus());
                po.setLatestVersionTarget(latest.getTargetDate());
                po.setLatestVersionWorkMinutes(latest.getWorkMinutes());
                po.setLatestVersionOnTimePct(latest.getOnTimePct());
                po.setLatestVersionDeviationPct(latest.getDeviationPct());
            }
            out.getProjects().add(po);

            totals.setProjectCount(totals.getProjectCount() + 1);
            totals.setVersionCount(totals.getVersionCount() + versionCount);
            totals.setReleasedCount(totals.getReleasedCount() + released);
            totals.setActiveCount(totals.getActiveCount() + active);
            totals.setPlannedCount(totals.getPlannedCount() + planned);
            totals.setMvpWorkMinutes(totals.getMvpWorkMinutes() + po.getMvpWorkMinutes());
            totals.setIterationWorkMinutes(totals.getIterationWorkMinutes() + po.getIterationWorkMinutes());
            totals.setTotalWorkMinutes(totals.getTotalWorkMinutes() + po.getTotalWorkMinutes());
            totals.setMvpDoneTasks(totals.getMvpDoneTasks() + po.getMvpDoneTasks());
            totals.setIterationDoneTasks(totals.getIterationDoneTasks() + po.getIterationDoneTasks());
            if (po.getMvpOnTimePct() != null) {
                mvpOnTimeSum += po.getMvpOnTimePct();
                mvpOnTimeN++;
            }
            if (po.getIterationOnTimePct() != null) {
                postOnTimeSum += po.getIterationOnTimePct();
                postOnTimeN++;
            }
            if (po.getMvpDeviationPct() != null) {
                mvpDevSum += po.getMvpDeviationPct();
                mvpDevN++;
            }
            if (po.getIterationDeviationPct() != null) {
                postDevSum += po.getIterationDeviationPct();
                postDevN++;
            }
        }
        totals.setMvpOnTimePct(average(mvpOnTimeSum, mvpOnTimeN));
        totals.setIterationOnTimePct(average(postOnTimeSum, postOnTimeN));
        totals.setMvpDeviationPct(average(mvpDevSum, mvpDevN));
        totals.setIterationDeviationPct(average(postDevSum, postDevN));
        return out;
    }

    /** 版本新旧：有目标日期的按日期，缺失的按上线时间，最后按 ID 兜底 */
    private static boolean newerVersion(VersionStatsResponse.VersionStat a, VersionStatsResponse.VersionStat b) {
        LocalDate da = a.getTargetDate() != null ? a.getTargetDate()
                : (a.getReleasedAt() == null ? null : a.getReleasedAt().toLocalDate());
        LocalDate db = b.getTargetDate() != null ? b.getTargetDate()
                : (b.getReleasedAt() == null ? null : b.getReleasedAt().toLocalDate());
        if (da == null && db == null) {
            return a.getId() != null && a.getId().compareTo(b.getId()) > 0;
        }
        if (da == null) {
            return false;
        }
        if (db == null) {
            return true;
        }
        return da.isAfter(db);
    }

    private static int nz(Integer v) {
        return v == null ? 0 : v;
    }

    private static Integer average(int sum, int count) {
        return count == 0 ? null : Math.round((float) sum / count);
    }

    /** T1.6：发布说明（版本任务 + 需求清单） */
    public ReleaseNoteResponse releaseNote(String workspaceId, String versionId) {
        return releaseNote(workspaceId, versionId, null);
    }

    public ReleaseNoteResponse releaseNote(String workspaceId, String versionId, String userId) {
        ProjectVersion version = versionMapper.selectById(versionId);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + versionId);
        }
        List<String> coverage = new ArrayList<String>();
        if (version.getReqId() != null) {
            coverage.add(version.getReqId());
        }
        if (versionProjects != null) {
            List<String> ids = versionProjects.selectProjectIds(workspaceId, version.getId());
            if (ids != null) {
                for (String projectId : ids) {
                    if (!coverage.contains(projectId)) {
                        coverage.add(projectId);
                    }
                }
            }
        }
        /* 发布说明会列出覆盖项目的全部工作项与需求：覆盖项目全部可见才可读，
           只可见部分项目时仍可在版本统计里看到自己那部分 */
        for (String projectId : coverage) {
            try {
                projectAccess.assertView(workspaceId, userId, projectId);
            } catch (com.hourglass.common.AppException ex) {
                if (ex.getCode() == 404) {
                    throw com.hourglass.common.AppException.notFound(
                            "该版本覆盖的项目中有你无权查看的项目；发布说明仅对可见全部覆盖项目的成员开放");
                }
                throw ex;
            }
        }
        VersionRelease record = latestSuccess(releaseMapper.selectRecords(workspaceId, versionId));
        if (record != null) return snapshotReleaseNote(workspaceId, record);
        ReleaseNoteResponse resp = new ReleaseNoteResponse();
        /* 历史无记录只保留动态统计兼容，不把统计折算制造成实际发布证据。 */
        resp.setEvidenceKind("released".equals(version.getStatus()) ? "no_release_record" : "planned_scope");
        resp.setVersion(version);
        resp.setGeneratedAt(version.getReleasedAt() != null
                ? version.getReleasedAt().toLocalDate() : LocalDate.now());

        /* 集级版本按 version_task 取绑定任务，跨覆盖项目；不再按 owner 项目过滤 */
        List<Task> all = versionTaskMapper.selectStatsByVersions(workspaceId,
                Collections.singletonList(versionId));
        versionTaskMapper.enrichTasks(workspaceId, all);
        publications.enrichTasks(workspaceId, all);
        int done = 0;
        int workMinutes = 0;
        int estimateMinutes = 0;
        for (Task t : all) {
            boolean inVersion = t.getVersionIds().contains(versionId);
            if (!inVersion) {
                continue;
            }
            resp.getTasks().add(t);
            workMinutes += t.getTotalMinutes() == null ? 0 : t.getTotalMinutes();
            estimateMinutes += t.getEstimateMinutes() == null ? 0 : t.getEstimateMinutes();
            if (Consts.COL_DONE.equals(t.getBoardColumn())) {
                done++;
            }
        }
        List<Demand> versionDemands = new ArrayList<Demand>();
        for (Demand demand : demandMapper.selectByVersion(workspaceId, versionId)) {
            if (demand.getReqId() != null && !demand.getReqId().equals(version.getReqId())
                    && !projectAccess.canView(workspaceId, userId, demand.getReqId())) {
                continue;
            }
            versionDemands.add(demand);
        }
        /* 存量跨项目关联（sql/106 口径 7）：需求随任务进了本版本，但 version_id 已清、且可能属于其他项目，
           规划说明的目标需求要按任务引用补齐，否则只剩缺失占位；只读展示，不改关联本身 */
        Map<String, Demand> knownDemands = new HashMap<String, Demand>();
        for (Demand demand : versionDemands) {
            knownDemands.put(demand.getId(), demand);
        }
        List<String> legacyDemandIds = new ArrayList<String>();
        for (Task task : resp.getTasks()) {
            String demandId = Texts.trimToNull(task.getDemandId());
            if (demandId != null && !knownDemands.containsKey(demandId) && !legacyDemandIds.contains(demandId)) {
                legacyDemandIds.add(demandId);
            }
        }
        if (!legacyDemandIds.isEmpty()) {
            int filled = 0;
            for (Demand demand : demandMapper.selectByIds(workspaceId, legacyDemandIds)) {
                if (demand == null || demand.getId() == null) {
                    continue;
                }
                if (demand.getReqId() != null && !demand.getReqId().equals(version.getReqId())
                        && !projectAccess.canView(workspaceId, userId, demand.getReqId())) {
                    continue;
                }
                versionDemands.add(demand);
                filled++;
            }
            log.debug("规划说明回填跨项目关联需求：version={} 请求={} 回填={}", versionId, legacyDemandIds.size(), filled);
        }
        resp.setDemands(versionDemands);
        resp.setTotalCount(resp.getTasks().size());
        resp.setDoneCount(done);
        resp.setWorkMinutes(workMinutes);
        resp.setEstimateMinutes(estimateMinutes);
        return resp;
    }

    /**
     * 「实际交付」证据只取成功的生产发布：回滚是独立事实（其影响已体现在当前生效数），
     * 测试环境部署也不代表交付——否则回滚后「查看实际记录」会指向一条没有发布项的回滚记录。
     */
    private VersionRelease latestSuccess(List<VersionRelease> records) {
        return records.stream().filter(r -> "success".equals(r.getResult())
                        && "production".equals(r.getEnvironment()) && !"rollback".equals(r.getOperation()))
                .max(java.util.Comparator.comparing(VersionRelease::getOccurredAt,
                        java.util.Comparator.nullsFirst(java.util.Comparator.naturalOrder()))
                        .thenComparing(VersionRelease::getRecordedAt,
                                java.util.Comparator.nullsFirst(java.util.Comparator.naturalOrder()))
                        .thenComparing(VersionRelease::getId)).orElse(null);
    }

    /** 实际发布证据仅来自不可变记录；不查询当前任务、需求或版本日期补齐缺失字段。 */
    private ReleaseNoteResponse snapshotReleaseNote(String workspaceId, VersionRelease record) {
        ReleaseNoteResponse resp = new ReleaseNoteResponse();
        resp.setEvidenceKind("release_snapshot");
        resp.setReleaseRecordId(record.getId());
        resp.setRecordedAt(record.getRecordedAt());
        resp.setGeneratedAt(record.getPublishedOn());

        ProjectVersion capturedVersion = new ProjectVersion();
        capturedVersion.setId(record.getVersionId());
        capturedVersion.setWorkspaceId(record.getWorkspaceId());
        capturedVersion.setReqId(record.getReqId());
        capturedVersion.setName(record.getVersionName());
        capturedVersion.setStatus("released");
        capturedVersion.setRevision(null);
        capturedVersion.setReleasedAt(record.getPublishedOn() == null ? null : record.getPublishedOn().atStartOfDay());
        resp.setVersion(capturedVersion);

        Map<String, Demand> capturedDemands = new java.util.LinkedHashMap<String, Demand>();
        int done = 0;
        int workMinutes = 0;
        int estimateMinutes = 0;
        for (VersionReleaseItem item : releaseMapper.selectItems(workspaceId, record.getId())) {
            if (!"published".equals(item.getDisposition())) {
                continue;
            }
            Task task = new Task();
            task.setId(item.getTaskId());
            task.setItemNo(item.getTaskItemNo());
            task.setWorkspaceId(record.getWorkspaceId());
            task.setReqId(record.getReqId());
            task.setReqName(record.getProjectName());
            task.setTitle(item.getTitle());
            task.setItemType(item.getItemType());
            task.setOwnerUserId(item.getOwnerUserId());
            task.setOwner(item.getOwnerName());
            task.setDemandId(item.getDemandId());
            task.setVersionIds(new ArrayList<String>(java.util.Collections.singletonList(record.getVersionId())));
            task.setVersionNames(new ArrayList<String>(java.util.Collections.singletonList(record.getVersionName())));
            task.setBoardColumn(item.getBoardColumn());
            task.setCompletedAt(item.getCompletedAt());
            if (Consts.COL_DONE.equals(item.getBoardColumn())) {
                done++;
            }
            task.setTotalMinutes(item.getWorkMinutes());
            task.setEstimateMinutes(item.getEstimateMinutes());
            resp.getTasks().add(task);
            workMinutes += nz(item.getWorkMinutes());
            estimateMinutes += nz(item.getEstimateMinutes());

            if (item.getDemandId() != null && !capturedDemands.containsKey(item.getDemandId())) {
                Demand demand = new Demand();
                demand.setId(item.getDemandId());
                demand.setWorkspaceId(record.getWorkspaceId());
                demand.setReqId(record.getReqId());
                demand.setTitle(item.getDemandTitle());
                demand.setVersionId(item.getTargetVersionId());
                demand.setVersionName(item.getTargetVersionName());
                demand.setRevision(null);
                capturedDemands.put(demand.getId(), demand);
            }
        }
        publications.enrichTasks(workspaceId, resp.getTasks());
        resp.setDemands(new ArrayList<Demand>(capturedDemands.values()));
        resp.setTotalCount(resp.getTasks().size());
        resp.setDoneCount(done);
        resp.setWorkMinutes(workMinutes);
        resp.setEstimateMinutes(estimateMinutes);
        return resp;
    }

    /* ------------------------------------------------------------------ */

    private Requirement requireProject(String workspaceId, String reqId) {
        Requirement req = reqMapper.selectById(reqId);
        if (req == null || !workspaceId.equals(req.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + reqId);
        }
        return req;
    }

    private static class Agg {
        final List<Task> tasks = new ArrayList<Task>();
    }

    /** 任务归组日：完成日优先，未完成按开始日，再退截止日（与阶段归组同口径） */
    private LocalDate groupDay(Task t) {
        if (t.getCompletedAt() != null) {
            return t.getCompletedAt().toLocalDate();
        }
        if (t.getStartDate() != null) {
            return t.getStartDate();
        }
        return t.getDueDate();
    }

    /** 最早已发布版本（上线前未绑版本任务的归入目标） */
    private String earliestReleasedVersionId(List<ProjectVersion> versions) {
        ProjectVersion best = null;
        for (ProjectVersion v : versions) {
            if (!"released".equals(v.getStatus()) || v.getReleasedAt() == null) {
                continue;
            }
            if (best == null || v.getReleasedAt().isBefore(best.getReleasedAt())) {
                best = v;
            }
        }
        return best == null ? null : best.getId();
    }

    private Agg aggOf(Map<String, Agg> byVersion, String versionId) {
        Agg agg = byVersion.get(versionId);
        if (agg == null) {
            agg = new Agg();
            byVersion.put(versionId, agg);
        }
        return agg;
    }

    /** 分支简表（id → 分支）：版本统计推导分支进度用，分支本身不绑版本 */
    private Map<String, DevBranch> branchBriefs(String workspaceId) {
        Map<String, DevBranch> map = new HashMap<String, DevBranch>();
        for (DevBranch b : branchMapper.selectBriefsByWorkspace(workspaceId)) {
            map.put(b.getId(), b);
        }
        return map;
    }

    /**
     * 分支进度：按 task.branch_id 聚合当前口径下的任务数（上线前自动归入的任务同样计入，
     * 与版本卡任务数同源）；按分支状态 dev → testing → merging → released 排序，未挂分支的任务忽略。
     */
    private List<VersionStatsResponse.BranchStat> branchStatsOf(List<Task> tasks,
                                                                Map<String, DevBranch> branchBriefs) {
        Map<String, Integer> counts = new java.util.LinkedHashMap<String, Integer>();
        for (Task t : tasks) {
            if (t.getBranchId() == null) {
                continue;
            }
            Integer old = counts.get(t.getBranchId());
            counts.put(t.getBranchId(), old == null ? 1 : old + 1);
        }
        List<VersionStatsResponse.BranchStat> out = new ArrayList<VersionStatsResponse.BranchStat>();
        for (Map.Entry<String, Integer> e : counts.entrySet()) {
            DevBranch b = branchBriefs.get(e.getKey());
            if (b == null) {
                continue;
            }
            VersionStatsResponse.BranchStat stat = new VersionStatsResponse.BranchStat();
            stat.setBranchId(b.getId());
            stat.setName(b.getName());
            stat.setStatus(b.getStatus());
            stat.setTaskCount(e.getValue());
            out.add(stat);
        }
        Collections.sort(out, (a, b) -> {
            int d = branchRank(a.getStatus()) - branchRank(b.getStatus());
            return d != 0 ? d : String.valueOf(a.getName()).compareTo(String.valueOf(b.getName()));
        });
        return out;
    }

    private static int branchRank(String status) {
        if ("dev".equals(status)) {
            return 0;
        }
        if ("testing".equals(status)) {
            return 1;
        }
        if ("merging".equals(status)) {
            return 2;
        }
        return 3;
    }

    private void fillDoneStats(VersionStatsResponse.VersionStat stat, List<Task> tasks) {
        int done = 0;
        int work = 0;
        int test = 0;
        int doneWork = 0;
        int estimate = 0;
        int estimatedWork = 0;
        int estimatedTotal = 0;
        int onTime = 0;
        int withDue = 0;
        int remaining = 0;
        for (Task t : tasks) {
            boolean isDone = Consts.COL_DONE.equals(t.getBoardColumn());
            int minutes = t.getTotalMinutes() == null ? 0 : t.getTotalMinutes();
            /* 投入工时按全部已记工时（开发中版本的"已投入"同样累计） */
            work += minutes;
            test += Math.min(minutes, t.getTestMinutes() == null ? 0 : Math.max(0, t.getTestMinutes()));
            if (isDone) {
                done++;
                /* 任务均耗时只按完成任务自己的实际工时 */
                doneWork += minutes;
                if (t.getEstimateMinutes() != null) {
                    estimatedWork += minutes;
                    estimatedTotal += t.getEstimateMinutes();
                }
                if (t.getDueDate() != null) {
                    withDue++;
                    if (t.getCompletedAt() != null && !t.getCompletedAt().toLocalDate().isAfter(t.getDueDate())) {
                        onTime++;
                    }
                }
            } else if (t.getEstimateMinutes() != null) {
                remaining += t.getEstimateMinutes();
            }
            estimate += t.getEstimateMinutes() == null ? 0 : t.getEstimateMinutes();
        }
        stat.setDoneCount(done);
        stat.setDoingCount(tasks.size() - done);
        stat.setWorkMinutes(work);
        stat.setTestMinutes(test);
        stat.setDevMinutes(Math.max(0, work - test));
        stat.setEstimateMinutes(estimate);
        stat.setRemainingMinutes(remaining);
        stat.setDeviationPct(pct(estimatedWork - estimatedTotal, estimatedTotal));
        stat.setOnTimePct(pct(onTime, withDue));
        stat.setAvgTaskMinutes(done == 0 ? null : Math.round((float) doneWork / done));
    }

    /**
     * 承诺基线对比：基线任务即使后来改了预估，也保留启动时的原值；
     * 「完成」按当前绑定任务判断，避免把移出后完成的工作算进本轮承诺。
     */
    private void fillCommitment(VersionStatsResponse.VersionStat stat, ProjectVersion version,
                                List<com.hourglass.entity.VersionCommitmentTask> baseline, List<Task> current) {
        if (version.getCommitmentAt() == null || baseline == null) {
            return;
        }
        Map<String, Integer> baselineEstimate = new HashMap<String, Integer>();
        int estimate = 0;
        for (com.hourglass.entity.VersionCommitmentTask row : baseline) {
            int minutes = row.getEstimateMinutes() == null ? 0 : row.getEstimateMinutes();
            baselineEstimate.put(row.getTaskId(), minutes);
            estimate += minutes;
        }
        java.util.Set<String> currentIds = new java.util.HashSet<String>();
        int added = 0;
        int addedEstimate = 0;
        int done = 0;
        for (Task t : current) {
            currentIds.add(t.getId());
            if (!baselineEstimate.containsKey(t.getId())) {
                added++;
                addedEstimate += t.getEstimateMinutes() == null ? 0 : t.getEstimateMinutes();
            } else if (Consts.COL_DONE.equals(t.getBoardColumn())) {
                done++;
            }
        }
        int removed = 0;
        int removedEstimate = 0;
        for (Map.Entry<String, Integer> entry : baselineEstimate.entrySet()) {
            if (!currentIds.contains(entry.getKey())) {
                removed++;
                removedEstimate += entry.getValue();
            }
        }
        VersionStatsResponse.Commitment commitment = new VersionStatsResponse.Commitment();
        commitment.setCapturedAt(version.getCommitmentAt());
        commitment.setTaskCount(baseline.size());
        commitment.setEstimateMinutes(estimate);
        commitment.setDoneCount(done);
        commitment.setDonePct(pct(done, baseline.size()));
        commitment.setAddedCount(added);
        commitment.setAddedEstimateMinutes(addedEstimate);
        commitment.setRemovedCount(removed);
        commitment.setRemovedEstimateMinutes(removedEstimate);
        stat.setCommitment(commitment);
    }

    private void fillBucket(VersionStatsResponse.Bucket bucket, Agg agg) {
        int done = 0;
        int work = 0;
        int test = 0;
        int estimate = 0;
        int remaining = 0;
        for (Task t : agg.tasks) {
            boolean isDone = Consts.COL_DONE.equals(t.getBoardColumn());
            if (isDone) {
                done++;
                int minutes = t.getTotalMinutes() == null ? 0 : t.getTotalMinutes();
                work += minutes;
                /* 与 workMinutes 同一口径（只算已完成），拆分后才满足 开发 + 测试 = work */
                test += Math.min(minutes, t.getTestMinutes() == null ? 0 : Math.max(0, t.getTestMinutes()));
            } else if (t.getEstimateMinutes() != null) {
                remaining += t.getEstimateMinutes();
            }
            estimate += t.getEstimateMinutes() == null ? 0 : t.getEstimateMinutes();
        }
        bucket.setTaskCount(agg.tasks.size());
        bucket.setDoneCount(done);
        bucket.setDoingCount(agg.tasks.size() - done);
        bucket.setWorkMinutes(work);
        bucket.setTestMinutes(test);
        bucket.setDevMinutes(Math.max(0, work - test));
        bucket.setEstimateMinutes(estimate);
        bucket.setRemainingMinutes(remaining);
    }

    private void fillPhase(PhaseStatsResponse.Phase phase, List<Task> tasks) {
        int done = 0;
        int doneWork = 0;
        int onTime = 0;
        int withDue = 0;
        int story = 0;
        int bug = 0;
        int estimatedWork = 0;
        int estimatedTotal = 0;
        for (Task t : tasks) {
            boolean isDone = Consts.COL_DONE.equals(t.getBoardColumn());
            if (!isDone) {
                continue;
            }
            done++;
            int minutes = t.getTotalMinutes() == null ? 0 : t.getTotalMinutes();
            doneWork += minutes;
            if (t.getEstimateMinutes() != null) {
                estimatedWork += minutes;
                estimatedTotal += t.getEstimateMinutes();
            }
            if (t.getDueDate() != null) {
                withDue++;
                if (t.getCompletedAt() != null && !t.getCompletedAt().toLocalDate().isAfter(t.getDueDate())) {
                    onTime++;
                }
            }
            if ("story".equals(t.getItemType())) {
                story++;
            } else if ("bug".equals(t.getItemType())) {
                bug++;
            }
        }
        phase.setDoneTasks(done);
        phase.setDeviationPct(pct(estimatedWork - estimatedTotal, estimatedTotal));
        phase.setOnTimePct(pct(onTime, withDue));
        phase.setStoryCount(story);
        phase.setBugCount(bug);
        /* 任务均耗时只按完成任务自己的实际工时，与版本卡同口径 */
        phase.setAvgTaskMinutes(done == 0 ? null : Math.round((float) doneWork / done));
    }

    private void applyMemberHours(PhaseStatsResponse.Phase phase, Map<String, Integer> hours,
                                  Map<String, String> userNameCache) {
        List<PhaseStatsResponse.MemberHours> list = phase.getMemberHours();
        int total = 0;
        for (Map.Entry<String, Integer> e : hours.entrySet()) {
            int minutes = e.getValue() == null ? 0 : e.getValue();
            if (minutes <= 0) {
                continue;
            }
            PhaseStatsResponse.MemberHours mh = new PhaseStatsResponse.MemberHours();
            mh.setUserId(e.getKey());
            mh.setName(resolveUserName(e.getKey(), userNameCache));
            mh.setMinutes(minutes);
            list.add(mh);
            total += minutes;
        }
        Collections.sort(list, (a, b) -> b.getMinutes() - a.getMinutes());
        phase.setWorkMinutes(total);
        phase.setMemberCount(list.size());
        phase.setAvgMemberMinutes(list.isEmpty() ? null : Math.round((float) total / list.size()));
    }

    /** 成员名称解析：传入缓存时按用户去重，避免总览里成员数 × 项目数的重复查询 */
    private String resolveUserName(String userId, Map<String, String> cache) {
        if (cache != null && cache.containsKey(userId)) {
            return cache.get(userId);
        }
        AppUser u = userMapper.selectById(userId);
        String name = u == null ? userId : u.getDisplayName();
        if (cache != null) {
            cache.put(userId, name);
        }
        return name;
    }

    /**
     * 成员阶段工时下钻：返回该成员在本项目的「任务 × 阶段」计时。
     * 与阶段卡 memberHours 同源（time_log 按计时人 + 自然日归组），因此合计能对上。
     * 汇总（行数 / 首版 / 迭代分钟）由 SQL 直接算出，明细分页返回。
     */
    public PhaseMemberTaskPage memberTasks(String workspaceId, String reqId, String userId, String viewerId,
                                          int offset, int limit) {
        requireProject(workspaceId, reqId);
        projectAccess.assertView(workspaceId, viewerId, reqId);
        String target = userId == null ? null : userId.trim();
        if (target == null || target.isEmpty()) {
            throw AppException.badRequest("缺少成员参数");
        }
        int safeOffset = Math.max(0, offset);
        int safeLimit = limit <= 0 ? 100 : Math.min(limit, 100);

        PhaseMemberTaskSummary summary = timeLogMapper.summaryMemberTaskPhaseByReq(workspaceId, reqId, target);
        List<PhaseMemberTask> items = summary.getTotal() <= safeOffset
                ? new ArrayList<PhaseMemberTask>()
                : timeLogMapper.selectMemberTaskPhasePageByReq(workspaceId, reqId, target, safeOffset, safeLimit);
        applyMemberTaskPublication(workspaceId, items);

        PhaseMemberTaskPage page = new PhaseMemberTaskPage();
        page.setTotal(summary.getTotal());
        page.setOffset(safeOffset);
        page.setLimit(safeLimit);
        page.setHasMore(safeOffset + items.size() < summary.getTotal());
        page.setItems(items);
        page.setMvpMinutes(summary.getMvpMinutes());
        page.setPostMinutes(summary.getPostMinutes());
        return page;
    }

    private void applyMemberTaskPublication(String workspaceId, List<PhaseMemberTask> items) {
        if (items == null || items.isEmpty()) {
            return;
        }
        List<String> ids = new ArrayList<String>();
        for (PhaseMemberTask item : items) {
            if (item.getTaskId() != null && !ids.contains(item.getTaskId())) {
                ids.add(item.getTaskId());
            }
        }
        TaskPublicationService.PublicationFacts facts = publications.facts(workspaceId, ids);
        for (PhaseMemberTask item : items) {
            TaskPublicationService.PublicationSummary summary = facts.summary(item.getTaskId());
            item.setPublicationState(summary.getPublicationState());
            item.setEverPublished(summary.isEverPublished());
            item.setPublicationTargets(summary.getPublicationTargets());
            item.setPublishedAt(summary.getPublishedAt());
            com.hourglass.entity.TaskPublicationJudgement judgement = facts.judgement(item.getTaskId());
            item.setManualPublished(judgement != null);
            item.setManualPublishedAt(judgement == null ? null : judgement.getEffectiveOn());
            item.setManualJudgeName(judgement == null ? null : judgement.getJudgedByName());
            item.setManualJudgeReason(judgement == null ? null : judgement.getJudgeReason());
        }
    }

    /** 百分比（四舍五入取整）；分母为 0 时返回 null 表示"无数据" */    private Integer pct(int numerator, int denominator) {
        if (denominator <= 0) {
            return null;
        }
        return Math.round(numerator * 100f / denominator);
    }
}

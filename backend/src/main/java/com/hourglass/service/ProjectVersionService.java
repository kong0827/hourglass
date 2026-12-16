package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.Texts;
import com.hourglass.dto.ProjectVersionSaveRequest;
import com.hourglass.entity.Demand;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.entity.VersionCommitmentTask;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.VersionCommitmentMapper;
import com.hourglass.mapper.VersionProjectMapper;
import com.hourglass.mapper.VersionTaskMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
public class ProjectVersionService {

    private static final Logger log = LoggerFactory.getLogger(ProjectVersionService.class);

    private final ProjectVersionMapper versionMapper;
    private final VersionTaskMapper versionTaskMapper;
    private final TaskMapper taskMapper;
    private final RequirementMapper reqMapper;
    private final ProjectAccessService projectAccess;
    private final DeliveryScopeLock scopeLock;
    private final ReleasePermissionService permissions;
    private final com.hourglass.mapper.ReleaseMapper releases;
    private final VersionReleaseService releaseService;
    /** 删除不可逆：版本自身没有独立时间线，删除后只剩任务侧变更，必须留墓碑 */
    private final DeletionTraceService deletionTrace;
    private final VersionCommitmentMapper commitmentMapper;
    /** 版本覆盖项目：项目集级版本一次声明多个参与项目 */
    private final VersionProjectMapper versionProjectMapper;
    /** 交付说明快照可能已对外分享：有快照的版本只能归档，不能删除 */
    private final com.hourglass.mapper.DeliveryNoteMapper deliveryNotes;
    /** 发布型里程碑引用版本：有引用的版本不能删除，避免里程碑悬空 */
    private final com.hourglass.mapper.ProjectMilestoneMapper milestoneMapper;
    /** 风险可关联版本：版本删除后保留风险，只解除关联 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.ProjectRiskMapper projectRiskMapper;
    /** 版本候选：关闭 / 取消 / 删除版本时清空指向它的意向版本 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.DemandMapper demandMapper;
    /** 版本关联文档：需求关联与工作项引用两条来源聚合，只读 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.RequirementDocMapper docMapper;
    @org.springframework.beans.factory.annotation.Autowired
    private TaskPublicationService publications;
    /** 范围变更通知：提交后由 VersionMemberService 按相关人名单投递 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private org.springframework.context.ApplicationEventPublisher eventPublisher;
    /** 版本评论随版本删除清理，避免悬挂行 */
    @org.springframework.beans.factory.annotation.Autowired
    private com.hourglass.mapper.VersionCommentMapper versionCommentMapper;
    /** 版本评论上的附件随评论行一起清理 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private AttachmentService attachmentService;
    @org.springframework.beans.factory.annotation.Autowired
    private TaskAuditLogger taskAudit;
    /** 状态同步规则：工作项开始处理后自动开始版本；测试环境可缺省（按开启处理）。 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private AutomationSettingsService automation;
    /** 版本关注关系：列表/详情回填当前查看者的星标状态；缺省时留空。 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.VersionWatchMapper versionWatchMapper;

    public ProjectVersionService(ProjectVersionMapper versionMapper, VersionTaskMapper versionTaskMapper,
                                 TaskMapper taskMapper, RequirementMapper reqMapper,
                                 ProjectAccessService projectAccess,
                                 DeliveryScopeLock scopeLock, ReleasePermissionService permissions,
                                 com.hourglass.mapper.ReleaseMapper releases, VersionReleaseService releaseService,
                                 DeletionTraceService deletionTrace, VersionCommitmentMapper commitmentMapper,
                                 VersionProjectMapper versionProjectMapper,
                                 com.hourglass.mapper.DeliveryNoteMapper deliveryNotes,
                                 com.hourglass.mapper.ProjectMilestoneMapper milestoneMapper) {
        this.versionMapper = versionMapper;
        this.versionTaskMapper = versionTaskMapper;
        this.taskMapper = taskMapper;
        this.reqMapper = reqMapper;
        this.projectAccess = projectAccess;
        this.scopeLock = scopeLock;
        this.permissions = permissions;
        this.releases = releases;
        this.releaseService = releaseService;
        this.deletionTrace = deletionTrace;
        this.commitmentMapper = commitmentMapper;
        this.versionProjectMapper = versionProjectMapper;
        this.deliveryNotes = deliveryNotes;
        this.milestoneMapper = milestoneMapper;
    }

    public List<ProjectVersion> list(String workspaceId, String reqId) {
        return list(workspaceId, reqId, null);
    }

    /** 单个版本详情：活动流/通知按版本 ID 直达时使用；覆盖项目成员同样可读。 */
    public ProjectVersion detail(String workspaceId, String id, String userId) {
        ProjectVersion version = get(workspaceId, id);
        assertViewVersion(workspaceId, userId, version);
        if (userId != null) {
            boolean manage = permissions.canManageRelease(userId, workspaceId, version.getReqId())
                    && !isEnded(version.getStatus());
            version.setCanManageReleasePlan(manage);
            version.setCanPublish(manage);
            version.setWatching(versionWatchMapper != null
                    && versionWatchMapper.countMine(workspaceId, version.getId(), userId) > 0);
        }
        enrichCoverage(workspaceId, Collections.singletonList(version), userId);
        return version;
    }

    public List<ProjectVersion> list(String workspaceId, String reqId, String userId) {
        return list(workspaceId, reqId, userId, false);
    }

    /** includeCovering=true 时把覆盖本项目的集级版本也纳入候选（测试计划关联用）。 */
    public List<ProjectVersion> list(String workspaceId, String reqId, String userId, boolean includeCovering) {
        requireProject(workspaceId, reqId);
        List<ProjectVersion> versions = includeCovering
                ? versionMapper.selectByReqCovering(workspaceId, reqId)
                : versionMapper.selectByReq(workspaceId, reqId);
        List<String> visibleProjects = new ArrayList<String>();
        visibleProjects.add(reqId);
        if (includeCovering) {
            for (ProjectVersion version : versions) {
                for (String projectId : coverageOf(version)) {
                    if (!visibleProjects.contains(projectId)) {
                        visibleProjects.add(projectId);
                    }
                }
            }
        }
        if (includeCovering) {
            projectAccess.assertViewAny(workspaceId, userId, visibleProjects, "项目不存在或你没有访问权限");
        } else {
            projectAccess.assertView(workspaceId, userId, reqId);
        }
        versions.sort((a, b) -> {
            int byStatus = Integer.compare(versionStatusRank(a.getStatus()), versionStatusRank(b.getStatus()));
            if (byStatus != 0) {
                return byStatus;
            }
            int byName = com.hourglass.common.VersionOrdering.compareDesc(a.getName(), b.getName());
            return byName != 0 ? byName : a.getId().compareTo(b.getId());
        });
        if (versions.isEmpty()) {
            return versions;
        }
        Map<String, List<Task>> tasksByVersion = new HashMap<String, List<Task>>();
        List<Task> options = includeCovering
                ? taskOptionsForProjects(workspaceId, reqId, visibleProjects, userId)
                : taskOptions(workspaceId, reqId, userId);
        for (Task task : options) {
            for (String versionId : task.getVersionIds()) {
                tasksByVersion.computeIfAbsent(versionId, key -> new ArrayList<Task>()).add(task);
            }
        }
        for (ProjectVersion version : versions) {
            /* 覆盖本项目的集级版本：宿主任务列表里拿不到它的工作项，按实际绑定取并做逐项目可见性过滤 */
            boolean covering = includeCovering && !reqId.equals(version.getReqId());
            /* 只有真正全量收口的版本才只读；部分发布仍是进行中，允许继续补工作项和覆盖项目 */
            version.setContentLocked("released".equals(version.getStatus()));
            List<Task> tasks = covering
                    ? visibleCoverageTasks(workspaceId, version, userId)
                    : tasksByVersion.get(version.getId());
            if (tasks == null) {
                tasks = Collections.emptyList();
            }
            version.setTasks(tasks);
            version.setTaskCount(tasks.size());
            int done = 0;
            int progressSum = 0;
            for (Task task : tasks) {
                if ("done".equals(task.getBoardColumn())) {
                    done++;
                    progressSum += 100;
                } else {
                    progressSum += task.getProgress() == null ? 0 : task.getProgress();
                }
            }
            version.setDoneCount(done);
            version.setProgressPct(tasks.isEmpty() ? 0 : (int) Math.round((double) progressSum / tasks.size()));
            /* 发布维护权限按版本宿主判定：集级版本被覆盖项目的人看到时，不能用被覆盖项目权限冒充宿主权限 */
            if (userId != null) {
                boolean manage = permissions.canManageRelease(userId, workspaceId, version.getReqId())
                        && !isEnded(version.getStatus());
                version.setCanManageReleasePlan(manage);
                version.setCanPublish(manage);
            }
        }
        if (userId != null && versionWatchMapper != null) {
            java.util.Set<String> watched = new java.util.HashSet<String>(
                    versionWatchMapper.selectWatchedVersionIds(workspaceId, userId));
            for (ProjectVersion version : versions) {
                version.setWatching(watched.contains(version.getId()));
            }
        }
        enrichCoverage(workspaceId, versions, userId);
        return versions;
    }

    /**
     * 版本列表分页：排序、可见性校验与 {@link #list} 完全一致，只对当前页回填任务/覆盖/关注信息。
     * 无参数调用方仍走旧全量方法。
     */
    public com.hourglass.dto.PageResult<ProjectVersion> page(String workspaceId, String reqId, String userId,
                                                             boolean includeCovering,
                                                             Integer offset, Integer limit) {
        requireProject(workspaceId, reqId);
        List<ProjectVersion> versions = includeCovering
                ? versionMapper.selectByReqCovering(workspaceId, reqId)
                : versionMapper.selectByReq(workspaceId, reqId);
        List<String> visibleProjects = new ArrayList<String>();
        visibleProjects.add(reqId);
        if (includeCovering) {
            for (ProjectVersion version : versions) {
                for (String projectId : coverageOf(version)) {
                    if (!visibleProjects.contains(projectId)) {
                        visibleProjects.add(projectId);
                    }
                }
            }
            projectAccess.assertViewAny(workspaceId, userId, visibleProjects, "项目不存在或你没有访问权限");
        } else {
            projectAccess.assertView(workspaceId, userId, reqId);
        }
        versions.sort((a, b) -> {
            int byStatus = Integer.compare(versionStatusRank(a.getStatus()), versionStatusRank(b.getStatus()));
            if (byStatus != 0) {
                return byStatus;
            }
            int byName = com.hourglass.common.VersionOrdering.compareDesc(a.getName(), b.getName());
            return byName != 0 ? byName : a.getId().compareTo(b.getId());
        });
        int total = versions.size();
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(Collections.<ProjectVersion>emptyList(),
                    total, safeOffset, safeLimit);
        }
        List<ProjectVersion> page = new ArrayList<ProjectVersion>(
                versions.subList(safeOffset, Math.min(safeOffset + safeLimit, total)));
        boolean hasHostVersion = false;
        for (ProjectVersion version : page) {
            if (!(includeCovering && !reqId.equals(version.getReqId()))) {
                hasHostVersion = true;
                break;
            }
        }
        Map<String, List<Task>> tasksByVersion = new HashMap<String, List<Task>>();
        if (hasHostVersion) {
            List<Task> options = includeCovering
                    ? taskOptionsForProjects(workspaceId, reqId, visibleProjects, userId)
                    : taskOptions(workspaceId, reqId, userId);
            for (Task task : options) {
                for (String versionId : task.getVersionIds()) {
                    tasksByVersion.computeIfAbsent(versionId, key -> new ArrayList<Task>()).add(task);
                }
            }
        }
        for (ProjectVersion version : page) {
            /* 覆盖本项目的集级版本：宿主任务列表里拿不到它的工作项，按实际绑定取并做逐项目可见性过滤 */
            boolean covering = includeCovering && !reqId.equals(version.getReqId());
            version.setContentLocked("released".equals(version.getStatus()));
            List<Task> tasks = covering
                    ? visibleCoverageTasks(workspaceId, version, userId)
                    : tasksByVersion.get(version.getId());
            if (tasks == null) {
                tasks = Collections.emptyList();
            }
            version.setTasks(tasks);
            version.setTaskCount(tasks.size());
            int done = 0;
            int progressSum = 0;
            for (Task task : tasks) {
                if ("done".equals(task.getBoardColumn())) {
                    done++;
                    progressSum += 100;
                } else {
                    progressSum += task.getProgress() == null ? 0 : task.getProgress();
                }
            }
            version.setDoneCount(done);
            version.setProgressPct(tasks.isEmpty() ? 0 : (int) Math.round((double) progressSum / tasks.size()));
            if (userId != null) {
                boolean manage = permissions.canManageRelease(userId, workspaceId, version.getReqId())
                        && !isEnded(version.getStatus());
                version.setCanManageReleasePlan(manage);
                version.setCanPublish(manage);
            }
        }
        if (userId != null && versionWatchMapper != null) {
            java.util.Set<String> watched = new java.util.HashSet<String>(
                    versionWatchMapper.selectWatchedVersionIds(workspaceId, userId));
            for (ProjectVersion version : page) {
                version.setWatching(watched.contains(version.getId()));
            }
        }
        enrichCoverage(workspaceId, page, userId);
        return com.hourglass.dto.PageResult.of(page, total, safeOffset, safeLimit);
    }

    /**
     * 跨项目版本候选（测试计划「全部项目」筛选用）：从版本库取候选，而不是按已加载计划归纳。
     * 只取 id / 名称 / 宿主项目；逐项目按查看者判定可见性（含 assigned 模式未分配项目），
     * 宿主项目不可见时清空项目名，避免暴露项目存在。
     */
    public List<com.hourglass.dto.VersionOptionView> options(String workspaceId, String userId, List<String> projectIds) {
        List<com.hourglass.dto.VersionOptionView> empty = new ArrayList<com.hourglass.dto.VersionOptionView>();
        if (projectIds == null || projectIds.isEmpty()) {
            return empty;
        }
        Map<String, Boolean> viewable = new HashMap<String, Boolean>();
        List<String> visible = new ArrayList<String>();
        Set<String> seen = new HashSet<String>();
        for (String raw : projectIds) {
            String id = Texts.trimToNull(raw);
            if (id == null || !seen.add(id)) {
                continue;
            }
            Boolean ok = viewable.get(id);
            if (ok == null) {
                ok = projectAccess.canView(workspaceId, userId, id);
                viewable.put(id, ok);
            }
            if (Boolean.TRUE.equals(ok)) {
                visible.add(id);
            }
        }
        if (visible.isEmpty()) {
            return empty;
        }
        List<com.hourglass.dto.VersionOptionView> rows = versionMapper.selectOptionsByProjects(workspaceId, visible);
        for (com.hourglass.dto.VersionOptionView row : rows) {
            if (row.getReqId() == null) {
                continue;
            }
            Boolean ok = viewable.get(row.getReqId());
            if (ok == null) {
                ok = projectAccess.canView(workspaceId, userId, row.getReqId());
                viewable.put(row.getReqId(), ok);
            }
            if (!Boolean.TRUE.equals(ok)) {
                row.setReqName(null);
            }
        }
        return rows;
    }

    /** 跨项目版本候选分页：可见项目先筛出再计数/分页，宿主项目不可见时仍清空项目名。 */
    public com.hourglass.dto.PageResult<com.hourglass.dto.VersionOptionView> optionsPage(
            String workspaceId, String userId, List<String> projectIds, Integer offset, Integer limit) {
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        if (projectIds == null || projectIds.isEmpty()) {
            return com.hourglass.dto.PageResult.of(
                    Collections.<com.hourglass.dto.VersionOptionView>emptyList(), 0, safeOffset, safeLimit);
        }
        Map<String, Boolean> viewable = new HashMap<String, Boolean>();
        List<String> visible = new ArrayList<String>();
        Set<String> seen = new HashSet<String>();
        for (String raw : projectIds) {
            String id = Texts.trimToNull(raw);
            if (id == null || !seen.add(id)) {
                continue;
            }
            Boolean ok = viewable.get(id);
            if (ok == null) {
                ok = projectAccess.canView(workspaceId, userId, id);
                viewable.put(id, ok);
            }
            if (Boolean.TRUE.equals(ok)) {
                visible.add(id);
            }
        }
        if (visible.isEmpty()) {
            return com.hourglass.dto.PageResult.of(
                    Collections.<com.hourglass.dto.VersionOptionView>emptyList(), 0, safeOffset, safeLimit);
        }
        int total = versionMapper.countOptionsByProjects(workspaceId, visible);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(
                    Collections.<com.hourglass.dto.VersionOptionView>emptyList(), total, safeOffset, safeLimit);
        }
        List<com.hourglass.dto.VersionOptionView> rows =
                versionMapper.selectOptionsByProjectsPage(workspaceId, visible, safeOffset, safeLimit);
        for (com.hourglass.dto.VersionOptionView row : rows) {
            if (row.getReqId() == null) {
                continue;
            }
            Boolean ok = viewable.get(row.getReqId());
            if (ok == null) {
                ok = projectAccess.canView(workspaceId, userId, row.getReqId());
                viewable.put(row.getReqId(), ok);
            }
            if (!Boolean.TRUE.equals(ok)) {
                row.setReqName(null);
            }
        }
        return com.hourglass.dto.PageResult.of(rows, total, safeOffset, safeLimit);
    }

    /** 一次批量补齐覆盖项目与逐项目就绪事实，避免 N+1；覆盖行与发布范围可见性都按查看者过滤。 */
    private void enrichCoverage(String workspaceId, List<ProjectVersion> versions, String userId) {
        if (versions == null || versions.isEmpty()) {
            return;
        }
        List<String> ids = new ArrayList<String>();
        for (ProjectVersion version : versions) {
            ids.add(version.getId());
        }
        Map<String, List<com.hourglass.dto.VersionCoverageView>> grouped =
                new HashMap<String, List<com.hourglass.dto.VersionCoverageView>>();
        for (com.hourglass.dto.VersionCoverageView row : versionProjectMapper.selectCoverageViews(workspaceId, ids)) {
            grouped.computeIfAbsent(row.getVersionId(), key -> new ArrayList<com.hourglass.dto.VersionCoverageView>()).add(row);
        }
        Map<String, Boolean> visible = new HashMap<String, Boolean>();
        for (ProjectVersion version : versions) {
            List<com.hourglass.dto.VersionCoverageView> rows = grouped.get(version.getId());
            List<com.hourglass.dto.VersionCoverageView> visibleRows = new ArrayList<com.hourglass.dto.VersionCoverageView>();
            boolean allVisible = true;
            if (rows != null) {
                for (com.hourglass.dto.VersionCoverageView row : rows) {
                    String projectId = row.getProjectId();
                    Boolean canView = visible.get(projectId);
                    if (canView == null) {
                        canView = userId == null || projectAccess.canView(workspaceId, userId, projectId);
                        visible.put(projectId, canView);
                    }
                    if (canView) {
                        visibleRows.add(row);
                    } else {
                        allVisible = false;
                    }
                }
            } else if (userId != null) {
                /* 旧版单项目版本没有覆盖行：等价于只覆盖 reqId */
                allVisible = projectAccess.canView(workspaceId, userId, version.getReqId());
            }
            version.setCoverageProjects(visibleRows);
            version.setReleaseScopeVisible(allVisible);
        }
    }

    public List<Task> taskOptions(String workspaceId, String reqId) {
        return taskOptions(workspaceId, reqId, null);
    }

    public List<Task> taskOptions(String workspaceId, String reqId, String userId) {
        requireProject(workspaceId, reqId);
        projectAccess.assertView(workspaceId, userId, reqId);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        List<Task> tasks = versionTaskMapper.selectOptionsByReq(workspaceId, reqId, userId, viewerId, seeAllDrafts);
        versionTaskMapper.enrichTasks(workspaceId, tasks);
        publications.enrichTasks(workspaceId, tasks);
        return tasks;
    }

    /** 集级版本：一次返回覆盖范围内全部项目的候选工作项，供新建/调整范围时勾选。 */
    public List<Task> taskOptionsForProjects(String workspaceId, String reqId, List<String> projectIds, String userId) {
        requireProject(workspaceId, reqId);
        /* 覆盖项目成员可能看不到版本所属项目（如公共容器），可见性按逐项目校验 */
        List<String> scope = projectIds == null || projectIds.isEmpty()
                ? Collections.singletonList(reqId) : projectIds;
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        List<Task> tasks = new ArrayList<Task>();
        Set<String> seen = new LinkedHashSet<String>();
        for (String projectId : scope) {
            if (!projectAccess.canView(workspaceId, userId, projectId)) {
                continue;
            }
            for (Task task : versionTaskMapper.selectOptionsByReq(workspaceId, projectId, userId, viewerId, seeAllDrafts)) {
                if (seen.add(task.getId())) {
                    tasks.add(task);
                }
            }
        }
        versionTaskMapper.enrichTasks(workspaceId, tasks);
        publications.enrichTasks(workspaceId, tasks);
        return tasks;
    }

    /** 版本详情：按版本实际覆盖范围取已绑定工作项，覆盖项目逐个做可见性过滤（同测试编排口径）。 */
    public List<Task> taskOptionsForVersion(String workspaceId, String versionId, String userId) {
        ProjectVersion version = versionMapper.selectById(versionId);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + versionId);
        }
        projectAccess.assertView(workspaceId, userId, version.getReqId());
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        List<Task> tasks = new ArrayList<Task>();
        Set<String> seen = new LinkedHashSet<String>();
        for (Task task : versionTaskMapper.selectOptionsByVersion(workspaceId, versionId, userId, viewerId, seeAllDrafts)) {
            String projectId = Texts.trimToNull(task.getReqId());
            if (projectId != null && !projectId.equals(version.getReqId())
                    && !projectAccess.canView(workspaceId, userId, projectId)) {
                continue;
            }
            if (seen.add(task.getId())) {
                tasks.add(task);
            }
        }
        versionTaskMapper.enrichTasks(workspaceId, tasks);
        publications.enrichTasks(workspaceId, tasks);
        return tasks;
    }

    /**
     * 版本关联文档：需求排到该版本（集级版本按覆盖项目计）或该版本工作项引用的文档。
     * 文档不新增「版本归属」字段，反向可见性由这两条既有关系推导。
     */
    public java.util.List<com.hourglass.dto.ReqDocView> docsForVersion(String workspaceId, String versionId,
                                                                        String userId) {
        ProjectVersion version = versionMapper.selectById(versionId);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + versionId);
        }
        /* 读口径与版本详情一致：任一覆盖项目可见即可读；主项目为容器时覆盖项目成员不应 404 */
        assertViewVersion(workspaceId, userId, version);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        java.util.List<com.hourglass.dto.ReqDocView> docs =
                new java.util.ArrayList<com.hourglass.dto.ReqDocView>();
        for (com.hourglass.dto.ReqDocView doc : docMapper.selectByVersion(workspaceId, versionId,
                version.getReqId(), viewerId, userId, seeAllDrafts)) {
            String projectId = Texts.trimToNull(doc.getReqId());
            if (projectId != null && !projectId.equals(version.getReqId())
                    && !projectAccess.canView(workspaceId, userId, projectId)) {
                continue;
            }
            docs.add(doc);
        }
        return docs;
    }

    /** 单项目工作项候选分页：项目可见性校验与旧接口一致，只对当前页补齐版本绑定与发布信息。 */
    public com.hourglass.dto.PageResult<Task> taskOptionsPage(String workspaceId, String reqId, String userId,
                                                              Integer offset, Integer limit) {
        requireProject(workspaceId, reqId);
        projectAccess.assertView(workspaceId, userId, reqId);
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        int total = versionTaskMapper.countOptionsByReq(workspaceId, reqId);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(Collections.<Task>emptyList(), total, safeOffset, safeLimit);
        }
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        List<Task> tasks = versionTaskMapper.selectOptionsByReqPage(workspaceId, reqId, userId, viewerId,
                seeAllDrafts, safeOffset, safeLimit);
        versionTaskMapper.enrichTasks(workspaceId, tasks);
        publications.enrichTasks(workspaceId, tasks);
        return com.hourglass.dto.PageResult.of(tasks, total, safeOffset, safeLimit);
    }

    /** 集级版本候选工作项分页：先按逐项目可见性筛出项目，再计数/分页。 */
    public com.hourglass.dto.PageResult<Task> taskOptionsForProjectsPage(String workspaceId, String reqId,
                                                                         List<String> projectIds, String userId,
                                                                         Integer offset, Integer limit) {
        requireProject(workspaceId, reqId);
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        List<String> scope = projectIds == null || projectIds.isEmpty()
                ? Collections.singletonList(reqId) : projectIds;
        List<String> visible = new ArrayList<String>();
        for (String projectId : scope) {
            if (projectId != null && !visible.contains(projectId)
                    && projectAccess.canView(workspaceId, userId, projectId)) {
                visible.add(projectId);
            }
        }
        if (visible.isEmpty()) {
            return com.hourglass.dto.PageResult.of(Collections.<Task>emptyList(), 0, safeOffset, safeLimit);
        }
        int total = versionTaskMapper.countOptionsByProjects(workspaceId, visible);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(Collections.<Task>emptyList(), total, safeOffset, safeLimit);
        }
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        List<Task> tasks = versionTaskMapper.selectOptionsByProjectsPage(workspaceId, visible, userId, viewerId,
                seeAllDrafts, safeOffset, safeLimit);
        versionTaskMapper.enrichTasks(workspaceId, tasks);
        publications.enrichTasks(workspaceId, tasks);
        return com.hourglass.dto.PageResult.of(tasks, total, safeOffset, safeLimit);
    }

    /** 版本详情已绑定工作项分页：按覆盖项目逐项目可见性过滤，SQL 侧直接限定可见项目。 */
    public com.hourglass.dto.PageResult<Task> taskOptionsForVersionPage(String workspaceId, String versionId,
                                                                       String userId, Integer offset, Integer limit) {
        ProjectVersion version = versionMapper.selectById(versionId);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + versionId);
        }
        projectAccess.assertView(workspaceId, userId, version.getReqId());
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        List<String> visibleReqIds = new ArrayList<String>();
        if (version.getReqId() != null) {
            visibleReqIds.add(version.getReqId());
        }
        for (String projectId : coverageOf(version)) {
            if (projectId != null && !visibleReqIds.contains(projectId)
                    && projectAccess.canView(workspaceId, userId, projectId)) {
                visibleReqIds.add(projectId);
            }
        }
        if (visibleReqIds.isEmpty()) {
            return com.hourglass.dto.PageResult.of(Collections.<Task>emptyList(), 0, safeOffset, safeLimit);
        }
        int total = versionTaskMapper.countOptionsByVersion(workspaceId, versionId, visibleReqIds);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(Collections.<Task>emptyList(), total, safeOffset, safeLimit);
        }
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        List<Task> tasks = versionTaskMapper.selectOptionsByVersionPage(workspaceId, versionId, userId, viewerId,
                seeAllDrafts, visibleReqIds, safeOffset, safeLimit);
        versionTaskMapper.enrichTasks(workspaceId, tasks);
        publications.enrichTasks(workspaceId, tasks);
        return com.hourglass.dto.PageResult.of(tasks, total, safeOffset, safeLimit);
    }

    /** 版本关联文档分页：先取候选文档归属项目，按查看人可见性筛出后计数/分页。 */
    public com.hourglass.dto.PageResult<com.hourglass.dto.ReqDocView> docsForVersionPage(
            String workspaceId, String versionId, String userId, Integer offset, Integer limit) {
        ProjectVersion version = versionMapper.selectById(versionId);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + versionId);
        }
        assertViewVersion(workspaceId, userId, version);
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        List<String> candidateProjects = docMapper.selectByVersionDocProjectIds(workspaceId, versionId,
                version.getReqId(), viewerId, userId, seeAllDrafts);
        List<String> visibleReqIds = new ArrayList<String>();
        if (version.getReqId() != null) {
            visibleReqIds.add(version.getReqId());
        }
        if (candidateProjects != null) {
            for (String projectId : candidateProjects) {
                if (projectId != null && !visibleReqIds.contains(projectId)
                        && projectAccess.canView(workspaceId, userId, projectId)) {
                    visibleReqIds.add(projectId);
                }
            }
        }
        int total = docMapper.countByVersion(workspaceId, versionId, version.getReqId(), viewerId, userId,
                seeAllDrafts, visibleReqIds);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(Collections.<com.hourglass.dto.ReqDocView>emptyList(),
                    total, safeOffset, safeLimit);
        }
        List<com.hourglass.dto.ReqDocView> docs = docMapper.selectByVersionPage(workspaceId, versionId,
                version.getReqId(), viewerId, userId, seeAllDrafts, visibleReqIds, safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(docs, total, safeOffset, safeLimit);
    }

    /** 集级版本在「覆盖本项目的版本候选」里展示时，计数口径与版本详情一致。 */
    private List<Task> visibleCoverageTasks(String workspaceId, ProjectVersion version, String userId) {
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        List<Task> tasks = new ArrayList<Task>();
        for (Task task : versionTaskMapper.selectOptionsByVersion(workspaceId, version.getId(), userId, viewerId, seeAllDrafts)) {
            String projectId = Texts.trimToNull(task.getReqId());
            if (projectId != null && !projectAccess.canView(workspaceId, userId, projectId)) {
                continue;
            }
            tasks.add(task);
        }
        return tasks;
    }

    /**
     * 版本页签的显式文档挂载：只补派生不出来的交付文档（技术方案、上线清单等）。
     * 文档仍归所属项目，版本只存引用；只能挂版本覆盖项目内、当前查看人可见的文档，
     * 不允许借挂载扩大阅读范围。已发布 / 关闭 / 取消的版本内容冻结，不再改挂载。
     */
    @Transactional
    public boolean linkDoc(String userId, String workspaceId, String versionId, String docId) {
        ProjectVersion version = requireDocsEditable(workspaceId, userId, versionId);
        if (docMapper == null) {
            throw AppException.badRequest("文档关联暂不可用，请稍后再试");
        }
        com.hourglass.entity.RequirementDoc doc = docMapper.selectById(docId);
        if (doc == null || !workspaceId.equals(doc.getWorkspaceId())) {
            throw AppException.notFound("文档不存在：" + docId);
        }
        List<String> coverage = new ArrayList<String>(coverageProjectIds(workspaceId, version));
        if (version.getReqId() != null && !coverage.contains(version.getReqId())) {
            coverage.add(version.getReqId());
        }
        if (Texts.trimToNull(doc.getReqId()) == null || !coverage.contains(doc.getReqId())) {
            throw AppException.badRequest("只能关联版本覆盖项目内的文档");
        }
        Requirement docProject = reqMapper.selectById(doc.getReqId());
        projectAccess.assertViewDocProject(workspaceId, userId, docProject);
        boolean member = "members".equals(doc.getVisibility())
                && docMapper.countVisibilityMember(docId, userId) > 0;
        if (!RequirementDocService.canSeeDoc(doc.getVisibility(), doc.getOwnerUserId(), doc.getPublishedAt(),
                userId, projectAccess.roleOf(workspaceId, userId), member)) {
            throw AppException.notFound("文档不存在：" + docId);
        }
        return docMapper.linkVersion(workspaceId, versionId, docId, userId) > 0;
    }

    @Transactional
    public void unlinkDoc(String userId, String workspaceId, String versionId, String docId) {
        requireDocsEditable(workspaceId, userId, versionId);
        if (docMapper == null) {
            throw AppException.badRequest("文档关联暂不可用，请稍后再试");
        }
        docMapper.unlinkVersion(workspaceId, versionId, docId);
    }

    private ProjectVersion requireDocsEditable(String workspaceId, String userId, String versionId) {
        ProjectVersion version = versionMapper.selectById(versionId);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + versionId);
        }
        projectAccess.assertWrite(workspaceId, userId, version.getReqId());
        if ("released".equals(version.getStatus()) || version.getReleasedAt() != null
                || Boolean.TRUE.equals(version.getContentLocked()) || isEnded(version.getStatus())) {
            throw AppException.badRequest("版本已发布、关闭或取消，不能再调整文档挂载");
        }
        return version;
    }

    @Transactional
    public ProjectVersion create(String userId, String workspaceId, ProjectVersionSaveRequest req) {
        requireProject(workspaceId, req.getReqId());
        projectAccess.assertWrite(workspaceId, userId, req.getReqId());
        List<String> coverage = resolveCoverageProjects(workspaceId, userId, req.getReqId(), req.getProjectIds());
        scopeLock.lockProjects(workspaceId, lockIds(req.getReqId(), coverage));
        projectAccess.assertWriteForUpdate(workspaceId, userId, req.getReqId());
        for (String projectId : coverage) {
            if (!projectId.equals(req.getReqId())) {
                projectAccess.assertWriteForUpdate(workspaceId, userId, projectId);
            }
        }
        validateDates(req);
        requireEditableStatus(req.getStatus());
        String name = normalizeName(req.getName());
        requireUniqueName(workspaceId, req.getReqId(), name, null);
        ProjectVersion version = new ProjectVersion();
        version.setId(Ids.gen("V"));
        version.setWorkspaceId(workspaceId);
        version.setReqId(req.getReqId());
        version.setName(name);
        version.setDescription(Texts.trimToNull(req.getDescription()));
        version.setStatus(normalizeStatus(req.getStatus()));
        version.setStartDate(req.getStartDate());
        version.setTargetDate(req.getTargetDate());
        versionMapper.insert(version);
        if (req.getProjectIds() != null) {
            saveCoverage(userId, workspaceId, version, coverage, req.getTaskChangeReason());
        }
        if (req.getTaskIds() != null) {
            applyTasks(userId, version, req.getTaskIds(), req.getTaskChangeReason(), false);
        }
        if ("active".equals(version.getStatus())) {
            captureCommitment(version);
        }
        /* 版本域唯一缺日志的动作：创建后与 update/start 一样进 version_log */
        releaseService.log(userId, workspaceId, version.getId(), "version_create", null, null, version);
        log.info("创建版本：id={} workspace={} 项目={} 名称={} 覆盖项目数={}（操作人 {}）",
                version.getId(), workspaceId, version.getReqId(), version.getName(), coverage.size(), userId);
        return getForUpdate(workspaceId, version.getId());
    }

    @Transactional
    public ProjectVersion update(String userId, String workspaceId, String id, ProjectVersionSaveRequest req) {
        ProjectVersion old = get(workspaceId, id);
        projectAccess.assertView(workspaceId, userId, old.getReqId());
        List<String> currentCoverage = versionProjectMapper.selectProjectIds(workspaceId, id);
        List<String> nextCoverage = req.getProjectIds() == null ? null
                : resolveCoverageProjects(workspaceId, userId, old.getReqId(), req.getProjectIds());
        List<String> lockIds = new ArrayList<String>();
        lockIds.add(old.getReqId());
        lockIds.addAll(currentCoverage);
        if (nextCoverage != null) {
            lockIds.addAll(nextCoverage);
        }
        scopeLock.lockProjects(workspaceId, lockIds.toArray(new String[0]));
        old = getForUpdate(workspaceId, id);
        if (!java.util.Objects.equals(req.getRevision(), old.getRevision())) {
            throw new AppException(409, "版本已被其他人修改，请刷新后重试");
        }
        validateDates(req);
        if (!old.getReqId().equals(req.getReqId())) {
            throw AppException.badRequest("版本不能移到其他项目");
        }
        projectAccess.assertWriteForUpdate(workspaceId, userId, old.getReqId());
        if (nextCoverage != null) {
            for (String projectId : nextCoverage) {
                if (!projectId.equals(old.getReqId())) {
                    projectAccess.assertWriteForUpdate(workspaceId, userId, projectId);
                }
            }
        }
        String name = normalizeName(req.getName());
        requireUniqueName(workspaceId, old.getReqId(), name, id);
        if ("released".equals(old.getStatus())) {
            throw AppException.badRequest("已发布的版本不能编辑");
        }
        if (isEnded(old.getStatus())) {
            throw AppException.badRequest("已关闭或已取消的版本不能编辑");
        }
        requireEditableStatus(req.getStatus());
        String nextStatus = normalizeStatus(req.getStatus());
        /* 开始开发是单向承诺：进行中不能退回计划中，需要结束请关闭或取消 */
        if ("active".equals(old.getStatus()) && "planned".equals(nextStatus)) {
            throw AppException.badRequest("进行中的版本不能退回计划中；如需结束请关闭或取消");
        }
        old.setName(name);
        old.setDescription(Texts.trimToNull(req.getDescription()));
        old.setStartDate(req.getStartDate());
        old.setTargetDate(req.getTargetDate());
        boolean becameActive = "planned".equals(old.getStatus()) && "active".equals(nextStatus);
        old.setStatus(nextStatus);
        if (versionMapper.update(old) != 1) {
            throw new AppException(409, "版本已被其他人修改，请刷新后重试");
        }
        if (nextCoverage != null) {
            saveCoverage(userId, workspaceId, old, nextCoverage, req.getTaskChangeReason());
        }
        if (req.getTaskIds() != null) {
            applyTasks(userId, old, req.getTaskIds(), req.getTaskChangeReason(), true);
        }
        if (becameActive) {
            captureCommitment(old);
        }
        releaseService.log(userId, workspaceId, id, "version_update", req.getTaskChangeReason(), null, req);
        log.info("编辑版本：id={} workspace={} 项目={} 名称={} 状态={}{}（操作人 {}）",
                id, workspaceId, old.getReqId(), old.getName(), old.getStatus(),
                becameActive ? "（自动转进行中）" : "", userId);
        return getForUpdate(workspaceId, id);
    }

    /** 开始开发：待规划 → 开发中；缺开始日期时补今天，让版本周期窗口完整展示 */
    @Transactional
    public ProjectVersion start(String userId, String workspaceId, String id) {
        ProjectVersion version = get(workspaceId, id);
        projectAccess.assertView(workspaceId, userId, version.getReqId());
        projectAccess.assertWrite(workspaceId, userId, version.getReqId());
        scopeLock.lockProjects(workspaceId, version.getReqId());
        version = getForUpdate(workspaceId, id);
        projectAccess.assertWriteForUpdate(workspaceId, userId, version.getReqId());
        if ("released".equals(version.getStatus())) {
            throw AppException.badRequest("已发布的版本不能重新开始开发");
        }
        if (isEnded(version.getStatus())) {
            throw AppException.badRequest("已关闭或已取消的版本不能重新开始开发");
        }
        if (!"active".equals(version.getStatus())) {
            if (version.getStartDate() == null) {
                version.setStartDate(java.time.LocalDate.now());
            }
            version.setStatus("active");
            if (versionMapper.update(version) != 1) {
                throw new AppException(409, "版本已被其他人修改");
            }
            captureCommitment(version);
            releaseService.log(userId, workspaceId, id, "version_start", null, null, version);
            log.info("开始版本：id={} workspace={} 项目={} 名称={}（操作人 {}）",
                    id, workspaceId, version.getReqId(), version.getName(), userId);
        }
        return getForUpdate(workspaceId, id);
    }

    /**
     * 状态同步：工作项开始处理（离开待处理列）后，若它绑定的版本仍是「计划中」，
     * 自动开始版本。放在提交后执行，自动开始失败不回滚工作项流转；权限仍按版本所属项目校验。
     */
    @org.springframework.transaction.event.TransactionalEventListener(
            phase = org.springframework.transaction.event.TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = org.springframework.transaction.annotation.Propagation.REQUIRES_NEW)
    public void onTaskProgressed(TaskProgressedEvent event) {
        if (event == null || event.getTaskId() == null) {
            return;
        }
        String column = event.getBoardColumn();
        if (column == null || com.hourglass.common.Consts.COL_BACKLOG.equals(column)
                || com.hourglass.common.Consts.COL_DONE.equals(column)
                || com.hourglass.common.Consts.COL_CANCELED.equals(column)) {
            return;
        }
        if (automation != null
                && !automation.enabled(event.getWorkspaceId(), AutomationSettingsService.STATUS_SYNC)) {
            return;
        }
        List<String> versionIds;
        try {
            versionIds = versionTaskMapper.selectVersionIdsByTask(event.getWorkspaceId(), event.getTaskId());
        } catch (Exception e) {
            return;
        }
        for (String versionId : versionIds) {
            ProjectVersion version = versionMapper.selectById(versionId);
            if (version == null || !"planned".equals(version.getStatus())) {
                continue;
            }
            try {
                start(event.getUserId(), event.getWorkspaceId(), versionId);
            } catch (Exception e) {
                org.slf4j.LoggerFactory.getLogger(ProjectVersionService.class)
                        .debug("状态同步：版本 {} 未能自动开始（工作项 {}）：{}",
                                versionId, event.getTaskId(), e.getMessage());
            }
        }
    }

    /**
     * 关闭 / 取消：版本作为交付批次结束，但不等同于发布。
     * 项目可写成员即可操作，不依赖发布计划权限；原因与时间必须留痕。
     */
    @Transactional
    public ProjectVersion end(String userId, String workspaceId, String id, String status, String reasonRaw) {
        if (!"closed".equals(status) && !"canceled".equals(status)) {
            throw AppException.badRequest("版本结束状态只能是关闭或取消");
        }
        ProjectVersion version = get(workspaceId, id);
        projectAccess.assertView(workspaceId, userId, version.getReqId());
        projectAccess.assertWrite(workspaceId, userId, version.getReqId());
        scopeLock.lockProjects(workspaceId, version.getReqId());
        version = getForUpdate(workspaceId, id);
        projectAccess.assertWriteForUpdate(workspaceId, userId, version.getReqId());
        if ("released".equals(version.getStatus())) {
            throw AppException.badRequest("已发布的版本不能关闭或取消");
        }
        if (isEnded(version.getStatus())) {
            throw AppException.badRequest("版本已关闭或已取消，不能重复操作");
        }
        String reason = Texts.trimToNull(reasonRaw);
        if (reason == null) {
            throw AppException.badRequest("请填写关闭或取消原因");
        }
        if (!taskMapper.selectVersionOpenPlanIdsForScope(workspaceId, id).isEmpty()) {
            throw new AppException(422, "版本仍有草稿或就绪的发布计划，请先完成或取消计划");
        }
        if (versionMapper.endVersion(workspaceId, id, status, reason, version.getRevision()) != 1) {
            throw new AppException(409, "版本已被其他人修改，请刷新后重试");
        }
        if (demandMapper != null) {
            demandMapper.clearCandidateVersion(workspaceId, id);
        }
        releaseService.log(userId, workspaceId, id,
                "closed".equals(status) ? "version_close" : "version_cancel", reason, null, status);
        log.info("结束版本：id={} workspace={} 项目={} 名称={} 结果={} 原因={}（操作人 {}）",
                id, workspaceId, version.getReqId(), version.getName(), status,
                Texts.cut(reason, 100), userId);
        return getForUpdate(workspaceId, id);
    }

    @Transactional
    public void delete(String userId, String workspaceId, String id) {
        ProjectVersion version = get(workspaceId, id);
        projectAccess.assertView(workspaceId, userId, version.getReqId());
        projectAccess.assertWrite(workspaceId, userId, version.getReqId());
        scopeLock.lockProjects(workspaceId, version.getReqId());
        version = getForUpdate(workspaceId, id);
        projectAccess.assertWriteForUpdate(workspaceId, userId, version.getReqId());
        if ("released".equals(version.getStatus()) || !releases.selectRecordsForUpdate(workspaceId, id).isEmpty()) {
            throw new AppException(422, "已发布或已有发布尝试记录的版本不能删除");
        }
        if (!taskMapper.selectVersionReferenceTaskIdsForScope(workspaceId, id).isEmpty()
                || !taskMapper.selectVersionDemandIdsForScope(workspaceId, id).isEmpty()) {
            throw new AppException(422, "版本仍有任务、缺陷或需求引用（含回收站及取消需求）");
        }
        List<Task> projectTasks = releases.selectAllTasksByProjectForUpdate(workspaceId, version.getReqId());
        for (Task task : projectTasks) {
            if (id.equals(task.getFoundVersionId())) {
                throw new AppException(422, "版本仍有缺陷发现版本引用（含回收站）");
            }
            if (taskMapper.selectTaskVersionsForScope(workspaceId, task.getId()).contains(id)) {
                throw new AppException(422, "版本仍有关联任务（含回收站），请先填写原因调整任务版本");
            }
        }
        for (Demand demand : releases.selectDemandsByProjectForUpdate(workspaceId, version.getReqId())) {
            if (id.equals(demand.getVersionId())) {
                throw new AppException(422, "版本仍有需求目标引用，请先填写原因取消排期或调整目标版本");
            }
        }
        assertNoPlan(workspaceId, id);
        if (milestoneMapper.countByVersion(workspaceId, id) > 0) {
            throw new AppException(422, "版本仍有关联里程碑（含已取消）：里程碑保留历史，版本只能归档不能删除");
        }
        deletionTrace.recordDelete(workspaceId, userId, "version_delete", "project_version", id,
                version.getName(), "删除版本「" + version.getName() + "」（"
                        + (version.getReqId() == null ? "未归属项目" : "项目 " + version.getReqId())
                        + "；测试计划中的版本引用一并解除）");
        commitmentMapper.deleteByVersion(workspaceId, id);
        /* 风险登记不随版本删除：只解除关联，避免编辑风险时被「版本不属于该项目」拦住 */
        if (projectRiskMapper != null) {
            projectRiskMapper.clearVersionRef(workspaceId, id);
        }
        if (demandMapper != null) {
            demandMapper.clearCandidateVersion(workspaceId, id);
        }
        List<String> commentIds = versionCommentMapper.selectIdsByVersion(workspaceId, id);
        versionCommentMapper.deleteByVersion(workspaceId, id);
        if (attachmentService != null) {
            attachmentService.deleteByVersionComments(workspaceId, commentIds);
        }
        /* 审计时间线随版本一起清理；「谁在什么时候删了什么」已由 deletionTrace 写入活动流与审计日志 */
        releases.deleteLogsByVersion(workspaceId, id);
        if (versionMapper.deleteById(workspaceId, id) != 1) {
            throw new AppException(409, "版本已变化，请刷新后重试");
        }
        /* 测试计划不阻塞版本删除，但不能留悬空 version_id（否则计划再保存会因版本校验失败） */
        versionMapper.clearTestPlanVersion(workspaceId, id);
        log.info("删除版本：id={} workspace={} 项目={} 名称={}（操作人 {}）",
                id, workspaceId, version.getReqId(), version.getName(), userId);
    }

    @Transactional
    public void deleteByReq(String workspaceId, String reqId) {
        assertProjectDeletable(workspaceId, reqId);
        for (ProjectVersion version : versionMapper.selectByReqForUpdate(workspaceId, reqId)) {
            assertNoPlan(workspaceId, version.getId());
        }
        commitmentMapper.deleteByReq(workspaceId, reqId);
        versionTaskMapper.deleteByReq(workspaceId, reqId);
        List<String> commentIds = versionCommentMapper.selectIdsByReq(workspaceId, reqId);
        versionCommentMapper.deleteByReq(workspaceId, reqId);
        if (attachmentService != null) {
            attachmentService.deleteByVersionComments(workspaceId, commentIds);
        }
        releases.deleteLogsByReq(workspaceId, reqId);
        versionMapper.deleteByReq(workspaceId, reqId);
    }

    @Transactional
    public void assertProjectDeletable(String workspaceId, String reqId) {
        scopeLock.lockProjects(workspaceId, reqId);
        if (!releases.selectRecordsByProjectForUpdate(workspaceId, reqId).isEmpty()) {
            throw new AppException(422, "项目已有发布记录，请归档而不是删除");
        }
        for (ProjectVersion version : versionMapper.selectByReqForUpdate(workspaceId, reqId)) {
            assertNoPlan(workspaceId, version.getId());
        }
    }

    /** 发布计划本身是显式业务对象，需先删除；version_log 只是审计时间线，删除时随版本清理，不再阻塞。 */
    private void assertNoPlan(String workspaceId, String versionId) {
        if (!taskMapper.selectVersionPlanIdsForScope(workspaceId, versionId).isEmpty()) {
            throw new AppException(422, "版本仍有关联发布计划（含已取消），请先删除计划再删除版本");
        }
        if (!deliveryNotes.selectSnapshotIdsByVersion(workspaceId, versionId).isEmpty()) {
            throw new AppException(422, "版本已有交付报告快照（可能已对外分享），请归档而不是删除");
        }
    }

    private ProjectVersion get(String workspaceId, String id) {
        ProjectVersion version = versionMapper.selectById(id);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + id);
        }
        return version;
    }

    private ProjectVersion getForUpdate(String workspaceId, String id) {
        ProjectVersion version = versionMapper.selectByIdForUpdate(workspaceId, id);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + id);
        }
        return version;
    }

    private void requireProject(String workspaceId, String reqId) {
        Requirement req = reqMapper.selectById(reqId);
        if (req == null || !workspaceId.equals(req.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + reqId);
        }
    }

    private void requireUniqueName(String workspaceId, String reqId, String name, String excludeId) {
        if (!versionMapper.selectByNameForUpdate(workspaceId, reqId, name, excludeId).isEmpty()) {
            throw AppException.badRequest("版本「" + name + "」已存在");
        }
    }

    private String normalizeName(String raw) {
        String name = Texts.trimToNull(raw);
        if (name == null) {
            throw AppException.badRequest("请填写版本名称");
        }
        return name;
    }

    private static int versionStatusRank(String status) {
        if ("active".equals(status)) {
            return 0;
        }
        if ("planned".equals(status)) {
            return 1;
        }
        return 2;
    }

    private String normalizeStatus(String raw) {
        return "active".equals(raw) ? "active" : "planned";
    }

    /** 编辑入口只接受 planned/active；released/closed/canceled 由只读检查给出明确原因。 */
    private static void requireEditableStatus(String raw) {
        if (raw != null && !"planned".equals(raw) && !"active".equals(raw)) {
            throw AppException.badRequest("版本状态不合法");
        }
    }

    private static boolean isEnded(String status) {
        return "closed".equals(status) || "canceled".equals(status);
    }

    private void applyTasks(String userId, ProjectVersion version, List<String> requestedIds, String reasonRaw,
                            boolean notifyScope) {
        if (isEnded(version.getStatus())) {
            throw AppException.badRequest("已关闭或已取消的版本不能调整工作项");
        }
        Set<String> selected = new LinkedHashSet<String>();
        for (String raw : requestedIds) {
            String id = Texts.trimToNull(raw);
            if (id == null) {
                throw AppException.badRequest("关联任务ID不能为空");
            }
            selected.add(id);
        }
        List<String> coverage = coverageOf(version);
        Map<String, Task> available = new java.util.TreeMap<String, Task>();
        if (coverage.size() == 1 && coverage.get(0).equals(version.getReqId())) {
            for (Task task : releases.selectActiveTasksByProjectForUpdate(version.getWorkspaceId(), version.getReqId())) {
                available.put(task.getId(), task);
            }
        } else {
            for (Task task : releases.selectActiveTasksByProjectsForUpdate(version.getWorkspaceId(), coverage)) {
                available.put(task.getId(), task);
            }
        }
        for (String taskId : selected) {
            if (!available.containsKey(taskId)) {
                throw AppException.badRequest("任务不存在、已删除或不属于该项目：" + taskId);
            }
        }
        List<Task> changed = new ArrayList<Task>();
        Map<String, List<String>> before = new HashMap<String, List<String>>();
        for (Task task : available.values()) {
            List<String> ids = taskMapper.selectTaskVersionsForScope(version.getWorkspaceId(), task.getId());
            before.put(task.getId(), ids);
            if (ids.contains(version.getId()) != selected.contains(task.getId())) changed.add(task);
        }
        if (changed.isEmpty()) return;
        /* 部分发布的版本仍可追加工作项，但已经随本版本正式发布（未回滚）的工作项不能移出 */
        List<String> removedIds = new ArrayList<String>();
        for (Task task : changed) {
            if (!selected.contains(task.getId())) removedIds.add(task.getId());
        }
        if (!removedIds.isEmpty()) {
            List<String> published = releases.selectEffectivePublishedTaskIds(version.getWorkspaceId(), version.getId());
            for (String taskId : removedIds) {
                if (published.contains(taskId)) {
                    throw new AppException(422, "工作项已随本版本正式发布，不能移出；如需纠正请先在发布记录中回滚该工作项");
                }
            }
        }
        String reason = Texts.trimToNull(reasonRaw);
        /* 只增不减属于低风险调整：不拦用户，自动记一条可追溯的原因；
           移出会缩小交付范围、影响被移出方的排期，仍必须由人说明。 */
        if (reason == null) {
            int added = 0, removed = 0;
            for (Task task : changed) {
                if (selected.contains(task.getId())) added++;
                else removed++;
            }
            if (removed > 0) throw AppException.badRequest("请填写任务版本调整原因（移出工作项时必填）");
            reason = "新增 " + added + " 项工作项到版本「" + version.getName() + "」";
        }
        /* 版本内容调整与新建版本同口径：项目写成员即可，锁后复核一次 */
        projectAccess.assertWriteForUpdate(version.getWorkspaceId(), userId, version.getReqId());
        for (Task previous : changed) {
            Task task = scopeLock.lockTask(version.getWorkspaceId(), previous.getId());
            if (task.getDeletedAt() != null || !coverage.contains(task.getReqId())) {
                throw new AppException(409, "任务所属项目或状态已变化，请刷新后重试");
            }
            if (!version.getReqId().equals(task.getReqId())) {
                projectAccess.assertWriteForUpdate(version.getWorkspaceId(), userId, task.getReqId());
            }
            List<String> oldIds = before.get(task.getId());
            List<String> newIds = new ArrayList<String>(oldIds);
            int count;
            if (selected.contains(task.getId())) {
                newIds.add(version.getId());
                count = versionTaskMapper.insertBatch(version.getWorkspaceId(), version.getId(), Collections.singletonList(task.getId()));
            } else {
                newIds.remove(version.getId());
                count = versionTaskMapper.deleteBinding(version.getWorkspaceId(), task.getId(), version.getId());
            }
            Collections.sort(newIds);
            if (count != 1 || taskMapper.touchDeliveryRevision(version.getWorkspaceId(), task.getId()) != 1) {
                throw new AppException(409, "任务版本关系已变化，请刷新后重试");
            }
            taskAudit.logChange(userId, version.getWorkspaceId(), task.getId(), "version_change", "调整规划版本",
                    Collections.singletonMap("versionIds", oldIds), Collections.singletonMap("versionIds", newIds), reason);
        }
        releaseService.log(userId, version.getWorkspaceId(), version.getId(), "version_scope", reason, null, selected);
        if (notifyScope && eventPublisher != null) {
            int added = 0;
            int removed = 0;
            for (Task task : changed) {
                if (selected.contains(task.getId())) added++;
                else removed++;
            }
            eventPublisher.publishEvent(new VersionScopeChangedEvent(version.getWorkspaceId(), version.getId(),
                    userId, added, removed));
        }
    }

    /**
     * 承诺基线：版本进入开发中时冻结当时的工作项与预估。
     * 只写一次（commitment_at 为空时），后续增删工作项只体现为「较基线新增 / 移出」。
     */
    private void captureCommitment(ProjectVersion version) {
        if (version.getCommitmentAt() != null) {
            return;
        }
        if (versionMapper.markCommitment(version.getWorkspaceId(), version.getId()) != 1) {
            return;
        }
        List<Task> tasks = versionTaskMapper.selectCommitmentTasks(version.getWorkspaceId(), version.getId());
        List<VersionCommitmentTask> rows = new ArrayList<VersionCommitmentTask>();
        for (Task task : tasks) {
            VersionCommitmentTask row = new VersionCommitmentTask();
            row.setWorkspaceId(version.getWorkspaceId());
            row.setVersionId(version.getId());
            row.setTaskId(task.getId());
            String title = task.getTitle() == null ? "" : task.getTitle();
            row.setTaskTitle(title.length() > 120 ? title.substring(0, 120) : title);
            row.setEstimateMinutes(task.getEstimateMinutes());
            rows.add(row);
        }
        if (!rows.isEmpty() && commitmentMapper.insertBatch(version.getWorkspaceId(), version.getId(), rows) != rows.size()) {
            throw new AppException(409, "承诺基线写入冲突，请刷新后重试");
        }
        version.setCommitmentAt(java.time.LocalDateTime.now());
    }

    /** 版本覆盖项目；没有显式覆盖行时只含所属项目，供其他域做可见性与通知判定。 */
    public List<String> coverageProjectIds(String workspaceId, ProjectVersion version) {
        return coverageOf(version);
    }

    public boolean canViewVersion(String workspaceId, String userId, ProjectVersion version) {
        return version != null && projectAccess.canViewAny(workspaceId, userId, coverageOf(version));
    }

    public void assertViewVersion(String workspaceId, String userId, ProjectVersion version) {
        if (!canViewVersion(workspaceId, userId, version)) {
            throw AppException.notFound("版本不存在或你没有访问权限");
        }
    }

    /** 显式覆盖项目；空行回落到 req_id，与存量版本口径一致。 */
    private List<String> coverageOf(ProjectVersion version) {
        List<String> ids = versionProjectMapper.selectProjectIds(version.getWorkspaceId(), version.getId());
        if (ids == null || ids.isEmpty()) {
            return Collections.singletonList(version.getReqId());
        }
        return ids;
    }

    private static String[] lockIds(String reqId, List<String> coverage) {
        LinkedHashSet<String> ids = new LinkedHashSet<String>();
        ids.add(reqId);
        ids.addAll(coverage);
        return ids.toArray(new String[0]);
    }

    /**
     * 覆盖项目只能落在同一项目集内；普通项目始终包含自身，拆分容器按选择执行。
     * 写入需要覆盖项目的写权限，避免把不可见项目的工作项并入版本。
     */
    private List<String> resolveCoverageProjects(String workspaceId, String userId, String reqId, List<String> raw) {
        Requirement main = reqMapper.selectById(reqId);
        boolean container = main != null && ProjectAccessService.CONTAINER_SPLIT.equals(main.getContainerKind());
        LinkedHashSet<String> picked = new LinkedHashSet<String>();
        if (raw != null) {
            for (String value : raw) {
                String id = Texts.trimToNull(value);
                if (id != null) {
                    picked.add(id);
                }
            }
        }
        if (!container) {
            picked.add(reqId);
        }
        List<String> out = new ArrayList<String>(picked);
        for (String projectId : out) {
            Requirement project = reqMapper.selectById(projectId);
            if (project == null || !workspaceId.equals(project.getWorkspaceId()) || project.getArchivedAt() != null) {
                throw AppException.badRequest("覆盖项目不存在或已归档：" + projectId);
            }
            if (main != null && !java.util.Objects.equals(main.getSetId(), project.getSetId())) {
                throw AppException.badRequest("覆盖项目必须与版本所属项目在同一项目集");
            }
            projectAccess.assertWrite(workspaceId, userId, projectId);
        }
        return out;
    }

    /**
     * 替换覆盖项目。范围缩小时一并解除不再覆盖的项目的工作项关联，
     * 避免出现「版本里有某项目工作项、覆盖范围却没有该项目」的悬空事实。
     */
    private void saveCoverage(String userId, String workspaceId, ProjectVersion version,
                              List<String> projects, String reason) {
        List<String> current = versionProjectMapper.selectProjectIds(workspaceId, version.getId());
        if (new java.util.HashSet<String>(current).equals(new java.util.HashSet<String>(projects))) {
            return;
        }
        /* 已随本版本正式发布（未回滚）的覆盖项目不能移出，否则会缩小已交付范围且失去补发依据 */
        List<String> removed = new ArrayList<String>(current);
        removed.removeAll(projects);
        if (!removed.isEmpty()) {
            List<String> publishedProjects = releases.selectEffectivePublishedProjectIds(workspaceId, version.getId());
            for (String projectId : removed) {
                if (publishedProjects.contains(projectId)) {
                    throw new AppException(422, "覆盖项目已有正式发布的工作项，不能移出；如需纠正请先在发布记录中回滚对应工作项");
                }
            }
        }
        versionProjectMapper.deleteByVersion(workspaceId, version.getId());
        if (!projects.isEmpty()) {
            versionProjectMapper.insertBatch(workspaceId, version.getId(), projects);
        }
        Set<String> coverage = projects.isEmpty()
                ? Collections.singleton(version.getReqId()) : new java.util.HashSet<String>(projects);
        for (String taskId : versionTaskMapper.selectTaskIdsByVersion(workspaceId, version.getId())) {
            Task task = taskMapper.selectById(taskId);
            if (task == null || !workspaceId.equals(task.getWorkspaceId()) || coverage.contains(task.getReqId())) {
                continue;
            }
            List<String> oldIds = taskMapper.selectTaskVersionsForScope(workspaceId, taskId);
            if (versionTaskMapper.deleteBinding(workspaceId, taskId, version.getId()) != 1) {
                throw new AppException(409, "任务版本关系已变化，请刷新后重试");
            }
            taskMapper.touchDeliveryRevision(workspaceId, taskId);
            List<String> newIds = new ArrayList<String>(oldIds);
            newIds.remove(version.getId());
            Collections.sort(newIds);
            taskAudit.logChange(userId, workspaceId, taskId, "version_change", "调整版本覆盖项目",
                    Collections.singletonMap("versionIds", oldIds),
                    Collections.singletonMap("versionIds", newIds),
                    Texts.trimToNull(reason) == null ? "调整版本覆盖项目" : reason);
        }
        releaseService.log(userId, workspaceId, version.getId(), "version_scope", reason, null, projects);
    }

    private void validateDates(ProjectVersionSaveRequest request) {
        if (request.getStartDate() != null && request.getTargetDate() != null
                && request.getStartDate().isAfter(request.getTargetDate())) {
            throw AppException.badRequest("版本计划开始日期不能晚于目标发布日期");
        }
    }
}

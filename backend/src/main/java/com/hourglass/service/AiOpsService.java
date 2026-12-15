package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.AccessPolicyDto;
import com.hourglass.dto.CategoryRequest;
import com.hourglass.dto.MemberLabelOptions;
import com.hourglass.dto.MilestoneSaveRequest;
import com.hourglass.dto.MilestoneUpdateRequest;
import com.hourglass.dto.MilestoneView;
import com.hourglass.dto.MilestoneActionRequest;
import com.hourglass.dto.BranchSaveRequest;
import com.hourglass.dto.BranchStatusRequest;
import com.hourglass.dto.BranchOutcomeRequest;
import com.hourglass.dto.BranchOutcomeBatchRequest;
import com.hourglass.dto.BranchOutcomeResult;
import com.hourglass.dto.CatchupDecisionRequest;
import com.hourglass.dto.CatchupTimeRequest;
import com.hourglass.dto.CatchupView;
import com.hourglass.dto.GanttResponse;
import com.hourglass.dto.ReleasePrepNotifyRequest;
import com.hourglass.dto.ReleasePrepCheckRequest;
import com.hourglass.dto.ColumnRequest;
import com.hourglass.dto.DemandDeliveryJudgementRequest;
import com.hourglass.dto.InviteCreateRequest;
import com.hourglass.dto.NotificationPreferenceItem;
import com.hourglass.dto.NotificationPreferenceUpdateRequest;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.PriorityRequest;
import com.hourglass.dto.ProfileUpdateRequest;
import com.hourglass.dto.WorkHoursRequest;
import com.hourglass.dto.ReleaseAccessScopeDto;
import com.hourglass.dto.ReleaseConfirmRequest;
import com.hourglass.dto.ReleasePlanRequest;
import com.hourglass.dto.ReleasePreviewRequest;
import com.hourglass.dto.ReleasePreviewResponse;
import com.hourglass.dto.ReqSaveRequest;
import com.hourglass.dto.ProjectSetSaveRequest;
import com.hourglass.dto.RequirementDeleteResult;
import com.hourglass.dto.WorkspaceUpdateRequest;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.BoardColumn;
import com.hourglass.entity.Category;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.GanttShare;
import com.hourglass.entity.Invite;
import com.hourglass.entity.ProjectSet;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.TestCaseRun;
import com.hourglass.entity.VersionRelease;
import com.hourglass.entity.VersionReleasePlan;
import com.hourglass.entity.Workspace;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.entity.WorkspacePriority;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TestCaseRunMapper;
import com.hourglass.mapper.VersionTaskMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * 助手写操作的领域门面：只转发到已有服务，权限、事务与审计口径全部沿用页面入口。
 * 单独成类是为了不让 {@link AiAssistantService} 的构造依赖继续膨胀。
 */
@Service
public class AiOpsService {

    private final VersionReleaseService releaseService;
    private final CaseReviewService caseReviewService;
    private final ProjectMilestoneService milestoneService;
    private final CategoryService categoryService;
    private final BranchService branchService;
    private final GitSyncService gitSyncService;
    private final TestCaseRunMapper runMapper;
    private final VersionTaskMapper versionTaskMapper;
    private final ProjectAccessService projectAccess;
    private final RequirementMapper requirementMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final TaskPublicationJudgementService publicationService;
    private final DemandDeliveryJudgementService deliveryService;
    private final TaskTrashService taskTrashService;
    private final TaskWatchService taskWatchService;
    private final DemandWatchService demandWatchService;
    private final ReleasePrepService releasePrepService;
    private final WorkspaceService workspaceService;
    private final RequirementService requirementService;
    private final ProjectSetService projectSetService;
    private final BoardColumnService boardColumnService;
    private final ColumnTransitionService transitionService;
    private final InviteService inviteService;
    private final ReleaseAccessScopeService releaseAccessScopes;
    private final BugCloseAccessScopeService bugCloseAccessScopes;
    private final AccessPolicyService accessPolicies;
    private final UserService userService;
    private final UserNotificationPreferenceService notificationPreferences;
    private final AutomationSettingsService automationSettings;
    private final ReportService reportService;
    private final ManagerService managerService;
    private final GanttService ganttService;
    private final VersionPhaseService versionPhaseService;
    private final PriorityService priorityService;
    private final CatchupService catchupService;

    public AiOpsService(VersionReleaseService releaseService, CaseReviewService caseReviewService,
                        ProjectMilestoneService milestoneService, CategoryService categoryService,
                        BranchService branchService,
                        GitSyncService gitSyncService,
                        TestCaseRunMapper runMapper, VersionTaskMapper versionTaskMapper,
                        ProjectAccessService projectAccess, RequirementMapper requirementMapper,
                        WorkspaceMemberMapper memberMapper, TaskPublicationJudgementService publicationService,
                        DemandDeliveryJudgementService deliveryService, TaskTrashService taskTrashService,
                        TaskWatchService taskWatchService, DemandWatchService demandWatchService,
                        ReleasePrepService releasePrepService, WorkspaceService workspaceService,
                        RequirementService requirementService, ProjectSetService projectSetService,
                        BoardColumnService boardColumnService, ColumnTransitionService transitionService,
                        InviteService inviteService, ReleaseAccessScopeService releaseAccessScopes,
                        BugCloseAccessScopeService bugCloseAccessScopes, AccessPolicyService accessPolicies,
                        UserService userService, UserNotificationPreferenceService notificationPreferences,
                        AutomationSettingsService automationSettings, ReportService reportService,
                        ManagerService managerService, GanttService ganttService,
                        VersionPhaseService versionPhaseService,
                        PriorityService priorityService, CatchupService catchupService) {
        this.releaseService = releaseService;
        this.caseReviewService = caseReviewService;
        this.milestoneService = milestoneService;
        this.categoryService = categoryService;
        this.branchService = branchService;
        this.gitSyncService = gitSyncService;
        this.runMapper = runMapper;
        this.versionTaskMapper = versionTaskMapper;
        this.projectAccess = projectAccess;
        this.requirementMapper = requirementMapper;
        this.memberMapper = memberMapper;
        this.publicationService = publicationService;
        this.deliveryService = deliveryService;
        this.taskTrashService = taskTrashService;
        this.taskWatchService = taskWatchService;
        this.demandWatchService = demandWatchService;
        this.releasePrepService = releasePrepService;
        this.workspaceService = workspaceService;
        this.requirementService = requirementService;
        this.projectSetService = projectSetService;
        this.boardColumnService = boardColumnService;
        this.transitionService = transitionService;
        this.inviteService = inviteService;
        this.releaseAccessScopes = releaseAccessScopes;
        this.bugCloseAccessScopes = bugCloseAccessScopes;
        this.accessPolicies = accessPolicies;
        this.userService = userService;
        this.notificationPreferences = notificationPreferences;
        this.automationSettings = automationSettings;
        this.reportService = reportService;
        this.managerService = managerService;
        this.ganttService = ganttService;
        this.versionPhaseService = versionPhaseService;
        this.priorityService = priorityService;
        this.catchupService = catchupService;
    }

    /** 版本当前绑定的全部工作项；批量增删时用于保留当前查看人不可见的成员 */
    public List<String> versionTaskIds(String workspaceId, String versionId) {
        return versionTaskMapper.selectTaskIdsByVersion(workspaceId, versionId);
    }

    // ==================== 发布计划 ====================

    public List<VersionReleasePlan> releasePlans(String userId, String workspaceId, String versionId) {
        return releaseService.plans(userId, workspaceId, versionId);
    }

    public VersionReleasePlan saveReleasePlan(String userId, String workspaceId, String versionId,
                                              ReleasePlanRequest request) {
        return releaseService.savePlan(userId, workspaceId, versionId, request);
    }

    /** 发布计划动作：complete=按已成立事实收口，reopen=重开已完成计划，delete=删除计划 */
    public VersionReleasePlan planAction(String userId, String workspaceId, String versionId,
                                         String planId, String action, String note) {
        if ("complete".equals(action)) {
            return releaseService.completeFromFacts(userId, workspaceId, versionId, planId, note);
        }
        if ("reopen".equals(action)) {
            return releaseService.reopenPlan(userId, workspaceId, versionId, planId, note);
        }
        releaseService.deletePlan(userId, workspaceId, versionId, planId, note);
        return null;
    }

    public ReleasePreviewResponse previewRelease(String userId, String workspaceId, String versionId,
                                                 ReleasePreviewRequest request) {
        return releaseService.preview(userId, workspaceId, versionId, request);
    }

    public VersionRelease confirmRelease(String userId, String workspaceId, String versionId,
                                         ReleaseConfirmRequest request) {
        return releaseService.confirm(userId, workspaceId, versionId, request);
    }

    // ==================== 需求人工交付判定 ====================

    public void judgeDemandDelivery(String userId, String workspaceId, String demandId,
                                    DemandDeliveryJudgementRequest request) {
        deliveryService.judge(userId, workspaceId, demandId, request);
    }

    public void revokeDemandDelivery(String userId, String workspaceId, String demandId,
                                     DemandDeliveryJudgementRequest request) {
        deliveryService.revoke(userId, workspaceId, demandId, request);
    }

    // ==================== 用例评审 ====================

    public TestCase reviewCase(String userId, String workspaceId, String caseId, boolean approve, String note) {
        return caseReviewService.decide(userId, workspaceId, caseId, approve ? "approve" : "reject", note);
    }

    /** 最近一次执行流水；失败用例转缺陷时需要回填这一条的 runId */
    public TestCaseRun latestRun(String caseId) {
        return runMapper.selectLatestByCase(caseId);
    }

    // ==================== 里程碑 / 分类 ====================

    public List<MilestoneView> milestones(String userId, String workspaceId, String reqId) {
        return milestoneService.list(workspaceId, reqId, userId);
    }

    public MilestoneView createMilestone(String userId, String workspaceId, MilestoneSaveRequest request) {
        return milestoneService.create(userId, workspaceId, request);
    }

    public MilestoneView updateMilestone(String userId, String workspaceId, String id,
                                         MilestoneUpdateRequest request) {
        return milestoneService.update(userId, workspaceId, id, request);
    }

    /** 里程碑动作：改期 / 取消 / 人工确认达成 / 撤销达成；权限与并发校验沿用页面入口 */
    public MilestoneView milestoneAction(String userId, String workspaceId, String id, String action,
                                         MilestoneActionRequest request) {
        if ("cancel".equals(action)) {
            return milestoneService.cancel(userId, workspaceId, id, request);
        }
        if ("achieve".equals(action)) {
            return milestoneService.achieve(userId, workspaceId, id, request);
        }
        if ("revoke".equals(action)) {
            return milestoneService.revoke(userId, workspaceId, id, request);
        }
        return milestoneService.reschedule(userId, workspaceId, id, request);
    }

    public List<Category> categories(String workspaceId, String projectId) {
        return categoryService.list(workspaceId, projectId);
    }

    public Category createCategory(String workspaceId, String userId, String projectId, CategoryRequest request) {
        return categoryService.create(workspaceId, userId, projectId, request);
    }

    public Category updateCategory(String workspaceId, String userId, String id, CategoryRequest request) {
        return categoryService.update(workspaceId, userId, id, request);
    }

    /** 删除分类：子分类/动态规则引用会被拒绝，内容迁到 targetId 或由服务端选其他分类 */
    public void deleteCategory(String workspaceId, String userId, String id, String targetId) {
        categoryService.delete(workspaceId, userId, id, targetId);
    }

    /** 同级排序：ids 必须恰好是该父级的全部直接子节点（parentId 空串表示顶级） */
    public void orderCategories(String workspaceId, String userId, String projectId, String parentId,
                                List<String> ids) {
        categoryService.order(workspaceId, userId, projectId, parentId, ids);
    }

    /** 分类删除前的预检：沿用页面口径（空间主/管理员或项目负责人且可维护项目资料） */
    public void assertManageCategory(String workspaceId, String userId, String projectId) {
        categoryService.assertManage(workspaceId, userId, projectId);
    }

    // ==================== 分支状态流转 ====================

    /** 可见分支列表；reqId 为空取空间内全部可见分支，否则按项目过滤（含空间级公共分支） */
    public List<DevBranch> branches(String userId, String workspaceId, String reqId) {
        return branchService.list(workspaceId, userId, reqId);
    }

    /** 改分支状态：沿用页面入口，写状态时间点与时间线并按分支权限校验 */
    public DevBranch changeBranchStatus(String userId, String workspaceId, String id, String status, String note) {
        BranchStatusRequest req = new BranchStatusRequest();
        req.setStatus(status);
        req.setNote(note);
        return branchService.changeStatus(userId, workspaceId, id, req);
    }

    /**
     * 分支新建 / 编辑 / 删除：沿用页面入口。deleteRemote 只有用户明确要求时才为 true，
     * 且仍受 GitLab 连接与受保护分支规则约束。
     */
    public DevBranch createBranch(String userId, String workspaceId, BranchSaveRequest request) {
        return branchService.create(userId, workspaceId, request);
    }

    public DevBranch updateBranch(String userId, String workspaceId, String id, BranchSaveRequest request) {
        return branchService.update(userId, workspaceId, id, request);
    }

    public void deleteBranch(String userId, String workspaceId, String id,
                             boolean deleteRemote, boolean platformAdmin) {
        branchService.delete(userId, workspaceId, id, deleteRemote, platformAdmin);
    }

    /** 分支人工判定：沿用分支页口径，空间可写 + 分支所属项目写权限由服务内复核。 */
    public DevBranch decideBranchOutcome(String userId, String workspaceId, String branchId,
                                         BranchOutcomeRequest request) {
        workspaceService.requireWriter(userId, workspaceId);
        return gitSyncService.decide(userId, workspaceId, branchId, request);
    }

    /** 批量人工判定：逐条校验项目写权限，单条失败不中断整批。 */
    public List<BranchOutcomeResult> decideBranchOutcomes(String userId, String workspaceId,
                                                          BranchOutcomeBatchRequest request) {
        workspaceService.requireWriter(userId, workspaceId);
        return gitSyncService.decideBatch(userId, workspaceId, request);
    }

    // ==================== 人工发布标记 ====================

    /**
     * 人工补录/撤销工作项「已发布」标记：沿用页面批量入口，权限、审计与整批事务口径一致。
     *
     * @return marked / revoked 数量
     */
    public java.util.Map<String, Integer> judgePublication(String userId, String workspaceId,
                                                           List<String> taskIds, java.time.LocalDate effectiveOn,
                                                           String note, boolean mark) {
        com.hourglass.dto.TaskPublicationJudgementBatchRequest body =
                new com.hourglass.dto.TaskPublicationJudgementBatchRequest();
        body.setTaskIds(taskIds);
        body.setEffectiveOn(effectiveOn);
        body.setNote(note);
        return mark
                ? publicationService.markBatch(userId, workspaceId, body)
                : publicationService.revokeBatch(userId, workspaceId, body);
    }

    // ==================== 工作项回收站 ====================

    public void deleteTask(String userId, String workspaceId, String taskId, String reason) {
        taskTrashService.delete(userId, workspaceId, taskId, reason);
    }

    public void restoreTask(String userId, String workspaceId, String taskId) {
        taskTrashService.restore(userId, workspaceId, taskId);
    }

    public void purgeTask(String userId, String workspaceId, String taskId) {
        taskTrashService.purge(userId, workspaceId, taskId);
    }

    // ==================== 关注者名单（代他人添加/移除） ====================

    public void addTaskWatcher(String userId, String workspaceId, String taskId, String targetUserId) {
        taskWatchService.addWatcher(userId, workspaceId, taskId, targetUserId);
    }

    public void removeTaskWatcher(String userId, String workspaceId, String taskId, String targetUserId) {
        taskWatchService.removeWatcher(userId, workspaceId, taskId, targetUserId);
    }

    public void addDemandWatcher(String userId, String workspaceId, String demandId, String targetUserId) {
        demandWatchService.addWatcher(userId, workspaceId, demandId, targetUserId);
    }

    public void removeDemandWatcher(String userId, String workspaceId, String demandId, String targetUserId) {
        demandWatchService.removeWatcher(userId, workspaceId, demandId, targetUserId);
    }

    public void inviteReleasePlanWatchers(String userId, String workspaceId, String planId, List<String> userIds) {
        releasePrepService.inviteWatchers(userId, workspaceId, planId, userIds);
    }

    public void removeReleasePlanWatcher(String userId, String workspaceId, String planId, String targetUserId) {
        releasePrepService.removeWatcher(userId, workspaceId, planId, targetUserId);
    }

    // ==================== 项目可见范围 ====================

    /**
     * 调整某成员对某项目的可见范围：先按项目负责人/管理员校验操作权限，再落库。
     * 权限口径与项目授权页一致（{@link ProjectAccessService#assertManageProject}）。
     *
     * @return 实际生效的可见范围 write/read/test/none
     */
    public String grantProjectAccess(String operatorId, String workspaceId, String projectId,
                                     String targetUserId, String access) {
        Requirement project = requirementMapper.selectById(projectId);
        if (project == null || !workspaceId.equals(project.getWorkspaceId())) {
            throw AppException.notFound("项目不存在或不属于当前空间：" + projectId);
        }
        projectAccess.assertManageProject(workspaceId, operatorId, projectId, project.getOwnerUserId());
        WorkspaceMember target = memberMapper.selectMember(workspaceId, targetUserId);
        if (target == null) {
            throw AppException.notFound("成员不存在：" + targetUserId);
        }
        String saved = projectAccess.saveGrant(workspaceId, targetUserId, projectId, access);
        return ProjectAccessService.effectiveOf(saved, target);
    }

    // ==================== 项目 / 项目集 ====================

    public Requirement project(String userId, String workspaceId, String id) {
        Requirement r = requirementMapper.selectById(id);
        if (r == null || !workspaceId.equals(r.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + id);
        }
        projectAccess.assertView(workspaceId, userId, id);
        return r;
    }

    /** 项目排序需要全量清单（含归档）：与页面排序入口一致，仅空间主/管理员可读 */
    public List<Requirement> allProjects(String userId, String workspaceId) {
        if (!projectAccess.canManage(workspaceId, userId)) {
            throw new AppException(403, "仅空间主或管理员可调整项目顺序");
        }
        return requirementMapper.selectAll(workspaceId);
    }

    public Requirement createProject(String userId, String workspaceId, ReqSaveRequest body) {
        return requirementService.create(workspaceId, userId, body);
    }

    public Requirement updateProject(String userId, String workspaceId, String id, ReqSaveRequest body) {
        return requirementService.update(workspaceId, userId, id, body);
    }

    public Requirement archiveProject(String userId, String workspaceId, String id, boolean archived) {
        return requirementService.setArchived(workspaceId, userId, id, archived);
    }

    public void reorderProjects(String userId, String workspaceId, List<String> ids) {
        requirementService.reorder(workspaceId, userId, ids);
    }

    public Requirement moveProjectToSet(String userId, String workspaceId, String id, String setId) {
        return requirementService.moveToSet(workspaceId, userId, id, setId);
    }

    /** 标记首版上线日：与页面入口一致，仅空间主可执行 */
    public Requirement markFirstRelease(String userId, String workspaceId, String id, LocalDate date) {
        workspaceService.requireOwner(userId, workspaceId);
        return requirementService.markFirstRelease(workspaceId, id, date);
    }

    /** 删除项目：与页面入口一致，仅空间主可执行；连带需求/文档/版本/用例 */
    public RequirementDeleteResult deleteProject(String userId, String workspaceId, String id) {
        workspaceService.requireOwner(userId, workspaceId);
        return requirementService.delete(userId, workspaceId, id);
    }

    public List<ProjectSet> projectSets(String userId, String workspaceId) {
        return projectSetService.list(workspaceId, userId);
    }

    public ProjectSet createProjectSet(String userId, String workspaceId, ProjectSetSaveRequest body) {
        return projectSetService.create(workspaceId, userId, body);
    }

    public ProjectSet updateProjectSet(String userId, String workspaceId, String id, ProjectSetSaveRequest body) {
        return projectSetService.update(workspaceId, userId, id, body);
    }

    public void reorderProjectSets(String userId, String workspaceId, List<String> ids) {
        projectSetService.reorder(workspaceId, userId, ids);
    }

    public void deleteProjectSet(String userId, String workspaceId, String id) {
        projectSetService.delete(workspaceId, userId, id);
    }

    // ==================== 看板列 / 流转矩阵 ====================

    public List<BoardColumn> boardColumns(String workspaceId) {
        return boardColumnService.list(workspaceId);
    }

    public BoardColumn createColumn(String userId, String workspaceId, ColumnRequest body) {
        workspaceService.requireWriter(userId, workspaceId);
        return boardColumnService.create(workspaceId, body);
    }

    public BoardColumn updateColumn(String userId, String workspaceId, String id, ColumnRequest body) {
        workspaceService.requireWriter(userId, workspaceId);
        return boardColumnService.update(workspaceId, id, body);
    }

    /** 删除看板列：仅空间主；任务自动移入最靠前的其他列 */
    public void deleteColumn(String userId, String workspaceId, String id) {
        workspaceService.requireOwner(userId, workspaceId);
        boardColumnService.delete(userId, workspaceId, id);
    }

    public void orderColumns(String userId, String workspaceId, List<String> ids) {
        workspaceService.requireWriter(userId, workspaceId);
        boardColumnService.order(workspaceId, ids);
    }

    public void saveTransition(String userId, String workspaceId, String from, String to, String rule) {
        workspaceService.requireManager(userId, workspaceId);
        transitionService.save(workspaceId, from, to, rule);
    }

    public void resetTransitions(String userId, String workspaceId) {
        workspaceService.requireManager(userId, workspaceId);
        transitionService.reset(workspaceId);
    }

    // ==================== 空间成员 ====================

    public Workspace requireMember(String userId, String workspaceId) {
        return workspaceService.requireMember(userId, workspaceId);
    }

    public Workspace requireWriter(String userId, String workspaceId) {
        return workspaceService.requireWriter(userId, workspaceId);
    }

    public Workspace requireManager(String userId, String workspaceId) {
        return workspaceService.requireManager(userId, workspaceId);
    }

    public Workspace requireOwner(String userId, String workspaceId) {
        return workspaceService.requireOwner(userId, workspaceId);
    }

    public List<WorkspaceMember> members(String userId, String workspaceId) {
        return workspaceService.members(userId, workspaceId);
    }

    public void assertMemberLabelEditor(String userId, String workspaceId, String targetUserId) {
        workspaceService.assertMemberLabelEditor(userId, workspaceId, targetUserId);
    }

    public int ownerCount(String workspaceId) {
        return memberMapper.countOwners(workspaceId);
    }

    public void updateMemberRole(String userId, String workspaceId, String targetUserId, String role) {
        workspaceService.updateMemberRole(userId, workspaceId, targetUserId, role);
    }

    public List<String> batchUpdateMemberRole(String userId, String workspaceId, List<String> userIds, String role) {
        return workspaceService.batchUpdateMemberRole(userId, workspaceId, userIds, role);
    }

    public String updateMemberCompany(String userId, String workspaceId, String targetUserId, String company) {
        return workspaceService.updateMemberCompany(userId, workspaceId, targetUserId, company);
    }

    public String updateMemberJobTitle(String userId, String workspaceId, String targetUserId, String jobTitle) {
        return workspaceService.updateMemberJobTitle(userId, workspaceId, targetUserId, jobTitle);
    }

    public String updateMemberDepartment(String userId, String workspaceId, String targetUserId, String department) {
        return workspaceService.updateMemberDepartment(userId, workspaceId, targetUserId, department);
    }

    public List<String> batchUpdateMemberDepartment(String userId, String workspaceId,
                                                    List<String> userIds, String department) {
        return workspaceService.batchUpdateMemberDepartment(userId, workspaceId, userIds, department);
    }

    public void removeMember(String userId, String workspaceId, String targetUserId) {
        workspaceService.removeMember(userId, workspaceId, targetUserId);
    }

    // ==================== 邀请链接 / 共享空间 ====================

    public PageResult<Invite> invites(String userId, String workspaceId) {
        return inviteService.list(userId, workspaceId, 0, 100);
    }

    public void createInvite(String userId, String workspaceId, InviteCreateRequest request) {
        inviteService.create(userId, workspaceId, request);
    }

    public void revokeInvite(String userId, String workspaceId, String inviteId) {
        inviteService.revoke(userId, workspaceId, inviteId);
    }

    public Workspace renameWorkspace(String userId, String workspaceId, String name) {
        WorkspaceUpdateRequest req = new WorkspaceUpdateRequest();
        req.setName(name);
        return workspaceService.update(userId, workspaceId, req);
    }

    public void deleteWorkspace(String userId, String workspaceId) {
        workspaceService.deleteShared(userId, workspaceId);
    }

    // ==================== 空间级权限策略 / 成员标签字典 ====================

    public ReleaseAccessScopeDto releaseAccessView(String workspaceId) {
        return releaseAccessScopes.view(workspaceId);
    }

    public void saveReleaseAccess(String userId, String workspaceId, List<String> selected) {
        workspaceService.requireManager(userId, workspaceId);
        releaseAccessScopes.save(workspaceId, selected, userId);
    }

    public ReleaseAccessScopeDto publicationAccessView(String workspaceId) {
        return releaseAccessScopes.viewPublication(workspaceId);
    }

    public void savePublicationAccess(String userId, String workspaceId, List<String> selected) {
        workspaceService.requireManager(userId, workspaceId);
        releaseAccessScopes.savePublication(workspaceId, selected, userId);
    }

    public ReleaseAccessScopeDto bugCloseAccessView(String workspaceId) {
        return bugCloseAccessScopes.view(workspaceId);
    }

    public void saveBugCloseAccess(String userId, String workspaceId, List<String> selected) {
        workspaceService.requireManager(userId, workspaceId);
        bugCloseAccessScopes.save(workspaceId, selected, userId);
    }

    public AccessPolicyDto accessPolicyView(String workspaceId) {
        return accessPolicies.view(workspaceId);
    }

    public void saveAccessPolicy(String userId, String workspaceId, Map<String, List<String>> tiers) {
        workspaceService.requireManager(userId, workspaceId);
        accessPolicies.save(workspaceId, tiers, userId);
    }

    public MemberLabelOptions memberLabelOptions(String userId, String workspaceId) {
        return workspaceService.memberLabelOptions(userId, workspaceId);
    }

    public List<String> customMemberLabelTitles(String workspaceId, String kind) {
        return workspaceService.customMemberLabelTitles(workspaceId, kind);
    }

    public void saveMemberLabelOptions(String userId, String workspaceId, MemberLabelOptions request) {
        workspaceService.updateMemberLabelOptions(userId, workspaceId, request);
    }

    // ==================== 个人资料 / 通知偏好 / 计时设置 ====================

    public AppUser updateProfile(String userId, ProfileUpdateRequest request) {
        return userService.updateProfile(userId, request);
    }

    public AppUser updateWorkHours(String userId, WorkHoursRequest request) {
        return userService.updateWorkHours(userId, request);
    }

    public List<NotificationPreferenceItem> notificationPreferences(String userId) {
        return notificationPreferences.list(userId);
    }

    public void saveNotificationPreference(String userId, String eventType, boolean inApp, boolean email, Boolean wecom) {
        NotificationPreferenceItem item = new NotificationPreferenceItem(eventType, inApp, email, wecom);
        NotificationPreferenceUpdateRequest request = new NotificationPreferenceUpdateRequest();
        request.setPreferences(java.util.Collections.singletonList(item));
        notificationPreferences.update(userId, request);
    }

    // ==================== 自动化规则 / 报告订阅 ====================

    public Map<String, Object> automationView(String workspaceId) {
        return automationSettings.view(workspaceId);
    }

    public Map<String, Object> updateAutomationRules(String userId, String workspaceId, Map<String, Object> body) {
        workspaceService.requireManager(userId, workspaceId);
        return automationSettings.updateRules(userId, workspaceId, body);
    }

    public Map<String, Object> reportView(String userId, String workspaceId) {
        return reportService.view(userId, workspaceId);
    }

    public Map<String, Object> updateReport(String userId, String workspaceId, String type, Map<String, Object> body) {
        return reportService.update(userId, workspaceId, type, body);
    }

    public Map<String, Object> sendReport(String userId, String workspaceId, String type, String versionId) {
        return reportService.sendNow(userId, workspaceId, type, versionId);
    }

    public List<com.hourglass.dto.CrossProjectVersionRow> crossProjectVersions(String workspaceId, String userId) {
        return versionPhaseService.crossProjectVersions(workspaceId, userId);
    }

    // ==================== 管理催办 ====================

    public Map<String, Object> managerRisks(String workspaceId, String userId) {
        return managerService.risks(workspaceId, userId);
    }

    public Map<String, Object> nudge(String workspaceId, String userId, List<String> taskIds) {
        return managerService.nudges(workspaceId, userId, taskIds);
    }

    // ==================== 空间推送开关（不含 webhook / token） ====================

    public Workspace updateNotifySettings(String userId, String workspaceId, Boolean enabled, Boolean inApp,
                                          String channel) {
        workspaceService.requireOwner(userId, workspaceId);
        WorkspaceUpdateRequest request = new WorkspaceUpdateRequest();
        request.setNotifyEnabled(enabled);
        request.setNotifyInAppEnabled(inApp);
        request.setNotifyChannel(com.hourglass.common.Texts.trimToNull(channel));
        return workspaceService.update(userId, workspaceId, request);
    }

    // ==================== 甘特只读分享 ====================

    public GanttShare ganttShareInfo(String userId, String workspaceId) {
        workspaceService.requireOwner(userId, workspaceId);
        return ganttService.shareInfo(workspaceId);
    }

    public GanttShare createGanttShare(String userId, String workspaceId) {
        workspaceService.requireOwner(userId, workspaceId);
        return ganttService.createShare(workspaceId);
    }

    public void revokeGanttShare(String userId, String workspaceId) {
        workspaceService.requireOwner(userId, workspaceId);
        ganttService.revokeShare(workspaceId);
    }

    // ==================== 甘特基线 ====================

    public GanttResponse.BaselinePointMapHolder ganttBaseline(String userId, String workspaceId) {
        workspaceService.requireMember(userId, workspaceId);
        return ganttService.baselineInfo(workspaceId, userId);
    }

    public GanttResponse.BaselinePointMapHolder captureGanttBaseline(String userId, String workspaceId) {
        workspaceService.requireManager(userId, workspaceId);
        return ganttService.captureBaseline(workspaceId, userId);
    }

    public void clearGanttBaseline(String userId, String workspaceId) {
        workspaceService.requireOwner(userId, workspaceId);
        ganttService.clearBaseline(workspaceId);
    }

    // ==================== 发布准备 ====================

    public Map<String, Object> releasePrepMine(String userId, String workspaceId, String planId) {
        return releasePrepService.myPrep(userId, workspaceId, planId);
    }

    public Map<String, Object> releasePrepRecipients(String userId, String workspaceId, String planId,
                                                     String scope, Boolean onlyUnconfirmed) {
        /* 供 AI 预检统计总数与未确认人数：逐页拉全，避免只算到首页 */
        Map<String, Object> first = null;
        java.util.List<Object> all = new java.util.ArrayList<Object>();
        int offset = 0;
        while (true) {
            Map<String, Object> page = releasePrepService.recipients(userId, workspaceId, planId,
                    scope, null, onlyUnconfirmed, offset, 100);
            if (first == null) {
                first = new java.util.LinkedHashMap<String, Object>(page);
            }
            Object items = page.get("items");
            if (items instanceof java.util.List) {
                all.addAll((java.util.List<?>) items);
            }
            if (!Boolean.TRUE.equals(page.get("hasMore")) || offset > 100000) {
                break;
            }
            offset += 100;
        }
        if (first != null) {
            first.put("items", all);
            first.put("offset", 0);
            first.put("limit", all.size());
            first.put("hasMore", false);
        }
        return first;
    }

    public Map<String, Object> releasePrepNotify(String userId, String workspaceId, String planId,
                                                 ReleasePrepNotifyRequest request) {
        return releasePrepService.notify(userId, workspaceId, planId, request);
    }

    public Map<String, Object> releasePrepCheck(String userId, String workspaceId, String planId,
                                                String taskId, ReleasePrepCheckRequest request) {
        return releasePrepService.check(userId, workspaceId, planId, taskId, request);
    }

    public Map<String, Object> releasePrepUndoCheck(String userId, String workspaceId, String planId,
                                                    String taskId) {
        return releasePrepService.undoCheck(userId, workspaceId, planId, taskId);
    }

    public Map<String, Object> releasePrepReceipt(String userId, String workspaceId, String planId) {
        return releasePrepService.ackReceipt(userId, workspaceId, planId);
    }

    // ==================== 优先级字典 ====================

    public List<WorkspacePriority> priorities(String workspaceId) {
        return priorityService.list(workspaceId);
    }

    /** 档位 code 固定，仅改显示名与颜色；颜色留空时保留当前配置 */
    public WorkspacePriority updatePriority(String userId, String workspaceId, String code, String name,
                                            String color) {
        workspaceService.requireWriter(userId, workspaceId);
        PriorityRequest request = new PriorityRequest();
        request.setName(name);
        request.setColor(color);
        return priorityService.update(workspaceId, code, request);
    }

    public void resetPriorities(String userId, String workspaceId) {
        workspaceService.requireWriter(userId, workspaceId);
        priorityService.reset(workspaceId);
    }

    // ==================== 周五补记（只处理本人） ====================

    public CatchupView catchupView(String userId, String workspaceId, String week) {
        workspaceService.requireMember(userId, workspaceId);
        return catchupService.view(workspaceId, userId, week);
    }

    public CatchupView catchupStart(String userId, String workspaceId, String week) {
        return catchupService.start(workspaceId, userId, week);
    }

    public CatchupView catchupDecide(String userId, String workspaceId, CatchupDecisionRequest request) {
        return catchupService.decide(workspaceId, userId, request);
    }

    public CatchupView catchupTime(String userId, String workspaceId, CatchupTimeRequest request) {
        return catchupService.saveTime(workspaceId, userId, request);
    }

    public CatchupView catchupNoOtherRisk(String userId, String workspaceId, String week, boolean value) {
        return catchupService.setNoOtherRisk(workspaceId, userId, week, value);
    }

    public CatchupView catchupSubmit(String userId, String workspaceId, String week) {
        return catchupService.submit(workspaceId, userId, week);
    }

    public CatchupView catchupUndo(String userId, String workspaceId, String week) {
        return catchupService.undo(workspaceId, userId, week);
    }

    public CatchupView catchupSkip(String userId, String workspaceId, String week) {
        return catchupService.skip(workspaceId, userId, week);
    }
}

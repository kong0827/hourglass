package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.CategoryRequest;
import com.hourglass.dto.MilestoneSaveRequest;
import com.hourglass.dto.MilestoneUpdateRequest;
import com.hourglass.dto.MilestoneView;
import com.hourglass.dto.BranchStatusRequest;
import com.hourglass.dto.ReleasePlanRequest;
import com.hourglass.entity.Category;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.TestCaseRun;
import com.hourglass.entity.VersionReleasePlan;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TestCaseRunMapper;
import com.hourglass.mapper.VersionTaskMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.springframework.stereotype.Service;

import java.util.List;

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
    private final TestCaseRunMapper runMapper;
    private final VersionTaskMapper versionTaskMapper;
    private final ProjectAccessService projectAccess;
    private final RequirementMapper requirementMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final TaskPublicationJudgementService publicationService;

    public AiOpsService(VersionReleaseService releaseService, CaseReviewService caseReviewService,
                        ProjectMilestoneService milestoneService, CategoryService categoryService,
                        BranchService branchService,
                        TestCaseRunMapper runMapper, VersionTaskMapper versionTaskMapper,
                        ProjectAccessService projectAccess, RequirementMapper requirementMapper,
                        WorkspaceMemberMapper memberMapper, TaskPublicationJudgementService publicationService) {
        this.releaseService = releaseService;
        this.caseReviewService = caseReviewService;
        this.milestoneService = milestoneService;
        this.categoryService = categoryService;
        this.branchService = branchService;
        this.runMapper = runMapper;
        this.versionTaskMapper = versionTaskMapper;
        this.projectAccess = projectAccess;
        this.requirementMapper = requirementMapper;
        this.memberMapper = memberMapper;
        this.publicationService = publicationService;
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

    public List<Category> categories(String workspaceId, String projectId) {
        return categoryService.list(workspaceId, projectId);
    }

    public Category createCategory(String workspaceId, String userId, String projectId, CategoryRequest request) {
        return categoryService.create(workspaceId, userId, projectId, request);
    }

    public Category updateCategory(String workspaceId, String userId, String id, CategoryRequest request) {
        return categoryService.update(workspaceId, userId, id, request);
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
}

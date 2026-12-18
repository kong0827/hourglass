package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Consts;
import com.hourglass.entity.ProjectMember;
import com.hourglass.entity.ProjectSetMember;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.ProjectMemberMapper;
import com.hourglass.mapper.ProjectMemberRoleMapper;
import com.hourglass.mapper.ProjectSetMemberMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 项目级可见范围。
 *
 * <p>口径：owner/admin 天然全量；viewer 全局只读；member 按 project_member 配置。
 * <b>没有配置记录 = 默认参与</b>，这样升级前所有成员仍能看到全部项目，收紧范围时才需要显式配置。</p>
 */
@Service
public class ProjectAccessService {

    public static final String ACCESS_NONE = "none";
    public static final String ACCESS_READ = "read";
    public static final String ACCESS_WRITE = "write";
    /** 项目级测试能力：可建/执行测试计划、认领测试、执行用例与转缺陷；能否编辑工作项、维护项目资料由档位能力配置决定 */
    public static final String ACCESS_TEST = "test";
    public static final String ACCESS_PM = "pm";
    public static final String ACCESS_DEV = "dev";
    public static final String ACCESS_QA = "qa";

    /** all=默认参与（没有记录即可见，存量口径）；assigned=按项目分配（未显式授权即不可见） */
    public static final String MODE_ALL = "all";
    public static final String MODE_ASSIGNED = "assigned";

    /** project_member.origin：项目级覆盖优先于项目集继承，种子只是 assigned 成员的不可见行。 */
    public static final String ORIGIN_PROJECT = "project";
    public static final String ORIGIN_SET = "set";
    public static final String ORIGIN_SEED = "seed";

    public static final String ROLE_OWNER = "owner";
    public static final String ROLE_ADMIN = "admin";
    public static final String ROLE_MEMBER = "member";
    public static final String ROLE_VIEWER = "viewer";

    /** 容器项目标记：拆分后的公共容器，其文档对同集项目的可见成员开放阅读。 */
    public static final String CONTAINER_SPLIT = "split_container";

    /** 当前可持久化的取值；pm/dev/qa 只作为历史数据兼容读取，不再写入 */
    private static final Set<String> ACCESS_VALUES = new HashSet<String>();

    static {
        ACCESS_VALUES.add(ACCESS_NONE);
        ACCESS_VALUES.add(ACCESS_READ);
        ACCESS_VALUES.add(ACCESS_WRITE);
        ACCESS_VALUES.add(ACCESS_TEST);
    }

    private final ProjectMemberMapper projectMemberMapper;
    private final WorkspaceMemberMapper memberMapper;

    /** 展示标签清理用；单测里不注入时为 null，避免把新表耦合进权限测试。 */
    @Autowired(required = false)
    private ProjectMemberRoleMapper projectMemberRoleMapper;

    /** 缺陷关闭权限读取；单测里不注入时为 null，退回旧口径（可写），避免把工作区表耦合进权限测试。 */
    @Autowired(required = false)
    private WorkspaceMapper workspaceMapper;

    /** 档位能力配置；单测里不注入时为 null，按内置默认口径判定，等价于改造前行为。 */
    @Autowired(required = false)
    private AccessPolicyService accessPolicyService;

    /** 公共区文档可见性需要同集项目清单；单测不注入时退回容器项目自身可见范围。 */
    @Autowired(required = false)
    private RequirementMapper requirementMapper;

    /** 项目集级授权；单测不注入时按「未设置项目集默认」处理。 */
    @Autowired(required = false)
    private ProjectSetMemberMapper projectSetMemberMapper;

    public ProjectAccessService(ProjectMemberMapper projectMemberMapper,
                                WorkspaceMemberMapper memberMapper) {
        this.projectMemberMapper = projectMemberMapper;
        this.memberMapper = memberMapper;
    }

    public static boolean isValidRole(String role) {
        return ROLE_ADMIN.equals(role) || ROLE_MEMBER.equals(role) || ROLE_VIEWER.equals(role);
    }

    public static boolean isPrivileged(String role) {
        return ROLE_OWNER.equals(role) || ROLE_ADMIN.equals(role);
    }

    public static boolean isViewer(String role) {
        return ROLE_VIEWER.equals(role);
    }

    /** 空间角色：owner/admin 才可管理成员可见范围 */
    public String roleOf(String workspaceId, String userId) {
        WorkspaceMember m = memberMapper.selectMember(workspaceId, userId);
        return m == null ? null : m.getRole();
    }

    public boolean canManage(String workspaceId, String userId) {
        return isPrivileged(roleOf(workspaceId, userId));
    }

    public void requireManage(String workspaceId, String userId) {
        if (!canManage(workspaceId, userId)) {
            throw new AppException(403, "仅空间主或管理员可配置项目可见范围");
        }
    }

    /** 显式配置；null 表示没有配置（默认参与） */
    public String configuredAccess(String workspaceId, String projectId, String userId) {
        if (projectId == null) {
            return null;
        }
        ProjectMember pm = projectMemberMapper.selectOne(workspaceId, projectId, userId);
        return pm == null ? null : pm.getAccess();
    }

    public static boolean isAssigned(WorkspaceMember member) {
        return member != null && MODE_ASSIGNED.equals(member.getProjectAccessMode());
    }

    /**
     * 成员对某项目的有效权限：
     * 显式 write/read/none 优先；没有记录时，assigned 成员默认 none，其余（存量 all）默认 write。
     */
    public String effectiveAccess(String workspaceId, String projectId, WorkspaceMember member) {
        if (member == null || projectId == null) {
            return ACCESS_WRITE;
        }
        return effectiveOfConfigured(member, configuredAccess(workspaceId, projectId, member.getUserId()));
    }

    /** 已取到显式配置时的有效权限计算，供批量场景复用，避免逐人回查。 */
    public static String effectiveOfConfigured(WorkspaceMember member, String configured) {
        String access = normalizeAccess(configured);
        if (!access.isEmpty()) {
            return access;
        }
        return isAssigned(member) ? ACCESS_NONE : ACCESS_WRITE;
    }

    public boolean canView(String workspaceId, String userId, String projectId) {
        if (userId == null) {
            return true;
        }
        WorkspaceMember member = memberMapper.selectMember(workspaceId, userId);
        if (member == null) {
            /* 非空间成员一律不可见，避免调用方漏掉成员校验时默认放行 */
            return false;
        }
        if (projectId == null) {
            return true;
        }
        String role = member.getRole();
        if (isPrivileged(role) || isViewer(role)) {
            return true;
        }
        return !ACCESS_NONE.equals(effectiveAccess(workspaceId, projectId, member));
    }

    /**
     * 集级版本等跨项目对象：任一覆盖项目可见即可读，避免只有版本所属项目的成员能打开。
     * 列表为空时沿用单项目口径（projectId 为 null 表示不限项目）。
     */
    public boolean canViewAny(String workspaceId, String userId, List<String> projectIds) {
        if (projectIds == null || projectIds.isEmpty()) {
            return canView(workspaceId, userId, (String) null);
        }
        if (userId == null) {
            return true;
        }
        for (String projectId : projectIds) {
            if (canView(workspaceId, userId, projectId)) {
                return true;
            }
        }
        return false;
    }

    public void assertViewAny(String workspaceId, String userId, List<String> projectIds, String message) {
        if (!canViewAny(workspaceId, userId, projectIds)) {
            throw AppException.notFound(message);
        }
    }

    /**
     * 文档所属项目对查看者是否可见。
     * 普通项目沿用项目可见范围；公共区容器允许「同集任一项目可见」的成员阅读，
     * 这样不需要把每个人都加进容器项目，也不会把公共文档变成全空间公开。
     */
    public boolean canViewDocProject(String workspaceId, String userId, Requirement project) {
        if (project == null) {
            return canView(workspaceId, userId, null);
        }
        if (canView(workspaceId, userId, project.getId())) {
            return true;
        }
        if (!CONTAINER_SPLIT.equals(project.getContainerKind())
                || project.getSetId() == null || requirementMapper == null) {
            return false;
        }
        List<Requirement> peers = requirementMapper.selectBySet(workspaceId, project.getSetId());
        if (peers == null || peers.isEmpty()) {
            return false;
        }
        for (Requirement peer : peers) {
            if (peer == null || project.getId().equals(peer.getId())) {
                continue;
            }
            if (canView(workspaceId, userId, peer.getId())) {
                return true;
            }
        }
        return false;
    }

    /** 文档读取门控：不可见按不存在处理，口径与 assertView 一致，额外放开公共区同集可见 */
    public void assertViewDocProject(String workspaceId, String userId, Requirement project) {
        if (!canViewDocProject(workspaceId, userId, project)) {
            throw AppException.notFound("文档不存在或你没有访问权限");
        }
    }

    /**
     * 工作项能否引用某文档：文档必须可读，且工作项项目与文档项目相同或同属一个项目集；
     * 空间级文档（docProject 为空）不属于任何项目集，同空间即可引用。
     * 引用只写 task.req_doc_id，不改变工作项归属。
     */
    public boolean canReferenceDoc(String workspaceId, String userId,
                                   Requirement taskProject, Requirement docProject) {
        if (taskProject == null) {
            return false;
        }
        /* 空间级文档没有所属项目，不属于任何项目集：同空间校验已由调用方完成，任意项目的任务都可引用 */
        if (docProject == null) {
            return true;
        }
        boolean sameProject = taskProject.getId().equals(docProject.getId());
        String taskSetId = taskProject.getSetId();
        boolean sameSet = taskSetId != null && taskSetId.equals(docProject.getSetId());
        return (sameProject || sameSet) && canViewDocProject(workspaceId, userId, docProject);
    }

    public boolean canWrite(String workspaceId, String userId, String projectId) {
        if (userId == null) {
            return true;
        }
        return canWrite(memberMapper.selectMember(workspaceId, userId), workspaceId, projectId);
    }

    /** 已取到成员行时复用，避免同一判定重复回查；member 为 null 一律按无权限。 */
    public boolean canWrite(WorkspaceMember member, String workspaceId, String projectId) {
        return can(member, workspaceId, projectId, AccessPolicyService.CAP_EDIT_WORKITEM);
    }

    /** 档位是否具备「编辑工作项」：列表写标记统一走能力配置，不再按档位名硬编码。 */
    public boolean writableTier(String workspaceId, String access) {
        String tier = normalizeAccess(access);
        if (tier.isEmpty()) {
            /* pm/dev/qa 与空值都是历史「默认参与」，等价于可写 */
            return true;
        }
        return policyAllows(workspaceId, tier, AccessPolicyService.CAP_EDIT_WORKITEM);
    }

    /**
     * 档位能力判定：owner/admin 全量；viewer 全局只读；member 按项目有效档位 + 空间能力配置。
     * 未归类到项目（projectId 为空）的工作项不受项目级范围限制，与改造前一致。
     */
    public boolean can(String workspaceId, String userId, String projectId, String capability) {
        if (userId == null) {
            return true;
        }
        return can(memberMapper.selectMember(workspaceId, userId), workspaceId, projectId, capability);
    }

    public boolean can(WorkspaceMember member, String workspaceId, String projectId, String capability) {
        if (member == null) {
            return false;
        }
        String role = member.getRole();
        if (projectId == null) {
            // 未归类到项目的任务不受项目级范围限制；viewer 仍全局只读
            return !isViewer(role);
        }
        if (isViewer(role)) {
            return false;
        }
        if (isPrivileged(role)) {
            return true;
        }
        String access = effectiveAccess(workspaceId, projectId, member);
        if (ACCESS_NONE.equals(access) || ACCESS_READ.equals(access)) {
            return false;
        }
        return policyAllows(workspaceId, access, capability);
    }

    public boolean canAny(String workspaceId, String userId, String projectId, String... capabilities) {
        if (userId == null) {
            return true;
        }
        WorkspaceMember member = memberMapper.selectMember(workspaceId, userId);
        if (member == null) {
            return false;
        }
        for (String capability : capabilities) {
            if (can(member, workspaceId, projectId, capability)) {
                return true;
            }
        }
        return false;
    }

    /** 档位能力是否放开；单测未注入策略服务时按内置默认，与改造前一致。 */
    private boolean policyAllows(String workspaceId, String access, String capability) {
        return accessPolicyService != null
                ? accessPolicyService.allows(workspaceId, access, capability)
                : AccessPolicyService.defaultsAllow(access, capability);
    }

    /** 读校验：不可见按"不存在"处理，避免泄露项目是否存在 */
    public void assertView(String workspaceId, String userId, String projectId) {
        if (!canView(workspaceId, userId, projectId)) {
            throw AppException.notFound("项目不存在或你没有访问权限：" + projectId);
        }
    }

    public void assertWrite(String workspaceId, String userId, String projectId) {
        if (projectId == null) {
            if (isViewer(roleOf(workspaceId, userId))) {
                throw new AppException(403, "你在此空间是查看者，只能查看不能修改");
            }
            return;
        }
        /* 与读校验同口径：完全不可见的项目按"不存在"处理，不能用 403 反推项目存在 */
        if (!canView(workspaceId, userId, projectId)) {
            throw AppException.notFound("项目不存在或你没有访问权限：" + projectId);
        }
        if (!canWrite(workspaceId, userId, projectId)) {
            throw new AppException(403, "你对该项目只有查看权限");
        }
    }

    /**
     * 测试能力：owner/admin 全量；viewer 全局只读；
     * member 按项目档位配置判定，任一测试链能力或编辑工作项放开即视为可测。
     */
    public boolean canTest(String workspaceId, String userId, String projectId) {
        return canAny(workspaceId, userId, projectId,
                AccessPolicyService.CAP_EXECUTE_CASE, AccessPolicyService.CAP_MANAGE_TEST_PLAN,
                AccessPolicyService.CAP_FILE_DEFECT, AccessPolicyService.CAP_CLAIM_TEST,
                AccessPolicyService.CAP_EDIT_WORKITEM);
    }

    /**
     * 项目互动：发表评论、上传附件。可测试及以上档位可用；只读与不可见除外。
     * 与 canTest 同口径，同样受空间档位能力配置约束。
     */
    public boolean canInteract(String workspaceId, String userId, String projectId) {
        return canTest(workspaceId, userId, projectId);
    }

    public void assertInteract(String workspaceId, String userId, String projectId) {
        if (projectId == null) {
            if (isViewer(roleOf(workspaceId, userId))) {
                throw new AppException(403, "你在此空间是查看者，只能查看不能修改");
            }
            return;
        }
        if (!canView(workspaceId, userId, projectId)) {
            throw AppException.notFound("项目不存在或你没有访问权限：" + projectId);
        }
        if (!canInteract(workspaceId, userId, projectId)) {
            throw new AppException(403, "你对该项目只有查看权限，不能评论或上传附件");
        }
    }

    /**
     * 项目负责人（项目级管理）：改项目资料、归档、调整项目成员授权、维护项目分类。
     * owner/admin 天然是管理者；普通成员需要「是本项目负责人」且具备「维护项目资料」能力。
     */
    public boolean canManageProject(String workspaceId, String userId, String projectId, String ownerUserId) {
        if (userId == null || projectId == null) {
            return false;
        }
        return canManageProject(memberMapper.selectMember(workspaceId, userId), workspaceId, projectId, ownerUserId);
    }

    /** 已取到成员行时复用，避免同一判定重复回查成员表。 */
    public boolean canManageProject(WorkspaceMember member, String workspaceId, String projectId, String ownerUserId) {
        if (member == null || projectId == null) {
            return false;
        }
        String role = member.getRole();
        if (isViewer(role)) {
            return false;
        }
        if (isPrivileged(role)) {
            return true;
        }
        return member.getUserId().equals(ownerUserId)
                && can(member, workspaceId, projectId, AccessPolicyService.CAP_MANAGE_PROJECT);
    }

    /**
     * 锁后快照的能力判定：角色、档位与显式授权都取自已锁定的成员/项目行，不再回查。
     * 供发布侧等项目级写操作在加锁后复核「维护项目资料」能力。
     */
    public boolean canWithSnapshot(String workspaceId, Map<String, Object> snapshot, String capability) {
        if (snapshot == null || snapshot.get("role") == null) {
            return false;
        }
        String role = (String) snapshot.get("role");
        if (isViewer(role)) {
            return false;
        }
        if (isPrivileged(role)) {
            return true;
        }
        Object raw = snapshot.get("access");
        String tier = raw == null && MODE_ASSIGNED.equals(snapshot.get("project_access_mode"))
                ? ACCESS_NONE
                : effectiveAccessOfSnapshot(snapshot);
        return policyAllows(workspaceId, tier, capability);
    }

    public void assertManageProject(String workspaceId, String userId, String projectId, String ownerUserId) {
        if (!canView(workspaceId, userId, projectId)) {
            throw AppException.notFound("项目不存在或你没有访问权限：" + projectId);
        }
        if (!canManageProject(workspaceId, userId, projectId, ownerUserId)) {
            throw new AppException(403, "只有项目负责人或空间管理员（且具备「维护项目资料」能力）可以修改项目");
        }
    }

    /** 非锁场景的能力校验：不可见按「不存在」处理，可见但缺能力回 403。 */
    public void assertCapability(String workspaceId, String userId, String projectId, String capability) {
        if (projectId == null) {
            if (isViewer(roleOf(workspaceId, userId))) {
                throw new AppException(403, "你在此空间是查看者，只能查看不能修改");
            }
            return;
        }
        if (!canView(workspaceId, userId, projectId)) {
            throw AppException.notFound("项目不存在或你没有访问权限：" + projectId);
        }
        if (!can(workspaceId, userId, projectId, capability)) {
            throw new AppException(403, "你对该项目没有该操作权限：" + AccessPolicyService.label(capability));
        }
    }

    /** 任一能力满足即可：用于尚未细分到单一能力的链路。 */
    public void assertAnyCapability(String workspaceId, String userId, String projectId, String... capabilities) {
        if (projectId == null) {
            if (isViewer(roleOf(workspaceId, userId))) {
                throw new AppException(403, "你在此空间是查看者，只能查看不能修改");
            }
            return;
        }
        if (!canView(workspaceId, userId, projectId)) {
            throw AppException.notFound("项目不存在或你没有访问权限：" + projectId);
        }
        if (!canAny(workspaceId, userId, projectId, capabilities)) {
            throw new AppException(403, "你对该项目没有该操作权限");
        }
    }

    /** Delivery writes only: caller must hold project/task scope locks before this current read. */
    private Map<String, Object> writableSnapshotForUpdate(String workspaceId, String userId, String projectId) {
        return writableSnapshotForUpdate(workspaceId, userId, projectId, AccessPolicyService.CAP_EDIT_WORKITEM);
    }

    /** 锁后复核：指定能力是否放开。 */
    public void assertCapabilityForUpdate(String workspaceId, String userId, String projectId, String capability) {
        writableSnapshotForUpdate(workspaceId, userId, projectId, capability);
    }

    /** 锁后复核：任一能力满足即可。 */
    public void assertAnyCapabilityForUpdate(String workspaceId, String userId, String projectId,
                                             String... capabilities) {
        writableSnapshotForUpdate(workspaceId, userId, projectId, capabilities);
    }

    /** Delivery writes: caller must hold project/task scope locks before this read; 任一能力满足即可。 */
    private Map<String, Object> writableSnapshotForUpdate(String workspaceId, String userId, String projectId,
                                                          String... capabilities) {
        Map<String, Object> snapshot = memberMapper.selectDeliveryAccessForUpdate(workspaceId, userId, projectId);
        if (snapshot == null || snapshot.get("role") == null) {
            throw AppException.notFound("项目不存在或你没有访问权限：" + projectId);
        }
        String role = (String) snapshot.get("role");
        if (isPrivileged(role)) {
            return snapshot;
        }
        if (isViewer(role)) {
            throw new AppException(403, "你在此空间是查看者，只能查看不能修改");
        }
        if (projectId != null) {
            Object access = snapshot.get("access");
            if (ACCESS_NONE.equals(access)) {
                throw AppException.notFound("项目不存在或你没有访问权限：" + projectId);
            }
            /* assigned 成员没有显式授权时同样按不可见处理，不能靠「没记录」默认放行 */
            if (MODE_ASSIGNED.equals(snapshot.get("project_access_mode")) && access == null) {
                throw AppException.notFound("项目不存在或你没有访问权限：" + projectId);
            }
            if (ACCESS_READ.equals(access)) {
                throw new AppException(403, "你对该项目只有查看权限");
            }
            String tier = effectiveAccessOfSnapshot(snapshot);
            for (String capability : capabilities) {
                if (policyAllows(workspaceId, tier, capability)) {
                    return snapshot;
                }
            }
            if (capabilities.length == 1) {
                throw new AppException(403,
                        "你对该项目没有该操作权限：" + AccessPolicyService.label(capabilities[0]));
            }
            StringBuilder labels = new StringBuilder();
            for (String capability : capabilities) {
                if (labels.length() > 0) {
                    labels.append(" / ");
                }
                labels.append(AccessPolicyService.label(capability));
            }
            throw new AppException(403, "你对该项目没有所需操作权限：" + labels);
        }
        return snapshot;
    }

    /** 锁内快照的有效档位：显式取值直接用，空或历史 pm/dev/qa 视为默认参与。 */
    private static String effectiveAccessOfSnapshot(Map<String, Object> snapshot) {
        Object raw = snapshot.get("access");
        String value = raw == null ? "" : String.valueOf(raw).trim().toLowerCase();
        if (ACCESS_VALUES.contains(value)) {
            return value;
        }
        return ACCESS_WRITE;
    }

    public void assertWriteForUpdate(String workspaceId, String userId, String projectId) {
        writableSnapshotForUpdate(workspaceId, userId, projectId);
    }

    /**
     * 工作项写权限；缺陷进入「已完成」时改按空间「缺陷关闭权限」判定，项目测试人员也可关闭；
     * 缺陷回归动作（开始测试 / 退回返工）对「可测试」档位凭「认领测试」放行，不放开全量编辑权；
     * 其余流转仍按项目写权限，与调整前一致。
     */
    public void assertTaskWriteForUpdate(String workspaceId, String userId, String projectId,
                                         String itemType, String fromColumn, String toColumn) {
        if (isDefectClose(itemType, fromColumn, toColumn) && workspaceMapper != null) {
            assertDefectCloseScopeForUpdate(workspaceId, userId, projectId);
            return;
        }
        if (isDefectRetest(itemType, fromColumn, toColumn)) {
            assertAnyCapabilityForUpdate(workspaceId, userId, projectId,
                    AccessPolicyService.CAP_EDIT_WORKITEM, AccessPolicyService.CAP_CLAIM_TEST);
            return;
        }
        assertWriteForUpdate(workspaceId, userId, projectId);
    }

    /** 新建工作项已校验创建权限，这里只补「缺陷直接建到已完成」的关闭限制。 */
    public void assertDefectCloseOnCreateForUpdate(String workspaceId, String userId, String projectId,
                                                   String itemType, String toColumn) {
        if (isDefectClose(itemType, null, toColumn) && workspaceMapper != null) {
            assertDefectCloseScopeForUpdate(workspaceId, userId, projectId);
        }
    }

    private static boolean isDefectClose(String itemType, String fromColumn, String toColumn) {
        return "bug".equals(itemType) && Consts.COL_DONE.equals(toColumn)
                && (fromColumn == null || !Consts.COL_DONE.equals(fromColumn));
    }

    /** 缺陷回归动作：开始测试（待测试→测试中）或退回返工（测试中→待处理/进行中）。 */
    private static boolean isDefectRetest(String itemType, String fromColumn, String toColumn) {
        if (!"bug".equals(itemType) || fromColumn == null || toColumn == null) {
            return false;
        }
        if (Consts.COL_TEST.equals(fromColumn) && Consts.COL_TESTING.equals(toColumn)) {
            return true;
        }
        return Consts.COL_TESTING.equals(fromColumn)
                && (Consts.COL_BACKLOG.equals(toColumn) || Consts.COL_DOING.equals(toColumn));
    }

    /** 缺陷关闭的锁后复核：写权限、可见性与空间勾选的身份一起判定。 */
    private void assertDefectCloseScopeForUpdate(String workspaceId, String userId, String projectId) {
        Map<String, Object> snapshot = memberMapper.selectDeliveryAccessForUpdate(workspaceId, userId, projectId);
        if (snapshot == null || snapshot.get("role") == null) {
            throw AppException.notFound("项目不存在或你没有访问权限：" + projectId);
        }
        String role = (String) snapshot.get("role");
        if (isViewer(role)) {
            throw new AppException(403, "你在此空间是查看者，只能查看不能修改");
        }
        Object access = snapshot.get("access");
        if (projectId != null) {
            if (ACCESS_NONE.equals(access)) {
                throw AppException.notFound("项目不存在或你没有访问权限：" + projectId);
            }
            if (MODE_ASSIGNED.equals(snapshot.get("project_access_mode")) && access == null) {
                throw AppException.notFound("项目不存在或你没有访问权限：" + projectId);
            }
            if (ACCESS_READ.equals(access)) {
                throw new AppException(403, "你对该项目只有查看权限");
            }
        }
        List<String> scope = BugCloseAccessScopeService.parse(workspaceMapper.selectBugCloseAccessScope(workspaceId));
        if (allowsDefectClose(scope, role, access, snapshot.get("project_access_mode"), projectId)) {
            return;
        }
        throw new AppException(403, "空间把「关闭缺陷」限定为「"
                + BugCloseAccessScopeService.text(scope)
                + "」；缺陷只能由测试人员或管理员关闭，如需放开请在「设置 → 工作流 → 缺陷关闭」中勾选你的身份");
    }

    private static boolean allowsDefectClose(List<String> scope, String role, Object access,
                                             Object accessMode, String projectId) {
        if (scope.contains(BugCloseAccessScopeService.SCOPE_OWNER) && ROLE_OWNER.equals(role)) {
            return true;
        }
        if (scope.contains(BugCloseAccessScopeService.SCOPE_ADMIN) && ROLE_ADMIN.equals(role)) {
            return true;
        }
        if (!scope.contains(BugCloseAccessScopeService.SCOPE_PROJECT_TEST)) {
            return false;
        }
        /* 项目测试人员口径与 canTest 一致：空间主 / 管理员天然可测；成员需项目写或测试权限 */
        if (isPrivileged(role)) {
            return true;
        }
        if (projectId == null) {
            return true;
        }
        if (ACCESS_WRITE.equals(access) || ACCESS_TEST.equals(access)) {
            return true;
        }
        /* 默认参与（all 模式且无显式记录）等价于项目写权限，与写接口放行口径一致 */
        return access == null && !MODE_ASSIGNED.equals(accessMode);
    }

    /** Delivery force privilege only, after scope locks; never trust an ordinary role read or member cache. */
    public boolean canManageForUpdate(String workspaceId, String userId) {
        Map<String, Object> snapshot = memberMapper.selectDeliveryAccessForUpdate(workspaceId, userId, null);
        return snapshot != null && isPrivileged((String) snapshot.get("role"));
    }

    /**
     * 需要按项目可见范围过滤时的 viewerId：owner/admin/viewer 返回 null（全量可见）。
     * viewer 是全局只读角色，不做项目级隐藏。
     */
    public String viewerScope(String workspaceId, String userId) {
        if (userId == null) {
            return null;
        }
        String role = roleOf(workspaceId, userId);
        return isPrivileged(role) || isViewer(role) ? null : userId;
    }

    /** 任务所在项目是否对该成员可见（无项目归属的任务不受项目级限制） */
    public boolean canViewTask(String workspaceId, String userId, com.hourglass.entity.Task task) {
        return task != null && canView(workspaceId, userId, task.getReqId());
    }

    public void assertViewTask(String workspaceId, String userId, com.hourglass.entity.Task task) {
        if (task != null) {
            assertView(workspaceId, userId, task.getReqId());
        }
    }

    /**
     * 当前用户在该空间的显式项目范围（projectId → read/none）。
     * owner/admin/viewer 与非成员返回空表：前者全量可写、后者全局只读，
     * 都不靠项目级配置解释权限，前端据此只对 member 叠加只读态。
     */
    public Map<String, String> userGrants(String workspaceId, String userId) {
        Map<String, String> grants = new HashMap<String, String>();
        String role = roleOf(workspaceId, userId);
        if (role == null || isPrivileged(role) || isViewer(role)) {
            return grants;
        }
        for (ProjectMember pm : projectMemberMapper.selectByUser(workspaceId, userId)) {
            String value = normalizeAccess(pm.getAccess());
            if (!value.isEmpty()) {
                grants.put(pm.getProjectId(), value);
            }
        }
        return grants;
    }

    /**
     * 批量标记任务的可写性（跨空间「我的任务」用）：按空间缓存角色与项目范围，
     * 避免逐条任务查库。结果写入 Task.access = write/read，与 canWrite 同口径。
     */
    public void markWritable(String userId, List<Task> tasks) {
        Map<String, WorkspaceMember> roles = new HashMap<String, WorkspaceMember>();
        Map<String, Map<String, String>> grants = new HashMap<String, Map<String, String>>();
        for (Task t : tasks) {
            String wsId = t.getWorkspaceId();
            WorkspaceMember member;
            if (roles.containsKey(wsId)) {
                member = roles.get(wsId);
            } else {
                member = roleOfMember(wsId, userId);
                roles.put(wsId, member);
            }
            String role = member == null || member.getRole() == null ? "" : member.getRole();
            boolean writable;
            if (role.isEmpty() || isViewer(role)) {
                writable = false;
            } else if (isPrivileged(role) || t.getReqId() == null) {
                writable = true;
            } else {
                Map<String, String> g = grants.get(wsId);
                if (g == null) {
                    g = userGrants(wsId, userId);
                    grants.put(wsId, g);
                }
                String access = g.get(t.getReqId());
                if (access == null) {
                    /* assigned 成员缺记录即不可见；存量 all 成员缺记录默认可参与 */
                    writable = !isAssigned(member);
                } else {
                    /* 按档位能力判定；read/none 没有「编辑工作项」 */
                    writable = writableTier(wsId, access);
                }
            }
            t.setAccess(writable ? "write" : "read");
        }
    }

    private WorkspaceMember roleOfMember(String workspaceId, String userId) {
        return memberMapper.selectMember(workspaceId, userId);
    }

    /** 该成员被显式设为"不可见"的项目集合（owner/admin/viewer 恒为空） */
    public Set<String> hiddenProjectIds(String workspaceId, String userId) {
        Set<String> hidden = new HashSet<String>();
        String role = roleOf(workspaceId, userId);
        if (isPrivileged(role) || isViewer(role) || role == null) {
            return hidden;
        }
        for (ProjectMember pm : projectMemberMapper.selectByUser(workspaceId, userId)) {
            if (ACCESS_NONE.equals(pm.getAccess())) {
                hidden.add(pm.getProjectId());
            }
        }
        return hidden;
    }

    /**
     * 批量过滤对某项目可见的空间成员（@提及候选用）：一次读出项目范围配置，
     * 不再逐人回查角色与可见范围，判定口径与 canView 一致。
     */
    public List<WorkspaceMember> filterVisibleMembers(String workspaceId, List<WorkspaceMember> members,
                                                      String projectId) {
        List<WorkspaceMember> visible = new ArrayList<WorkspaceMember>();
        if (members == null || members.isEmpty()) {
            return visible;
        }
        Map<String, Set<String>> hidden = new HashMap<String, Set<String>>();
        Map<String, Set<String>> explicitlyVisible = new HashMap<String, Set<String>>();
        if (projectId != null) {
            for (ProjectMember pm : projectMemberMapper.selectByWorkspace(workspaceId)) {
                Map<String, Set<String>> target = ACCESS_NONE.equals(pm.getAccess()) ? hidden : explicitlyVisible;
                Set<String> projects = target.get(pm.getUserId());
                if (projects == null) {
                    projects = new HashSet<String>();
                    target.put(pm.getUserId(), projects);
                }
                projects.add(pm.getProjectId());
            }
        }
        for (WorkspaceMember m : members) {
            String userId = m.getUserId();
            if (userId == null || m.getRole() == null) {
                continue;
            }
            if (projectId == null || isPrivileged(m.getRole()) || isViewer(m.getRole())) {
                visible.add(m);
                continue;
            }
            Set<String> projects = hidden.get(userId);
            if (projects != null && projects.contains(projectId)) {
                continue;
            }
            /* assigned 成员只有在项目上有显式 write/read 才算可见；缺记录不能默认参与 */
            if (isAssigned(m)) {
                Set<String> granted = explicitlyVisible.get(userId);
                if (granted == null || !granted.contains(projectId)) {
                    continue;
                }
            }
            visible.add(m);
        }
        return visible;
    }

    public List<ProjectMember> grants(String workspaceId) {
        return projectMemberMapper.selectByWorkspace(workspaceId);
    }

    /**
     * 空间群机器人摘要用：只要某项目对任一 member 显式 none，就不进入群消息，避免成员级隐藏内容外泄。
     * 角色调整会保留项目授权，所以 admin/viewer 名下可能残留 none 行；它们当前全量可见，不应参与隐藏。
     */
    public Set<String> projectsHiddenFromAnyMember(String workspaceId) {
        Set<String> hidden = new HashSet<String>();
        Set<String> members = new HashSet<String>();
        for (WorkspaceMember m : memberMapper.selectByWorkspace(workspaceId)) {
            if (ROLE_MEMBER.equals(m.getRole())) {
                members.add(m.getUserId());
            }
        }
        if (members.isEmpty()) {
            return hidden;
        }
        for (ProjectMember pm : projectMemberMapper.selectByWorkspace(workspaceId)) {
            if (ACCESS_NONE.equals(pm.getAccess()) && members.contains(pm.getUserId())) {
                hidden.add(pm.getProjectId());
            }
        }
        return hidden;
    }

    /**
     * 提交值归一化：历史 pm/dev/qa 与空/default 都是"默认参与"，统一返回空串。
     * 小团队不区分项目内角色，这样审计日志与落库口径保持一致。
     */
    public static String normalizeAccess(String access) {
        String value = access == null ? "" : access.trim().toLowerCase();
        if (value.isEmpty() || "default".equals(value)
                || ACCESS_PM.equals(value) || ACCESS_DEV.equals(value) || ACCESS_QA.equals(value)) {
            return "";
        }
        return value;
    }

    /**
     * 保存单个「成员 × 项目」。
     *
     * <p>非空值 = 项目级覆盖（origin=project），优先级最高；历史 pm/dev/qa 收敛为默认参与。
     * 空值 = 恢复继承：先删项目级覆盖，再按「项目集授权 &gt; 成员默认口径」重新落行。
     * 这样「可参与」等显式选择会保留覆盖意图，不会被之后的项目集变更改写。</p>
     *
     * @return 实际生效的权限值；空串表示已回到成员默认口径（可参与）
     */
    public String saveGrant(String workspaceId, String userId, String projectId, String access) {
        if (projectId == null) {
            throw AppException.badRequest("请选择项目");
        }
        String value = normalizeAccess(access);
        if (!value.isEmpty() && !ACCESS_VALUES.contains(value)) {
            throw AppException.badRequest("可见范围取值不合法：" + access);
        }
        WorkspaceMember target = memberMapper.selectMember(workspaceId, userId);
        boolean assigned = isAssigned(target);
        if (value.isEmpty()) {
            projectMemberMapper.deleteOverride(workspaceId, projectId, userId);
            String inherited = inheritedSetAccess(workspaceId, userId, projectId);
            if (!inherited.isEmpty()) {
                upsertGrant(workspaceId, userId, projectId, inherited, ORIGIN_SET);
                return inherited;
            }
            if (assigned) {
                /* assigned 成员缺行会被旧 SQL 当成「可见」，必须保留不可见种子 */
                upsertGrant(workspaceId, userId, projectId, ACCESS_NONE, ORIGIN_SEED);
                return ACCESS_NONE;
            }
            return "";
        }
        upsertGrant(workspaceId, userId, projectId, value, ORIGIN_PROJECT);
        return value;
    }

    /** 项目当前归组的项目集；未注入 requirementMapper 或未归集时返回 null。 */
    private String projectSetId(String workspaceId, String projectId) {
        if (requirementMapper == null || projectId == null) {
            return null;
        }
        Requirement project = requirementMapper.selectById(projectId);
        return project == null ? null : project.getSetId();
    }

    /** 该项目所属项目集给该成员的默认权限；未设置返回空串。 */
    private String inheritedSetAccess(String workspaceId, String userId, String projectId) {
        String setId = projectSetId(workspaceId, projectId);
        if (setId == null || projectSetMemberMapper == null) {
            return "";
        }
        ProjectSetMember row = projectSetMemberMapper.selectOne(workspaceId, setId, userId);
        return row == null ? "" : normalizeAccess(row.getAccess());
    }

    /** saveGrant 的返回值换算成有效权限：空串按成员模式回落 */
    public static String effectiveOf(String saved, WorkspaceMember member) {
        String value = normalizeAccess(saved);
        if (!value.isEmpty()) {
            return value;
        }
        return isAssigned(member) ? ACCESS_NONE : ACCESS_WRITE;
    }

    /**
     * 批量保存某成员在多个项目上的权限，整批在一个事务内：任一项失败全部回滚，
     * 不会出现「前几个项目已改、后几个没改」的半保存状态。
     *
     * @param wanted projectId → 已归一化的提交值（write/read/none/空串）
     * @return 实际发生变化的 projectId → 变化后的有效权限（write/read/none），保持提交顺序
     */
    @Transactional
    public Map<String, String> saveMemberGrants(String workspaceId, WorkspaceMember target,
                                                Map<String, String> wanted) {
        Map<String, String> changed = new LinkedHashMap<String, String>();
        for (Map.Entry<String, String> entry : wanted.entrySet()) {
            String projectId = entry.getKey();
            String before = effectiveAccess(workspaceId, projectId, target);
            String after = effectiveOf(saveGrant(workspaceId, target.getUserId(), projectId, entry.getValue()), target);
            if (!before.equals(after)) {
                changed.put(projectId, after);
            }
        }
        return changed;
    }

    /**
     * 批量保存多位成员在同一组项目上的权限：整批一个事务，任一项失败全部回滚，
     * 不会出现「前几位成员已改、后几位没改」的半保存状态。
     *
     * @return userId → (projectId → 变化后的有效权限)，只含实际发生变化的成员与单元格
     */
    @Transactional
    public Map<String, Map<String, String>> batchSaveMemberGrants(String workspaceId,
                                                                 List<WorkspaceMember> targets,
                                                                 Map<String, String> wanted) {
        Map<String, Map<String, String>> changed = new LinkedHashMap<String, Map<String, String>>();
        for (WorkspaceMember target : targets) {
            Map<String, String> memberChanges = saveMemberGrants(workspaceId, target, wanted);
            if (!memberChanges.isEmpty()) {
                changed.put(target.getUserId(), memberChanges);
            }
        }
        return changed;
    }

    private void upsertGrant(String workspaceId, String userId, String projectId, String access, String origin) {
        ProjectMember pm = new ProjectMember();
        pm.setWorkspaceId(workspaceId);
        pm.setProjectId(projectId);
        pm.setUserId(userId);
        pm.setAccess(access);
        pm.setOrigin(origin);
        projectMemberMapper.upsert(pm);
    }

    /** 为 assigned 成员补齐缺失项目的 none 种子行；幂等，加入 / 建项目 / 启动自检都会调用 */
    public void seedAssignedNone(String workspaceId) {
        projectMemberMapper.seedAssignedNone(workspaceId);
    }

    /* ==================== 项目集级授权 ==================== */

    /** 项目集级显式授权清单（前端区分「跟随项目集」与「项目级覆盖」）。 */
    public List<ProjectSetMember> setGrants(String workspaceId) {
        return projectSetMemberMapper == null
                ? new ArrayList<ProjectSetMember>()
                : projectSetMemberMapper.selectByWorkspace(workspaceId);
    }

    /** 某成员在某项目集上的显式默认权限；未设置返回空串。 */
    public String configuredSetAccess(String workspaceId, String setId, String userId) {
        if (setId == null || projectSetMemberMapper == null) {
            return "";
        }
        ProjectSetMember row = projectSetMemberMapper.selectOne(workspaceId, setId, userId);
        return row == null ? "" : normalizeAccess(row.getAccess());
    }

    /**
     * 保存成员的项目集默认权限：空值表示取消设置，回到成员默认口径。
     * 写入后在事务内展开到集内项目（项目级覆盖保持不动），
     * 取消设置时先删继承行再补 assigned 成员的不可见种子。
     *
     * @return 实际保存的项目集默认值；空串表示已取消设置
     */
    @Transactional
    public String saveSetGrant(String workspaceId, String userId, String setId, String access) {
        if (setId == null || setId.trim().isEmpty()) {
            throw AppException.badRequest("请选择项目集");
        }
        String value = normalizeAccess(access);
        if (!value.isEmpty() && !ACCESS_VALUES.contains(value)) {
            throw AppException.badRequest("项目集默认权限取值不合法：" + access);
        }
        WorkspaceMember target = memberMapper.selectMember(workspaceId, userId);
        if (target == null) {
            throw AppException.notFound("成员不存在：" + userId);
        }
        if (!ROLE_MEMBER.equals(target.getRole())) {
            throw AppException.badRequest(isPrivileged(target.getRole())
                    ? "空间主/管理员天然拥有全部项目，无需单独配置"
                    : "查看者对整个空间只读，无需配置项目可见范围");
        }
        if (projectSetMemberMapper == null) {
            return "";
        }
        if (value.isEmpty()) {
            projectSetMemberMapper.deleteOne(workspaceId, setId, userId);
            projectMemberMapper.deleteSetRowsByUserSet(workspaceId, userId, setId);
            /* 取消继承后 assigned 成员需要重新补不可见种子，否则缺行会被当成可见 */
            projectMemberMapper.seedAssignedNone(workspaceId);
            return "";
        }
        ProjectSetMember row = new ProjectSetMember();
        row.setWorkspaceId(workspaceId);
        row.setSetId(setId);
        row.setUserId(userId);
        row.setAccess(value);
        projectSetMemberMapper.upsert(row);
        /* 先清旧继承行再物化，避免取值调低后残留更高权限 */
        projectMemberMapper.deleteSetRowsByUserSet(workspaceId, userId, setId);
        projectMemberMapper.materializeSetGrant(workspaceId, userId, setId, value);
        return value;
    }

    /**
     * 项目新建 / 换集：按当前归组重新展开项目集授权，并补齐 assigned 成员的不可见种子。
     * 项目级覆盖行始终保留，不参与改写。
     */
    public void applyProjectSet(String workspaceId, String projectId, String setId) {
        projectMemberMapper.deleteSetRowsByProject(workspaceId, projectId);
        if (setId != null && !setId.isEmpty()) {
            projectMemberMapper.materializeProjectSet(workspaceId, projectId, setId);
        }
        projectMemberMapper.seedAssignedNone(workspaceId);
    }

    /**
     * 角色退回成员时补给：管理员 / 查看者期间新建的项目不会物化项目集继承行，
     * 这里把成员已设置的项目集默认权限重新展开一遍（幂等，项目级覆盖不动）。
     */
    public void rematerializeSetGrants(String workspaceId, String userId) {
        if (projectSetMemberMapper == null) {
            return;
        }
        List<ProjectSetMember> rows = projectSetMemberMapper.selectByUser(workspaceId, userId);
        if (rows == null) {
            return;
        }
        for (ProjectSetMember grant : rows) {
            String access = normalizeAccess(grant == null ? null : grant.getAccess());
            if (grant != null && grant.getSetId() != null && !access.isEmpty()) {
                projectMemberMapper.materializeSetGrant(workspaceId, userId, grant.getSetId(), access);
            }
        }
    }

    /** 项目集删除前：清掉集级授权与已物化的继承行，项目回到未分组后按成员默认口径 */
    public void clearProjectSet(String workspaceId, String setId) {
        if (projectSetMemberMapper != null) {
            projectSetMemberMapper.deleteBySet(workspaceId, setId);
        }
        projectMemberMapper.deleteSetRowsBySet(workspaceId, setId);
        projectMemberMapper.seedAssignedNone(workspaceId);
    }

    /** 项目删除时清理它的可见范围配置与角色标签 */
    public void clearProject(String workspaceId, String projectId) {
        projectMemberMapper.deleteByProject(workspaceId, projectId);
        if (projectMemberRoleMapper != null) {
            projectMemberRoleMapper.deleteByProject(workspaceId, projectId);
        }
    }
}

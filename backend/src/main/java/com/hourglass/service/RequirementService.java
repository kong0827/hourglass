package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Consts;
import com.hourglass.common.Ids;
import com.hourglass.common.TaskCalc;
import com.hourglass.common.Texts;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReqProgress;
import com.hourglass.dto.ReqSaveRequest;
import com.hourglass.dto.RequirementDeleteResult;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.entity.WorkActivity;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.DevBranchMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskLogMapper;
import com.hourglass.mapper.TaskMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Service
public class RequirementService {

    private static final Logger log = LoggerFactory.getLogger(RequirementService.class);

    private final RequirementMapper reqMapper;
    private final TaskMapper taskMapper;
    private final TaskLogMapper logMapper;
    private final ActivityService activityService;
    private final WorkActivityService workActivityService;
    /** 项目删除时连带清理它下面的需求 */
    private final RequirementDocService docService;
    private final ProjectVersionService versionService;
    /** 里程碑强归属项目，随项目删除一并清理 */
    private final ProjectMilestoneService milestoneService;
    private final com.hourglass.mapper.ProjectVersionMapper versionMapper;
    private final com.hourglass.mapper.DemandMapper demandMapper;
    private final DevBranchMapper branchMapper;
    private final ProjectAccessService projectAccess;
    private final AttachmentService attachmentService;
    private final com.hourglass.mapper.MailDeliveryMapper mailDeliveryMapper;
    private final TestCaseService caseService;
    private final ProjectTemplateService templateService;
    private final com.hourglass.mapper.WorkspaceMemberMapper memberMapper;
    /** 新建项目时预置默认模块（模块清单挂在项目下） */
    private final CategoryService categoryService;
    /** 项目集归组：只做可选分组，不参与权限判定 */
    private final ProjectSetService projectSetService;
    /** 项目列表的首版 / 迭代工时聚合（只读，字段注入避免改既有构造签名） */
    @org.springframework.beans.factory.annotation.Autowired
    private com.hourglass.mapper.TimeLogMapper timeLogMapper;
    @org.springframework.beans.factory.annotation.Autowired
    private TaskQueryService taskQueries;
    /** 需求随项目删除时，人工交付判定一并清理 */
    @org.springframework.beans.factory.annotation.Autowired
    private com.hourglass.mapper.DemandDeliveryJudgementMapper demandJudgementMapper;
    /** 需求评论与关注人强归属需求，删项目时随需求一并清理 */
    @org.springframework.beans.factory.annotation.Autowired
    private com.hourglass.mapper.DemandCommentMapper demandCommentMapper;
    @org.springframework.beans.factory.annotation.Autowired
    private com.hourglass.mapper.DemandWatchMapper demandWatchMapper;
    /** 风险登记强归属项目：删项目时一并清理，避免风险列表留下打不开的项目引用 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.ProjectRiskMapper projectRiskMapper;
    /** 删项目时清掉邀请上对它的预分配 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.InviteProjectGrantMapper inviteGrantMapper;
    /** 项目仓库绑定与分支改名记录随项目清理（字段注入避免改动既有构造签名） */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.ProjectRepoMapper repoMapper;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.DevBranchAliasMapper branchAliasMapper;

    public RequirementService(RequirementMapper reqMapper, TaskMapper taskMapper, TaskLogMapper logMapper,
                              ActivityService activityService, WorkActivityService workActivityService,
                              RequirementDocService docService, ProjectVersionService versionService,
                              ProjectMilestoneService milestoneService,
                              com.hourglass.mapper.ProjectVersionMapper versionMapper,
                              com.hourglass.mapper.DemandMapper demandMapper,
                              DevBranchMapper branchMapper,
                              ProjectAccessService projectAccess,
                              AttachmentService attachmentService,
                              com.hourglass.mapper.MailDeliveryMapper mailDeliveryMapper,
                              TestCaseService caseService,
                              ProjectTemplateService templateService,
                              com.hourglass.mapper.WorkspaceMemberMapper memberMapper,
                              CategoryService categoryService,
                              ProjectSetService projectSetService) {
        this.reqMapper = reqMapper;
        this.taskMapper = taskMapper;
        this.logMapper = logMapper;
        this.activityService = activityService;
        this.workActivityService = workActivityService;
        this.docService = docService;
        this.versionService = versionService;
        this.milestoneService = milestoneService;
        this.versionMapper = versionMapper;
        this.demandMapper = demandMapper;
        this.branchMapper = branchMapper;
        this.projectAccess = projectAccess;
        this.attachmentService = attachmentService;
        this.mailDeliveryMapper = mailDeliveryMapper;
        this.caseService = caseService;
        this.templateService = templateService;
        this.memberMapper = memberMapper;
        this.categoryService = categoryService;
        this.projectSetService = projectSetService;
    }

    public List<ReqProgress> list(String workspaceId, String userId) {
        List<ReqProgress> out = new ArrayList<ReqProgress>();
        int offset = 0;
        while (true) {
            PageResult<ReqProgress> page = page(workspaceId, userId, offset, 100);
            out.addAll(page.getItems());
            if (!page.isHasMore() || page.getItems().isEmpty()) {
                return out;
            }
            offset += page.getItems().size();
        }
    }

    public PageResult<ReqProgress> page(String workspaceId, String userId, int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        int total = reqMapper.countVisible(workspaceId, viewerId);
        /* 只读态一次算清：查看者与非成员全局只读，成员仅在显式 read 的项目上只读 */
        String role = projectAccess.roleOf(workspaceId, userId);
        boolean globalRead = role == null || ProjectAccessService.isViewer(role);
        java.util.Map<String, String> grants = globalRead
                ? java.util.Collections.<String, String>emptyMap()
                : projectAccess.userGrants(workspaceId, userId);
        /* 一次 GROUP BY 汇总各项目，避免为整页进度加载全部任务 */
        java.util.Map<String, com.hourglass.dto.ReqTaskAggRow> aggByReq =
                new java.util.HashMap<String, com.hourglass.dto.ReqTaskAggRow>();
        for (com.hourglass.dto.ReqTaskAggRow a : taskMapper.countByReq(workspaceId)) {
            if (a.getReqId() != null) {
                aggByReq.put(a.getReqId(), a);
            }
        }
        /* 首版 / 迭代工时：一次聚合，口径与版本页阶段卡一致 */
        java.util.Map<String, com.hourglass.dto.ReqPhaseMinutesRow> phaseByReq =
                new java.util.HashMap<String, com.hourglass.dto.ReqPhaseMinutesRow>();
        for (com.hourglass.dto.ReqPhaseMinutesRow row : timeLogMapper.sumPhaseMinutesByProject(workspaceId)) {
            if (row.getReqId() != null) {
                phaseByReq.put(row.getReqId(), row);
            }
        }
        java.util.Map<String, Integer> docCounts =
                docService.countByReqMap(workspaceId, userId, ProjectAccessService.isPrivileged(role));
        /* 版本数供删除确认框提示：一次 GROUP BY 汇总，避免逐项目查询 */
        java.util.Map<String, Integer> versionCounts = new java.util.HashMap<String, Integer>();
        for (java.util.Map<String, Object> row : versionMapper.countGroupByReq(workspaceId)) {
            Object k = row.get("reqId");
            Object v = row.get("cnt");
            if (k != null && v instanceof Number) {
                versionCounts.put(String.valueOf(k), ((Number) v).intValue());
            }
        }
        java.util.Map<String, Integer> demandCounts = new java.util.HashMap<String, Integer>();
        for (java.util.Map<String, Object> row : demandMapper.countGroupByReq(workspaceId)) {
            Object k = row.get("reqId");
            Object v = row.get("cnt");
            if (k != null && v instanceof Number) {
                demandCounts.put(String.valueOf(k), ((Number) v).intValue());
            }
        }
        List<Requirement> reqs = total <= safeOffset ? new ArrayList<Requirement>()
                : reqMapper.selectPage(workspaceId, viewerId, safeOffset, safeLimit);
        java.util.Map<String, String> ownerNames = new java.util.HashMap<String, String>();
        for (com.hourglass.entity.WorkspaceMember m : memberMapper.selectByWorkspace(workspaceId)) {
            if (m.getUserId() != null && m.getDisplayName() != null) {
                ownerNames.put(m.getUserId(), m.getDisplayName());
            }
        }
        java.util.Map<String, String> setNames = projectSetService.nameMap(workspaceId);
        List<ReqProgress> out = new ArrayList<ReqProgress>();
        for (Requirement r : reqs) {
            ReqProgress p = new ReqProgress();
            p.setId(r.getId());
            p.setSetId(r.getSetId());
            p.setSetName(r.getSetId() == null ? null : setNames.get(r.getSetId()));
            p.setContainerKind(r.getContainerKind());
            p.setName(r.getName());
            p.setDescription(r.getDescription());
            p.setObjective(r.getObjective());
            p.setStatus(r.getStatus());
            p.setOwnerUserId(r.getOwnerUserId());
            p.setOwnerName(ownerNames.get(r.getOwnerUserId()));
            p.setPlannedStart(r.getPlannedStart());
            p.setPlannedEnd(r.getPlannedEnd());
            p.setArchivedAt(r.getArchivedAt());
            p.setFirstReleasedAt(r.getFirstReleasedAt());
            p.setCreatedAt(r.getCreatedAt());
            p.setUpdatedAt(r.getUpdatedAt());
            /* 未配置按默认参与；显式档位按「编辑工作项」能力判定，可测试勾选后同样可写。
               accessTier 保留原始档位，供前端把「可测试」与其写权限区分展示。 */
            String access = grants.get(r.getId());
            p.setAccessTier(globalRead ? ProjectAccessService.ACCESS_READ
                    : (access == null ? ProjectAccessService.ACCESS_WRITE : access));
            p.setAccess(!globalRead && (access == null || projectAccess.writableTier(workspaceId, access))
                    ? "write" : "read");

            com.hourglass.dto.ReqTaskAggRow agg = aggByReq.get(r.getId());
            int count = agg == null ? 0 : agg.getTotal();
            p.setTaskCount(count);
            p.setDoneCount(agg == null ? 0 : agg.getDone());
            p.setOnTimePct(agg == null || agg.getDoneWithDue() == 0 ? null
                    : (int) Math.round(agg.getOnTimeDone() * 100.0 / agg.getDoneWithDue()));
            com.hourglass.dto.ReqPhaseMinutesRow phase = phaseByReq.get(r.getId());
            p.setMvpWorkMinutes(phase == null ? 0 : phase.getMvpMinutes());
            p.setPostWorkMinutes(phase == null ? 0 : phase.getPostMinutes());
            Integer dc = docCounts.get(r.getId());
            p.setDocCount(dc == null ? 0 : dc);
            Integer vc = versionCounts.get(r.getId());
            p.setVersionCount(vc == null ? 0 : vc);
            Integer dmc = demandCounts.get(r.getId());
            p.setDemandCount(dmc == null ? 0 : dmc);
            p.setProgressPct(count == 0 ? 0 : (int) Math.round((double) agg.getProgressSum() / count));
            out.add(p);
        }
        return PageResult.of(out, total, safeOffset, safeLimit);
    }

    @Transactional
    public Requirement create(String workspaceId, String userId, ReqSaveRequest req) {
        projectAccess.assertWrite(workspaceId, userId, null);
        String id = Ids.sanitize(Texts.trimToNull(req.getId()));
        if (id == null) {
            id = Ids.gen("R");
        } else if (reqMapper.selectById(id) != null) {
            /* ID 主键全局唯一，可能被其它空间占用：不提示“已存在”，避免跨空间探测 */
            throw new AppException(409, "该ID已被占用，请更换或留空由系统生成：" + id);
        }
        Requirement r = new Requirement();
        r.setId(id);
        r.setWorkspaceId(workspaceId);
        r.setName(req.getName().trim());
        r.setDescription(Texts.trimToNull(req.getDescription()));
        r.setStatus(req.getStatus() == null ? "active" : req.getStatus());
        applyProfile(workspaceId, r, req);
        /* 未指定负责人时创建者即为项目负责人，建完即可管理本项目，不用再找管理员改一次 */
        if (r.getOwnerUserId() == null) {
            r.setOwnerUserId(userId);
        }
        r.setSetId(projectSetService.normalizeSetId(workspaceId, req.getSetId()));
        r.setSortOrder(reqMapper.selectMaxSortOrder(workspaceId) + 1);
        reqMapper.insert(r);
        /* 新项目先展开所属项目集的成员授权，再给 assigned 成员补不可见种子；
           最后让创建者显式可参与，避免 assigned 成员建完项目后自己看不到 */
        projectAccess.applyProjectSet(workspaceId, id, r.getSetId());
        com.hourglass.entity.WorkspaceMember creator = memberMapper.selectMember(workspaceId, userId);
        if (ProjectAccessService.isAssigned(creator)) {
            projectAccess.saveGrant(workspaceId, userId, id, ProjectAccessService.ACCESS_WRITE);
        }
        /* 建项目时一并授权的成员：只写 project_member，不新增字段；
           查看者即使被勾选也只授予只读，避免绕过空间级只读。 */
        int granted = grantMembers(workspaceId, userId, id, req.getMembers());
        if (granted > 0) {
            workActivityService.recordCurrent(workspaceId, WorkActivityService.PROJECT, id,
                    "member", "创建时指定了 " + granted + " 名项目成员");
        }
        /* 项目自带模块清单：预置「其他」，保证一开始就能按模块归类工作项 */
        categoryService.createDefault(workspaceId, r.getId());
        /* 模板只做增量补齐：列按空间共享、文档/测试模块/版本归属本项目 */
        String template = Texts.trimToNull(req.getTemplate());
        if (template != null && templateService.exists(template)) {
            templateService.apply(workspaceId, userId, id, template);
        }
        workActivityService.recordCurrent(workspaceId, WorkActivityService.PROJECT, id,
                "create", "创建了项目「" + r.getName() + "」");
        log.info("创建项目：id={} workspace={} 名称={}（操作人 {}）", id, workspaceId, r.getName(), userId);
        return reqMapper.selectById(id);
    }

    @Transactional
    public Requirement update(String workspaceId, String userId, String id, ReqSaveRequest req) {
        Requirement old = reqMapper.selectById(id);
        if (old == null || !workspaceId.equals(old.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + id);
        }
        /* 项目资料属于项目级管理：空间管理员或本项目的负责人；普通参与者仍可改工作项 */
        projectAccess.assertManageProject(workspaceId, userId, id, old.getOwnerUserId());
        Requirement r = new Requirement();
        r.setId(id);
        r.setWorkspaceId(workspaceId);
        r.setName(req.getName().trim());
        r.setDescription(Texts.trimToNull(req.getDescription()));
        r.setStatus(req.getStatus() == null ? "active" : req.getStatus());
        applyProfile(workspaceId, r, req);
        /* 乐观锁：表单打开后项目被别人改过则拒绝整表覆盖（不传 updatedAt 的旧客户端保持原行为） */
        r.setUpdatedAt(req.getUpdatedAt());
        if (reqMapper.update(r) == 0) {
            throw new AppException(409, "项目已被其他人修改，请刷新后重试");
        }
        /* 项目集归组单独写：请求里没有 setId 的旧客户端保持原归组，空串表示解除归组 */
        if (req.isSetIdPresent()) {
            String newSetId = projectSetService.normalizeSetId(workspaceId, req.getSetId());
            if (!java.util.Objects.equals(old.getSetId(), newSetId)) {
                reqMapper.updateSetId(workspaceId, id, newSetId);
                /* 换集后按新集重算继承权限；项目级覆盖保持，未归集则回到成员默认口径 */
                projectAccess.applyProjectSet(workspaceId, id, newSetId);
                java.util.Map<String, String> setNames = projectSetService.nameMap(workspaceId);
                recordChange(workspaceId, id, "项目集",
                        old.getSetId() == null ? null : setNames.get(old.getSetId()),
                        newSetId == null ? null : setNames.get(newSetId));
            }
        }
        recordChange(workspaceId, id, "名称", old.getName(), r.getName());
        recordChange(workspaceId, id, "描述", old.getDescription(), r.getDescription());
        recordChange(workspaceId, id, "状态", old.getStatus(), r.getStatus());
        recordChange(workspaceId, id, "项目目标", old.getObjective(), r.getObjective());
        recordChange(workspaceId, id, "负责人", ownerLabel(workspaceId, old.getOwnerUserId()), ownerLabel(workspaceId, r.getOwnerUserId()));
        recordChange(workspaceId, id, "计划开始", old.getPlannedStart(), r.getPlannedStart());
        recordChange(workspaceId, id, "计划结束", old.getPlannedEnd(), r.getPlannedEnd());
        log.info("编辑项目：id={} workspace={} 名称={} 状态={}（操作人 {}）",
                id, workspaceId, r.getName(), r.getStatus(), userId);
        return reqMapper.selectById(id);
    }

    /**
     * 换项目集：只改归组，不触碰项目权限、工作项与版本。
     * 空串 / null 表示移出项目集（未分组）。
     */
    @Transactional
    public Requirement moveToSet(String workspaceId, String userId, String id, String rawSetId) {
        Requirement old = reqMapper.selectById(id);
        if (old == null || !workspaceId.equals(old.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + id);
        }
        projectAccess.assertManageProject(workspaceId, userId, id, old.getOwnerUserId());
        String newSetId = projectSetService.normalizeSetId(workspaceId, rawSetId);
        if (!java.util.Objects.equals(old.getSetId(), newSetId)) {
            reqMapper.updateSetId(workspaceId, id, newSetId);
            /* 换集后按新集重算继承权限；项目级覆盖保持，未归集则回到成员默认口径 */
            projectAccess.applyProjectSet(workspaceId, id, newSetId);
            java.util.Map<String, String> setNames = projectSetService.nameMap(workspaceId);
            recordChange(workspaceId, id, "项目集",
                    old.getSetId() == null ? null : setNames.get(old.getSetId()),
                    newSetId == null ? null : setNames.get(newSetId));
            log.info("项目换项目集：id={} workspace={} {} → {}（操作人 {}）", id, workspaceId,
                    old.getSetId() == null ? "未归集" : old.getSetId(),
                    newSetId == null ? "未归集" : newSetId, userId);
        }
        return reqMapper.selectById(id);
    }

    /** 创建项目时的成员授权：返回实际处理的成员数；不存在的成员静默跳过。 */
    private int grantMembers(String workspaceId, String creatorId, String projectId,
                             List<ReqSaveRequest.MemberGrant> members) {
        if (members == null || members.isEmpty()) {
            return 0;
        }
        Set<String> seen = new HashSet<String>();
        int count = 0;
        for (ReqSaveRequest.MemberGrant grant : members) {
            if (grant == null) {
                continue;
            }
            String memberId = Texts.trimToNull(grant.getUserId());
            if (memberId == null || memberId.equals(creatorId) || !seen.add(memberId)) {
                continue;
            }
            WorkspaceMember member = memberMapper.selectMember(workspaceId, memberId);
            if (member == null) {
                continue;
            }
            String access = ProjectAccessService.ACCESS_READ.equals(grant.getAccess())
                    || "viewer".equals(member.getRole())
                    ? ProjectAccessService.ACCESS_READ
                    : ProjectAccessService.ACCESS_WRITE;
            projectAccess.saveGrant(workspaceId, memberId, projectId, access);
            count++;
        }
        return count;
    }

    private void applyProfile(String workspaceId, Requirement r, ReqSaveRequest req) {
        r.setObjective(Texts.trimToNull(req.getObjective()));
        String ownerId = Texts.trimToNull(req.getOwnerUserId());
        if (ownerId != null && memberMapper.selectMember(workspaceId, ownerId) == null) {
            throw new AppException(400, "项目负责人不是当前空间成员");
        }
        if (req.getPlannedStart() != null && req.getPlannedEnd() != null
                && req.getPlannedEnd().isBefore(req.getPlannedStart())) {
            throw new AppException(400, "计划结束日不能早于计划开始日");
        }
        r.setOwnerUserId(ownerId);
        r.setPlannedStart(req.getPlannedStart());
        r.setPlannedEnd(req.getPlannedEnd());
    }

    private String ownerLabel(String workspaceId, String userId) {
        if (userId == null) {
            return null;
        }
        com.hourglass.entity.WorkspaceMember m = memberMapper.selectMember(workspaceId, userId);
        return m != null && m.getDisplayName() != null ? m.getDisplayName() : userId;
    }

    /** 归档/取消归档：只影响默认视图展示，不删除数据 */
    @Transactional
    public Requirement setArchived(String workspaceId, String userId, String id, boolean archived) {
        Requirement old = reqMapper.selectById(id);
        if (old == null || !workspaceId.equals(old.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + id);
        }
        projectAccess.assertManageProject(workspaceId, userId, id, old.getOwnerUserId());
        reqMapper.setArchived(workspaceId, id, archived);
        workActivityService.recordCurrent(workspaceId, WorkActivityService.PROJECT, id, "archive",
                archived ? "归档了项目" : "取消归档");
        log.info("{}项目：id={} workspace={} 名称={}（操作人 {}）",
                archived ? "归档" : "取消归档", id, workspaceId, old.getName(), userId);
        return reqMapper.selectById(id);
    }

    /**
     * 项目手动排序：ids 必须是空间内全部项目（含已归档）的新顺序。
     * 顺序是空间级展示口径，只允许空间主/管理员调整；数量或成员对不上时说明
     * 期间有项目被增删，回 409 让前端刷新后重试，避免把别人的新项目挤出列表。
     */
    @Transactional
    public void reorder(String workspaceId, String userId, List<String> ids) {
        if (!projectAccess.canManage(workspaceId, userId)) {
            throw new AppException(403, "仅空间主或管理员可调整项目顺序");
        }
        if (ids == null || ids.isEmpty()) {
            throw new AppException(400, "项目顺序不能为空");
        }
        Set<String> existing = new HashSet<String>();
        for (Requirement r : reqMapper.selectAll(workspaceId)) {
            existing.add(r.getId());
        }
        Set<String> seen = new HashSet<String>();
        for (String id : ids) {
            if (id == null || !existing.contains(id) || !seen.add(id)) {
                throw new AppException(409, "项目顺序已变化，请刷新后重试");
            }
        }
        if (seen.size() != existing.size()) {
            throw new AppException(409, "项目顺序已变化，请刷新后重试");
        }
        for (int i = 0; i < ids.size(); i++) {
            reqMapper.updateSortOrder(workspaceId, ids.get(i), i);
        }
    }

    /** 项目活动查询前必须验证项目归属，避免凭实体 ID 跨空间读取。 */
    public PageResult<WorkActivity> activities(String workspaceId, String userId, String id,
                                               int offset, int limit) {
        Requirement r = reqMapper.selectById(id);
        if (r == null || !workspaceId.equals(r.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + id);
        }
        projectAccess.assertView(workspaceId, userId, id);
        return workActivityService.listByEntity(workspaceId, WorkActivityService.PROJECT, id, offset, limit);
    }

    public PageResult<Task> tasks(String workspaceId, String userId, String id, int offset, int limit) {
        Requirement r = reqMapper.selectById(id);
        if (r == null || !workspaceId.equals(r.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + id);
        }
        projectAccess.assertView(workspaceId, userId, id);
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        int total = taskMapper.countActiveByReq(workspaceId, id);
        List<Task> items = total <= safeOffset ? new ArrayList<Task>()
                : taskMapper.selectByReqPage(workspaceId, id, safeOffset, safeLimit);
        taskQueries.mergeTaskExtras(workspaceId, items);
        return PageResult.of(items, total, safeOffset, safeLimit);
    }

    /**
     * 标记首版上线日（T0.2）：阶段归组的口径锚点。
     * 只写 first_released_at，不重算任何历史数据；重复标记等于调整口径。
     */
    @Transactional
    public Requirement markFirstRelease(String workspaceId, String id, java.time.LocalDate date) {
        Requirement old = reqMapper.selectById(id);
        if (old == null || !workspaceId.equals(old.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + id);
        }
        reqMapper.markFirstReleased(workspaceId, id, date);
        workActivityService.recordCurrent(workspaceId, WorkActivityService.PROJECT, id,
                "first_release", "首版上线日期：" + display(old.getFirstReleasedAt()) + " → " + display(date));
        return reqMapper.selectById(id);
    }

    private void recordChange(String workspaceId, String id, String field, Object oldValue, Object newValue) {
        if (!java.util.Objects.equals(oldValue, newValue)) {
            workActivityService.recordCurrent(workspaceId, WorkActivityService.PROJECT, id, "update",
                    field + "：" + display(oldValue) + " → " + display(newValue));
        }
    }

    private static String display(Object value) {
        return value == null ? "（空）" : String.valueOf(value);
    }

    /**
     * 删除影响预览（A5）：不落库，只统计"删掉这个项目会发生什么"。
     * 与 delete() 的统计口径一致（任务含回收站；分支退回空间级、数量单独给出供提示）。
     */
    public RequirementDeleteResult deleteImpact(String workspaceId, String userId, String id) {
        Requirement r = reqMapper.selectById(id);
        if (r == null || !workspaceId.equals(r.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + id);
        }
        /* 预览会返回项目名与各类数量：与其它项目读接口一致，无查看权限按不存在处理 */
        projectAccess.assertView(workspaceId, userId, id);
        RequirementDeleteResult result = new RequirementDeleteResult();
        result.setName(r.getName());
        result.setUnlinked(taskMapper.countTasksByReq(workspaceId, id));
        result.setDocs(docService.countByReq(workspaceId, id));
        result.setVersions(versionMapper.selectByReq(workspaceId, id).size());
        result.setDemands(demandMapper.selectByReq(workspaceId, id).size());
        result.setCases(caseService.countByReq(workspaceId, id));
        return result;
    }

    /** @return 解绑任务数 + 连带删除的需求文档数 */
    @Transactional
    public RequirementDeleteResult delete(String userId, String workspaceId, String id) {
        Requirement r = reqMapper.selectById(id);
        if (r == null || !workspaceId.equals(r.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + id);
        }
        versionService.assertProjectDeletable(workspaceId, id);
        int docs = docService.countByReq(workspaceId, id);
        /* 版本与需求池强归属项目，删除时一并清理：数量先统计，供确认提示与审计说明 */
        int versions = versionMapper.selectByReq(workspaceId, id).size();
        java.util.List<com.hourglass.entity.Demand> demandList = demandMapper.selectByReq(workspaceId, id);
        int demands = demandList.size();
        /* 需求池条目随项目删除，其附件和待发邮件也必须一起清 */
        java.util.List<String> demandIds = new java.util.ArrayList<String>();
        for (com.hourglass.entity.Demand d : demandList) {
            demandIds.add(d.getId());
            attachmentService.deleteByTarget(workspaceId, d.getId(), AttachmentService.KIND_DEMAND);
        }
        if (!demandIds.isEmpty()) {
            mailDeliveryMapper.deleteByReferenceIds(demandIds);
        }
        /* 统计口径含回收站任务（与 clearReq 解绑范围一致）；时间线用一条 INSERT ... SELECT
           批量补，避免把空间全量任务捞进内存逐条插 */
        int unlinked = taskMapper.countTasksByReq(workspaceId, id);
        /* 模块按项目配置，随项目一并清理；任务模块引用先清空（须在 clearReq 置空 req_id 之前按项目定位） */
        categoryService.purgeProject(workspaceId, id);
        logMapper.insertUnlinkReqLogs(workspaceId, id, userId,
                "解除与已删除项目「" + r.getName() + "」的关联");
        /* 编号是项目内序号：解绑后这些工作项归入「无项目」桶，接着该桶当前最大号往下取，
           否则与已有无项目工作项撞 uk_task_item_no */
        taskMapper.clearReq(workspaceId, id, taskMapper.selectNextItemNo(workspaceId, null) - 1);
        /* 项目分支转为人工墓碑（保留分支本身）：先解决同名冲突，再解绑仓库、退回空间级 */
        detachProjectBranches(workspaceId, id);
        dropProjectRepos(workspaceId, id);
        /* 项目没了，它下面的需求也是孤儿，一起清掉（需求强归属项目）；同时解绑任务的 req_doc_id */
        docService.deleteByReq(workspaceId, id);
        /* 测试用例同样强归属项目：用例与执行流水一并清理 */
        int cases = caseService.deleteByReq(workspaceId, id);
        /* 里程碑、版本与绑定关系、需求池条目与流转日志同样强归属项目，一并清理 */
        milestoneService.deleteByReq(workspaceId, id);
        versionService.deleteByReq(workspaceId, id);
        demandMapper.deleteLogsByReq(workspaceId, id);
        demandJudgementMapper.deleteByReq(workspaceId, id);
        demandCommentMapper.deleteByWorkspaceReq(workspaceId, id);
        /* 评论行随项目清空后，评论附件失去宿主：按失主统一清理 */
        attachmentService.deleteOrphanDemandCommentAttachments(workspaceId);
        demandWatchMapper.deleteByWorkspaceReq(workspaceId, id);
        demandMapper.deleteByReq(workspaceId, id);
        /* 风险登记随项目一起清理：项目没了，风险列表不应再出现指向空项目的行 */
        if (projectRiskMapper != null) {
            projectRiskMapper.deleteByReq(workspaceId, id);
        }
        projectAccess.clearProject(workspaceId, id);
        if (inviteGrantMapper != null) {
            inviteGrantMapper.deleteByProject(workspaceId, id);
        }
        workActivityService.deleteByEntity(workspaceId, WorkActivityService.PROJECT, id);
        reqMapper.deleteById(id);
        /* O-9：破坏性配置变更留审计（活动流可见） */
        activityService.logConfig(workspaceId,
                "删除项目「" + r.getName() + "」，解除关联 " + unlinked + " 项任务" +
                        (docs > 0 ? "，连带删除 " + docs + " 份文档" : "") +
                        (versions > 0 ? "，" + versions + " 个版本" : "") +
                        (demands > 0 ? "，" + demands + " 条需求池记录" : "") +
                        (cases > 0 ? "，" + cases + " 条测试用例" : ""));
        RequirementDeleteResult result = new RequirementDeleteResult();
        result.setUnlinked(unlinked);
        result.setDocs(docs);
        result.setVersions(versions);
        result.setDemands(demands);
        result.setCases(cases);
        return result;
    }

    /**
     * 项目删除：分支不物理删除，转成人工墓碑（repo_id/source 归零，远程事实清空）。
     * 同一项目内多个仓库可能有同名分支，退回空间级后与已有公共分支也会撞名，
     * 所以先按确定性顺序改名，再统一解绑。
     */
    private void detachProjectBranches(String workspaceId, String reqId) {
        List<com.hourglass.entity.DevBranch> namespace = branchMapper.selectManualNamespace(workspaceId, reqId);
        java.util.Set<String> taken = new java.util.HashSet<String>();
        List<com.hourglass.entity.DevBranch> affected = new ArrayList<com.hourglass.entity.DevBranch>();
        for (com.hourglass.entity.DevBranch b : namespace) {
            if (reqId.equals(b.getReqId())) {
                /* 共享仓库仍被其他项目使用：主项目改挂后分支保留，不能转成空间级墓碑 */
                if (b.getRepoId() != null && repoMapper != null
                        && repoMapper.countProjectLinks(b.getRepoId()) > 1) {
                    continue;
                }
                affected.add(b);
            } else {
                taken.add(b.getName());
            }
        }
        affected.sort((a, c) -> {
            /* 手工分支优先保留原名，其次仓库分支按 id 稳定排序 */
            boolean am = a.getRepoId() == null;
            boolean cm = c.getRepoId() == null;
            if (am != cm) {
                return am ? -1 : 1;
            }
            return String.valueOf(a.getId()).compareTo(String.valueOf(c.getId()));
        });
        for (com.hourglass.entity.DevBranch b : affected) {
            if (!taken.contains(b.getName())) {
                taken.add(b.getName());
                continue;
            }
            String suffix = b.getRepoId() == null ? shortSuffix(reqId) : shortSuffix(b.getRepoId());
            String candidate = uniqueBranchName(b.getName(), suffix, taken);
            branchMapper.renameById(workspaceId, b.getId(), candidate);
            taken.add(candidate);
        }
        branchMapper.detachByReq(workspaceId, reqId);
        branchMapper.clearReqIdByReq(workspaceId, reqId);
    }

    private void dropProjectRepos(String workspaceId, String reqId) {
        if (repoMapper == null) {
            return;
        }
        List<com.hourglass.entity.ProjectRepo> repos = repoMapper.selectByReq(workspaceId, reqId);
        for (com.hourglass.entity.ProjectRepo repo : repos) {
            repoMapper.deleteProjectLink(workspaceId, repo.getId(), reqId);
            List<String> remaining = repoMapper.selectProjectIds(repo.getId());
            if (remaining.isEmpty()) {
                if (branchAliasMapper != null) {
                    branchAliasMapper.deleteByRepo(workspaceId, repo.getId());
                }
                repoMapper.deleteById(workspaceId, repo.getId());
                continue;
            }
            if (reqId.equals(repo.getReqId())) {
                /* 主项目被删：交给剩余关联项目里最早的一个，分支归属同步改挂 */
                String next = remaining.get(0);
                repoMapper.updateReqId(workspaceId, repo.getId(), next);
                branchMapper.updateReqIdByRepo(workspaceId, repo.getId(), next);
            }
        }
    }

    private static String uniqueBranchName(String name, String suffix, java.util.Set<String> taken) {
        String base = name == null ? "branch" : name;
        String candidate = base;
        if (taken.contains(candidate)) {
            int room = 80 - suffix.length() - 1;
            String prefix = base.length() > room ? base.substring(0, Math.max(1, room)) : base;
            candidate = prefix + "-" + suffix;
        }
        int n = 2;
        while (taken.contains(candidate)) {
            String tail = "-" + n;
            int room = 80 - tail.length();
            candidate = (base.length() > room ? base.substring(0, Math.max(1, room)) : base) + tail;
            n++;
        }
        return candidate;
    }

    /** 仓库/项目 ID 的短后缀：取末 6 位，足以在空间内区分来源 */
    private static String shortSuffix(String id) {
        if (id == null || id.isEmpty()) {
            return "x";
        }
        return id.length() <= 6 ? id : id.substring(id.length() - 6);
    }
}

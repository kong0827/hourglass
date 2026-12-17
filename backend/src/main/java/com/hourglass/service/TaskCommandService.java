package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Consts;
import com.hourglass.common.DefectMeta;
import com.hourglass.common.HtmlSanitizer;
import com.hourglass.common.Ids;
import com.hourglass.common.Nos;
import com.hourglass.common.Texts;
import com.hourglass.dto.DemandTaskBindRequest;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Category;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Subtask;
import com.hourglass.entity.Task;
import com.hourglass.entity.WorkspaceMember;
import java.util.Objects;
import com.hourglass.mapper.CategoryMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.DevBranchMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.SubtaskMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.VersionTaskMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import com.hourglass.entity.ProjectVersion;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;

/**
 * BE-ARCH-1：任务新建 / 编辑 / 标签，以及保存时的关联校验。
 *
 * <p>关联校验都在这里，前端只需保证"选了项目才有需求"：项目、需求、分支、负责人成员身份、
 * 前置任务的有效性，任何一项不成立都返回 400，不落半条脏数据。
 */
@Service
public class TaskCommandService {

    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(TaskCommandService.class);

    /** 列内排序的稀疏步长（与 {@link TaskWorkflowService} 同一口径） */
    private static final int SORT_STEP = 1024;
    private static final int MAX_LINK_TASKS = 100;

    private final TaskMapper taskMapper;
    private final RequirementMapper reqMapper;
    private final SubtaskMapper subtaskMapper;
    private final CategoryMapper categoryMapper;
    private final UserMapper userMapper;
    private final RequirementDocMapper requirementDocMapper;
    private final DevBranchMapper devBranchMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final ProjectVersionMapper versionMapper;
    private final VersionTaskMapper versionTaskMapper;
    private final DemandMapper demandMapper;
    private final WorkspaceMetaCache metaCache;
    private final TaskSupport support;
    private final TaskCompletionService completionService;
    /** 改列时的移动语义（计时联动 / 完成归档 / 循环派生）统一走流程服务 */
    private final TaskWorkflowService workflow;
    private final TaskAuditLogger audit;
    private final NotificationEventService notificationEvents;
    private final ProjectAccessService projectAccess;
    /** 阻塞停表：标记阻塞时停止该任务上运行中的计时（不改列、不删历史工时） */
    private final TimeLogService timeLogService;
    private final DeliveryScopeLock scopeLock;
    private final ReleasePermissionService releasePermissions;
    /** 工作项变更后重算需求完成状态（需求完成 ≠ 交付） */
    private final DemandCompletionService demandCompletion;
    /** 描述里粘贴的图片先落草稿，保存时按正文引用认领；字段注入避免改动大量直接构造的测试 */
    @org.springframework.beans.factory.annotation.Autowired
    private AttachmentService attachments;
    @org.springframework.beans.factory.annotation.Autowired
    private TaskPublicationService publications;
    /** 工作项创建即进入处理态时，用于触发版本状态同步规则 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private org.springframework.context.ApplicationEventPublisher eventPublisher;
    /** 集级版本经 version_project 覆盖多项目：绑定校验需同时认版本归属与显式覆盖 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.VersionProjectMapper versionProjects;

    public TaskCommandService(TaskMapper taskMapper, RequirementMapper reqMapper, SubtaskMapper subtaskMapper,
                              CategoryMapper categoryMapper, UserMapper userMapper,
                              RequirementDocMapper requirementDocMapper, DevBranchMapper devBranchMapper,
                              WorkspaceMemberMapper memberMapper,
                              ProjectVersionMapper versionMapper, VersionTaskMapper versionTaskMapper,
                              DemandMapper demandMapper,
                              WorkspaceMetaCache metaCache,
                              TaskSupport support, TaskCompletionService completionService,
                              TaskWorkflowService workflow, TaskAuditLogger audit,
                              NotificationEventService notificationEvents, ProjectAccessService projectAccess,
                              TimeLogService timeLogService, DeliveryScopeLock scopeLock,
                              ReleasePermissionService releasePermissions,
                              DemandCompletionService demandCompletion) {
        this.scopeLock = scopeLock;
        this.releasePermissions = releasePermissions;
        this.demandCompletion = demandCompletion;
        this.taskMapper = taskMapper;
        this.reqMapper = reqMapper;
        this.subtaskMapper = subtaskMapper;
        this.categoryMapper = categoryMapper;
        this.userMapper = userMapper;
        this.requirementDocMapper = requirementDocMapper;
        this.devBranchMapper = devBranchMapper;
        this.memberMapper = memberMapper;
        this.versionMapper = versionMapper;
        this.versionTaskMapper = versionTaskMapper;
        this.demandMapper = demandMapper;
        this.metaCache = metaCache;
        this.support = support;
        this.completionService = completionService;
        this.workflow = workflow;
        this.audit = audit;
        this.notificationEvents = notificationEvents;
        this.projectAccess = projectAccess;
        this.timeLogService = timeLogService;
    }

    @Transactional
    public Task create(String userId, String workspaceId, TaskSaveRequest req) {
        String rawId = Texts.trimToNull(req.getId());
        /* CFG 是配置审计日志的保留伪任务 ID，客户端不能占用 */
        if ("CFG".equalsIgnoreCase(rawId)) {
            throw AppException.badRequest("任务ID不可使用保留字：" + rawId);
        }
        String id = Ids.sanitize(rawId);
        if (id == null) {
            id = Ids.gen("K");
        } else if (taskMapper.selectById(id) != null) {
            /* ID 主键全局唯一，可能被其它空间占用：不提示“已存在”，避免跨空间探测 */
            throw new AppException(409, "该ID已被占用，请更换或留空由系统生成：" + id);
        } else if (taskMapper.countChildRefs(workspaceId, id) > 0) {
            // 覆盖导入会保留附件/日志等子记录但删除任务行，这类 ID 视为占用，防止旧记录误挂到新任务
            throw new AppException(409, "该ID仍关联历史附件/日志/工时记录（覆盖导入保留的旧数据），不能复用：" + id);
        } else if (completionService.hasSnapshot(workspaceId, id)) {
            /* 彻底删除后完成快照仍保留在任务清单里，复用 ID 会让新任务继承旧历史 */
            throw new AppException(409, "该ID的历史完成快照仍保留（任务清单），不能复用：" + id);
        }

        String demandProject = demandProject(workspaceId, req.getDemandId());
        lockBindingProjects(workspaceId, null, req, demandProject);
        Task t = new Task();
        t.setId(id);
        t.setWorkspaceId(workspaceId);
        /* 创建人只在这里写：后续编辑、转派、流转都不改（sql/124） */
        t.setCreatedByUserId(Texts.trimToNull(userId));
        applyRequest(userId, workspaceId, t, req, null, null, null, null);
        applyTestOwner(workspaceId, t, req, null);
        assertDemandProjectUnchanged(workspaceId, t.getDemandId(), demandProject);
        validateNewDemandLink(workspaceId, null, t);
        /* 项目测试人员可直接提缺陷（bug），普通工作项仍需写权限 */
        if ("bug".equals(t.getItemType())) {
            projectAccess.assertCapabilityForUpdate(workspaceId, userId, t.getReqId(),
                    AccessPolicyService.CAP_FILE_DEFECT);
        } else {
            projectAccess.assertWriteForUpdate(workspaceId, userId, t.getReqId());
        }
        applyDefectFields(workspaceId, t, req, null);
        /* 直接建到已完成的缺陷同样受「缺陷关闭权限」限制 */
        projectAccess.assertDefectCloseOnCreateForUpdate(workspaceId, userId, t.getReqId(),
                t.getItemType(), t.getBoardColumn());
        t.setRecurType(Texts.trimToNull(req.getRecurType()));
        t.setRemindSent(Boolean.FALSE);
        t.setSortOrder(taskMapper.maxSortOrder(workspaceId, t.getBoardColumn()) + SORT_STEP);
        if (Consts.COL_DONE.equals(t.getBoardColumn())) {
            t.setCompletedAt(req.getCompletedAt() != null
                    ? req.getCompletedAt() : LocalDateTime.now().withSecond(0).withNano(0));
        }
        if (Consts.COL_TEST.equals(t.getBoardColumn())) {
            LocalDateTime now = LocalDateTime.now().withSecond(0).withNano(0);
            t.setTestRequestedAt(now);
            t.setTestRoundRequestedAt(now);
        } else if (Consts.COL_TESTING.equals(t.getBoardColumn())) {
            LocalDateTime now = LocalDateTime.now().withSecond(0).withNano(0);
            t.setTestRequestedAt(now);
            t.setTestRoundRequestedAt(now);
            t.setTestStartedAt(now);
            workflow.claimTestOwner(t, workspaceId, userId);
        }
        TaskSupport.insertWithNo(taskMapper, t);
        support.saveTags(workspaceId, id, req.getTags());
        /* 新建前粘贴的图片：按正文引用认领到新任务，未引用的草稿由定时任务清理 */
        if (attachments != null) {
            attachments.claimDraftImages(userId, workspaceId, id, t.getDescription());
        }
        /* T1.2：影响版本绑定（version_task，一任务一版本；不选=待规划） */
        String versionNote = applyVersionBinding(userId, workspaceId, t, null, req, null);
        logDemandChange(userId, workspaceId, null, t);
        /* 直接建成已完成（含备份恢复）也要补完成快照，否则完成统计里查不到这条任务 */
        if (Consts.COL_DONE.equals(t.getBoardColumn())) {
            completionService.archive(t);
        }

        int subCount = 0;
        if (req.getSubtasks() != null) {
            for (TaskSaveRequest.SubtaskItem item : req.getSubtasks()) {
                if (item == null) {
                    continue;
                }
                String subTitle = Texts.trimToNull(item.getTitle());
                if (subTitle == null) {
                    continue;
                }
                Subtask s = new Subtask();
                s.setTaskId(id);
                s.setWorkspaceId(workspaceId);
                s.setTitle(Texts.cut(subTitle, 60));
                s.setDone(item.getDone() != null && item.getDone());
                s.setSortOrder(subCount);
                subtaskMapper.insert(s);
                subCount++;
            }
        }
        audit.log(userId, workspaceId, id, "create", subCount > 0
                ? ("恢复任务「" + t.getTitle() + "」（含 " + subCount + " 项子任务）" + (versionNote == null ? "" : "，" + versionNote))
                : ("创建任务「" + t.getTitle() + "」" + (versionNote == null ? "" : "（" + versionNote + "）")));
        log.info("创建工作项：id={} 项目={} 列={} 标题={}", id, t.getReqId(), t.getBoardColumn(),
                Texts.cut(t.getTitle(), 60));
        if (t.getOwnerUserId() != null && !t.getOwnerUserId().equals(userId)) {
            String actor = actorDisplayName(userId);
            notificationEvents.notifyWithMail(t.getOwnerUserId(), workspaceId,
                    UserNotificationPreferenceService.TASK_ASSIGNED,
                    "新任务指派：" + t.getTitle(), "任务「" + t.getTitle() + "」已指派给你", id, t.getReqId(),
                    actor + " 给你指派了工作项：" + t.getTitle(),
                    assignedMailBody(workspaceId, actor, t, "指派", null, null));
        }
        notifyTestOwner(userId, workspaceId, t, "测试任务：");
        if (t.getDemandId() != null) {
            demandCompletion.refreshCompletion(workspaceId, t.getDemandId());
        }
        publishProgress(userId, workspaceId, t);
        if (eventPublisher != null && !AiAgentTriggerService.isAiAction()) {
            eventPublisher.publishEvent(new AiAgentBusinessEvent(workspaceId, "task.changed", t.getReqId()));
        }
        return savedTaskResponse(userId, workspaceId, id);
    }

    /**
     * 复制工作项：字段与关联原样复用，流转状态、进度、循环、阻塞与评论/附件/工时等子记录不复制。
     * 新工作项固定从「待处理」开始，避免把已完成/测试中的状态静默复制出来。
     */
    @Transactional
    public Task copy(String userId, String workspaceId, String sourceId) {
        return copy(userId, workspaceId, sourceId, null);
    }

    @Transactional
    public Task copy(String userId, String workspaceId, String sourceId, String titleOverride) {
        Task src = support.require(workspaceId, sourceId);
        TaskSaveRequest req = new TaskSaveRequest();
        req.setTitle(Texts.trimToNull(titleOverride) == null
                ? copyTitle(src.getTitle()) : Texts.cut(titleOverride.trim(), 60));
        req.setDescription(src.getDescription());
        req.setPriority(src.getPriority());
        req.setOwner(src.getOwner());
        req.setOwnerUserId(src.getOwnerUserId());
        req.setTestOwner(src.getTestOwner());
        req.setTestOwnerUserId(src.getTestOwnerUserId());
        req.setCategoryId(src.getCategoryId());
        req.setBoardColumn(Consts.COL_BACKLOG);
        req.setStartDate(src.getStartDate());
        req.setDueDate(src.getDueDate());
        req.setReqId(src.getReqId());
        req.setReqDocId(src.getReqDocId());
        req.setBranchId(src.getBranchId());
        req.setItemType(src.getItemType());
        req.setEpicId(src.getEpicId());
        req.setDemandId(src.getDemandId());
        req.setIsMilestone(src.getIsMilestone());
        req.setEstimateMinutes(src.getEstimateMinutes());
        req.setTestEstimateMinutes(src.getTestEstimateMinutes());
        req.setTags(support.tagNames(workspaceId, sourceId));
        if ("bug".equals(src.getItemType())) {
            req.setSeverity(src.getSeverity());
            req.setEnvironment(src.getEnvironment());
            req.setReproduceSteps(src.getReproduceSteps());
            req.setFoundVersionId(src.getFoundVersionId());
            // 回归状态属于流转事实，新缺陷从待回归开始
            req.setRegressionStatus("pending");
        }
        Task copy = create(userId, workspaceId, req);
        audit.log(userId, workspaceId, copy.getId(), "copy",
                Texts.cut("复制自「" + src.getTitle() + "」（" + src.getId() + "）", 250));
        return copy;
    }

    /** 标题上限 60，「（副本）」占 4 字 */
    private String copyTitle(String title) {
        String base = Texts.trimToNull(title);
        return base == null ? "未命名工作项（副本）" : Texts.cut(base, 56) + "（副本）";
    }

    private void publishProgress(String userId, String workspaceId, Task task) {
        if (eventPublisher == null) {
            return;
        }        try {
            eventPublisher.publishEvent(new TaskProgressedEvent(workspaceId, userId,
                    task.getId(), task.getReqId(), task.getBoardColumn()));
        } catch (Exception e) {
            log.warn("工作项进度事件发布失败：task={}", task.getId(), e);
        }
    }

    @Transactional
    public Task update(String userId, String workspaceId, String id, TaskSaveRequest req) {
        Task observed = support.require(workspaceId, id);
        String demandProject = demandProject(workspaceId, req.getDemandId());
        lockBindingProjects(workspaceId, observed, req, demandProject);
        Task old = scopeLock.lockTask(workspaceId, id);
        if (old.getDeletedAt() != null) {
            throw AppException.notFound("任务不存在");
        }
        if (!Objects.equals(observed.getReqId(), old.getReqId())) {
            throw new AppException(409, "任务所属项目已变化，请刷新后重试");
        }
        projectAccess.assertViewTask(workspaceId, userId, old);
        projectAccess.assertWriteForUpdate(workspaceId, userId, old.getReqId());
        Task t = new Task();
        t.setId(id);
        t.setWorkspaceId(workspaceId);
        // applyRequest 需要原项目快照判定历史负责人绑定是否保持不变。
        t.setReqId(old.getReqId());
        t.setTestOwnerUserId(old.getTestOwnerUserId());
        t.setTestOwner(old.getTestOwner());
        t.setTestRequestedAt(old.getTestRequestedAt());
        /* 已取消的工作项仍可编辑标题 / 负责人等字段：客户端没传列时保持在终态，
           否则会回落待处理、把一张取消卡悄悄复活 */
        if (Consts.COL_CANCELED.equals(old.getBoardColumn()) && req.getBoardColumn() == null) {
            req.setBoardColumn(Consts.COL_CANCELED);
        }
        applyRequest(userId, workspaceId, t, req, old.getOwnerUserId(), old.getDemandId(),
                old.getBoardColumn(), old.getReqDocId());
        applyTestOwner(workspaceId, t, req, old);
        projectAccess.assertWriteForUpdate(workspaceId, userId, t.getReqId());
        /* 旧客户端 / 快捷编辑没传里程碑时保留原值，避免被默认值清掉 */
        if (req.getIsMilestone() == null) {
            t.setIsMilestone(old.getIsMilestone());
            if (Boolean.TRUE.equals(old.getIsMilestone())) {
                LocalDate day = t.getStartDate() != null ? t.getStartDate() : t.getDueDate();
                if (day != null) {
                    t.setStartDate(day);
                    t.setDueDate(day);
                }
            }
        }
        t.setRecurType(old.getRecurType());
        if (req.getRecurType() != null) {
            t.setRecurType(Texts.trimToNull(req.getRecurType()));
        }
        t.setRecurNextId(old.getRecurNextId());
        boolean remindChanged = !sameMinute(old.getRemindAt(), req.getRemindAt());
        t.setRemindAt(req.getRemindAt());
        t.setRemindSent(remindChanged || old.getRemindSent() == null ? Boolean.FALSE : old.getRemindSent());

        List<String> oldTags = support.tagNames(workspaceId, id);
        boolean columnChanged = !old.getBoardColumn().equals(t.getBoardColumn());
        /* T0.5：编辑未传类型/归属时保留原值（与里程碑同一保留语义） */
        if (req.getItemType() == null) {
            t.setItemType(old.getItemType() == null ? "task" : old.getItemType());
        }
        if (req.getEpicId() == null) {
            t.setEpicId(old.getEpicId());
        }
        /* 目标类型是 Epic 时不保留旧归属（Epic 只作一层聚合） */
        if ("epic".equals(t.getItemType())) {
            t.setEpicId(null);
        }
        /* 关联需求池需求：未传保留原值；换了项目后旧需求自动失效（与版本绑定同一语义） */
        if (req.getDemandId() == null) {
            t.setDemandId(old.getDemandId());
        }
        /* 任务换项目才让旧需求失效；项目没变时，存量跨项目关联（项目集拆分遗留）原样保留，
           不能因为需求项目与任务项目不同就在普通保存里被悄悄解绑 */
        if (t.getDemandId() != null) {
            Demand demand = taskMapper.selectDemandForScope(workspaceId, t.getDemandId());
            boolean projectChanged = !Objects.equals(old.getReqId(), t.getReqId());
            if (demand == null || !workspaceId.equals(demand.getWorkspaceId())
                    || (projectChanged && !Objects.equals(demand.getReqId(), t.getReqId()))) {
                t.setDemandId(null);
            }
        }
        if (req.getDemandId() != null) {
            assertDemandProjectUnchanged(workspaceId, t.getDemandId(), demandProject);
        }
        validateNewDemandLink(workspaceId, old, t);
        if (!Objects.equals(old.getReqId(), t.getReqId())) {
            if (!taskMapper.selectTaskRecordIdsForScope(workspaceId, id).isEmpty()) {
                throw AppException.badRequest("任务已有正式发布记录，不能改变项目；执行状态仍可独立调整");
            }
            if ("epic".equals(old.getItemType()) && "epic".equals(t.getItemType())
                    && !taskMapper.selectEpicChildIdsForScope(workspaceId, id).isEmpty()) {
                throw AppException.badRequest("史诗仍有子任务（含回收站），不能单独移动到其他项目");
            }
        }
        /* 保留的 Epic 归属失效时自动解除：换了项目 / Epic 被删或改了类型（与版本绑定同一语义，不阻断保存） */
        if (t.getEpicId() != null) {
            Task epic = taskMapper.selectById(t.getEpicId());
            if (epic == null || !workspaceId.equals(epic.getWorkspaceId()) || epic.getDeletedAt() != null
                    || !"epic".equals(epic.getItemType())
                    || !Objects.equals(epic.getReqId(), t.getReqId())) {
                t.setEpicId(null);
            }
        }
        String moveSuffix = null;
        t.setTestStartedAt(old.getTestStartedAt());
        t.setTestFinishedAt(old.getTestFinishedAt());
        if (columnChanged) {
            t.setSortOrder(taskMapper.maxSortOrder(workspaceId, t.getBoardColumn()) + SORT_STEP);
            if (Consts.COL_DONE.equals(t.getBoardColumn())) {
                t.setCompletedAt(LocalDateTime.now().withSecond(0).withNano(0));
            } else {
                t.setCompletedAt(null);
            }
            workflow.applyTestTransition(t, old.getBoardColumn(), t.getBoardColumn(),
                    workspaceId, userId, true);
            /* 流转校验 + 计时联动：完成停表+接力 / 进入可计时列开表 / 进入不可计时列停表（与拖拽 move 同一口径） */
            moveSuffix = workflow.beforeEditColumnChange(userId, workspaceId, id, old.getBoardColumn(),
                    t.getBoardColumn(), req.getMoveReason(), Boolean.TRUE.equals(req.getForce()),
                    Boolean.TRUE.equals(t.getBlocked()), t.getItemType());
        } else {
            t.setSortOrder(old.getSortOrder());
            t.setCompletedAt(old.getCompletedAt());
        }
        /* 缺陷专属字段：未传保留原值；类型改为非缺陷时一并清空 */
        applyDefectFields(workspaceId, t, req, old);
        List<String> changes = audit.diffParts(workspaceId, old, t, oldTags, req.getTags());
        /* 版本调整独立结构化审计：null 保留，空串解除；跨项目旧绑定须显式调整。 */
        applyVersionBinding(userId, workspaceId, t, old, req, changes);
        logDemandChange(userId, workspaceId, old, t);
        /* 阻塞停表：标记阻塞时停止该任务上所有人的运行中计时，但保留已记录工时 */
        boolean becameBlocked = !Boolean.TRUE.equals(old.getBlocked()) && Boolean.TRUE.equals(t.getBlocked());
        if (becameBlocked) {
            timeLogService.closeRunningForTask(workspaceId, id, userId, "任务被阻塞");
        }
        t.setUpdatedAt(req.getOldUpdatedAt() == null ? old.getUpdatedAt() : req.getOldUpdatedAt());
        t.setVersionCheck(t.getUpdatedAt() != null);
        /* 编号是项目内序号：换项目重新取号，改类型不换号。
           存量未取号的行（sql/82 先于后端上线时创建的）在这次保存里补号。 */
        boolean renumber = !Objects.equals(old.getReqId(), t.getReqId()) || old.getItemNo() == null;
        t.setItemNo(old.getItemNo());
        int updatedRows = renumber ? TaskSupport.updateWithNo(taskMapper, t) : taskMapper.update(t);
        if (updatedRows != 1) {
            throw new AppException(409, "任务已被其他人修改，请刷新后重新编辑");
        }
        /* 编辑时新粘贴的图片同样是草稿，保存成功后按正文引用认领（已认领的返回 0，不影响） */
        if (attachments != null) {
            attachments.claimDraftImages(userId, workspaceId, id, t.getDescription());
        }
        if (!Objects.equals(old.getReqId(), t.getReqId())) {
            log.info("工作项换项目：id={} {}→{}（操作人 {}）", id, old.getReqId(), t.getReqId(), userId);
        }
        if (renumber) {
            String before = Nos.workItem(old.getItemNo());
            String after = Nos.workItem(t.getItemNo());
            if (!after.isEmpty() && !after.equals(before)) {
                changes.add("编号 " + (before.isEmpty() ? "未取号" : before) + "→" + after);
            }
        }
        /* Epic 改成其他类型时，其下子任务一并解除归属，避免悬空的 epic_id */
        if ("epic".equals(old.getItemType()) && !"epic".equals(t.getItemType())) {
            int cleared = taskMapper.clearEpicChildren(workspaceId, id);
            if (cleared > 0) {
                changes.add("解除 " + cleared + " 项子任务的史诗归属");
            }
        }
        // 先落最终标签，再派生下一次任务：保证循环任务的后续任务继承本次保存后的标签
        support.saveTags(workspaceId, id, req.getTags());
        /* 完成归档 / 取消完成撤档 / 循环派生 / 移动日志都在流程服务里 */
        workflow.afterEditColumnChange(userId, workspaceId, t, old.getBoardColumn(), moveSuffix);
        if (!changes.isEmpty() || columnChanged) {
            StringBuilder summary = new StringBuilder();
            if (columnChanged) {
                summary.append("列 ").append(old.getBoardColumn()).append("→").append(t.getBoardColumn());
            }
            if (!changes.isEmpty()) {
                if (summary.length() > 0) {
                    summary.append("；");
                }
                summary.append(String.join("；", changes));
            }
            log.info("编辑工作项：id={} 项目={} 变更=[{}]（操作人 {}）",
                    id, t.getReqId(), Texts.cut(summary.toString(), 200), userId);
        }
        if (!changes.isEmpty()) {
            String detail = Texts.cut("更新任务「" + t.getTitle() + "」：" + String.join("；", changes), 250);
            if (!audit.logUpdateChange(userId, workspaceId, id, detail, old, t, oldTags, req.getTags())) {
                audit.log(userId, workspaceId, id, "update", detail);
            }
        }
        boolean ownerChanged = !Objects.equals(old.getOwnerUserId(), t.getOwnerUserId());
        if (ownerChanged && t.getOwnerUserId() != null && !t.getOwnerUserId().equals(userId)) {
            // 同一次保存即使还改了标题、日期等，也只合并为一条负责人变更通知。
            String actor = actorDisplayName(userId);
            notificationEvents.notifyWithMail(t.getOwnerUserId(), workspaceId,
                    UserNotificationPreferenceService.TASK_ASSIGNED,
                    "任务负责人变更：" + t.getTitle(), "任务「" + t.getTitle() + "」已指派给你", id, t.getReqId(),
                    actor + " 把「" + t.getTitle() + "」转派给你",
                    assignedMailBody(workspaceId, actor, t, "转派",
                            creatorDisplayName(old.getCreatedByUserId()), old.getCreatedAt()));
        } else if (!ownerChanged && (columnChanged || !changes.isEmpty()) && t.getOwnerUserId() != null
                && !t.getOwnerUserId().equals(userId)) {
            // 同一次保存即使还改了标题、日期等，也只合并为一条通知（改列与字段变更同样合并）。
            String detail = Texts.cut(String.join("；", changes), 400);
            if (columnChanged) {
                String move = "从「" + support.columnName(workspaceId, old.getBoardColumn()) + "」移动到「"
                        + support.columnName(workspaceId, t.getBoardColumn()) + "」";
                detail = changes.isEmpty() ? move : move + "；" + detail;
            }
            notificationEvents.notifyActor(userId, t.getOwnerUserId(), workspaceId,
                    UserNotificationPreferenceService.TASK_UPDATED,
                    "任务更新：" + t.getTitle(), detail, id, t.getReqId());
        }
        boolean testOwnerChanged = !Objects.equals(old.getTestOwnerUserId(), t.getTestOwnerUserId());
        if (testOwnerChanged) {
            notifyTestOwner(userId, workspaceId, t, "测试负责人变更：");
        } else if (columnChanged && (Consts.COL_TEST.equals(t.getBoardColumn())
                || Consts.COL_TESTING.equals(t.getBoardColumn()))) {
            notifyTestOwner(userId, workspaceId, t, "测试任务：");
        }
        /* 改列 / 换需求 / 改标题都会影响需求完成判定，旧需求与新需求各判一次 */
        demandCompletion.refreshCompletion(workspaceId, old.getDemandId());
        if (!Objects.equals(old.getDemandId(), t.getDemandId())) {
            demandCompletion.refreshCompletion(workspaceId, t.getDemandId());
        }
        if (eventPublisher != null && !AiAgentTriggerService.isAiAction()) {
            eventPublisher.publishEvent(new AiAgentBusinessEvent(workspaceId, "task.changed", t.getReqId()));
        }
        return savedTaskResponse(userId, workspaceId, id);
    }

    /**
     * 只把一条已存在的需求绑定到工作项（AI 助手「新建需求并绑定」用）。
     * 不走整单 update：未提交的标题、负责人、标签等字段保持原值；
     * 权限、可见范围、需求状态与审计口径与详情保存一致。
     */
    @Transactional
    public Task bindDemand(String userId, String workspaceId, String taskId, String demandId) {
        String tid = Texts.trimToNull(taskId);
        if (tid == null) {
            throw AppException.badRequest("请先选择要绑定的工作项");
        }
        String did = Texts.trimToNull(demandId);
        if (did == null) {
            throw AppException.badRequest("请先选择要绑定的需求");
        }
        Demand demand = demandMapper.selectById(did);
        if (demand == null || !workspaceId.equals(demand.getWorkspaceId())
                || (demand.getReqId() != null && !projectAccess.canView(workspaceId, userId, demand.getReqId()))) {
            throw AppException.notFound("需求不存在或你没有访问权限");
        }
        Task old = scopeLock.lockTask(workspaceId, tid);
        if (old == null || old.getDeletedAt() != null) {
            throw AppException.notFound("任务不存在");
        }
        projectAccess.assertViewTask(workspaceId, userId, old);
        projectAccess.assertWriteForUpdate(workspaceId, userId, old.getReqId());
        if (demand.getId().equals(old.getDemandId())) {
            return savedTaskResponse(userId, workspaceId, tid);
        }
        if (Texts.trimToNull(old.getReqId()) == null) {
            throw AppException.badRequest("工作项还没有所属项目，无法绑定需求");
        }
        if (!old.getReqId().equals(demand.getReqId())) {
            throw AppException.badRequest("所选需求不属于该项目");
        }
        if (demandLinkBlocked(demand)) {
            throw AppException.badRequest("已关闭或已完成的需求不能新建关联任务");
        }
        String beforeDemandId = old.getDemandId();
        if (taskMapper.bindDemand(workspaceId, tid, demand.getId()) != 1) {
            throw new AppException(409, "任务已被其他人修改，请刷新后重试");
        }
        Task after = new Task();
        after.setId(tid);
        after.setDemandId(demand.getId());
        logDemandChange(userId, workspaceId, old, after);
        audit.log(userId, workspaceId, tid, "update",
                "更新任务「" + old.getTitle() + "」：关联需求「" + demand.getTitle() + "」");
        demandCompletion.refreshCompletion(workspaceId, demand.getId());
        if (beforeDemandId != null && !beforeDemandId.equals(demand.getId())) {
            demandCompletion.refreshCompletion(workspaceId, beforeDemandId);
        }
        if (eventPublisher != null && !AiAgentTriggerService.isAiAction()) {
            eventPublisher.publishEvent(new AiAgentBusinessEvent(workspaceId, "task.changed", old.getReqId()));
        }
        return savedTaskResponse(userId, workspaceId, tid);
    }

    /**
     * 文档阅读页「推荐关联」：把工作项关联到当前文档，只改 req_doc_id，不覆盖其它字段。
     * 文档须在本项目或同一项目集内；已挂到其它文档的工作项拒绝，避免悄悄改掉原关联。
     */
    @Transactional
    public Task bindReqDoc(String userId, String workspaceId, String docId, String taskId) {
        String did = Texts.trimToNull(docId);
        String tid = Texts.trimToNull(taskId);
        if (did == null || tid == null) {
            throw AppException.badRequest("缺少要关联的工作项");
        }
        RequirementDoc doc = requirementDocMapper.selectById(did);
        if (doc == null || !workspaceId.equals(doc.getWorkspaceId()) || doc.getDeletedAt() != null) {
            throw AppException.notFound("文档不存在：" + did);
        }
        Task old = scopeLock.lockTask(workspaceId, tid);
        if (old == null || old.getDeletedAt() != null) {
            throw AppException.notFound("任务不存在");
        }
        projectAccess.assertViewTask(workspaceId, userId, old);
        projectAccess.assertWriteForUpdate(workspaceId, userId, old.getReqId());
        if (did.equals(Texts.trimToNull(old.getReqDocId()))) {
            return savedTaskResponse(userId, workspaceId, tid);
        }
        if (Texts.trimToNull(old.getReqId()) == null) {
            throw AppException.badRequest("工作项还没有所属项目，无法关联文档");
        }
        Requirement taskProject = reqMapper.selectById(old.getReqId());
        Requirement docProject = doc.getReqId() == null ? null : reqMapper.selectById(doc.getReqId());
        if (!projectAccess.canReferenceDoc(workspaceId, userId, taskProject, docProject)) {
            throw AppException.badRequest("所选文档不在本项目集内，或你无权访问");
        }
        if (Texts.trimToNull(old.getReqDocId()) != null) {
            throw AppException.conflict("该工作项已关联其他文档，请在工作项详情中调整关联文档");
        }
        if (taskMapper.bindReqDoc(workspaceId, tid, did) != 1) {
            throw new AppException(409, "任务已被其他人修改，请刷新后重试");
        }
        audit.log(userId, workspaceId, tid, "update",
                "更新任务「" + old.getTitle() + "」：关联文档「" + doc.getTitle() + "」");
        if (eventPublisher != null && !AiAgentTriggerService.isAiAction()) {
            eventPublisher.publishEvent(new AiAgentBusinessEvent(workspaceId, "task.changed", old.getReqId()));
        }
        return savedTaskResponse(userId, workspaceId, tid);
    }

    /**
     * 需求详情「关联已有工作项」：把所选同项目工作项批量改绑到当前需求。
     * 已关联本需求的跳过；原关联其他需求的会改绑并同时重算新旧需求的完成状态。
     */
    @Transactional
    public java.util.Map<String, Object> bindDemandTasks(String userId, String workspaceId,
                                                         String demandIdRaw, DemandTaskBindRequest body) {
        String did = Texts.trimToNull(demandIdRaw);
        Demand demand = did == null ? null : demandMapper.selectById(did);
        if (demand == null || !workspaceId.equals(demand.getWorkspaceId())
                || (demand.getReqId() != null && !projectAccess.canView(workspaceId, userId, demand.getReqId()))) {
            throw AppException.notFound("需求不存在或你没有访问权限");
        }
        java.util.LinkedHashSet<String> selected = new java.util.LinkedHashSet<String>();
        if (body != null && body.getTaskIds() != null) {
            for (String raw : body.getTaskIds()) {
                String tid = Texts.trimToNull(raw);
                if (tid != null) {
                    selected.add(tid);
                }
            }
        }
        if (selected.isEmpty()) {
            throw AppException.badRequest("请选择要关联的工作项");
        }
        if (selected.size() > MAX_LINK_TASKS) {
            throw AppException.badRequest("单次最多关联 " + MAX_LINK_TASKS + " 个工作项");
        }
        String demandProject = Texts.trimToNull(demand.getReqId());
        if (demandProject == null) {
            throw AppException.badRequest("需求还没有所属项目，无法关联工作项");
        }
        if (demandLinkBlocked(demand)) {
            throw AppException.badRequest("已关闭或已完成的需求不能新建关联任务");
        }
        java.util.Set<String> oldDemandIds = new java.util.LinkedHashSet<String>();
        int added = 0;
        int skipped = 0;
        for (String tid : selected) {
            Task old = scopeLock.lockTask(workspaceId, tid);
            if (old == null || old.getDeletedAt() != null) {
                throw AppException.badRequest("所选工作项不存在或已删除，请刷新后重试");
            }
            projectAccess.assertViewTask(workspaceId, userId, old);
            projectAccess.assertWriteForUpdate(workspaceId, userId, old.getReqId());
            if (demand.getId().equals(old.getDemandId())) {
                skipped++;
                continue;
            }
            if (Texts.trimToNull(old.getReqId()) == null) {
                throw AppException.badRequest("工作项「" + old.getTitle() + "」还没有所属项目，无法关联需求");
            }
            if (!old.getReqId().equals(demandProject)) {
                throw AppException.badRequest("工作项「" + old.getTitle() + "」不属于需求所在项目");
            }
            if (taskMapper.bindDemand(workspaceId, tid, demand.getId()) != 1) {
                throw new AppException(409, "工作项「" + old.getTitle() + "」已被其他人修改，请刷新后重试");
            }
            Task after = new Task();
            after.setId(tid);
            after.setDemandId(demand.getId());
            logDemandChange(userId, workspaceId, old, after);
            audit.log(userId, workspaceId, tid, "update",
                    "更新任务「" + old.getTitle() + "」：关联需求「" + demand.getTitle() + "」");
            if (Texts.trimToNull(old.getDemandId()) != null) {
                oldDemandIds.add(old.getDemandId());
            }
            added++;
        }
        if (added > 0) {
            demandCompletion.refreshCompletion(workspaceId, demand.getId());
            for (String oldId : oldDemandIds) {
                if (!oldId.equals(demand.getId())) {
                    demandCompletion.refreshCompletion(workspaceId, oldId);
                }
            }
            if (eventPublisher != null && !AiAgentTriggerService.isAiAction()) {
                eventPublisher.publishEvent(new AiAgentBusinessEvent(workspaceId, "task.changed", demandProject));
            }
        }
        java.util.Map<String, Object> out = new java.util.LinkedHashMap<String, Object>();
        out.put("added", added);
        out.put("skipped", skipped);
        return out;
    }

    private static boolean demandLinkBlocked(Demand demand) {
        return demand != null && ("closed".equals(demand.getStatus()) || "done".equals(demand.getStatus())
                || "canceled".equals(demand.getStatus()) || "rej".equals(demand.getStatus()));
    }

    /**
     * 关联治理撤销：需求与负责人一起恢复到批次记录的前值（两者都可为空）。
     * 不走整单 update —— 该接口无法把需求清空，也会把未提交字段一并回写；
     * 权限、锁与审计口径与详情保存一致，需求完成状态对前后两个需求各重算一次。
     */
    @Transactional
    public void restoreGovernance(String userId, String workspaceId, String taskId,
                                  String demandId, String ownerUserId, String ownerName) {
        Task old = scopeLock.lockTask(workspaceId, taskId);
        if (old == null || old.getDeletedAt() != null) {
            throw AppException.notFound("任务不存在");
        }
        projectAccess.assertViewTask(workspaceId, userId, old);
        projectAccess.assertWriteForUpdate(workspaceId, userId, old.getReqId());
        String beforeDemand = old.getDemandId();
        if (taskMapper.restoreGovernanceFields(workspaceId, taskId, Texts.trimToNull(demandId),
                Texts.trimToNull(ownerUserId), Texts.trimToNull(ownerName)) != 1) {
            throw new AppException(409, "任务已被其他人修改，请刷新后重试");
        }
        Task after = new Task();
        after.setId(taskId);
        after.setDemandId(demandId);
        logDemandChange(userId, workspaceId, old, after);
        audit.log(userId, workspaceId, taskId, "update",
                "撤销关联治理写入：「" + old.getTitle() + "」");
        demandCompletion.refreshCompletion(workspaceId, beforeDemand);
        if (!Objects.equals(beforeDemand, Texts.trimToNull(demandId))) {
            demandCompletion.refreshCompletion(workspaceId, Texts.trimToNull(demandId));
        }
        if (eventPublisher != null && !AiAgentTriggerService.isAiAction()) {
            eventPublisher.publishEvent(new AiAgentBusinessEvent(workspaceId, "task.changed", old.getReqId()));
        }
    }

    /** 保存响应与详情一致：读取落库后的绑定，并按最终项目/负责人重新计算发布权限。 */
    private Task savedTaskResponse(String userId, String workspaceId, String id) {
        Task result = taskMapper.selectById(id);
        if (result == null) {
            return null;
        }
        result.setTags(support.tagNames(workspaceId, id));
        versionTaskMapper.enrichTasks(workspaceId, java.util.Collections.singletonList(result));
        publications.enrichTasks(workspaceId, java.util.Collections.singletonList(result));
        return result;
    }

    private void applyRequest(String userId, String workspaceId, Task t, TaskSaveRequest req,
                              String oldOwnerUserId, String oldDemandId, String oldColumn,
                              String oldReqDocId) {
        String oldProjectId = t.getReqId();
        t.setTitle(req.getTitle().trim());
        t.setDescription(HtmlSanitizer.taskDescription(Texts.trimToNull(req.getDescription())));
        t.setPriority(req.getPriority() == null ? "P2" : req.getPriority());
        String owner = Texts.trimToNull(req.getOwner());
        if (owner != null) {
            // 负责人拼接进筛选参数（逗号分隔），不允许含逗号
            owner = owner.replace(',', ' ').replace('，', ' ').trim();
        }
        /* N-2 身份绑定：给了账号ID就以账号为准，并用其当前显示名补齐文本；
           只给文本（含"非成员"历史值）时不绑定账号，保持向后兼容。 */
        String ownerUserId = Texts.trimToNull(req.getOwnerUserId());
        if (ownerUserId != null) {
            AppUser ou = userMapper.selectById(ownerUserId);
            if (ou == null) {
                throw AppException.badRequest("负责人账号不存在：" + ownerUserId);
            }
            t.setOwnerUserId(ownerUserId);
            if (owner == null || owner.isEmpty()) {
                owner = ou.getDisplayName();
            }
        } else {
            t.setOwnerUserId(null);
        }
        /* 新建时未指定负责人默认由创建人负责；缺陷例外——提单人通常是测试，
           开发负责人留空等待认领，否则会把测试人员写成开发负责人。
           编辑时明确清空（owner/ownerUserId 都为空）则保持「未分配」，不能再回落创建人，
           否则用户点「未分配」会被悄悄改成操作者本人。oldColumn 为 null 仅新建路径会出现。 */
        boolean creating = oldColumn == null;
        boolean creatingBug = creating && "bug".equals(Texts.trimToNull(req.getItemType()));
        if (owner == null || owner.isEmpty()) {
            if (creatingBug) {
                t.setOwner("");
                t.setOwnerUserId(null);
            } else {
                t.setOwner(creating ? defaultOwner(userId) : "");
                if (creating) {
                    // 「由我负责」要和新项目一样真正绑定到创建人账号，而不只是一段显示名文本
                    t.setOwnerUserId(userId);
                }
            }
        } else {
            t.setOwner(Texts.cut(owner, 32));
        }
        t.setBoardColumn(req.getBoardColumn() == null ? Consts.COL_BACKLOG : req.getBoardColumn());
        /* 终态「已取消」不能由表单写入：唯一合法情形是原列也是 canceled（编辑已取消卡的字段），
           其余一律拒绝，避免绕过取消动作直接造出没有原因 / 说明的终态 */
        boolean keepCanceled = Consts.COL_CANCELED.equals(t.getBoardColumn())
                && Consts.COL_CANCELED.equals(oldColumn);
        if (!keepCanceled) {
            support.validateColumn(workspaceId, t.getBoardColumn());
        }
        /* 开始日期：日历按 [startDate, dueDate] 区间逐日展示；为空则只在截止日出现 */
        if (req.getStartDate() != null && req.getDueDate() != null
                && req.getStartDate().isAfter(req.getDueDate())) {
            throw AppException.badRequest("开始日期不能晚于截止日期");
        }
        t.setStartDate(req.getStartDate());
        t.setDueDate(req.getDueDate());
        /* 里程碑是单日节点：只给了一端就补另一端；两端都给时以开始日为准 */
        if (Boolean.TRUE.equals(req.getIsMilestone())) {
            LocalDate milestoneDay = t.getStartDate() != null ? t.getStartDate() : t.getDueDate();
            if (milestoneDay != null) {
                t.setStartDate(milestoneDay);
                t.setDueDate(milestoneDay);
            }
        }
        String reqId = Texts.trimToNull(req.getReqId());
        Requirement taskProject = null;
        if (reqId != null) {
            taskProject = reqMapper.selectById(reqId);
            if (taskProject == null || !workspaceId.equals(taskProject.getWorkspaceId())) {
                throw AppException.badRequest("所属项目不存在：" + reqId);
            }
        }
        t.setReqId(reqId);
        /* 模块挂在项目下：必须属于任务所选项目。
           null = 调用方未提供，沿用项目第一个模块（兼容旧客户端与导入）；
           空串 = 明确选择「未指定」，不再回落第一项 */
        String rawCategory = req.getCategoryId();
        if (rawCategory == null) {
            t.setCategoryId(defaultCategory(workspaceId, reqId));
        } else {
            String categoryId = rawCategory.trim();
            if (categoryId.isEmpty()) {
                t.setCategoryId("");
            } else {
                Category cat = categoryMapper.selectById(workspaceId, categoryId);
                if (cat == null) {
                    throw AppException.badRequest("分类不存在：" + categoryId);
                }
                if (reqId == null || !reqId.equals(cat.getProjectId())) {
                    throw AppException.badRequest("分类不属于该项目");
                }
                t.setCategoryId(categoryId);
            }
        }
        /* 关联文档：必须存在、同空间，且属于任务所选项目或同一项目集内的项目。
           引用只记录文档 id，不改变任务所属项目。
           编辑时若关联未变，不按当前查看者的读权限重新校验：跨项目引用可能来自他人，
           能改任务不代表能读文档，普通保存不应把关联悄悄摘掉或直接报错。
           项目没变时原样保留（含文档在回收站的情况，恢复后继续可用）；
           只有换项目 / 转为无项目导致原引用不再合法时才自动解除。 */
        String reqDocId = Texts.trimToNull(req.getReqDocId());
        if (reqDocId != null) {
            boolean unchangedRef = reqDocId.equals(Texts.trimToNull(oldReqDocId));
            boolean projectChanged = !java.util.Objects.equals(oldProjectId, reqId);
            if (unchangedRef) {
                if (projectChanged) {
                    RequirementDoc doc = requirementDocMapper.selectByIdAny(reqDocId);
                    boolean keep = reqId != null && doc != null
                            && workspaceId.equals(doc.getWorkspaceId());
                    if (keep) {
                        Requirement docProject = reqMapper.selectById(doc.getReqId());
                        keep = projectAccess.canReferenceDoc(workspaceId, userId, taskProject, docProject);
                    }
                    if (!keep) {
                        reqDocId = null;
                    }
                }
            } else {
                if (reqId == null) {
                    throw AppException.badRequest("请先选择所属项目，再关联文档");
                }
                RequirementDoc doc = requirementDocMapper.selectById(reqDocId);
                if (doc == null || !workspaceId.equals(doc.getWorkspaceId())) {
                    throw AppException.badRequest("所选文档不存在：" + reqDocId);
                }
                Requirement docProject = reqMapper.selectById(doc.getReqId());
                if (!projectAccess.canReferenceDoc(workspaceId, userId, taskProject, docProject)) {
                    throw AppException.badRequest("所选文档不在本项目集内，或你无权访问");
                }
            }
        }
        t.setReqDocId(reqDocId);
        /* 关联分支：空间级分支池，只校验存在性与同空间（分支不绑项目，换项目不影响关联） */
        String branchId = Texts.trimToNull(req.getBranchId());
        if (branchId != null) {
            DevBranch br = devBranchMapper.selectById(branchId);
            if (br == null || !workspaceId.equals(br.getWorkspaceId())) {
                throw AppException.badRequest("所选分支不存在：" + branchId);
            }
        }
        t.setBranchId(branchId);
        t.setProgress(req.getProgress() == null ? 0 : Math.max(0, Math.min(100, req.getProgress())));
        t.setIsMilestone(Boolean.TRUE.equals(req.getIsMilestone()));
        /* 预估耗时：0 与空等价，都表示"没估过"，不要存 0 去污染系数计算 */
        Integer est = req.getEstimateMinutes();
        t.setEstimateMinutes(est == null || est <= 0 ? null : est);
        /* 测试预估：同一套"0 与空等价"规则，只服务测试身份负载 */
        Integer testEst = req.getTestEstimateMinutes();
        t.setTestEstimateMinutes(testEst == null || testEst <= 0 ? null : testEst);
        t.setNote(Texts.trimToNull(req.getNote()));
        t.setRemindAt(req.getRemindAt());
        /* N-1：提醒谁（默认仅负责人；未知值归一，避免脏数据进入通知链路） */
        String remindTarget = Texts.trimToNull(req.getRemindTarget());
        t.setRemindTarget("owner+admin".equals(remindTarget) ? "owner+admin" : "owner");
        /* N-4：阻塞 / 卡点（取消阻塞时一并清空原因与依赖） */
        boolean blocked = Boolean.TRUE.equals(req.getBlocked());
        String reason = Texts.trimToNull(req.getBlockedReason());
        t.setBlocked(blocked);
        t.setBlockedReason(blocked && reason != null ? Texts.cut(reason, 120) : null);
        String blockedBy = blocked ? Texts.trimToNull(req.getBlockedByTaskId()) : null;
        if (blockedBy != null) {
            /* 前置任务只认同空间、未删除的有效任务；失效引用静默清空，避免历史任务被锁死无法保存 */
            Task pre = taskMapper.selectById(blockedBy);
            if (blockedBy.equals(t.getId()) || pre == null
                    || !workspaceId.equals(pre.getWorkspaceId()) || pre.getDeletedAt() != null) {
                blockedBy = null;
            }
        }
        t.setBlockedByTaskId(blockedBy);
        /* T0.5 工作项类型：空=默认 task */
        String itemType = Texts.trimToNull(req.getItemType());
        t.setItemType(itemType == null ? "task" : itemType);
        /* 关联需求池需求：须同空间且属于任务所选项目；基于需求创建时未选项目则自动带上需求所在项目 */
        String demandId = Texts.trimToNull(req.getDemandId());
        if (demandId != null) {
            Demand demand = taskMapper.selectDemandForScope(workspaceId, demandId);
            if (demand == null || !workspaceId.equals(demand.getWorkspaceId())) {
                throw AppException.badRequest("关联需求不存在：" + demandId);
            }
            if (reqId == null) {
                /* 调用方漏传项目（候选未就绪就保存、快捷编辑）时不能按需求所属项目搬动任务：
                   原关联未变且任务已有项目，保持任务原项目；只有新建关联才自动带出需求项目 */
                boolean keepOldProject = oldProjectId != null && oldDemandId != null
                        && oldDemandId.equals(demandId);
                reqId = keepOldProject ? oldProjectId : demand.getReqId();
                if (reqId != null) {
                    Requirement targetProject = reqMapper.selectById(reqId);
                    if (targetProject == null || !workspaceId.equals(targetProject.getWorkspaceId())) {
                        throw AppException.badRequest("所属项目不存在：" + reqId);
                    }
                }
                t.setReqId(reqId);
                if (keepOldProject) {
                    log.debug("需求关联未变且未传项目：保持任务原项目 task={} project={}", t.getId(), reqId);
                }
            } else if (!reqId.equals(demand.getReqId())) {
                /* 存量跨项目关联（项目集拆分遗留）：保持原关联、且任务项目没变时放行；
                   新建关联、改选需求或同时换项目，仍要求需求属于任务所选项目 */
                boolean keepLegacyLink = oldDemandId != null && oldDemandId.equals(demandId)
                        && Objects.equals(reqId, oldProjectId);
                if (!keepLegacyLink) {
                    throw AppException.badRequest("所选需求池需求不属于该项目");
                }
                log.debug("保留存量跨项目需求关联：task={} demand={} 任务项目={} 需求项目={}",
                        t.getId(), demandId, reqId, demand.getReqId());
            }
            t.setDemandId(demandId);
        } else {
            t.setDemandId(null);
        }
        /* 负责人使用花名册同口径：非 viewer 且可见（read 也可选）。
           仅负责人和项目都未变化时保留已撤权/离开成员的历史绑定；文本负责人仍兼容。
           放在项目校验及需求联动之后，必须基于最终项目验证，不能用赋值前的 reqId。 */
        if (ownerUserId != null && (!Objects.equals(ownerUserId, oldOwnerUserId)
                || !Objects.equals(reqId, oldProjectId))) {
            WorkspaceMember target = memberMapper.selectMember(workspaceId, ownerUserId);
            if (target == null) throw AppException.badRequest("负责人不是该空间成员：" + ownerUserId);
            if (ProjectAccessService.isViewer(target.getRole())) {
                throw AppException.badRequest("空间查看者不能成为任务负责人");
            }
            if (reqId != null && !projectAccess.canView(workspaceId, ownerUserId, reqId)) {
                throw AppException.badRequest("负责人当前看不到目标项目");
            }
        }
        /* Epic 校验放在需求联动之后：需求可能把任务补到某个项目，归属必须与最终项目一致 */
        t.setEpicId(validateEpic(workspaceId, t, Texts.trimToNull(req.getEpicId())));
    }

    /** 缺陷专属字段：仅 item_type=bug 保留；未传=保持原值，空串=清空，换类型=整体清空。 */
    private void applyDefectFields(String workspaceId, Task t, TaskSaveRequest req, Task old) {
        if (!"bug".equals(t.getItemType())) {
            t.setSeverity(null);
            t.setEnvironment(null);
            t.setReproduceSteps(null);
            t.setFoundVersionId(null);
            t.setRegressionStatus(null);
            return;
        }
        String severity = Texts.trimToNull(req.getSeverity());
        if (severity == null && old != null) {
            severity = old.getSeverity();
        }
        if (severity == null) {
            throw AppException.badRequest("缺陷必须选择严重度");
        }
        /* 严重度允许空间自定义：只校验列宽，内置四档仍由前端预设提供 */
        if (severity.length() > 16) {
            throw AppException.badRequest("缺陷严重度不合法：" + severity);
        }
        t.setSeverity(severity);
        t.setEnvironment(defectText(req.getEnvironment(), old == null ? null : old.getEnvironment()));
        t.setReproduceSteps(defectText(req.getReproduceSteps(), old == null ? null : old.getReproduceSteps()));
        String foundVersion = req.getFoundVersionId();
        if (foundVersion == null && old != null) {
            foundVersion = old.getFoundVersionId();
        }
        foundVersion = Texts.trimToNull(foundVersion);
        if (foundVersion != null) {
            ProjectVersion found = versionMapper.selectById(foundVersion);
            if (found == null || !workspaceId.equals(found.getWorkspaceId())
                    || !versionCoversProject(workspaceId, found, t.getReqId())) {
                throw AppException.badRequest("发现版本不属于任务所属项目");
            }
        }
        t.setFoundVersionId(foundVersion);
        String incoming = Texts.trimToNull(req.getRegressionStatus());
        if (incoming != null && !DefectMeta.isRegressionStatus(incoming)) {
            throw AppException.badRequest("回归状态不合法：" + incoming);
        }
        String current = old == null ? null : Texts.trimToNull(old.getRegressionStatus());
        /* 与旧值相同的回传视为「未修改」，仍按列流转自动推导；只有真正改过才当作显式覆盖 */
        boolean explicit = incoming != null && !incoming.equals(current);
        String regression = explicit ? incoming
                : DefectMeta.regressionForTransition(current,
                        old == null ? null : old.getBoardColumn(), t.getBoardColumn());
        if (Consts.COL_DONE.equals(t.getBoardColumn()) && !DefectMeta.REGRESSION_PASSED.equals(regression)) {
            if (explicit) {
                throw AppException.badRequest("缺陷进入已完成前需回归通过，请先将回归状态改为「回归通过」");
            }
            regression = DefectMeta.REGRESSION_PASSED;
        }
        if (!Consts.COL_DONE.equals(t.getBoardColumn())
                && DefectMeta.REGRESSION_PASSED.equals(regression) && explicit) {
            throw AppException.badRequest("回归已通过，请同时将任务状态改为「已完成」");
        }
        t.setRegressionStatus(regression);
    }

    private String defectText(String incoming, String oldValue) {
        if (incoming == null) {
            return oldValue;
        }
        return Texts.trimToNull(incoming);
    }

    private String defaultOwner(String userId) {
        AppUser u = userMapper.selectById(userId);
        return u == null || Texts.trimToNull(u.getDisplayName()) == null ? "我" : u.getDisplayName();
    }

    /** 测试负责人通知：不通知操作者本人，也不与开发负责人重复打扰。 */
    private void notifyTestOwner(String userId, String workspaceId, Task t, String prefix) {
        String tester = Texts.trimToNull(t.getTestOwnerUserId());
        if (tester == null || tester.equals(userId) || tester.equals(Texts.trimToNull(t.getOwnerUserId()))) {
            return;
        }
        notificationEvents.notifyActor(userId, tester, workspaceId, UserNotificationPreferenceService.TASK_ASSIGNED,
                prefix + t.getTitle(), "工作项「" + t.getTitle() + "」由你负责测试", t.getId(), t.getReqId());
    }

    /**
     * 测试负责人：与开发负责人相互独立，空=待领取。
     * 未提交该字段（null）表示不调整；空串表示清空回待领取，便于换人或退回队列。
     * 账号ID 是权威绑定，显示名只作快照；被指派人必须对最终项目有编辑权，
     * 否则会出现"看得见测试任务但改不动"的死锁。
     */
    private void applyTestOwner(String workspaceId, Task t, TaskSaveRequest req, Task old) {
        if (req.getTestOwnerUserId() == null) {
            return;
        }
        String testerId = Texts.trimToNull(req.getTestOwnerUserId());
        if (testerId == null) {
            t.setTestOwnerUserId(null);
            t.setTestOwner(null);
            return;
        }
        boolean unchanged = old != null && testerId.equals(old.getTestOwnerUserId())
                && Objects.equals(t.getReqId(), old.getReqId());
        if (unchanged) {
            t.setTestOwnerUserId(testerId);
            t.setTestOwner(old.getTestOwner());
            return;
        }
        WorkspaceMember member = memberMapper.selectMember(workspaceId, testerId);
        if (member == null) {
            throw AppException.badRequest("测试负责人不是该空间成员：" + testerId);
        }
        String name = Texts.trimToNull(member.getDisplayName());
        if (name == null) {
            name = Texts.trimToNull(member.getUsername());
        }
        if (!projectAccess.canWrite(workspaceId, testerId, t.getReqId())) {
            throw AppException.badRequest("测试负责人没有该项目的编辑权限：" + (name == null ? testerId : name));
        }
        t.setTestOwnerUserId(testerId);
        t.setTestOwner(name == null ? null : Texts.cut(name, 32));
    }

    /**
     * Epic 归属校验：只支持一层聚合——同空间、未删除、item_type=epic、
     * Epic 不能挂到其他 Epic 下、须与任务属于同一项目、不能形成循环归属。
     */
    private String validateEpic(String workspaceId, Task self, String epicId) {
        if (epicId == null) {
            return null;
        }
        if (epicId.equals(self.getId())) {
            throw AppException.badRequest("任务不能作为自己的史诗");
        }
        if ("epic".equals(self.getItemType())) {
            throw AppException.badRequest("史诗不能再挂到其他史诗下");
        }
        Task epic = taskMapper.selectById(epicId);
        if (epic == null || !workspaceId.equals(epic.getWorkspaceId()) || epic.getDeletedAt() != null) {
            throw AppException.badRequest("所属史诗不存在：" + epicId);
        }
        if (!"epic".equals(epic.getItemType())) {
            throw AppException.badRequest("所选任务不是史诗：" + epic.getTitle());
        }
        if (!Objects.equals(epic.getReqId(), self.getReqId())) {
            throw AppException.badRequest("史诗须与任务属于同一项目：" + epic.getTitle());
        }
        /* 历史数据可能已存在多级归属，沿祖先向上检查，防止 A→B→A 循环 */
        String cursor = epic.getEpicId();
        for (int depth = 0; cursor != null && depth < 32; depth++) {
            if (cursor.equals(self.getId())) {
                throw AppException.badRequest("不能形成循环的史诗归属");
            }
            Task parent = taskMapper.selectById(cursor);
            if (parent == null) {
                break;
            }
            cursor = parent.getEpicId();
        }
        return epicId;
    }

    /** 目标版本是否覆盖该项目：项目自有版本（req_id）或集级版本经 version_project 显式覆盖。 */
    private boolean versionCoversProject(String workspaceId, ProjectVersion version, String projectId) {
        if (version == null || projectId == null || !workspaceId.equals(version.getWorkspaceId())) {
            return false;
        }
        if (projectId.equals(version.getReqId())) {
            return true;
        }
        if (versionProjects == null) {
            return false;
        }
        List<String> covered = versionProjects.selectProjectIds(workspaceId, version.getId());
        return covered != null && covered.contains(projectId);
    }

    private void lockBindingProjects(String workspaceId, Task observed, TaskSaveRequest request, String demandProject) {
        java.util.Set<String> projects = new java.util.TreeSet<String>();
        if (observed != null && observed.getReqId() != null) projects.add(observed.getReqId());
        if (Texts.trimToNull(request.getReqId()) != null) projects.add(Texts.trimToNull(request.getReqId()));
        if (demandProject != null) projects.add(demandProject);
        java.util.Set<String> versions = new java.util.TreeSet<String>();
        if (observed != null) versions.addAll(versionTaskMapper.selectVersionIdsByTask(workspaceId, observed.getId()));
        if (request.getVersionIds() != null) {
            for (String id : request.getVersionIds()) if (Texts.trimToNull(id) != null) versions.add(Texts.trimToNull(id));
        }
        for (String id : versions) {
            ProjectVersion version = versionMapper.selectById(id);
            if (version != null && workspaceId.equals(version.getWorkspaceId())) projects.add(version.getReqId());
        }
        scopeLock.lockProjects(workspaceId, projects.toArray(new String[0]));
    }

    /** Explicit M:N planning adjustment, under sorted project locks and the task CAS. */
    private String applyVersionBinding(String userId, String workspaceId, Task task, Task old,
                                       TaskSaveRequest req, List<String> changes) {
        String taskId = task.getId();
        java.util.Set<String> current = new java.util.TreeSet<String>();
        if (old != null) current.addAll(taskMapper.selectTaskVersionsForScope(workspaceId, taskId));
        Demand demand = task.getDemandId() == null ? null : taskMapper.selectDemandForScope(workspaceId, task.getDemandId());
        String demandVersion = demand != null && "plan".equals(demand.getStatus()) ? demand.getVersionId() : null;
        java.util.Set<String> target = new java.util.TreeSet<String>();
        if (req.getVersionIds() == null) {
            if (old != null) target.addAll(current);
            else if (demandVersion != null) target.add(demandVersion);
        } else {
            for (String raw : req.getVersionIds()) {
                String versionId = Texts.trimToNull(raw);
                if (versionId == null || versionId.length() > 32) {
                    throw AppException.badRequest("影响版本ID不合法");
                }
                target.add(versionId);
            }
        }
        for (String versionId : target) {
            ProjectVersion targetVersion = taskMapper.selectVersionForScope(workspaceId, versionId);
            if (!versionCoversProject(workspaceId, targetVersion, task.getReqId())) {
                throw AppException.badRequest("影响版本不存在或不属于任务所在项目，请显式调整 versionIds：" + versionId);
            }
        }
        boolean changed = !current.equals(target);
        boolean createOverride = old == null && req.getVersionIds() != null && demandVersion != null
                && !target.contains(demandVersion);
        /* 权限按「版本集合是否变化」判定，与是否需要理由解耦：从空到有同样要过权限校验。 */
        if ((old != null && changed) || createOverride) {
            assertAdjustVersion(userId, workspaceId, old == null ? task : old);
        }
        /* 只有移除已有版本、替换已有版本或改动后偏离需求目标版本才要理由；从空到有直接保存。 */
        boolean removed = !target.containsAll(current);
        boolean deviated = demandVersion != null && !target.contains(demandVersion)
                && (createOverride || (old != null && changed));
        String reason = Texts.trimToNull(req.getVersionChangeReason());
        if ((removed || deviated) && reason == null) {
            throw AppException.badRequest("移除已有版本或偏离需求目标版本时必须填写 versionChangeReason");
        }
        java.util.Set<String> delta = new java.util.TreeSet<String>(current);
        delta.addAll(target);
        java.util.Set<String> unchanged = new java.util.HashSet<String>(current);
        unchanged.retainAll(target);
        delta.removeAll(unchanged);
        for (String versionId : delta) {
            /* 终态版本冻结成员关系：新增与移除都不允许 */
            ProjectVersion changedVersion = taskMapper.selectVersionForScope(workspaceId, versionId);
            if (changedVersion != null
                    && ("closed".equals(changedVersion.getStatus()) || "canceled".equals(changedVersion.getStatus()))) {
                throw AppException.badRequest("已关闭或已取消的版本不能调整工作项成员：" + changedVersion.getName());
            }
            if (versionMapper.isVersionEffectivelyReleased(workspaceId, versionId)) {
                throw AppException.badRequest("版本已按覆盖项目全量发布，内容成员关系已冻结：" + versionId);
            }
            /* 部分发布仍可追加工作项，但已随该版本发布且未回滚的工作项不能移出 */
            if (!target.contains(versionId)
                    && versionMapper.isTaskEffectivelyPublishedInVersion(workspaceId, versionId, taskId)) {
                throw AppException.badRequest("工作项已随版本正式发布，不能移出；如需纠正请先在发布记录中回滚：" + versionId);
            }
        }
        task.setVersionIds(new java.util.ArrayList<String>(target));
        if (!changed && !createOverride) return null;
        for (String versionId : delta) {
            if (target.contains(versionId)) {
                if (versionTaskMapper.insertBatch(workspaceId, versionId, java.util.Collections.singletonList(taskId)) != 1)
                    throw new AppException(409, "任务版本关系已变化，请刷新后重试");
            } else if (versionTaskMapper.deleteBinding(workspaceId, taskId, versionId) != 1) {
                throw new AppException(409, "任务版本关系已变化，请刷新后重试");
            }
            /* 版本侧成员表单带 revision 整表提交：这里不推进，它会把刚移除/加入的任务悄悄改回去 */
            versionMapper.touchRevision(workspaceId, versionId);
        }
        if (eventPublisher != null) {
            for (String versionId : delta) {
                eventPublisher.publishEvent(new VersionScopeChangedEvent(workspaceId, versionId, userId,
                        target.contains(versionId) ? 1 : 0, target.contains(versionId) ? 0 : 1));
            }
        }
        String note = "影响版本：" + current + " → " + target;
        java.util.Map<String, Object> after = versionState(workspaceId, target);
        after.put("inheritanceSource", old == null && req.getVersionIds() == null ? "demand" : "explicit");
        after.put("demandId", task.getDemandId());
        after.put("demandVersionId", demandVersion);
        audit.logChange(userId, workspaceId, taskId, "version_change", note,
                versionState(workspaceId, current), after, reason);
        if (changes != null) changes.add(note);
        return note;
    }

    private void assertAdjustVersion(String userId, String workspaceId, Task task) {
        // Project/task locks are already held; ordinary access reads may still see an RR snapshot.
        java.util.Map<String, Object> snapshot = memberMapper.selectDeliveryAccessForUpdate(
                workspaceId, userId, task.getReqId());
        if (snapshot == null || snapshot.get("role") == null) {
            throw AppException.notFound("项目不存在或你没有访问权限：" + task.getReqId());
        }
        String role = (String) snapshot.get("role");
        boolean privileged = ProjectAccessService.isPrivileged(role);
        if (!privileged && !ProjectAccessService.isViewer(role)
                && ProjectAccessService.ACCESS_NONE.equals(snapshot.get("access"))) {
            throw AppException.notFound("项目不存在或你没有访问权限：" + task.getReqId());
        }
        if (ProjectAccessService.isViewer(role)
                || (!privileged && ProjectAccessService.ACCESS_READ.equals(snapshot.get("access")))) {
            throw new AppException(403, "你对该项目只有查看权限");
        }
        if (!privileged && !userId.equals(snapshot.get("projectOwnerUserId"))
                && !userId.equals(task.getOwnerUserId())) {
            throw new AppException(403, "只有项目管理角色或任务负责人可以调整版本");
        }
    }

    private java.util.Map<String, Object> versionState(String workspaceId, java.util.Set<String> versionIds) {
        java.util.Map<String, Object> state = new java.util.LinkedHashMap<String, Object>();
        state.put("versionIds", new java.util.ArrayList<String>(versionIds));
        List<String> names = new java.util.ArrayList<String>();
        for (String id : versionIds) names.add(versionDisplayName(workspaceId, id));
        state.put("versionNames", names);
        return state;
    }

    private String demandProject(String workspaceId, String demandId) {
        demandId = Texts.trimToNull(demandId);
        if (demandId == null) {
            return null;
        }
        Demand demand = demandMapper.selectById(demandId);
        if (demand == null || !workspaceId.equals(demand.getWorkspaceId())) {
            throw AppException.badRequest("关联需求不存在：" + demandId);
        }
        return demand.getReqId();
    }

    private void assertDemandProjectUnchanged(String workspaceId, String demandId, String observedProject) {
        if (demandId != null) {
            Demand current = taskMapper.selectDemandForScope(workspaceId, demandId);
            if (current == null || !Objects.equals(observedProject, current.getReqId())) {
                throw new AppException(409, "需求所属项目已变化，请刷新后重试");
            }
        }
    }

    private void validateNewDemandLink(String workspaceId, Task old, Task task) {
        if (task.getDemandId() == null || (old != null
                && Objects.equals(old.getDemandId(), task.getDemandId()))) {
            return;
        }
        Demand demand = taskMapper.selectDemandForScope(workspaceId, task.getDemandId());
        if (demandLinkBlocked(demand)) {
            throw AppException.badRequest("已关闭或已完成的需求不能新建关联任务");
        }
    }

    private void logDemandChange(String userId, String workspaceId, Task old, Task task) {
        String beforeId = old == null ? null : old.getDemandId();
        if (!Objects.equals(beforeId, task.getDemandId())) {
            audit.logChange(userId, workspaceId, task.getId(), "demand_change", "关联需求变更",
                    demandState(workspaceId, beforeId), demandState(workspaceId, task.getDemandId()), null);
            /* 关联变更属于关键修改：审计表之外在应用日志留一行，便于与请求 traceId 对齐 */
            log.info("关联需求变更：task={} {}→{}（操作人 {}）", task.getId(), beforeId, task.getDemandId(), userId);
        }
    }

    private java.util.Map<String, Object> demandState(String workspaceId, String demandId) {
        java.util.Map<String, Object> state = new java.util.LinkedHashMap<String, Object>();
        Demand demand = demandId == null ? null : taskMapper.selectDemandForScope(workspaceId, demandId);
        state.put("demandId", demandId);
        state.put("demandTitle", demand == null ? null : demand.getTitle());
        state.put("reqId", demand == null ? null : demand.getReqId());
        return state;
    }

    private String versionDisplayName(String workspaceId, String versionId) {
        if (versionId == null) {
            return "待规划";
        }
        ProjectVersion v = taskMapper.selectVersionForScope(workspaceId, versionId);
        return v == null ? versionId : v.getName();
    }

    /** 默认模块=项目第一个模块；任务未挂项目或项目没有模块时返回空串（「未指定」） */
    private String defaultCategory(String workspaceId, String projectId) {
        if (projectId == null) {
            return "";
        }
        for (Category c : metaCache.categories(workspaceId)) {
            if (projectId.equals(c.getProjectId())) {
                return c.getId();
            }
        }
        return "";
    }

    /** 提醒时间按分钟比较：前端 datetime-local 不带秒，避免编辑其他字段时误重置提醒状态 */
    private boolean sameMinute(LocalDateTime a, LocalDateTime b) {
        if (a == null && b == null) {
            return true;
        }
        if (a == null || b == null) {
            return false;
        }
        return a.truncatedTo(ChronoUnit.MINUTES).equals(b.truncatedTo(ChronoUnit.MINUTES));
    }

    /** 邮件里的操作人：账号没有显示名时也不能写成空串，给中性称呼 */
    private String actorDisplayName(String userId) {
        AppUser u = userId == null ? null : userMapper.selectById(userId);
        String name = u == null ? null : Texts.trimToNull(u.getDisplayName());
        return name == null ? "同事" : name;
    }

    private String creatorDisplayName(String creatorUserId) {
        String uid = Texts.trimToNull(creatorUserId);
        if (uid == null) {
            return "未记录";
        }
        AppUser u = userMapper.selectById(uid);
        String name = u == null ? null : Texts.trimToNull(u.getDisplayName());
        return name == null ? "未记录" : name;
    }

    /**
     * 指派 / 转派邮件正文：邮件里给出操作人与工作项快照，收件人不必点开就知道是什么事。
     * 站内通知仍用一句话，列表只有两行，放不下快照。
     */
    private String assignedMailBody(String workspaceId, String actorName, Task t, String verb,
                                    String creatorName, LocalDateTime createdAt) {
        /* 每条信息之间空一行，邮件里不挤成一块；编号/截止等非必要信息不进邮件 */
        StringBuilder sb = new StringBuilder(actorName)
                .append(" 把工作项").append(verb).append("给你：")
                .append("\n\n项目：").append(projectName(workspaceId, t.getReqId()))
                .append("\n\n标题：").append(t.getTitle());
        String column = Texts.trimToNull(support.columnName(workspaceId, t.getBoardColumn()));
        if (column == null) {
            column = t.getBoardColumn();
        }
        sb.append("\n\n状态：").append(column == null ? "—" : column);
        if (creatorName != null) {
            sb.append("\n\n创建：").append(creatorName);
            if (createdAt != null) {
                sb.append(" · ").append(createdAt.format(
                        java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")));
            }
        }
        /* 邮件只给一句摘要，避免几百字的描述整段搬进收件箱 */
        String desc = HtmlSanitizer.toPlainText(t.getDescription());
        if (!desc.isEmpty()) {
            sb.append("\n\n描述：").append(Texts.cut(desc, 60));
            if (desc.length() > 60) {
                sb.append("…");
            }
        }
        String blockedReason = Texts.trimToNull(t.getBlockedReason());
        if (blockedReason != null) {
            sb.append("\n\n卡点：").append(Texts.cut(blockedReason, 80));
        }
        return sb.toString();
    }

    private String projectName(String workspaceId, String reqId) {
        if (reqId == null) {
            return "未归属项目";
        }
        Requirement r = reqMapper.selectById(reqId);
        return r == null || !workspaceId.equals(r.getWorkspaceId()) ? "未归属项目" : r.getName();
    }
}

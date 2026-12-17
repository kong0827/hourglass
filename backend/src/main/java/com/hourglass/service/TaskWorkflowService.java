package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Consts;
import com.hourglass.common.DefectMeta;
import com.hourglass.common.Ids;
import com.hourglass.common.Texts;
import com.hourglass.dto.TaskBulkMoveRequest;
import com.hourglass.dto.TaskCancelRequest;
import com.hourglass.dto.TaskMoveRequest;
import com.hourglass.dto.TaskReopenRequest;
import com.hourglass.dto.TaskRestoreRequest;
import com.hourglass.entity.Subtask;
import com.hourglass.entity.Task;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.SubtaskMapper;
import com.hourglass.mapper.TaskLogMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * BE-ARCH-1：任务流程（移动 / 批量移动 / 取消完成 / 循环任务 / 计时联动 / 完成归档）。
 *
 * <p>只看"任务在列之间怎么走"。查询在 {@link TaskQueryService}，新建与编辑在
 * {@link TaskCommandService}（编辑改列时会回调这里，保证移动语义只有一份）。
 */
@Service
public class TaskWorkflowService {

    private static final Logger log = LoggerFactory.getLogger(TaskWorkflowService.class);
    /** 列内排序的稀疏步长：插入时取中值，只有间隔用完才整列重排 */
    private static final int SORT_STEP = 1024;

    private final TaskMapper taskMapper;
    private final TaskLogMapper logMapper;
    private final SubtaskMapper subtaskMapper;
    private final TaskSupport support;
    /** 计时口径（有效工时 / 关闭计时）统一收在 TimeLogService，这里只负责在移列时触发 */
    private final TimeLogService timeLogService;
    /** 任务完成快照（「任务清单」视图的数据源） */
    private final TaskCompletionService completionService;
    /** 审计日志与字段差异 */
    private final TaskAuditLogger audit;
    private final NotificationEventService notificationEvents;
    private final TaskWatchService watchService;
    private final ProjectAccessService projectAccess;
    /** 状态流转矩阵：所有会改列的入口统一在这里判定 */
    private final ColumnTransitionService transitions;
    private final WorkspaceService workspaceService;
    private final WorkspaceMemberMapper memberMapper;
    private final DeliveryScopeLock scopeLock;
    /** 工作项改列后重算需求完成状态（需求完成 ≠ 交付） */
    private final DemandCompletionService demandCompletion;
    @org.springframework.beans.factory.annotation.Autowired
    private com.hourglass.mapper.VersionTaskMapper versionTaskMapper;
    @org.springframework.beans.factory.annotation.Autowired
    private TaskPublicationService publications;
    /** 自动开始版本等规则只作为事务提交后的旁路动作，不参与工作项主流程。 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private org.springframework.context.ApplicationEventPublisher eventPublisher;

    public TaskWorkflowService(TaskMapper taskMapper, TaskLogMapper logMapper, SubtaskMapper subtaskMapper,
                               TaskSupport support, TimeLogService timeLogService,
                               TaskCompletionService completionService, TaskAuditLogger audit,
                               NotificationEventService notificationEvents, TaskWatchService watchService,
                               ProjectAccessService projectAccess, ColumnTransitionService transitions,
                               WorkspaceService workspaceService, WorkspaceMemberMapper memberMapper,
                               DeliveryScopeLock scopeLock, DemandCompletionService demandCompletion) {
        this.scopeLock = scopeLock;
        this.demandCompletion = demandCompletion;
        this.taskMapper = taskMapper;
        this.logMapper = logMapper;
        this.subtaskMapper = subtaskMapper;
        this.support = support;
        this.timeLogService = timeLogService;
        this.completionService = completionService;
        this.audit = audit;
        this.notificationEvents = notificationEvents;
        this.watchService = watchService;
        this.projectAccess = projectAccess;
        this.transitions = transitions;
        this.workspaceService = workspaceService;
        this.memberMapper = memberMapper;
    }

    /** 强制移动只给空间主 / 管理员；非强制请求不查角色，避免每次移动多一次成员查询 */
    private boolean canForce(String userId, String workspaceId, boolean force) {
        if (!force) {
            return false;
        }
        return projectAccess.canManageForUpdate(workspaceId, userId);
    }

    /** 移动日志后缀：原因 + 强制标记 */
    private static String moveSuffix(ColumnTransitionService.Decision decision) {
        StringBuilder suffix = new StringBuilder();
        if (decision.getReason() != null) {
            suffix.append("，原因：").append(decision.getReason());
        }
        if (decision.isForced()) {
            suffix.append("（强制移动）");
        }
        return suffix.toString();
    }

    private String stopReasonForRule(String rule) {
        if ("waiting".equals(rule)) {
            return "进入等待列";
        }
        if ("ended".equals(rule)) {
            return "执行已结束";
        }
        return "移回待处理";
    }

    /** 取前后两项之间的中值；返回 -1 表示间隔不够，需要整列重排 */
    private int sparseOrder(Task prev, Task next) {
        Integer p = prev == null ? null : prev.getSortOrder();
        Integer n = next == null ? null : next.getSortOrder();
        if (p == null && n == null) {
            return 0;
        }
        if (p == null) {
            return n > SORT_STEP ? n - SORT_STEP : -1;
        }
        if (n == null) {
            return p + SORT_STEP;
        }
        return n - p > 1 ? p + (n - p) / 2 : -1;
    }

    /** 流转时间统一落到分钟：避免同一分钟内的重复流转产生秒级噪声 */
    private static LocalDateTime minuteNow() {
        return LocalDateTime.now().withSecond(0).withNano(0);
    }

    /**
     * 测试时间口径：首次提测只写一次（总周期基线），之后每轮只刷新本轮提测与测试窗口：
     * 进入「待测试」写本轮提测时间；进入「测试中」记开始时间（新一轮重置开始时间并清空结束时间）；
     * 离开「测试中」记结束时间 —— 测试通过和退回都代表这一轮测试结束。
     * 直接拖到已完成不补开始时间：没有可靠测试过程就不伪造时间。
     */
    public void applyTestTimestamps(Task task, String from, String to) {
        if (task == null || from == null || to == null || from.equals(to)) {
            return;
        }
        LocalDateTime now = minuteNow();
        boolean newRound = task.getTestFinishedAt() != null;
        /* 首次提测作为总周期基线不再改写；从「测试中」退回队列也不是重新提测，等待延续本轮 */
        if (Consts.COL_TEST.equals(to) && !Consts.COL_TESTING.equals(from)) {
            if (task.getTestRequestedAt() == null) {
                task.setTestRequestedAt(now);
            }
            /* 本轮排队起点每轮刷新：看板等待 / 3 天预警只看本轮 */
            task.setTestRoundRequestedAt(now);
        }
        if (Consts.COL_TESTING.equals(to)) {
            if (task.getTestStartedAt() == null || newRound) {
                task.setTestStartedAt(now);
                /* 跳过待测试直接进「测试中」也补首次提测基线；本轮起点只在新一轮开始时刷新 */
                if (task.getTestRequestedAt() == null) {
                    task.setTestRequestedAt(now);
                }
                if (task.getTestRoundRequestedAt() == null
                        || (newRound && !Consts.COL_TEST.equals(from))) {
                    task.setTestRoundRequestedAt(now);
                }
            }
            task.setTestFinishedAt(null);
        } else if (Consts.COL_TESTING.equals(from)) {
            task.setTestFinishedAt(now);
        }
    }

    /**
     * 测试流转：时间窗 + 进入「测试中」时的自动认领。
     * 批量移动传 autoClaim=false，避免把整批待测工作项都算到操作者名下。
     */
    public boolean applyTestTransition(Task task, String from, String to, String workspaceId,
                                       String actorId, boolean autoClaim) {
        if (task == null || from == null || to == null || from.equals(to)) {
            return false;
        }
        applyTestTimestamps(task, from, to);
        return autoClaim && Consts.COL_TESTING.equals(to) && claimTestOwner(task, workspaceId, actorId);
    }

    /** 未指定测试负责人时认领给操作者；已有人选时不覆盖。 */
    public boolean claimTestOwner(Task task, String workspaceId, String actorId) {
        if (task == null || actorId == null || Texts.trimToNull(task.getTestOwnerUserId()) != null) {
            return false;
        }
        WorkspaceMember member = memberMapper.selectMember(workspaceId, actorId);
        String name = member == null ? null : Texts.trimToNull(member.getDisplayName());
        if (name == null && member != null) {
            name = Texts.trimToNull(member.getUsername());
        }
        task.setTestOwnerUserId(actorId);
        task.setTestOwner(name == null ? null : Texts.cut(name, 32));
        return true;
    }

    /** 提测 / 认领后通知测试负责人；开发负责人已由列流转通知覆盖，不重复打扰。 */
    private void notifyTestOwner(String workspaceId, String actorId, Task task, String to) {
        String tester = Texts.trimToNull(task.getTestOwnerUserId());
        if (tester == null || tester.equals(actorId) || tester.equals(Texts.trimToNull(task.getOwnerUserId()))) {
            return;
        }
        String body = Consts.COL_TESTING.equals(to)
                ? "工作项「" + task.getTitle() + "」已进入测试中，由你负责测试"
                : "工作项「" + task.getTitle() + "」已提测，等待你开始测试";
        notificationEvents.notifyActor(actorId, tester, workspaceId, UserNotificationPreferenceService.TASK_ASSIGNED,
                "测试任务：" + task.getTitle(), body, task.getId(), task.getReqId());
    }

    @Transactional
    public Map<String, Object> move(String userId, String workspaceId, String id, TaskMoveRequest req) {
        Map<String, Object> res = moveLocked(userId, workspaceId, id, req, lockActiveTask(workspaceId, id), true, true);
        log.info("工作项移动：id={} {}→{}（操作人 {}）", id, res.get("from"), res.get("to"), userId);
        return res;
    }

    private Map<String, Object> moveLocked(String userId, String workspaceId, String id, TaskMoveRequest req, Task task,
                                           boolean returnTask, boolean refreshDemand) {
        projectAccess.assertViewTask(workspaceId, userId, task);
        String from = task.getBoardColumn();
        String to = req.getColumn();
        /* 缺陷进入「已完成」按空间「缺陷关闭权限」判定，项目测试人员也可关闭；其余流转仍按项目写权限 */
        projectAccess.assertTaskWriteForUpdate(workspaceId, userId, task.getReqId(),
                task.getItemType(), from, to);
        /* 已取消是终态：只能恢复到取消前所在列（restore），不接受拖拽改列 */
        if (Consts.COL_CANCELED.equals(from)) {
            throw AppException.badRequest("已取消的工作项只能恢复到取消前所在列，请使用「恢复」操作");
        }
        support.validateColumn(workspaceId, to);
        boolean force = Boolean.TRUE.equals(req.getForce());
        ColumnTransitionService.Decision decision = transitions.check(workspaceId, from, to,
                req.getReason(), force, canForce(userId, workspaceId, force));

        List<Task> target = new ArrayList<Task>();
        for (Task t : taskMapper.selectColumnTasks(workspaceId, to)) {
            if (!t.getId().equals(id)) {
                target.add(t);
            }
        }
        int position = target.size();
        String beforeId = Texts.trimToNull(req.getBeforeId());
        if (beforeId != null) {
            for (int i = 0; i < target.size(); i++) {
                if (target.get(i).getId().equals(beforeId)) {
                    position = i;
                    break;
                }
            }
        }
        /* 稀疏编号：只改被拖动的一条；只有前后间隔用完时才重排整列 */
        Task prev = position > 0 ? target.get(position - 1) : null;
        Task next = position < target.size() ? target.get(position) : null;
        int sparse = sparseOrder(prev, next);

        task.setBoardColumn(to);
        String generatedDue = null;
        boolean autoTimerStarted = false;
        boolean autoClaimedTest = false;
        Task resumed = null;
        if (!from.equals(to)) {
            /* 缺陷回归状态随列流转自动维护：提交待验证 / 验证通过 / 退回返工 */
            if ("bug".equals(task.getItemType())) {
                task.setRegressionStatus(DefectMeta.regressionForTransition(
                        task.getRegressionStatus(), from, to));
            }
            boolean autoClaim = req.getAutoClaim() == null || req.getAutoClaim();
            autoClaimedTest = applyTestTransition(task, from, to, workspaceId, userId, autoClaim);
            if (Consts.COL_DONE.equals(to)) {
                task.setCompletedAt(minuteNow());
                /* 拖到已完成：把这个任务上所有人的计时都停掉（口径：每天 8 小时、跳过周末） */
                timeLogService.closeRunningForTask(workspaceId, id, userId, "任务已完成");
                /* 接力：「进行中」不该出现"这一列谁都没在计时"的空档 —— 自动接上同列的下一个任务。
                   批量移动/整理数据时 autoResume=false，避免突然开表。 */
                boolean wantResume = req.getAutoResume() == null || req.getAutoResume();
                if (wantResume) {
                    resumed = timeLogService.resumeInColumn(userId, workspaceId, from, id);
                }
                generatedDue = maybeGenerateNext(userId, workspaceId, task, from);
            } else {
                task.setCompletedAt(null);
                if (!support.canTime(workspaceId, to)) {
                    /* 移入不可计时列（待处理 / 等待接续 / 执行结束）：保留已记录工时，停掉运行中计时；
                       与完成一样接力到原可计时列的下一个任务，避免“进行中整列没人计时”。 */
                    timeLogService.closeRunningForTask(workspaceId, id, userId, stopReasonForRule(support.processingRule(workspaceId, to)));
                    boolean wantResume = req.getAutoResume() == null || req.getAutoResume();
                    if (wantResume) {
                        resumed = timeLogService.resumeInColumn(userId, workspaceId, from, id);
                    }
                } else {
                    /* 拖进「正常处理」列 = 开工，自动开始计时。
                       若本人已有别的任务在计时，start() 会先把它停掉 —— 个人同一时刻只计一个任务。
                       阻塞任务不开表；autoTimer=false 时跳过（"取消完成"这类回退操作不该顺手开表）。 */
                    boolean wantAuto = (req.getAutoTimer() == null || req.getAutoTimer())
                            && !Boolean.TRUE.equals(task.getBlocked());
                    if (wantAuto) {
                        Map<String, Object> work = timeLogService.start(userId, workspaceId, id);
                        autoTimerStarted = Boolean.TRUE.equals(work.get("running"));
                    }
                }
            }
        }
        target.add(position, task);
        if (sparse >= 0) {
            task.setSortOrder(sparse);
        } else {
            /* 间隔用完：整列按 1024 重新编号（含被拖动的任务） */
            for (int i = 0; i < target.size(); i++) {
                Task t = target.get(i);
                int order = i * SORT_STEP;
                t.setSortOrder(order);
                if (!t.getId().equals(id)) {
                    taskMapper.updateSortOrder(t.getId(), order);
                }
            }
        }
        if (task.getUpdatedAt() != null) {
            task.setVersionCheck(Boolean.TRUE);
        }
        int updatedRows = taskMapper.update(task);
        if (Boolean.TRUE.equals(task.getVersionCheck()) && updatedRows == 0) {
            throw new com.hourglass.common.AppException(409, "任务已被其他人修改，请刷新后重试");
        }

        /* 「任务清单」归档：完成时落快照，取消完成时删掉（重复完成会重新生成） */
        if (!from.equals(to)) {
            if (Consts.COL_DONE.equals(to)) {
                completionService.archive(task);
            } else if (Consts.COL_DONE.equals(from)) {
                completionService.remove(workspaceId, id);
            }
            if (refreshDemand && task.getDemandId() != null) {
                demandCompletion.refreshCompletion(workspaceId, task.getDemandId());
            }
        }

        String detail = from.equals(to)
                ? "「" + support.columnName(workspaceId, to) + "」列内顺序调整"
                : "从「" + support.columnName(workspaceId, from) + "」移动到「"
                        + support.columnName(workspaceId, to) + "」" + moveSuffix(decision)
                        + (autoClaimedTest ? "，认领测试" : "");
        /* 列内排序（from==to）不算流程事件，不写 from/to，免得把"停留"切成碎段 */
        audit.log(userId, workspaceId, id, "move", detail,
                from.equals(to) ? null : from, from.equals(to) ? null : to);
        if (!from.equals(to)) {
            notifyColumnMove(workspaceId, userId, task, detail, true);
            if (Consts.COL_TEST.equals(to) || Consts.COL_TESTING.equals(to)) {
                notifyTestOwner(workspaceId, userId, task, to);
            }
            publishProgress(userId, workspaceId, task);
            if (eventPublisher != null && !AiAgentTriggerService.isAiAction()) {
                eventPublisher.publishEvent(new AiAgentBusinessEvent(workspaceId, "task.changed", task.getReqId()));
            }
        }
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        if (returnTask) {
            Task result = taskMapper.selectById(id);
            List<Task> batch = Collections.singletonList(result);
            versionTaskMapper.enrichTasks(workspaceId, batch);
            publications.enrichTasks(workspaceId, batch);
            res.put("task", result);
        }
        res.put("from", from);
        res.put("to", to);
        res.put("generatedDue", generatedDue);
        /* 拖进「进行中」会自动开始计时，前端据此给一条提示，避免"拖了没反应" */
        res.put("autoTimerStarted", autoTimerStarted);
        /* 完成后接力上的下一个任务（有的话），前端会提示"已接着开始「X」" */
        res.put("autoTimerTask", resumed == null ? null : resumed.getTitle());
        return res;
    }

    /**
     * 认领测试负责人：批量移入「测试中」不自动认领，之后由测试同学一键承接。
     * 只补空位，不覆盖已指派的人；开始时间缺失时一并补记，避免「测试中却没有起点」。
     */
    @Transactional
    public Map<String, Object> claimTest(String userId, String workspaceId, String id) {
        Task task = lockActiveTask(workspaceId, id);
        projectAccess.assertViewTask(workspaceId, userId, task);
        /* 认领测试负责人属于测试链路：项目「可测试」即可，不要求工作项写权限 */
        projectAccess.assertCapabilityForUpdate(workspaceId, userId, task.getReqId(),
                AccessPolicyService.CAP_CLAIM_TEST);
        if (!Consts.COL_TESTING.equals(task.getBoardColumn())) {
            throw AppException.badRequest("只有「测试中」的工作项可以认领测试负责人");
        }
        if (!claimTestOwner(task, workspaceId, userId)) {
            throw new AppException(409, "该工作项已有测试负责人，请刷新后重试");
        }
        LocalDateTime now = minuteNow();
        if (task.getTestStartedAt() == null) {
            task.setTestStartedAt(now);
        }
        if (task.getTestRequestedAt() == null) {
            task.setTestRequestedAt(now);
            /* 历史/导入数据直接在「测试中」认领：本轮起点同步补上，看板才不用回退 */
            task.setTestRoundRequestedAt(now);
        }
        if (task.getUpdatedAt() != null) {
            task.setVersionCheck(Boolean.TRUE);
        }
        int updatedRows = taskMapper.update(task);
        if (Boolean.TRUE.equals(task.getVersionCheck()) && updatedRows == 0) {
            throw new com.hourglass.common.AppException(409, "任务已被其他人修改，请刷新后重试");
        }
        audit.log(userId, workspaceId, id, "update", "认领测试负责人，开始测试");
        log.info("工作项认领测试：id={}（操作人 {}）", id, userId);
        Task result = taskMapper.selectById(id);
        List<Task> batch = Collections.singletonList(result);
        versionTaskMapper.enrichTasks(workspaceId, batch);
        publications.enrichTasks(workspaceId, batch);
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("task", result);
        return res;
    }

    /** 领取缺陷：把开发负责人认领给操作者；仅未分配的缺陷可领，已有负责人返回 409。 */
    @Transactional
    public Map<String, Object> claimOwner(String userId, String workspaceId, String id) {
        Task task = lockActiveTask(workspaceId, id);
        projectAccess.assertViewTask(workspaceId, userId, task);
        /* 负责人必须是非查看者成员：按项目写权限判定，与编辑负责人同一口径 */
        projectAccess.assertCapabilityForUpdate(workspaceId, userId, task.getReqId(),
                AccessPolicyService.CAP_EDIT_WORKITEM);
        if (!"bug".equals(task.getItemType())) {
            throw AppException.badRequest("只有缺陷可以领取");
        }
        if (Texts.trimToNull(task.getOwnerUserId()) != null || Texts.trimToNull(task.getOwner()) != null) {
            throw new AppException(409, "该缺陷已有负责人，请刷新后重试");
        }
        WorkspaceMember member = memberMapper.selectMember(workspaceId, userId);
        String name = member == null ? null : Texts.trimToNull(member.getDisplayName());
        if (name == null && member != null) {
            name = Texts.trimToNull(member.getUsername());
        }
        task.setOwnerUserId(userId);
        task.setOwner(name == null ? null : Texts.cut(name, 32));
        if (task.getUpdatedAt() != null) {
            task.setVersionCheck(Boolean.TRUE);
        }
        int updatedRows = taskMapper.update(task);
        if (Boolean.TRUE.equals(task.getVersionCheck()) && updatedRows == 0) {
            throw new AppException(409, "任务已被其他人修改，请刷新后重试");
        }
        audit.log(userId, workspaceId, id, "update", "领取缺陷，负责人改为自己");
        log.info("工作项领取缺陷：id={}（操作人 {}）", id, userId);
        String creator = Texts.trimToNull(task.getCreatedByUserId());
        if (creator != null && !creator.equals(userId)) {
            String actor = name == null ? "同事" : name;
            notificationEvents.notifyActor(userId, creator, workspaceId,
                    UserNotificationPreferenceService.TASK_UPDATED,
                    "缺陷已被领取：" + task.getTitle(),
                    actor + " 领取了缺陷「" + task.getTitle() + "」，开始跟进修复", id, task.getReqId());
        }
        Task result = taskMapper.selectById(id);
        List<Task> batch = Collections.singletonList(result);
        versionTaskMapper.enrichTasks(workspaceId, batch);
        publications.enrichTasks(workspaceId, batch);
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("task", result);
        return res;
    }

    /**
     * 批量改列：逐个走 move 语义（移动日志、完成归档、循环派生都一致）。
     * 批量操作不自动开始计时、不接力计时；任一项失败整批回滚，避免“一半成功”的中间态。
     */
    @Transactional
    public Map<String, Object> bulkMove(String userId, String workspaceId, TaskBulkMoveRequest req) {
        support.validateColumn(workspaceId, req.getColumn());
        List<String> taskIds = new ArrayList<String>();
        Set<String> seen = new HashSet<String>();
        for (String id : req.getIds()) {
            String taskId = Texts.trimToNull(id);
            if (taskId != null && seen.add(taskId)) {
                taskIds.add(taskId);
            }
        }
        // 全部项目先锁（helper 排序），再按任务 ID 锁，避免批量请求锁顺序相反。
        Collections.sort(taskIds);
        Map<String, Task> observed = new LinkedHashMap<String, Task>();
        List<String> projectIds = new ArrayList<String>();
        for (String taskId : taskIds) {
            Task task = support.require(workspaceId, taskId);
            observed.put(taskId, task);
            projectIds.add(task.getReqId());
        }
        scopeLock.lockProjects(workspaceId, projectIds.toArray(new String[0]));
        Map<String, Task> locked = new LinkedHashMap<String, Task>();
        for (String taskId : taskIds) {
            Task task = scopeLock.lockTask(workspaceId, taskId);
            assertSameProject(observed.get(taskId), task);
            locked.put(taskId, task);
        }
        /* 先整批校验再动库：任一项被禁止或缺原因，整批不产生变更，错误信息带任务标题 */
        boolean force = Boolean.TRUE.equals(req.getForce());
        boolean canForce = canForce(userId, workspaceId, force);
        for (String taskId : taskIds) {
            Task task = locked.get(taskId);
            projectAccess.assertViewTask(workspaceId, userId, task);
            projectAccess.assertTaskWriteForUpdate(workspaceId, userId, task.getReqId(),
                    task.getItemType(), task.getBoardColumn(), req.getColumn());
            try {
                if (Consts.COL_CANCELED.equals(task.getBoardColumn())) {
                    throw AppException.badRequest("已取消的工作项只能恢复到取消前所在列，请使用「恢复」操作");
                }
                transitions.check(workspaceId, task.getBoardColumn(), req.getColumn(),
                        req.getReason(), force, canForce);
            } catch (AppException e) {
                throw new AppException(e.getCode(), "「" + task.getTitle() + "」" + e.getMessage());
            }
        }
        int moved = 0;
        java.util.Set<String> demandIds = new java.util.LinkedHashSet<String>();
        for (String taskId : taskIds) {
            TaskMoveRequest one = new TaskMoveRequest();
            one.setColumn(req.getColumn());
            one.setAutoTimer(req.getAutoTimer() != null && req.getAutoTimer());
            one.setAutoResume(req.getAutoResume() != null && req.getAutoResume());
            one.setAutoClaim(Boolean.FALSE);
            one.setReason(req.getReason());
            one.setForce(req.getForce());
            Task task = locked.get(taskId);
            if (task.getDemandId() != null) {
                demandIds.add(task.getDemandId());
            }
            moveLocked(userId, workspaceId, taskId, one, task, false, false);
            moved++;
        }
        /* 同一需求只重算一次，避免批量移动逐条判定 */
        demandCompletion.refreshCompletion(workspaceId, demandIds);
        log.info("工作项批量移动：workspace={} 目标列={} 数量={}（操作人 {}）",
                workspaceId, req.getColumn(), moved, userId);
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("moved", moved);
        res.put("column", req.getColumn());
        return res;
    }

    /**
     * 取消完成：回到「完成前所在列」，而不是固定回「进行中」。
     * 优先用最近一次移入 done 的移动日志；列已被删除/找不到时依次回退到 doing、第一个非完成列、backlog。
     */
    @Transactional
    public Map<String, Object> reopen(String userId, String workspaceId, String id, TaskReopenRequest body) {
        Task task = lockActiveTask(workspaceId, id);
        projectAccess.assertViewTask(workspaceId, userId, task);
        projectAccess.assertWriteForUpdate(workspaceId, userId, task.getReqId());
        if (!Consts.COL_DONE.equals(task.getBoardColumn())) {
            throw AppException.badRequest("任务不在已完成列，无需取消完成");
        }
        String target = logMapper.selectLastDoneFromColumn(workspaceId, id);
        if (target != null && (Consts.COL_DONE.equals(target) || !support.columnExists(workspaceId, target))) {
            target = null;
        }
        if (target == null) {
            target = support.columnExists(workspaceId, Consts.COL_DOING)
                    ? Consts.COL_DOING : support.firstOpenColumn(workspaceId);
        }
        TaskMoveRequest req = new TaskMoveRequest();
        req.setColumn(target);
        req.setAutoTimer(false);
        req.setAutoResume(false);
        req.setAutoClaim(Boolean.FALSE);
        if (body != null) {
            req.setReason(body.getReason());
            req.setForce(body.getForce());
        }
        Map<String, Object> res = moveLocked(userId, workspaceId, id, req, task, true, true);
        log.info("工作项取消完成：id={} {}→{}（操作人 {}）", id, res.get("from"), res.get("to"), userId);
        return res;
    }

    /**
     * 缺陷重开次数（缺陷专项度量）：只统计调用者可见项目的缺陷，
     * 关闭后回到非完成列的每次移动计一次；未重开过的任务不返回。
     */
    public List<com.hourglass.dto.TaskReopenCount> defectReopenCounts(String userId, String workspaceId, List<String> reqIds) {
        List<String> allowed = new ArrayList<String>();
        if (reqIds != null) {
            for (String reqId : reqIds) {
                String rid = Texts.trimToNull(reqId);
                if (rid != null && allowed.indexOf(rid) < 0
                        && projectAccess.canView(workspaceId, userId, rid)) {
                    allowed.add(rid);
                }
            }
        }
        if (allowed.isEmpty()) {
            return new ArrayList<com.hourglass.dto.TaskReopenCount>();
        }
        return logMapper.selectBugReopenCounts(workspaceId, allowed);
    }

    /**
     * 取消工作项：进入终态「已取消」，原因四选一 + 必填说明。
     *
     * <p>终态不是看板列，所以这里不复用 move：不参与排序、不走流转矩阵，
     * 但要复用移动的计时联动（停表 + 接力）、审计（from/to + 快照）与通知。
     * 取消后不计逾期、退出完成率分母、退出需求完成分母，进度保留原值。
     */
    @Transactional
    public Map<String, Object> cancel(String userId, String workspaceId, String id, TaskCancelRequest body) {
        Task task = lockActiveTask(workspaceId, id);
        projectAccess.assertViewTask(workspaceId, userId, task);
        projectAccess.assertWriteForUpdate(workspaceId, userId, task.getReqId());
        String from = task.getBoardColumn();
        if (Consts.COL_DONE.equals(from)) {
            throw AppException.badRequest("已完成的工作项不能直接取消，请先取消完成");
        }
        if (Consts.COL_CANCELED.equals(from)) {
            throw AppException.badRequest("工作项已是已取消状态，无需重复取消");
        }
        String reason = Texts.trimToNull(body == null ? null : body.getReason());
        if (reason == null || !Consts.CANCEL_REASON_NAMES.containsKey(reason)) {
            throw AppException.badRequest("请选择取消原因：不做 / 重复 / 延期 / 设计如此");
        }
        String note = Texts.trimToNull(body == null ? null : body.getNote());
        if (note == null) {
            throw AppException.badRequest("取消必须填写说明，恢复时要靠它判断该不该捡回来");
        }
        note = Texts.cut(note, 250);

        Map<String, Object> before = cancelSnapshot(task);
        timeLogService.closeRunningForTask(workspaceId, id, userId, "工作项已取消");
        /* 从可计时列取消与移列同一口径：接力同列下一个任务，避免「进行中」整列没人计时 */
        if (support.canTime(workspaceId, from)) {
            timeLogService.resumeInColumn(userId, workspaceId, from, id);
        }
        task.setBoardColumn(Consts.COL_CANCELED);
        task.setCancelFrom(from);
        task.setCancelReason(reason);
        task.setCanceledAt(minuteNow());
        task.setCompletedAt(null);
        if (task.getUpdatedAt() != null) {
            task.setVersionCheck(Boolean.TRUE);
        }
        int updatedRows = taskMapper.update(task);
        if (Boolean.TRUE.equals(task.getVersionCheck()) && updatedRows == 0) {
            throw new com.hourglass.common.AppException(409, "任务已被其他人修改，请刷新后重试");
        }

        String reasonName = Consts.cancelReasonName(reason);
        String detail = "取消工作项（" + reasonName + "）：" + note;
        audit.logChange(userId, workspaceId, id, "cancel", detail,
                before, cancelSnapshot(task), note, from, Consts.COL_CANCELED);
        log.info("工作项取消：id={} 原列={} 原因={}（操作人 {}）", id, from, reasonName, userId);
        notifyColumnMove(workspaceId, userId, task, detail, true);
        if (task.getDemandId() != null) {
            demandCompletion.refreshCompletion(workspaceId, task.getDemandId());
        }
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        Task result = taskMapper.selectById(id);
        List<Task> batch = Collections.singletonList(result);
        versionTaskMapper.enrichTasks(workspaceId, batch);
        publications.enrichTasks(workspaceId, batch);
        res.put("task", result);
        res.put("from", from);
        res.put("to", Consts.COL_CANCELED);
        return res;
    }

    /**
     * 恢复已取消工作项：回到取消前所在列（列已删除则回第一个开列）。
     *
     * <p>清空取消三字段并重新取列内排序号；取消期间可能有人改过该卡的其他字段，
     * 仍然保留。恢复后照常计入逾期 / 完成率分母，需求完成判定重新刷新。
     */
    @Transactional
    public Map<String, Object> restore(String userId, String workspaceId, String id, TaskRestoreRequest body) {
        Task task = lockActiveTask(workspaceId, id);
        projectAccess.assertViewTask(workspaceId, userId, task);
        projectAccess.assertWriteForUpdate(workspaceId, userId, task.getReqId());
        if (!Consts.COL_CANCELED.equals(task.getBoardColumn())) {
            throw AppException.badRequest("只有已取消的工作项可以恢复");
        }
        String note = Texts.trimToNull(body == null ? null : body.getNote());
        if (note == null) {
            throw AppException.badRequest("恢复必须填写说明，写清为什么捡回来");
        }
        note = Texts.cut(note, 250);
        String target = Texts.trimToNull(task.getCancelFrom());
        if (target == null || Consts.COL_CANCELED.equals(target) || Consts.COL_DONE.equals(target)
                || !support.columnExists(workspaceId, target)) {
            target = support.firstOpenColumn(workspaceId);
        }

        Map<String, Object> before = cancelSnapshot(task);
        task.setBoardColumn(target);
        task.setCancelFrom(null);
        task.setCancelReason(null);
        task.setCanceledAt(null);
        task.setCompletedAt(null);
        task.setSortOrder(taskMapper.maxSortOrder(workspaceId, target) + SORT_STEP);
        if (task.getUpdatedAt() != null) {
            task.setVersionCheck(Boolean.TRUE);
        }
        int updatedRows = taskMapper.update(task);
        if (Boolean.TRUE.equals(task.getVersionCheck()) && updatedRows == 0) {
            throw new com.hourglass.common.AppException(409, "任务已被其他人修改，请刷新后重试");
        }

        String detail = "恢复工作项到「" + support.columnName(workspaceId, target) + "」：" + note;
        audit.logChange(userId, workspaceId, id, "restore", detail,
                before, cancelSnapshot(task), note, Consts.COL_CANCELED, target);
        log.info("工作项恢复：id={} {}→{}（操作人 {}）", id, Consts.COL_CANCELED, target, userId);
        notifyColumnMove(workspaceId, userId, task, detail, true);
        if (task.getDemandId() != null) {
            demandCompletion.refreshCompletion(workspaceId, task.getDemandId());
        }
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        Task result = taskMapper.selectById(id);
        List<Task> batch = Collections.singletonList(result);
        versionTaskMapper.enrichTasks(workspaceId, batch);
        publications.enrichTasks(workspaceId, batch);
        res.put("task", result);
        res.put("from", Consts.COL_CANCELED);
        res.put("to", target);
        return res;
    }

    /** 取消 / 恢复的审计快照：只记与终态相关的列字段，不把整张任务序列化进 change_data */
    private static Map<String, Object> cancelSnapshot(Task t) {
        Map<String, Object> snap = new LinkedHashMap<String, Object>();
        snap.put("boardColumn", t.getBoardColumn());
        snap.put("cancelFrom", t.getCancelFrom());
        snap.put("cancelReason", t.getCancelReason());
        snap.put("canceledAt", t.getCanceledAt());
        return snap;
    }

    @org.springframework.transaction.annotation.Transactional
    public String beforeEditColumnChange(String userId, String workspaceId, String id,
                                         String from, String to, String reason, boolean force,
                                         boolean blocked) {
        return beforeEditColumnChange(userId, workspaceId, id, from, to, reason, force, blocked, null);
    }

    /**
     * 抽屉里编辑导致的改列：计时联动（完成停表+接力 / 进入可计时列开表 / 进入不可计时列停表）。
     * 由 {@link TaskCommandService#update} 在落库前调用，保持与拖拽 move 相同的计时口径。
     *
     * @param blocked 本次保存后的阻塞状态；阻塞任务不开表（与前端不显示计时入口一致）
     * @param itemType 本次保存后的类型；为 null 时用锁后的原类型，供缺陷关闭权限判定
     */
    @org.springframework.transaction.annotation.Transactional
    public String beforeEditColumnChange(String userId, String workspaceId, String id,
                                         String from, String to, String reason, boolean force,
                                         boolean blocked, String itemType) {
        if (from == null || from.equals(to)) {
            return null;
        }
        /* 终态进出都不走表单改列：取消 / 恢复各有专门动作，各自留痕与通知 */
        if (Consts.COL_CANCELED.equals(from) || Consts.COL_CANCELED.equals(to)) {
            throw AppException.badRequest("「已取消」是终态，请在卡片菜单里取消或恢复工作项");
        }
        Task task = lockActiveTask(workspaceId, id);
        projectAccess.assertViewTask(workspaceId, userId, task);
        projectAccess.assertTaskWriteForUpdate(workspaceId, userId, task.getReqId(),
                itemType != null ? itemType : task.getItemType(), from, to);
        if (!from.equals(task.getBoardColumn())) {
            throw new AppException(409, "任务所在列已变化，请刷新后重试");
        }
        ColumnTransitionService.Decision decision = transitions.check(workspaceId, from, to,
                reason, force, canForce(userId, workspaceId, force));
        if (Consts.COL_DONE.equals(to)) {
            timeLogService.closeRunningForTask(workspaceId, id, userId, "任务已完成");
            /* 抽屉里改成已完成也接力：进行中不该出现"谁都没在计时"的空档 */
            timeLogService.resumeInColumn(userId, workspaceId, from, id);
        } else if (!support.canTime(workspaceId, to)) {
            /* 抽屉里改成不可计时列：工时保留，计时停掉，并接力到原列下一个任务 */
            timeLogService.closeRunningForTask(workspaceId, id, userId, stopReasonForRule(support.processingRule(workspaceId, to)));
            timeLogService.resumeInColumn(userId, workspaceId, from, id);
        } else if (!blocked) {
            /* 改成「正常处理」列 = 开工，与看板拖拽 / 列表行内移动同一口径 */
            timeLogService.start(userId, workspaceId, id);
        }
        return moveSuffix(decision);
    }

    /**
     * 抽屉里编辑导致的改列：完成归档 / 取消完成撤档 / 循环派生 / 移动日志。
     * 顺序与拖拽 move 一致；标签由调用方先落库，循环任务才能继承保存后的标签。
     */
    @org.springframework.transaction.annotation.Transactional
    public void afterEditColumnChange(String userId, String workspaceId, Task task, String from,
                                      String moveSuffix) {
        if (from == null || from.equals(task.getBoardColumn())) {
            return;
        }
        boolean movedToDone = Consts.COL_DONE.equals(task.getBoardColumn());
        boolean leftDone = Consts.COL_DONE.equals(from);
        if (movedToDone) {
            completionService.archive(task);
        } else if (leftDone) {
            completionService.remove(workspaceId, task.getId());
        }
        if (movedToDone) {
            maybeGenerateNext(userId, workspaceId, task, from);
        }
        /* 抽屉里改列也是“移动”：流程体检只读 action=move 的日志，
           只记 update 会让这些移动在停留时长/返工率里凭空消失。 */
        String detail = "从「" + support.columnName(workspaceId, from) + "」移动到「"
                + support.columnName(workspaceId, task.getBoardColumn()) + "」"
                + (moveSuffix == null ? "" : moveSuffix);
        audit.log(userId, workspaceId, task.getId(), "move", detail, from, task.getBoardColumn());
        /* 拖拽是独立动作，负责人在此即时通知；抽屉改列由编辑入口合并成一条，这里只发关注者 */
        notifyColumnMove(workspaceId, userId, task, detail, false);
        publishProgress(userId, workspaceId, task);
    }

    private void publishProgress(String userId, String workspaceId, Task task) {
        if (eventPublisher == null) {
            return;
        }
        try {
            eventPublisher.publishEvent(new TaskProgressedEvent(workspaceId, userId,
                    task.getId(), task.getReqId(), task.getBoardColumn()));
        } catch (Exception e) {
            // 规则是旁路增强：发布事件失败不能影响已提交的工作项流转
            org.slf4j.LoggerFactory.getLogger(TaskWorkflowService.class)
                    .warn("工作项进度事件发布失败：task={}", task.getId(), e);
        }
    }

    /**
     * 列流转通知：关注者走关注开关。负责人不是操作者时必有单独通知——
     * 拖拽路径（notifyOwner=true）在此发出；抽屉路径由 {@link TaskCommandService} 与字段变更合并为一条，
     * 这里只把负责人放进 skip，避免同一次保存发两条。
     */
    private void notifyColumnMove(String workspaceId, String actorId, Task task, String detail, boolean notifyOwner) {
        String owner = Texts.trimToNull(task.getOwnerUserId());
        boolean skipOwner = owner != null && !owner.equals(actorId);
        if (notifyOwner && skipOwner) {
            notificationEvents.notifyActor(actorId, owner, workspaceId,
                    UserNotificationPreferenceService.TASK_UPDATED,
                    "任务更新：" + task.getTitle(), detail, task.getId(), task.getReqId());
        }
        watchService.notifyWatchers(workspaceId, task.getId(), actorId,
                UserNotificationPreferenceService.TASK_WATCH,
                "「" + task.getTitle() + "」已流转", detail, task.getReqId(),
                skipOwner ? Collections.singletonList(owner) : Collections.<String>emptyList());
    }

    private Task lockActiveTask(String workspaceId, String taskId) {
        Task observed = support.require(workspaceId, taskId);
        scopeLock.lockProjects(workspaceId, observed.getReqId());
        Task task = scopeLock.lockTask(workspaceId, taskId);
        assertSameProject(observed, task);
        return task;
    }

    private void assertSameProject(Task observed, Task task) {
        if (task.getDeletedAt() != null) {
            throw AppException.notFound("任务不存在");
        }
        if (!java.util.Objects.equals(observed.getReqId(), task.getReqId())) {
            throw new AppException(409, "任务所属项目已变化，请刷新后重试");
        }
    }

    /** 完成时生成下一次循环任务，返回新生成的截止日期（不循环或复用已有后续任务返回 null） */
    private String maybeGenerateNext(String userId, String workspaceId, Task doneTask, String fromColumn) {
        if (doneTask.getRecurType() == null || Consts.COL_DONE.equals(fromColumn)) {
            return null;
        }
        // 重新打开后再次完成：本任务已派生过下一次且它仍有效 → 复用，不重复生成
        String linkedId = doneTask.getRecurNextId();
        if (linkedId != null) {
            Task linked = taskMapper.selectById(linkedId);
            // 只认同一空间的目标：彻底删除已清除关联，但历史遗留关联或 ID 复用可能跨空间命中，一律视为失效
            if (linked != null && workspaceId.equals(linked.getWorkspaceId())) {
                audit.log(userId, workspaceId, doneTask.getId(), "update", "重复完成：沿用已生成的下一次任务");
                return null;
            }
        }
        LocalDate today = LocalDate.now();
        // 提前/按期完成保持原周期；逾期完成则从今天顺延，避免生成"出生即逾期"的下一次
        LocalDate base = (doneTask.getDueDate() != null && !doneTask.getDueDate().isBefore(today))
                ? doneTask.getDueDate() : today;
        LocalDate next;
        if ("daily".equals(doneTask.getRecurType())) {
            next = base.plusDays(1);
        } else if ("weekly".equals(doneTask.getRecurType())) {
            next = base.plusWeeks(1);
        } else if ("monthly".equals(doneTask.getRecurType())) {
            next = base.plusMonths(1);
        } else {
            return null;
        }
        String firstCol = support.firstOpenColumn(workspaceId);

        Task nt = new Task();
        nt.setId(Ids.gen("K"));
        nt.setWorkspaceId(workspaceId);
        nt.setTitle(doneTask.getTitle());
        nt.setDescription(doneTask.getDescription());
        nt.setPriority(doneTask.getPriority());
        nt.setOwner(doneTask.getOwner());
        /* N-2 / N-1：下一次循环任务继承身份绑定与提醒对象 */
        nt.setOwnerUserId(doneTask.getOwnerUserId());
        /* 循环派生仍算原创建人发起的：完成的人可能是临时代办 */
        nt.setCreatedByUserId(doneTask.getCreatedByUserId());
        nt.setRemindTarget(doneTask.getRemindTarget());
        nt.setCategoryId(doneTask.getCategoryId());
        nt.setBoardColumn(firstCol);
        nt.setDueDate(next);
        nt.setReqId(doneTask.getReqId());
        /* 循环任务的下一次落在同一需求下 */
        nt.setReqDocId(doneTask.getReqDocId());
        /* 长期任务（如每周回归）通常还在同一条分支上，一起继承 */
        nt.setBranchId(doneTask.getBranchId());
        nt.setProgress(0);
        nt.setRecurType(doneTask.getRecurType());
        nt.setEstimateMinutes(doneTask.getEstimateMinutes());
        nt.setIsMilestone(doneTask.getIsMilestone());
        if (Boolean.TRUE.equals(doneTask.getIsMilestone())) {
            nt.setStartDate(next);
        }
        nt.setRemindSent(Boolean.FALSE);
        nt.setSortOrder(taskMapper.maxSortOrder(workspaceId, firstCol) + SORT_STEP);
        TaskSupport.insertWithNo(taskMapper, nt);
        // 关联写入是并发完成的唯一裁决点：条件更新只允许第一个成功，落败方回删刚插入的任务（此刻尚无子任务/标签/日志）
        if (taskMapper.setRecurNext(doneTask.getId(), nt.getId()) == 0) {
            taskMapper.deleteById(nt.getId());
            audit.log(userId, workspaceId, doneTask.getId(), "update", "检测到并发完成：沿用另一端已生成的下一次任务");
            return null;
        }

        int subIdx = 0;
        for (Subtask s : subtaskMapper.selectByTaskId(workspaceId, doneTask.getId())) {
            Subtask ns = new Subtask();
            ns.setTaskId(nt.getId());
            ns.setWorkspaceId(workspaceId);
            ns.setTitle(s.getTitle());
            ns.setDone(Boolean.FALSE);
            ns.setSortOrder(subIdx++);
            subtaskMapper.insert(ns);
        }
        support.saveTags(workspaceId, nt.getId(), support.tagNames(workspaceId, doneTask.getId()));

        audit.log(userId, workspaceId, nt.getId(), "create", "由循环任务生成「" + nt.getTitle() + "」（截止 " + next + "）");
        audit.log(userId, workspaceId, doneTask.getId(), "update", "完成后生成下次任务「" + nt.getTitle() + "」（截止 " + next + "）");
        return next.toString();
    }
}

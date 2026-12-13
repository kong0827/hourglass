package com.hourglass.service;

import com.hourglass.common.AppLimits;
import com.hourglass.common.Texts;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Task;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * BE-ARCH-1：回收站（软删除 / 恢复 / 彻底删除 / 过期清理），并入原 TrashService 的定时任务。
 *
 * <p>彻底删除的子表清单一律交给 {@link TaskCascade}，这里不再维护第二份表名。
 */
@Service
public class TaskTrashService {

    private static final Logger log = LoggerFactory.getLogger(TaskTrashService.class);
    /** 回收站保留天数；字段初始值保证单测直接 new 时也是 30 天 */
    @Value("${app.trash.retain-days:" + AppLimits.TRASH_RETAIN_DAYS + "}")
    private int keepDaysDefault = AppLimits.TRASH_RETAIN_DAYS;
    /** 平台设置里的保留天数优先；脱离 Spring 的单测未注入时退回字段默认值 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlatformSettings platformSettings;
    /** 回收站清理每批条数：每批一个独立事务，单批失败不影响其它批 */
    private static final int PURGE_BATCH_SIZE = 100;

    private final TaskMapper taskMapper;
    private final TaskSupport support;
    /** 任务级联删除的唯一实现（子表清单、附件 afterCommit、完成快照口径都在这里） */
    private final TaskCascade cascade;
    /** 计时口径统一收在 TimeLogService，这里只负责在删除时触发关闭 */
    private final TimeLogService timeLogService;
    private final TaskAuditLogger audit;
    private final ProjectAccessService projectAccess;
    private final com.hourglass.mapper.MailDeliveryMapper mailDeliveryMapper;
    private final NotificationEventService notificationEvents;
    private final TaskWatchService watchService;
    private final DeliveryScopeLock scopeLock;
    private final com.hourglass.mapper.VersionTaskMapper versionTaskMapper;
    /** 安全审计：彻底删除不可恢复，必须在级联清理前留下独立墓碑（task_log 会被级联删除） */
    private final AuditService systemAudit;
    private final UserMapper userMapper;
    /** 回收站清理：批量事务模板（REQUIRES_NEW 保证每批独立提交） */
    private final TransactionTemplate purgeTx;
    /** 工作项进回收站 / 恢复 / 彻底删除都会改变需求完成证据 */
    private final DemandCompletionService demandCompletion;
    @org.springframework.beans.factory.annotation.Autowired
    private TaskPublicationService publications;

    public TaskTrashService(TaskMapper taskMapper, TaskSupport support, TaskCascade cascade,
                            TimeLogService timeLogService, TaskAuditLogger audit,
                            ProjectAccessService projectAccess,
                            com.hourglass.mapper.MailDeliveryMapper mailDeliveryMapper,
                            NotificationEventService notificationEvents, TaskWatchService watchService,
                            PlatformTransactionManager transactionManager, DeliveryScopeLock scopeLock,
                            com.hourglass.mapper.VersionTaskMapper versionTaskMapper,
                            AuditService systemAudit, UserMapper userMapper,
                            DemandCompletionService demandCompletion) {
        this.scopeLock = scopeLock;
        this.versionTaskMapper = versionTaskMapper;
        this.systemAudit = systemAudit;
        this.userMapper = userMapper;
        this.demandCompletion = demandCompletion;
        this.taskMapper = taskMapper;
        this.support = support;
        this.cascade = cascade;
        this.timeLogService = timeLogService;
        this.audit = audit;
        this.projectAccess = projectAccess;
        this.mailDeliveryMapper = mailDeliveryMapper;
        this.notificationEvents = notificationEvents;
        this.watchService = watchService;
        this.purgeTx = new TransactionTemplate(transactionManager);
        this.purgeTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    /** 回收站保留天数：平台设置优先，未注入时用字段默认值 */
    private int keepDays() {
        return platformSettings == null
                ? keepDaysDefault
                : platformSettings.getInt(PlatformSettingKey.TRASH_RETAIN_DAYS);
    }

    public com.hourglass.dto.PageResult<Task> trash(String workspaceId, String userId,
                                                    com.hourglass.dto.TaskRecycleQuery query) {
        query.setWorkspaceId(workspaceId);
        query.setQ(Texts.trimToNull(query.getQ()));
        query.setReqId(Texts.trimToNull(query.getReqId()));
        query.setDeletedByUserId(Texts.trimToNull(query.getDeletedByUserId()));
        query.setOffset(Math.max(0, query.getOffset()));
        query.setLimit(Math.max(1, Math.min(100, query.getLimit())));
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        int total = taskMapper.countDeletedVisible(workspaceId, viewerId, query.getQ(), query.getItemNo(),
                query.getReqId(), query.getDeletedByUserId(), query.getDays());
        List<Task> items = total <= query.getOffset() ? new ArrayList<Task>()
                : taskMapper.selectDeletedPage(workspaceId, viewerId, query.getQ(), query.getItemNo(),
                query.getReqId(), query.getDeletedByUserId(), query.getDays(),
                query.getOffset(), query.getLimit());
        int keep = keepDays();
        for (Task t : items) {
            t.setRemainDays(remainDays(t.getDeletedAt(), keep));
        }
        versionTaskMapper.enrichTasks(workspaceId, items);
        publications.enrichTasks(workspaceId, items);
        return com.hourglass.dto.PageResult.of(items, total, query.getOffset(), query.getLimit());
    }

    /** 删除确认：先让人看清「删掉后会带走什么」，再决定是否移入回收站。 */
    public java.util.Map<String, Object> deletePreview(String workspaceId, String userId, String id) {
        Task t = support.require(workspaceId, id);
        projectAccess.assertViewTask(workspaceId, userId, t);
        java.util.Map<String, Object> row = taskMapper.selectDeletePreview(workspaceId, id);
        java.util.Map<String, Object> out = new java.util.LinkedHashMap<String, Object>();
        out.put("title", t.getTitle());
        out.put("reqId", t.getReqId());
        String[] keys = {"subtaskCount", "attachCount", "commentCount", "timeMinutes", "depCount",
                "caseCount", "watcherCount"};
        for (String key : keys) {
            Object v = row == null ? null : row.get(key);
            out.put(key, v == null ? 0 : ((Number) v).intValue());
        }
        out.put("canDelete", projectAccess.canWrite(workspaceId, userId, t.getReqId()));
        out.put("canPurge", isPrivileged(workspaceId, userId));
        return out;
    }

    /** 软删除：进回收站，保留期由 app.trash.retain-days 决定，到期由定时任务清理 */
    @Transactional
    public void delete(String userId, String workspaceId, String id, String reason) {
        Task t = lockTask(workspaceId, id, false);
        projectAccess.assertViewTask(workspaceId, userId, t);
        projectAccess.assertWriteForUpdate(workspaceId, userId, t.getReqId());
        String safeReason = Texts.trimToNull(reason);
        if (safeReason != null && safeReason.length() > 200) {
            safeReason = safeReason.substring(0, 200);
        }
        AppUser actor = userMapper.selectById(userId);
        String actorName = actor == null || Texts.trimToNull(actor.getDisplayName()) == null
                ? userId : actor.getDisplayName();
        taskMapper.softDelete(id, actorName, userId, safeReason);
        mailDeliveryMapper.deleteByReferenceIds(java.util.Collections.singletonList(id));
        /* Epic 进回收站后其子任务立即解除归属，避免指向已删除的任务 */
        taskMapper.clearEpicChildren(workspaceId, id);
        timeLogService.closeRunningForTask(workspaceId, id, userId, "任务已移入回收站");
        audit.log(userId, workspaceId, id, "delete", "移入回收站「" + t.getTitle() + "」"
                + (safeReason == null ? "" : "：" + safeReason)
                + "（" + keepDays() + " 天后自动清理）");
        /* 软删除后任务已不可打开，通知不带任务引用，避免通知中心点进去 404 */
        notifyParticipants(workspaceId, userId, t, "任务移入回收站：「" + t.getTitle() + "」",
                "任务已被移入回收站，" + keepDays() + " 天后自动清理；可由空间成员在回收站恢复", null);
        demandCompletion.refreshCompletion(workspaceId, t.getDemandId());
    }

    @Transactional
    public void restore(String userId, String workspaceId, String id) {
        Task t = lockTask(workspaceId, id, true);
        projectAccess.assertViewTask(workspaceId, userId, t);
        projectAccess.assertWriteForUpdate(workspaceId, userId, t.getReqId());
        // Restoring execution visibility does not change planning membership or immutable release evidence.
        taskMapper.restore(id);
        /* O-26：把"刚删就撤销"和"从回收站恢复"在时间线上区分开，让"这条任务为什么又回来了"可解释 */
        boolean undo = t.getDeletedAt() != null
                && ChronoUnit.SECONDS.between(t.getDeletedAt(), LocalDateTime.now()) <= 120;
        audit.log(userId, workspaceId, id, "restore", undo
                ? "撤销删除：「" + t.getTitle() + "」回到看板"
                : "从回收站恢复「" + t.getTitle() + "」");
        notifyParticipants(workspaceId, userId, t, "任务已恢复：「" + t.getTitle() + "」",
                "任务已从回收站恢复到看板", id);
        demandCompletion.refreshCompletion(workspaceId, t.getDemandId());
    }

    @Transactional
    public void purge(String userId, String workspaceId, String id) {
        Task task = lockTask(workspaceId, id, true);
        /* 墓碑写在级联前：task_log 会被一并物理删除，只有独立审计能回答「谁彻底删了哪条任务」 */
        AppUser actor = userMapper.selectById(userId);
        String actorName = actor == null || Texts.trimToNull(actor.getDisplayName()) == null
                ? userId : actor.getDisplayName();
        systemAudit.record(workspaceId, userId, actorName, "task_purge", "task", id,
                task.getTitle(), true, "彻底删除任务「" + task.getTitle() + "」（"
                        + (task.getReqId() == null ? "未归属项目" : "项目 " + task.getReqId())
                        + "；不可恢复，时间线与评论等一并清理）", null);
        cascade.purgeTasks(workspaceId, Collections.singletonList(id));
        demandCompletion.refreshCompletion(workspaceId, task.getDemandId());
    }

    private boolean isPrivileged(String workspaceId, String userId) {
        return ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
    }

    private static int remainDays(LocalDateTime deletedAt, int keepDays) {
        if (deletedAt == null) {
            return keepDays;
        }
        long used = ChronoUnit.DAYS.between(deletedAt.toLocalDate(), java.time.LocalDate.now());
        return (int) Math.max(0, keepDays - used);
    }

    private Task lockTask(String workspaceId, String id, boolean deleted) {
        Task observed = deleted ? support.requireDeleted(workspaceId, id) : support.require(workspaceId, id);
        scopeLock.lockProjects(workspaceId, observed.getReqId());
        Task task = scopeLock.lockTask(workspaceId, id);
        if (!java.util.Objects.equals(observed.getReqId(), task.getReqId())) {
            throw new com.hourglass.common.AppException(409, "任务所属项目已变化，请刷新后重试");
        }
        if (deleted != (task.getDeletedAt() != null)) {
            throw com.hourglass.common.AppException.badRequest("任务删除状态已变化，请刷新后重试");
        }
        return task;
    }

    /** 删除/恢复通知负责人与关注者；操作者不做打扰，负责人已单独通知时不重复 */
    private void notifyParticipants(String workspaceId, String actorId, Task task,
                                    String title, String body, String referenceId) {
        String owner = Texts.trimToNull(task.getOwnerUserId());
        List<String> skip = Collections.emptyList();
        if (owner != null && !owner.equals(actorId)) {
            notificationEvents.notifyActor(actorId, owner, workspaceId, UserNotificationPreferenceService.TASK_UPDATED,
                    title, body, referenceId, task.getReqId());
            skip = Collections.singletonList(owner);
        }
        watchService.notifyWatchers(workspaceId, task.getId(), actorId,
                UserNotificationPreferenceService.TASK_WATCH, title, body, task.getReqId(), skip);
    }

    /**
     * 定时任务调用：清理超过保留期的回收站任务（跨空间），返回成功清理的条数。
     * 每 100 条一个独立事务：单批失败只回滚该批（任务留在回收站，下次再清），不影响其它批。
     */
    public int purgeExpired(LocalDateTime cutoff) {
        int purged = 0;
        while (true) {
            List<Task> tasks = taskMapper.selectPurgeable(cutoff, PURGE_BATCH_SIZE);
            if (tasks == null || tasks.isEmpty()) {
                break;
            }
            boolean failed = false;
            for (int from = 0; from < tasks.size(); from += PURGE_BATCH_SIZE) {
                final List<Task> batch = new ArrayList<Task>(
                        tasks.subList(from, Math.min(from + PURGE_BATCH_SIZE, tasks.size())));
                try {
                    purgeTx.execute(status -> {
                        cascade.purgeTasks(batch);
                        for (Task t : batch) {
                            demandCompletion.refreshCompletion(t.getWorkspaceId(), t.getDemandId());
                        }
                        return null;
                    });
                    purged += batch.size();
                } catch (Exception e) {
                    log.warn("回收站清理批次失败（{} 条），本批回滚，留待下次清理：{}",
                            batch.size(), e.getMessage(), e);
                    failed = true;
                }
            }
            if (failed || tasks.size() < PURGE_BATCH_SIZE) {
                break;
            }
        }
        return purged;
    }

    /** 每天 04:30 清理删除满保留期的任务（原 TrashService 的定时职责） */
    @Scheduled(cron = "0 30 4 * * *")
    public void scheduledPurge() {
        try {
            int count = purgeExpired(LocalDateTime.now().minusDays(keepDays()));
            if (count > 0) {
                log.info("回收站自动清理 {} 项任务（删除已超过 {} 天）", count, keepDays());
            }
        } catch (Exception e) {
            log.warn("回收站自动清理失败", e);
        }
    }
}

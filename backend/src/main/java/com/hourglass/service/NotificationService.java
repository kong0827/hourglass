package com.hourglass.service;

import com.hourglass.common.TaskCalc;
import com.hourglass.common.Texts;
import com.hourglass.common.Webhooks;
import com.hourglass.config.OutboundTemplates;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.BoardColumn;
import com.hourglass.entity.Task;
import com.hourglass.entity.Workspace;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.annotation.PreDestroy;

/**
 * 推送提醒（按空间隔离）。
 *
 * 2026-10-16 评估报告改造要点：
 *  - O-1：推送渠道 / 开关 / token 下沉到空间级（workspace.notify_channel / notify_enabled / notify_token），
 *         全局 app.notify.* 降级为默认值；每次尝试都回写 workspace.notify_last_at / notify_last_status，
 *         让设置页能显示"是否真正生效"。
 *  - O-1③：「测试推送」走与定时任务完全相同的开关判断，未启用时如实说明，不再返回"假绿"。
 *  - N-1：任务级提醒除了外部渠道，还写入应用内通知（app_notification），投递给任务负责人本人
 *         （remind_target=owner+admin 时再带上空间主），因此不配群机器人也能收到提醒。
 */
@Service
public class NotificationService {

    private static final Logger log = LoggerFactory.getLogger(NotificationService.class);
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final int REMIND_WINDOW_HOURS = 6;
    /** webhook 异步发送队列上限；满了就丢弃本轮，任务下一轮扫描重试 */
    private static final int SEND_QUEUE_CAPACITY = 100;
    private static final AtomicInteger SEND_THREAD_SEQ = new AtomicInteger();
    /** pushplus 官方端点：统一 token 只发这里，绝不发给空间自填地址 */
    private static final String PUSHPLUS_ENDPOINT = "https://www.pushplus.plus/send";
    /** 无到期待办时的静默原因：日志按它降噪，文案改动必须同步这里 */
    private static final String QUIET_DIGEST_REASON = "当前无逾期或今日到期任务，静默跳过";
    /** 未启用推送时的统一说明（设置页与测试推送共用，避免"测试通过但定时不发"） */
    public static final String DISABLED_REASON =
            "外部推送未启用（app.notify.enabled 未打开），本次不发送外部消息；站内提醒/汇总不受影响";

    private final TaskMapper taskMapper;
    private final WorkspaceMapper workspaceMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final UserMapper userMapper;
    private final AppNotificationService appNotificationService;
    /** 站内提醒按接收人的项目可见范围过滤，隐藏项目不推送 */
    private final ProjectAccessService projectAccess;
    /** 个人偏好：每日汇总可按人关闭 */
    private final UserNotificationPreferenceService preferenceService;
    /** 任务字段「提醒时间」的邮件/企微渠道复用通用通知投递 */
    private final NotificationEventService notificationEvents;
    private final WorkspaceMetaCache metaCache;
    private final OutboundTemplates templates;
    /** 有界发送池：不占用调度线程，同一时间最多 2 个 webhook 在飞 */
    private final ThreadPoolExecutor remindSender;
    /** 正在发送中的任务 id：多轮扫描重叠时同一任务不重复发送 */
    private final Set<String> remindInFlight = ConcurrentHashMap.newKeySet();

    @Value("${app.notify.enabled:false}")
    private boolean enabled;

    @Value("${app.notify.type:webhook}")
    private String type;

    @Value("${app.notify.token:}")
    private String token;

    @Value("${app.notify.link:}")
    private String link;

    public NotificationService(TaskMapper taskMapper, WorkspaceMapper workspaceMapper,
                               WorkspaceMemberMapper memberMapper, UserMapper userMapper,
                               AppNotificationService appNotificationService,
                               ProjectAccessService projectAccess,
                               UserNotificationPreferenceService preferenceService,
                               NotificationEventService notificationEvents,
                               WorkspaceMetaCache metaCache,
                               OutboundTemplates templates) {
        this.taskMapper = taskMapper;
        this.workspaceMapper = workspaceMapper;
        this.memberMapper = memberMapper;
        this.userMapper = userMapper;
        this.appNotificationService = appNotificationService;
        this.projectAccess = projectAccess;
        this.preferenceService = preferenceService;
        this.notificationEvents = notificationEvents;
        this.metaCache = metaCache;
        /* OPS-2：webhook 与 AI 共用出站连接池；默认连接 2s / 读 3s、不跟随重定向，可在「运行与限制」里调整 */
        this.templates = templates;
        this.remindSender = new ThreadPoolExecutor(2, 2, 60L, TimeUnit.SECONDS,
                new LinkedBlockingQueue<Runnable>(SEND_QUEUE_CAPACITY),
                new ThreadFactory() {
                    @Override
                    public Thread newThread(Runnable r) {
                        Thread t = new Thread(r, "remind-webhook-" + SEND_THREAD_SEQ.incrementAndGet());
                        t.setDaemon(true);
                        return t;
                    }
                },
                new ThreadPoolExecutor.AbortPolicy());
    }

    @PreDestroy
    public void shutdownRemindSender() {
        remindSender.shutdownNow();
    }

    /* ==================== 生效判定（O-1） ==================== */

    /** 空间级开关优先；为 null（历史行）时跟随全局环境变量 */
    public boolean effectiveEnabled(Workspace ws) {
        if (ws != null && ws.getNotifyEnabled() != null) {
            return ws.getNotifyEnabled();
        }
        return enabled;
    }

    /**
     * BUG-12：站内通知开关与外部推送开关相互独立。
     * 默认启用（null），关闭外部渠道不会连带停掉站内提醒。
     */
    public boolean effectiveInAppEnabled(Workspace ws) {
        if (ws != null && ws.getNotifyInAppEnabled() != null) {
            return ws.getNotifyInAppEnabled();
        }
        return true;
    }

    /** 空间级渠道优先；为空时跟随全局 NOTIFY_TYPE */
    public String effectiveChannel(Workspace ws) {        String ch = ws == null ? null : Texts.trimToNull(ws.getNotifyChannel());
        if (ch == null) {
            ch = type == null ? "webhook" : type.trim().toLowerCase();
        }
        return ch;
    }

    /** 空间级 token 优先；为空时用全局 NOTIFY_TOKEN */
    public String effectiveToken(Workspace ws) {
        String tk = ws == null ? null : Texts.trimToNull(ws.getNotifyToken());
        return tk != null ? tk : Texts.trimToNull(token);
    }

    /**
     * 实际发送地址：空间地址优先；Server 酱只填了 Token 时按官方端点补全，
     * 与设置页「只填 Token 时服务端会自动补全端点」的提示保持一致。
     */
    public String effectiveHook(Workspace ws) {
        String hook = Texts.trimToNull(ws == null ? null : ws.getNotifyWebhook());
        if (hook != null) {
            return hook;
        }
        if ("serverchan".equals(effectiveChannel(ws))) {
            String tk = effectiveToken(ws);
            if (tk != null) {
                return "https://sctapi.ftqq.com/" + tk + ".send";
            }
        }
        return null;
    }

    /* ==================== 定时任务 ==================== */

    @Scheduled(cron = "${app.notify.cron:0 0 9 * * *}")
    public void dailyPush() {
        List<Workspace> all;
        try {
            all = workspaceMapper.selectAll();
        } catch (Exception e) {
            log.warn("每日提醒：读取空间列表失败", e);
            return;
        }
        int scanned = 0;
        int delivered = 0;
        int inAppTotal = 0;
        for (Workspace ws : all) {
            /* R-3：汇总现在也写应用内通知，因此不再只遍历"配了 webhook 的空间"；
               R-4：按空间隔离异常，一个空间失败不影响其它空间的当日汇总。 */
            try {
                if (!effectiveEnabled(ws) && !effectiveInAppEnabled(ws)) {
                    continue; // 外部推送与站内通知都关闭：定时汇总不发送
                }
                scanned++;
                Map<String, Object> result = pushDigest(ws, false);
                int inApp = result.get("inApp") instanceof Number ? ((Number) result.get("inApp")).intValue() : 0;
                boolean sent = Boolean.TRUE.equals(result.get("sent"));
                if (sent || inApp > 0) {
                    delivered++;
                    inAppTotal += inApp;
                }
                if (!sent && inApp == 0 && QUIET_DIGEST_REASON.equals(String.valueOf(result.get("reason")))) {
                    /* 「当前无到期待办」是预期结果：逐空间降为 DEBUG，避免每天刷十几条相同内容 */
                    log.debug("每日提醒检查（{}）：{}", ws.getName(), result);
                } else {
                    /* 送达、失败、渠道未确认都要留 INFO，汇总日志只做整体计数 */
                    log.info("每日提醒检查（{}）：{}", ws.getName(), result);
                }
            } catch (Exception e) {
                log.warn("每日提醒推送异常（空间 {}），已跳过该空间", ws.getId(), e);
            }
        }
        /* 汇总日志才是诊断信号：一轮到底扫了几个空间、有没有真的送达 */
        log.info("每日提醒检查完成：扫描空间 {} 个，送达 {} 个，站内送达 {} 人", scanned, delivered, inAppTotal);
    }

    @Scheduled(cron = "0 */5 * * * *")
    public void remindScan() {
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime windowStart = now.minusHours(REMIND_WINDOW_HOURS);
        List<Task> due;
        List<Task> expired;
        try {
            /* 跨空间各一条 SQL：不再"每个空间 2 条"，空间数量与扫描成本脱钩 */
            due = taskMapper.selectRemindDueAll(now, windowStart);
            expired = taskMapper.selectRemindExpiredAll(windowStart);
        } catch (Exception e) {
            log.warn("任务级提醒扫描：跨空间查询失败，本轮跳过", e);
            return;
        }
        if (due.isEmpty() && expired.isEmpty()) {
            return;
        }
        Map<String, List<Task>> dueByWs = groupByWorkspace(due);
        Map<String, List<Task>> expiredByWs = groupByWorkspace(expired);
        Set<String> workspaceIds = new LinkedHashSet<String>(dueByWs.keySet());
        workspaceIds.addAll(expiredByWs.keySet());
        for (String wsId : workspaceIds) {
            /* 第九轮/复评 R-4：按空间隔离异常。
               原实现用一个 try 包住全部空间的循环，任一空间抛异常会让后续空间的当轮提醒全部停发。 */
            try {
                Workspace ws = workspaceMapper.selectById(wsId);
                if (ws == null) {
                    log.warn("任务级提醒扫描：空间 {} 不存在（任务可能已随空间删除），本轮跳过", wsId);
                    continue;
                }
                List<Task> wsDue = dueByWs.get(wsId);
                List<Task> wsExpired = expiredByWs.get(wsId);
                scanWorkspaceReminders(ws,
                        wsDue == null ? Collections.<Task>emptyList() : wsDue,
                        wsExpired == null ? Collections.<Task>emptyList() : wsExpired);
            } catch (Exception e) {
                log.warn("任务级提醒扫描异常（空间 {}），已跳过该空间继续处理其它空间", wsId, e);
            }
        }
    }

    private Map<String, List<Task>> groupByWorkspace(List<Task> tasks) {
        Map<String, List<Task>> out = new LinkedHashMap<String, List<Task>>();
        for (Task t : tasks) {
            List<Task> list = out.get(t.getWorkspaceId());
            if (list == null) {
                list = new ArrayList<Task>();
                out.put(t.getWorkspaceId(), list);
            }
            list.add(t);
        }
        return out;
    }

    /** 单空间一轮提醒扫描（本方法内的异常由调用方按空间兜住） */
    private void scanWorkspaceReminders(Workspace ws, List<Task> due, List<Task> expired) {
        boolean inAppEnabled = effectiveInAppEnabled(ws);
        boolean externalEnabled = effectiveEnabled(ws);
        String hook = externalEnabled ? effectiveHook(ws) : null;
        /* 成员名→账号映射每空间只查一次；本空间没有到期任务时不必查成员 */
        Map<String, String> memberByName = due.isEmpty()
                ? Collections.<String, String>emptyMap() : memberNameMap(ws.getId());
        List<String> workspaceOwners = due.isEmpty()
                ? Collections.<String>emptyList() : workspaceOwnerIds(ws.getId());
        for (Task t : due) {
            /* 再按任务隔离一次：单条任务的数据异常不应影响同空间其它任务的提醒 */
            try {
                /* BUG-12：站内与外部各看各的开关；站内默认开启，关外部不会停站内 */
                /* 个人邮件/企微不受空间站内开关影响，统一在 notifyTaskRemind 内按人投递 */
                RemindDelivery inApp = notifyTaskRemind(ws, t, memberByName, workspaceOwners, inAppEnabled);
                if (hook != null) {
                    // 配了外部渠道：异步发送，成功后才闭环；失败/丢弃时留在 6 小时窗口内重试
                    scheduleRemindSend(ws, t, hook);
                } else if (inApp.delivered > 0) {
                    // 没配外部渠道：应用内确实写入（或 6 小时内已发过）才闭环
                    taskMapper.markRemindSent(t.getId());
                    log.info("提醒已通过站内通知送达 {} 人（task={}，空间 {} 未启用外部推送）",
                            inApp.delivered, t.getId(), ws.getId());
                } else if (!inAppEnabled) {
                    // 外部未配置且站内关闭：标记已处理，避免永久重试
                    taskMapper.markRemindSent(t.getId());
                    log.debug("提醒未送达：外部推送与站内通知均已关闭（task={}，空间 {}）", t.getId(), ws.getId());
                } else if (inApp.reachable == 0) {
                    /* 负责人已退出空间或项目不可见：没有可收件人，标记终态避免每 5 分钟重试，但日志必须如实 */
                    taskMapper.markRemindSent(t.getId());
                    log.warn("提醒未送达：没有可接收的成员（负责人已退出空间或项目不可见），标记已处理（task={}，空间 {}）",
                            t.getId(), ws.getId());
                } else {
                    /* 有可达收件人但写入失败：保留提醒，下一轮扫描重试 */
                    log.warn("提醒写入失败，保留重试（task={}，空间 {}，可达 {} 人）",
                            t.getId(), ws.getId(), inApp.reachable);
                }
            } catch (Exception e) {
                log.warn("单条任务提醒处理失败（task={}），已跳过", t.getId(), e);
            }
        }
        for (Task t : expired) {
            try {
                taskMapper.markRemindSent(t.getId());
                log.debug("提醒时间已过（task={}，空间 {}），标记为已处理，未推送", t.getId(), ws.getId());
            } catch (Exception e) {
                log.warn("过期提醒标记失败（task={}），已跳过", t.getId(), e);
            }
        }
    }

    /**
     * 把单条 webhook 发送交给有界线程池，不阻塞调度线程。
     * 同一任务若上一轮还在发送中则本轮跳过（不写库、不重复发）；
     * 成功后在发送线程里 markRemindSent，失败则清除在飞标记，留待下一轮重试。
     */
    private void scheduleRemindSend(Workspace ws, Task t, String hook) {
        final String taskId = t.getId();
        if (!remindInFlight.add(taskId)) {
            return;
        }
        final String content = buildTaskRemindContent(ws, t);
        try {
            remindSender.execute(new Runnable() {
                @Override
                public void run() {
                    try {
                        if (sendContent(ws, content, hook)) {
                            taskMapper.markRemindSent(taskId);
                        }
                    } catch (Exception e) {
                        log.warn("提醒推送处理失败（task={}），保留待重试", taskId, e);
                    } finally {
                        remindInFlight.remove(taskId);
                    }
                }
            });
        } catch (RejectedExecutionException e) {
            remindInFlight.remove(taskId);
            log.warn("提醒推送队列已满（容量 {}），本轮丢弃 task={} 的 webhook，下一轮扫描重试",
                    SEND_QUEUE_CAPACITY, taskId);
        }
    }

    /** 一次站内提醒的结果：可达人数用于区分「无人可收」与「写入失败」，delivered 含 6 小时内已发过的人。 */
    private static final class RemindDelivery {
        final int reachable;
        final int delivered;

        RemindDelivery(int reachable, int delivered) {
            this.reachable = reachable;
            this.delivered = delivered;
        }
    }

    /**
     * N-1：任务级提醒投递给负责人本人（可选带上全部空间主）。
     * 站内按空间开关；邮件/企微按个人偏好，与通用定时提醒统一走 scheduled_reminder。
     */
    private RemindDelivery notifyTaskRemind(Workspace ws, Task t, Map<String, String> memberByName,
                                            List<String> workspaceOwners, boolean inAppEnabled) {
        Set<String> targets = resolveRecipients(ws, t, memberByName, workspaceOwners);
        if (targets.isEmpty()) {
            return new RemindDelivery(0, 0);
        }
        String title = "任务提醒：" + t.getTitle();
        StringBuilder body = new StringBuilder();
        body.append("优先级 ").append(t.getPriority());
        if (t.getDueDate() != null) {
            body.append(" · 截止 ").append(t.getDueDate());
        }
        if (t.getBlockedReason() != null) {
            body.append(" · 卡点：").append(Texts.cut(t.getBlockedReason(), 60));
        }
        int reachable = 0;
        int delivered = 0;
        for (String uid : targets) {
            if (!canReceiveInApp(ws, uid, t)) {
                continue;
            }
            reachable++;
            AppNotificationService.PushResult inAppResult = inAppEnabled
                    ? appNotificationService.pushResult(uid, ws.getId(), "task_remind", title,
                    body.toString(), t.getId())
                    : null;
            /* 去重命中说明 6 小时内已经提醒过本人，算已送达；写入失败则保留待重试 */
            if (inAppResult != null && inAppResult != AppNotificationService.PushResult.FAILED) {
                delivered++;
            }
            /* 邮件/企微只在本轮首次提醒时入队，避免站内去重命中后每 5 分钟重复发信 */
            if (inAppResult != AppNotificationService.PushResult.DEDUPED) {
                try {
                    if (notificationEvents.pushTaskRemindChannels(uid, ws.getId(), title, body.toString(),
                            "task", t.getId(), t.getReqId()) > 0) {
                        delivered++;
                    }
                } catch (Exception e) {
                    log.warn("任务提醒邮件/企微入队失败（不影响站内）：user={} task={}", uid, t.getId(), e);
                }
            }
        }
        return new RemindDelivery(reachable, delivered);
    }

    /** 站内提醒不越过项目可见范围；校验异常按不可见处理，避免整轮扫描中断 */
    private boolean canReceiveInApp(Workspace ws, String userId, Task t) {
        try {
            /* 已移除成员的历史任务仍可能绑定 owner_user_id，不能只按项目可见性放行 */
            if (memberMapper.selectMember(ws.getId(), userId) == null) {
                return false;
            }
            return projectAccess.canView(ws.getId(), userId, t.getReqId());
        } catch (Exception e) {
            log.warn("校验通知接收人项目可见性失败（跳过站内提醒）：user={} workspace={}", userId, ws.getId(), e);
            return false;
        }
    }

    /**
     * 解析"提醒谁"：
     *  - owner（默认）：负责人的账号（优先 owner_user_id，历史行回落显示名匹配空间成员）
     *  - owner+admin：负责人 + 全部空间主（多空间主等权）
     */
    private Set<String> resolveRecipients(Workspace ws, Task t, Map<String, String> memberByName,
                                          List<String> workspaceOwners) {
        Set<String> out = new LinkedHashSet<String>();
        String ownerId = Texts.trimToNull(t.getOwnerUserId());
        if (ownerId != null) {
            out.add(ownerId);
        } else {
            String byName = matchMemberByName(memberByName, t.getOwner());
            if (byName != null) {
                out.add(byName);
            }
        }
        if ("owner+admin".equals(t.getRemindTarget())) {
            if (!workspaceOwners.isEmpty()) {
                out.addAll(workspaceOwners);
            } else if (ws.getOwnerId() != null) {
                /* 历史兜底：角色数据异常时仍能提醒创建者 */
                out.add(ws.getOwnerId());
            }
        }
        return out;
    }

    /** 空间主账号集合：提醒「负责人 + 空间主」时覆盖全部空间主，而不是只看创建者 */
    private List<String> workspaceOwnerIds(String workspaceId) {
        List<String> ids = new ArrayList<String>();
        for (WorkspaceMember m : memberMapper.selectByWorkspace(workspaceId)) {
            if (m == null || !ProjectAccessService.ROLE_OWNER.equals(m.getRole())) {
                continue;
            }
            String uid = Texts.trimToNull(m.getUserId());
            if (uid != null) {
                ids.add(uid);
            }
        }
        return ids;
    }

    /** 空间成员显示名 → 账号ID（每轮扫描只查一次，避免逐任务 N+1） */
    private Map<String, String> memberNameMap(String workspaceId) {
        Map<String, String> map = new java.util.HashMap<String, String>();
        List<WorkspaceMember> members = memberMapper.selectByWorkspace(workspaceId);
        List<String> ids = new ArrayList<String>(members.size());
        for (WorkspaceMember m : members) {
            if (m.getUserId() != null) {
                ids.add(m.getUserId());
            }
        }
        if (ids.isEmpty()) {
            return map;
        }
        Map<String, String> nameById = new java.util.HashMap<String, String>();
        for (AppUser u : userMapper.selectByIds(ids)) {
            String name = u == null ? null : Texts.trimToNull(u.getDisplayName());
            if (name != null) {
                nameById.put(u.getId(), name);
            }
        }
        for (WorkspaceMember m : members) {
            String name = nameById.get(m.getUserId());
            if (name != null && !map.containsKey(name)) {
                map.put(name, m.getUserId());
            }
        }
        return map;
    }

    private String matchMemberByName(Map<String, String> memberByName, String displayName) {
        String name = Texts.trimToNull(displayName);
        return name == null ? null : memberByName.get(name);
    }

    /* ==================== 手动测试推送（O-1③） ==================== */

    /**
     * 汇总推送（POST /api/notify/test 手动触发时 force=true，作用于当前空间）。
     * force 只影响"空了也发"，不再绕过开关：未启用时如实返回未发送与原因。
     */
    public Map<String, Object> push(Workspace ws, boolean force) {
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        if (!effectiveEnabled(ws)) {
            res.put("sent", false);
            res.put("enabled", false);
            res.put("reason", DISABLED_REASON);
            return res;
        }
        /* 手动测试只走外部渠道：站内汇总只应由每日任务生成，否则点几次测试就多几条重复站内信 */
        Map<String, Object> out = pushDigest(ws, force, false);
        out.put("enabled", true);
        return out;    }

    private Map<String, Object> pushDigest(Workspace ws, boolean force) {
        return pushDigest(ws, force, true);
    }

    private String processingRuleOf(String workspaceId, String column) {
        if ("done".equals(column)) {
            return "done";
        }
        if ("backlog".equals(column)) {
            return "backlog";
        }
        BoardColumn c = metaCache.column(workspaceId, column);
        String rule = c == null ? null : c.getProcessingRule();
        return rule == null ? "normal" : rule;
    }

    private Map<String, Object> pushDigest(Workspace ws, boolean force, boolean withInApp) {
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        LocalDate today = LocalDate.now();
        List<Task> over = new ArrayList<Task>();
        List<Task> todayDue = new ArrayList<Task>();
        for (Task t : taskMapper.selectAll(ws.getId())) {
            /* selectAll 含回收站，汇总不能把已删除任务算成今天的待办 */
            if (t.getDeletedAt() != null) {
                continue;
            }
            String rule = processingRuleOf(ws.getId(), t.getBoardColumn());
            String kind = TaskCalc.dueKind(t.getBoardColumn(), rule, t.getDueDate(), today);
            if ("over".equals(kind)) {
                over.add(t);
            } else if ("today".equals(kind)) {
                todayDue.add(t);
            }
        }
        over.sort(new Comparator<Task>() {
            @Override
            public int compare(Task a, Task b) {
                return a.getDueDate().compareTo(b.getDueDate());
            }
        });

        if (!force && over.isEmpty() && todayDue.isEmpty()) {
            res.put("sent", false);
            res.put("reason", QUIET_DIGEST_REASON);
            return res;
        }

        /* BUG-12：站内汇总只受站内开关控制，外部汇总只受推送开关控制 */
        DigestDelivery inApp = withInApp && effectiveInAppEnabled(ws)
                ? pushDigestInApp(ws, over, todayDue) : DigestDelivery.NONE;
        res.put("inApp", inApp.inserted);

        String hook = effectiveEnabled(ws) ? effectiveHook(ws) : null;
        if (hook == null) {
            res.put("sent", false);
            res.put("reason", digestNoHookReason(ws, withInApp, inApp));
            return res;
        }

        Set<String> hiddenAny = projectAccess.projectsHiddenFromAnyMember(ws.getId());
        List<Task> externalOver = filterExternalDigest(over, hiddenAny);
        List<Task> externalToday = filterExternalDigest(todayDue, hiddenAny);
        String content = buildDigestContent(ws, externalOver, externalToday, today, force);
        boolean sent = sendContent(ws, content, hook);
        res.put("sent", sent);
        res.put("content", content);
        if (!sent) {
            res.put("reason", "推送请求失败或被渠道拒绝（详见服务端日志，也可看本页「上次推送」）");
        }
        return res;
    }

    /** 一次站内汇总的结果：inserted 为真正写入，deduped 为 6 小时内已发过，failed 为写库失败。 */
    private static final class DigestDelivery {
        static final DigestDelivery NONE = new DigestDelivery(0, 0, 0, 0);

        final int inserted;
        final int deduped;
        final int failed;
        final int skippedPreferences;

        DigestDelivery(int inserted, int deduped, int failed, int skippedPreferences) {
            this.inserted = inserted;
            this.deduped = deduped;
            this.failed = failed;
            this.skippedPreferences = skippedPreferences;
        }
    }

    /** 没有外部渠道时如实说明站内结果，不能把「没配置渠道」「没人可发」「写入失败」混成一句。 */
    private String digestNoHookReason(Workspace ws, boolean withInApp, DigestDelivery inApp) {
        if (!withInApp) {
            return "当前操作只走外部渠道，且该空间未启用外部推送";
        }
        if (!effectiveInAppEnabled(ws)) {
            return "外部推送与站内通知均已关闭（检查「通知推送」开关与地址）";
        }
        if (inApp.inserted > 0) {
            return "该空间未启用外部推送，已通过站内通知送达 " + inApp.inserted + " 人";
        }
        if (inApp.deduped > 0) {
            return "6 小时内已发过今日汇总，未重复写入站内通知";
        }
        if (inApp.failed > 0) {
            return "站内汇总写入失败 " + inApp.failed + " 人（详见服务端日志），可稍后重试";
        }
        if (inApp.skippedPreferences > 0) {
            return "可汇总的负责人都关闭了「每日汇总」，本次未发送";
        }
        return "没有需要汇总的负责人（任务未指派或负责人已不在空间）";
    }

    /**
     * R-3：把当日汇总按负责人分组写入应用内通知。
     * 归属判定与任务级提醒一致：优先 owner_user_id，历史行回落显示名匹配空间成员。
     */
    private DigestDelivery pushDigestInApp(Workspace ws, List<Task> over, List<Task> todayDue) {
        Map<String, List<Task>> byUser = new LinkedHashMap<String, List<Task>>();
        Map<String, String> memberByName = memberNameMap(ws.getId());
        for (Task t : over) {
            addDigestTarget(byUser, memberByName, ws, t);
        }
        for (Task t : todayDue) {
            addDigestTarget(byUser, memberByName, ws, t);
        }
        LocalDate today = LocalDate.now();
        int inserted = 0;
        int deduped = 0;
        int failed = 0;
        int skippedPreferences = 0;
        for (Map.Entry<String, List<Task>> e : byUser.entrySet()) {
            if (!preferenceService.inAppEnabled(e.getKey(), UserNotificationPreferenceService.DAILY_DIGEST)) {
                skippedPreferences++;
                continue;
            }
            int overN = 0;
            int todayN = 0;
            for (Task t : e.getValue()) {
                String rule = processingRuleOf(ws.getId(), t.getBoardColumn());
                String kind = TaskCalc.dueKind(t.getBoardColumn(), rule, t.getDueDate(), today);
                if ("over".equals(kind)) {
                    overN++;
                } else if ("today".equals(kind)) {
                    todayN++;
                }
            }
            StringBuilder body = new StringBuilder("我的任务：");
            if (overN > 0) {
                body.append("逾期 ").append(overN).append(" 项");
            }
            if (overN > 0 && todayN > 0) {
                body.append(" · ");
            }
            if (todayN > 0) {
                body.append("今天到期 ").append(todayN).append(" 项");
            }
            /* 只把真正写入的通知算送达：6 小时去重命中与写库失败都不应虚增人数 */
            AppNotificationService.PushResult result = appNotificationService.pushResult(e.getKey(), ws.getId(),
                    "task_due", "今日任务汇总", body.toString(), null);
            if (result == AppNotificationService.PushResult.INSERTED) {
                inserted++;
            } else if (result == AppNotificationService.PushResult.DEDUPED) {
                deduped++;
            } else {
                failed++;
            }
        }
        return new DigestDelivery(inserted, deduped, failed, skippedPreferences);
    }

    private void addDigestTarget(Map<String, List<Task>> byUser, Map<String, String> memberByName,
                                 Workspace ws, Task t) {
        String uid = Texts.trimToNull(t.getOwnerUserId());
        if (uid == null) {
            uid = matchMemberByName(memberByName, t.getOwner());
        }
        if (uid == null || !canReceiveInApp(ws, uid, t)) {
            return;
        }
        List<Task> list = byUser.get(uid);
        if (list == null) {
            list = new ArrayList<Task>();
            byUser.put(uid, list);
        }
        list.add(t);
    }

    private List<Task> filterExternalDigest(List<Task> tasks, Set<String> hidden) {
        if (tasks == null || tasks.isEmpty() || hidden == null || hidden.isEmpty()) {
            return tasks == null ? Collections.<Task>emptyList() : tasks;
        }
        List<Task> out = new ArrayList<Task>();
        for (Task t : tasks) {
            if (t.getReqId() == null || !hidden.contains(t.getReqId())) {
                out.add(t);
            }
        }
        return out;
    }

    private String workspaceTag(Workspace ws) {
        return "personal".equals(ws.getType()) ? "【工作台】" : ("【工作台·" + ws.getName() + "】");
    }

    private String buildDigestContent(Workspace ws, List<Task> over, List<Task> todayDue, LocalDate today, boolean test) {
        StringBuilder sb = new StringBuilder();
        sb.append(workspaceTag(ws)).append("任务提醒 ").append(today);
        if (test && over.isEmpty() && todayDue.isEmpty()) {
            sb.append("\n测试推送 ✔ 服务正常，当前无逾期与今日到期任务。");
        } else {
            if (!over.isEmpty()) {
                sb.append("\n逾期 ").append(over.size()).append(" 项：");
                int n = Math.min(over.size(), 10);
                for (int i = 0; i < n; i++) {
                    Task t = over.get(i);
                    long days = ChronoUnit.DAYS.between(t.getDueDate(), today);
                    sb.append("\n· [").append(t.getPriority()).append("] ").append(t.getTitle())
                      .append("（").append(t.getOwner()).append("，逾期 ").append(days).append(" 天）");
                }
                if (over.size() > n) {
                    sb.append("\n…等共 ").append(over.size()).append(" 项");
                }
            }
            if (!todayDue.isEmpty()) {
                sb.append("\n今天到期 ").append(todayDue.size()).append(" 项：");
                int n = Math.min(todayDue.size(), 10);
                for (int i = 0; i < n; i++) {
                    Task t = todayDue.get(i);
                    sb.append("\n· [").append(t.getPriority()).append("] ").append(t.getTitle())
                      .append("（").append(t.getOwner()).append("）");
                }
                if (todayDue.size() > n) {
                    sb.append("\n…等共 ").append(todayDue.size()).append(" 项");
                }
            }
        }
        appendLink(sb);
        return sb.toString();
    }

    private String buildTaskRemindContent(Workspace ws, Task t) {
        StringBuilder sb = new StringBuilder();
        sb.append(workspaceTag(ws)).append("任务提醒：「").append(t.getTitle()).append("」");
        sb.append("\n优先级 ").append(t.getPriority()).append(" · 负责人 ").append(t.getOwner());
        if (t.getDueDate() != null) {
            sb.append(" · 截止 ").append(t.getDueDate());
        }
        if (t.getRemindAt() != null) {
            sb.append("\n提醒时间 ").append(t.getRemindAt().format(java.time.format.DateTimeFormatter.ofPattern("MM-dd HH:mm")));
        }
        if (t.getBlockedReason() != null) {
            sb.append("\n卡点：").append(Texts.cut(t.getBlockedReason(), 80));
        }
        appendLink(sb);
        return sb.toString();
    }

    private void appendLink(StringBuilder sb) {
        String linkText = Texts.trimToNull(link);
        if (linkText != null) {
            sb.append("\n打开看板：").append(linkText);
        }
    }

    /* ==================== 发送 ==================== */

    /**
     * 业务事件（发布准备等）发到空间配置的外部群机器人。
     * 与任务提醒不同：不写任务提醒的「上次推送」状态，避免覆盖设置页的提醒结果；
     * 返回 false 表示未启用外部推送或发送失败，由调用方如实提示。
     */
    public boolean sendGroupEvent(String workspaceId, String content) {
        Workspace ws = Texts.trimToNull(workspaceId) == null ? null : workspaceMapper.selectById(workspaceId);
        if (ws == null || !effectiveEnabled(ws)) {
            return false;
        }
        String hook = effectiveHook(ws);
        if (hook == null) {
            return false;
        }
        return sendContent(ws, content, hook, false);
    }

    /** 发布准备按企业群发送前复用同一个「外部推送」开关口径（空间级覆盖全局默认）。 */
    public boolean externalEnabled(String workspaceId) {
        Workspace ws = Texts.trimToNull(workspaceId) == null ? null : workspaceMapper.selectById(workspaceId);
        return ws != null && effectiveEnabled(ws);
    }

    /** 按渠道组装报文并发送，返回是否成功；同时回写"上次推送"状态（O-1 可视化依据） */
    private boolean sendContent(Workspace ws, String content, String hookRaw) {
        return sendContent(ws, content, hookRaw, true);
    }

    private boolean sendContent(Workspace ws, String content, String hookRaw, boolean writeResult) {
        String hook = Texts.trimToNull(hookRaw);
        if (hook == null) {
            if (writeResult) recordResult(ws, "failed:未配置推送地址");
            return false;
        }
        String channel = effectiveChannel(ws);
        if ("pushplus".equals(channel)) {
            // 统一 token 固定发往官方端点：空间自填地址只当"启用开关"，绝不接收入站 token
            hook = PUSHPLUS_ENDPOINT;
        } else {
            String err = Webhooks.check(hook);
            if (err != null) {
                log.warn("推送地址被拒绝（{}），空间 {}", err, ws.getId());
                if (writeResult) recordResult(ws, "failed:" + Texts.cut(err, 120));
                return false;
            }
        }
        Map<String, Object> payload = new LinkedHashMap<String, Object>();
        String title = content;
        String body = "";
        int idx = content.indexOf('\n');
        if (idx >= 0) {
            title = content.substring(0, idx);
            body = content.substring(idx + 1);
        }
        if ("serverchan".equals(channel)) {
            payload.put("title", title);
            payload.put("desp", body);
        } else if ("pushplus".equals(channel)) {
            String tk = effectiveToken(ws);
            if (tk == null) {
                log.warn("pushplus 渠道未配置 token（空间与全局都为空）");
                if (writeResult) recordResult(ws, "failed:未配置 PushPlus token");
                return false;
            }
            payload.put("token", tk);
            payload.put("title", title);
            payload.put("content", body);
            payload.put("template", "txt");
        } else {
            Map<String, Object> text = new LinkedHashMap<String, Object>();
            text.put("content", content);
            payload.put("msgtype", "text");
            payload.put("text", text);
        }
        try {
            String resp = templates.webhook().postForObject(hook, payload, String.class);
            if (!channelAccepted(channel, resp)) {
                // 未解析出渠道成功码（HTML 错误页/空响应/跳转页等）一律视为失败：提醒会保留待重试，不误标已发送
                log.warn("推送结果无法确认为成功（空间 {}，渠道 {}）：{}", ws.getId(), channel,
                        Texts.cut(resp == null ? "<空响应>" : resp, 200));
                if (writeResult) recordResult(ws, "failed:渠道未返回明确成功码");
                return false;
            }
            log.info("推送发送成功：空间={} 渠道={} 目标={}", ws.getId(), channel, safeHost(hook));
            if (writeResult) recordResult(ws, "success");
            return true;
        } catch (Exception e) {
            log.warn("推送请求失败（空间 {}，渠道 {}）：{}", ws.getId(), channel, safeError(e));
            /* 异常文本可能带完整 webhook（serverchan 的 URL 里就有 token），回写到设置页前先脱敏 */
            if (writeResult) recordResult(ws, "failed:" + Texts.cut(safeError(e), 120));
            return false;
        }
    }

    /** 推送地址可能把 token 放在 path/query（serverchan 即如此），日志只留主机名 */
    private static String safeHost(String url) {
        try {
            java.net.URI u = java.net.URI.create(url);
            if (u.getHost() == null) return "<url>";
            return u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
        } catch (RuntimeException ignored) {
            return "<url>";
        }
    }

    private static String safeError(Exception e) {
        String m = e.getMessage();
        if (m == null || m.trim().isEmpty()) {
            return e.getClass().getSimpleName();
        }
        return m.replaceAll("https?://\\S+", "<url>");
    }

    /** 推送结果回写（失败只记日志，不影响业务） */
    private void recordResult(Workspace ws, String status) {
        if (ws == null || ws.getId() == null) {
            return;
        }
        try {
            workspaceMapper.updateNotifyResult(ws.getId(), Texts.cut(status, 160));
        } catch (Exception e) {
            log.warn("回写推送状态失败（不影响业务）：{}", ws.getId(), e);
        }
    }

    /**
     * 严格成功判定：正文必须能解析为 JSON 对象，且按渠道协议在顶层给出明确的整数成功码。
     */
    private boolean channelAccepted(String channel, String body) {
        String text = Texts.trimToNull(body);
        if (text == null) {
            return false;
        }
        JsonNode root;
        try {
            root = JSON.readTree(text);
        } catch (Exception e) {
            return false;
        }
        if (root == null || !root.isObject()) {
            return false;
        }
        if ("pushplus".equals(channel)) {
            JsonNode code = root.get("code");
            return code != null && code.isInt() && (code.asInt() == 200 || code.asInt() == 0);
        }
        if ("serverchan".equals(channel)) {
            JsonNode code = root.get("code");
            return code != null && code.isInt() && code.asInt() == 0;
        }
        JsonNode errcode = root.get("errcode");
        return errcode != null && errcode.isInt() && errcode.asInt() == 0;
    }
}

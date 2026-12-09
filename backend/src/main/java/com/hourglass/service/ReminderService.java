package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Texts;
import com.hourglass.dto.BoardQuery;
import com.hourglass.dto.DemandPage;
import com.hourglass.dto.DemandQuery;
import com.hourglass.dto.NotificationPreferenceItem;
import com.hourglass.dto.ReminderCandidateView;
import com.hourglass.dto.ReminderCreateRequest;
import com.hourglass.dto.ReminderOptionView;
import com.hourglass.dto.ReminderRecipientView;
import com.hourglass.dto.ReminderUpdateRequest;
import com.hourglass.dto.ReminderView;
import com.hourglass.dto.ReqDocView;
import com.hourglass.dto.TaskListResponse;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Demand;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Reminder;
import com.hourglass.entity.ReminderRecipient;
import com.hourglass.entity.Task;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ReminderMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 对象级定时提醒：需求 / 工作项 / 文档上按一下，到点提醒自己或指定同事。
 *
 * <p>P1 只做单次提醒：一个对象 + 一个时间 + 一组收件人。收件人必须是空间成员，
 * 且当前能查看该对象；对象删除或收件人失权时，扫描任务会跳过该收件人，
 * 不把对象标题发给看不到它的人（也不因此阻断其他人签收）。
 */
@Service
public class ReminderService {

    private static final Logger log = LoggerFactory.getLogger(ReminderService.class);

    public static final String TYPE_DEMAND = "demand";
    public static final String TYPE_TASK = "task";
    public static final String TYPE_DOC = "doc";

    public static final String STATUS_SCHEDULED = "scheduled";
    public static final String STATUS_SENDING = "sending";
    public static final String STATUS_SENT = "sent";
    public static final String STATUS_CANCELED = "canceled";

    private static final String DELIVER_WAITING = "waiting";
    private static final String DELIVER_SENT = "sent";
    private static final String DELIVER_SKIPPED = "skipped";
    private static final String DELIVER_FAILED = "failed";

    /** 单轮扫描最多领取的提醒数；30 秒后再扫，避免一次长事务占住数据库 */
    private static final int SCAN_BATCH = 20;
    /** 单个提醒最多扫描次数：持续写库失败时停止重试并如实标记失败 */
    private static final int MAX_ATTEMPTS = 5;
    private static final int MAX_PER_USER = 100;
    private static final int MAX_PER_OBJECT = 20;
    private static final int MAX_LIST = 100;
    private static final int MAX_OPTIONS = 20;
    private static final int LEASE_MINUTES = 3;

    private static final Pattern ISO_DATE_TIME = Pattern.compile(
            "^\\d{4}-\\d{2}-\\d{2}[ T]\\d{1,2}:\\d{2}(:\\d{2})?$");
    private static final Pattern REL_MINUTES = Pattern.compile(
            "^(\\d{1,4}|[一二两三四五六七八九十]{1,3}|半)\\s*(分钟|分)\\s*(?:后|之后|以后)$");
    private static final Pattern REL_HOURS = Pattern.compile(
            "^(\\d{1,3}|[一二两三四五六七八九十]{1,3})\\s*(?:个)?(小时|钟头)\\s*(?:后|之后|以后)$");
    private static final Pattern REL_DAYS = Pattern.compile(
            "^(\\d{1,3}|[一二两三四五六七八九十]{1,3})\\s*天\\s*(?:后|之后|以后)$");
    private static final Pattern DAY_WORD = Pattern.compile("^(今天|明天|后天|下周[一二三四五六日天])\\s*(.*)$");
    private static final Pattern CLOCK = Pattern.compile(
            "^(上午|中午|下午|晚上)?\\s*(\\d{1,2}|[一二两三四五六七八九十]{1,3})\\s*(?:点|时|:)\\s*(\\d{1,2}|[一二两三四五六七八九十]{1,3})?\\s*分?$");

    private final ReminderMapper mapper;
    private final WorkspaceMemberMapper memberMapper;
    private final UserMapper userMapper;
    private final DemandMapper demandMapper;
    private final TaskMapper taskMapper;
    private final RequirementDocMapper docMapper;
    private final RequirementMapper requirementMapper;
    private final ProjectAccessService projectAccess;
    private final NotificationEventService notifications;
    private final UserNotificationPreferenceService preferences;
    private final DemandService demandService;
    private final TaskQueryService taskQueryService;
    private final RequirementDocService docService;

    public ReminderService(ReminderMapper mapper, WorkspaceMemberMapper memberMapper, UserMapper userMapper,
                           DemandMapper demandMapper, TaskMapper taskMapper, RequirementDocMapper docMapper,
                           RequirementMapper requirementMapper, ProjectAccessService projectAccess,
                           NotificationEventService notifications,
                           UserNotificationPreferenceService preferences,
                           DemandService demandService, TaskQueryService taskQueryService,
                           RequirementDocService docService) {
        this.mapper = mapper;
        this.memberMapper = memberMapper;
        this.userMapper = userMapper;
        this.demandMapper = demandMapper;
        this.taskMapper = taskMapper;
        this.docMapper = docMapper;
        this.requirementMapper = requirementMapper;
        this.projectAccess = projectAccess;
        this.notifications = notifications;
        this.preferences = preferences;
        this.demandService = demandService;
        this.taskQueryService = taskQueryService;
        this.docService = docService;
    }

    // ==================== 对外接口 ====================

    @Transactional
    public ReminderView create(String userId, String workspaceId, ReminderCreateRequest req) {
        String type = normalizeObjectType(req.getObjectType());
        Target target = requireTarget(workspaceId, type, Texts.trimToNull(req.getObjectId()));
        requireVisible(workspaceId, userId, type, target);
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime fireAt = parseFireAt(req.getFireAt(), now);
        if (mapper.countPendingCreated(workspaceId, userId) >= MAX_PER_USER) {
            throw AppException.badRequest("待提醒已有 " + MAX_PER_USER + " 条，请先取消一些再设置");
        }
        if (mapper.countPendingObject(workspaceId, type, target.id) >= MAX_PER_OBJECT) {
            throw AppException.badRequest("这条对象上的待提醒已有 " + MAX_PER_OBJECT + " 条");
        }
        List<String> recipientIds = normalizeRecipients(workspaceId, userId, type, target, req.getRecipientIds());

        Reminder reminder = new Reminder();
        reminder.setId(uuid32());
        reminder.setWorkspaceId(workspaceId);
        reminder.setObjectType(type);
        reminder.setObjectId(target.id);
        reminder.setObjectTitle(Texts.cut(nz(target.title), 255));
        reminder.setReqId(target.reqId);
        reminder.setCreatorId(userId);
        reminder.setNote(Texts.trimToNull(req.getNote()));
        reminder.setFireAt(fireAt);
        mapper.insert(reminder);

        List<ReminderRecipient> inserted = new ArrayList<ReminderRecipient>();
        for (String recipientId : recipientIds) {
            ReminderRecipient r = new ReminderRecipient();
            r.setReminderId(reminder.getId());
            r.setUserId(recipientId);
            r.setMailEnabled(Boolean.TRUE);
            mapper.insertRecipient(r);
            inserted.add(r);
        }
        return toView(userId, reminder, inserted);
    }

    public List<ReminderView> listMine(String userId, String workspaceId, String scope, String status) {
        String normalizedScope = "received".equals(scope) ? "received" : "created";
        String normalizedStatus = normalizeStatus(status);
        List<Reminder> rows = "received".equals(normalizedScope)
                ? mapper.selectReceived(workspaceId, userId, normalizedStatus, MAX_LIST)
                : mapper.selectCreated(workspaceId, userId, normalizedStatus, MAX_LIST);
        return toViews(userId, rows);
    }

    public List<ReminderView> listObject(String userId, String workspaceId,
                                         String objectType, String objectId, String status) {
        String type = normalizeObjectType(objectType);
        String id = Texts.trimToNull(objectId);
        if (id == null) {
            throw AppException.badRequest("缺少对象ID");
        }
        Target target = requireTarget(workspaceId, type, id);
        requireVisible(workspaceId, userId, type, target);
        List<Reminder> rows = mapper.selectByObject(workspaceId, type, id, userId,
                normalizeStatus(status), MAX_LIST);
        return toViews(userId, rows);
    }

    /**
     * AI 卡片只选到对象类型时，按标题关键词找回候选对象。
     * 走各业务的可见性查询（而不是直接扫表），只返回当前用户能打开的对象。
     */
    public List<ReminderOptionView> searchObjects(String userId, String workspaceId,
                                                  String objectType, String keyword) {
        String type = normalizeObjectType(objectType);
        String query = Texts.trimToNull(keyword);
        List<ReminderOptionView> out = new ArrayList<ReminderOptionView>();
        if (query == null) {
            return out;
        }
        if (TYPE_DEMAND.equals(type)) {
            DemandQuery dq = new DemandQuery();
            dq.setQ(query);
            dq.setOffset(0);
            dq.setLimit(MAX_OPTIONS);
            DemandPage page = demandService.page(workspaceId, userId, dq);
            if (page != null && page.getItems() != null) {
                for (Demand d : page.getItems()) {
                    out.add(new ReminderOptionView(d.getId(), d.getTitle()));
                }
            }
        } else if (TYPE_TASK.equals(type)) {
            BoardQuery bq = new BoardQuery();
            bq.setQ(query);
            TaskListResponse resp = taskQueryService.list(workspaceId, userId, bq, "updated",
                    0, MAX_OPTIONS, true);
            if (resp != null && resp.getItems() != null) {
                for (Task t : resp.getItems()) {
                    if (t.getDeletedAt() == null) {
                        out.add(new ReminderOptionView(t.getId(), t.getTitle()));
                    }
                }
            }
        } else {
            List<ReqDocView> docs;
            try {
                docs = docService.list(workspaceId, userId, query);
            } catch (AppException e) {
                return out;
            }
            if (docs != null) {
                for (ReqDocView doc : docs.subList(0, Math.min(docs.size(), MAX_OPTIONS))) {
                    out.add(new ReminderOptionView(doc.getId(), doc.getTitle()));
                }
            }
        }
        return out;
    }

    @Transactional
    public ReminderView update(String userId, String workspaceId, String id, ReminderUpdateRequest req) {
        Reminder reminder = requireMine(workspaceId, userId, id);
        if (!STATUS_SCHEDULED.equals(reminder.getStatus())) {
            throw AppException.badRequest("提醒已发送或已取消，不能再修改");
        }
        if (req == null || (req.getFireAt() == null && req.getNote() == null)) {
            throw AppException.badRequest("没有需要修改的内容");
        }
        LocalDateTime fireAt = req.getFireAt() == null
                ? reminder.getFireAt()
                : parseFireAt(req.getFireAt(), LocalDateTime.now());
        String note = req.getNote() == null ? reminder.getNote() : Texts.trimToNull(req.getNote());
        if (mapper.updateSchedule(id, userId, fireAt, note) != 1) {
            throw AppException.conflict("提醒状态已变化，请刷新后重试");
        }
        reminder.setFireAt(fireAt);
        reminder.setNote(note);
        return toView(userId, reminder, mapper.selectRecipients(id));
    }

    /** 设置人取消整条；收件人只移除自己，不能取消别人的提醒。 */
    @Transactional
    public ReminderView cancel(String userId, String workspaceId, String id) {
        Reminder reminder = requireInWorkspace(workspaceId, id);
        if (userId.equals(reminder.getCreatorId())) {
            if (mapper.cancel(id, userId) != 1) {
                throw AppException.badRequest("提醒已发送或已取消，不能再取消");
            }
            reminder.setStatus(STATUS_CANCELED);
            return toView(userId, reminder, mapper.selectRecipients(id));
        }
        if (mapper.countRecipient(id, userId) == 0) {
            throw AppException.notFound("提醒不存在：" + id);
        }
        mapper.removeRecipient(id, userId);
        Reminder latest = mapper.selectById(id);
        return toView(userId, latest == null ? reminder : latest, mapper.selectRecipients(id));
    }

    /** 可选收件人：同空间成员一人一行，不可选的带上原因。 */
    public List<ReminderCandidateView> candidates(String userId, String workspaceId,
                                                  String objectType, String objectId) {
        String type = normalizeObjectType(objectType);
        Target target = requireTarget(workspaceId, type, Texts.trimToNull(objectId));
        requireVisible(workspaceId, userId, type, target);
        RequirementDoc doc = TYPE_DOC.equals(type) ? docMapper.selectById(target.id) : null;
        List<WorkspaceMember> members = memberMapper.selectByWorkspace(workspaceId);
        List<ReminderCandidateView> out = new ArrayList<ReminderCandidateView>();
        Set<String> seen = new HashSet<String>();
        for (WorkspaceMember member : members) {
            String id = member == null ? null : Texts.trimToNull(member.getUserId());
            if (id == null || !seen.add(id)) {
                continue;
            }
            boolean can = canViewTarget(workspaceId, id, type, target, doc);
            String name = memberName(member);
            out.add(new ReminderCandidateView(id, name, !can,
                    can ? null : "无该项目查看权限", id.equals(userId)));
        }
        Collections.sort(out, (a, b) -> {
            if (a.isMe() != b.isMe()) {
                return a.isMe() ? -1 : 1;
            }
            return nz(a.getName()).compareTo(nz(b.getName()));
        });
        return out;
    }

    /**
     * 把成员姓名 / 登录名 / 账号 ID 解析成收件人；用于 AI 一句话里的「提醒张三」。
     * 同一关键词匹配到多人时返回 null，由调用方追问，不猜人。
     */
    public String resolveRecipientId(String workspaceId, String raw) {
        String key = Texts.trimToNull(raw);
        if (key == null) {
            return null;
        }
        WorkspaceMember exact = memberMapper.selectMember(workspaceId, key);
        if (exact != null) {
            return exact.getUserId();
        }
        List<WorkspaceMember> members = memberMapper.selectByWorkspace(workspaceId);
        String hit = null;
        for (WorkspaceMember member : members) {
            String id = Texts.trimToNull(member.getUserId());
            if (id == null) {
                continue;
            }
            String name = Texts.trimToNull(member.getDisplayName());
            String username = Texts.trimToNull(member.getUsername());
            if (key.equals(name) || key.equals(username)) {
                if (hit != null && !hit.equals(id)) {
                    return null;
                }
                hit = id;
            }
        }
        return hit;
    }

    /** 对象快照：供 AI 预检与调度二次校验共用。 */
    public Target targetOf(String workspaceId, String objectType, String objectId) {
        try {
            return resolveTarget(workspaceId, normalizeObjectType(objectType), Texts.trimToNull(objectId));
        } catch (RuntimeException e) {
            return null;
        }
    }

    public boolean canView(String workspaceId, String userId, String objectType, String objectId) {
        try {
            String type = normalizeObjectType(objectType);
            Target target = resolveTarget(workspaceId, type, Texts.trimToNull(objectId));
            return target != null && canViewTarget(workspaceId, userId, type, target,
                    TYPE_DOC.equals(type) ? docMapper.selectById(target.id) : null);
        } catch (RuntimeException e) {
            return false;
        }
    }

    // ==================== 扫描与投递 ====================

    /**
     * 扫描到期提醒：先用租约领取，再逐个收件人复核权限后投递。
     * 单个收件人失败只标记该人，下一轮只重试 waiting/failed；全部完成才把提醒置为 sent。
     */
    public int scanDue() {
        LocalDateTime now = LocalDateTime.now();
        int delivered = 0;
        for (Reminder due : mapper.selectDue(now, SCAN_BATCH)) {
            String token = uuid32();
            if (mapper.claim(due.getId(), token, now, now.plusMinutes(LEASE_MINUTES)) != 1) {
                continue;
            }
            try {
                delivered += deliverOne(due.getId(), token);
            } catch (RuntimeException e) {
                log.warn("定时提醒投递异常，释放租约等待重试：reminder={}", due.getId(), e);
                mapper.release(due.getId(), token);
            }
        }
        return delivered;
    }

    private int deliverOne(String id, String token) {
        Reminder reminder = mapper.selectById(id);
        if (reminder == null || !STATUS_SENDING.equals(reminder.getStatus())) {
            return 0;
        }
        LocalDateTime now = LocalDateTime.now();
        Target target = targetOf(reminder.getWorkspaceId(), reminder.getObjectType(), reminder.getObjectId());
        if (target == null) {
            mapper.cancelSystem(id, now);
            notifyRemoved(reminder);
            return 0;
        }
        RequirementDoc doc = TYPE_DOC.equals(reminder.getObjectType())
                ? docMapper.selectById(reminder.getObjectId()) : null;
        List<ReminderRecipient> recipients = mapper.selectRecipients(id);
        int delivered = 0;
        for (ReminderRecipient recipient : recipients) {
            if (!DELIVER_WAITING.equals(recipient.getDeliverStatus())
                    && !DELIVER_FAILED.equals(recipient.getDeliverStatus())) {
                continue;
            }
            String userId = Texts.trimToNull(recipient.getUserId());
            if (userId == null || memberMapper.selectMember(reminder.getWorkspaceId(), userId) == null
                    || !canViewTarget(reminder.getWorkspaceId(), userId, reminder.getObjectType(), target, doc)) {
                mapper.updateRecipient(id, userId, DELIVER_SKIPPED, "已不在空间或无查看权限", null);
                continue;
            }
            boolean self = userId.equals(reminder.getCreatorId());
            boolean mail = Boolean.TRUE.equals(recipient.getMailEnabled()) && mailAllowed(userId, self);
            String title = "定时提醒：" + Texts.cut(nz(reminder.getObjectTitle()), 80);
            String body = reminderBody(reminder, self);
            boolean ok = notifications.notifyReminder(userId, reminder.getWorkspaceId(), title, body,
                    reminder.getObjectType(), reminder.getObjectId(), reminder.getReqId(), mail);
            if (ok) {
                mapper.updateRecipient(id, userId, DELIVER_SENT, null, now);
                delivered++;
            } else {
                mapper.updateRecipient(id, userId, DELIVER_FAILED, "投递失败", null);
            }
        }
        if (mapper.countUnfinishedRecipients(id) == 0) {
            mapper.markSent(id, token, now);
        } else if (reminder.getAttempts() != null && reminder.getAttempts() >= MAX_ATTEMPTS) {
            /* 持续失败：停止重试并如实记录，避免每 30 秒重复打日志、反复占用数据库 */
            for (ReminderRecipient recipient : recipients) {
                if (DELIVER_WAITING.equals(recipient.getDeliverStatus())
                        || DELIVER_FAILED.equals(recipient.getDeliverStatus())) {
                    mapper.updateRecipient(id, recipient.getUserId(), DELIVER_FAILED, "重试超限", null);
                }
            }
            mapper.markSent(id, token, now);
            log.warn("定时提醒重试超限，已停止重试：reminder={} attempts={}", id, reminder.getAttempts());
        } else {
            mapper.release(id, token);
        }
        return delivered;
    }

    /** 他人默认发邮件，个人偏好可关；自己只有显式开启邮件偏好才发。 */
    private boolean mailAllowed(String userId, boolean self) {
        try {
            NotificationPreferenceItem pref = preferences.get(userId,
                    UserNotificationPreferenceService.SCHEDULED_REMINDER);
            if (!Boolean.TRUE.equals(pref.getEmail())) {
                return false;
            }
            return !self || preferences.hasSaved(userId, UserNotificationPreferenceService.SCHEDULED_REMINDER);
        } catch (Exception e) {
            log.warn("读取定时提醒邮件偏好失败，按默认处理：user={} self={}", userId, self, e);
            return !self;
        }
    }

    private String reminderBody(Reminder reminder, boolean self) {
        String note = Texts.trimToNull(reminder.getNote());
        if (self) {
            return note == null ? "你设置的提醒到点了，记得查看这条" + objectTypeName(reminder.getObjectType()) : note;
        }
        String creator = displayName(reminder.getCreatorId());
        return "由" + (creator == null ? "同事" : creator) + "设置"
                + (note == null ? "" : "：" + note);
    }

    private void notifyRemoved(Reminder reminder) {
        try {
            String time = reminder.getFireAt() == null ? "" : "原定 " + reminder.getFireAt() + " ";
            notifications.notifySystem(reminder.getCreatorId(), reminder.getWorkspaceId(),
                    UserNotificationPreferenceService.SCHEDULED_REMINDER,
                    "定时提醒已取消",
                    "「" + nz(reminder.getObjectTitle()) + "」已删除，" + time + "的提醒已自动取消。",
                    null);
        } catch (Exception e) {
            log.warn("对象删除后通知提醒设置人失败：reminder={}", reminder.getId(), e);
        }
    }

    // ==================== 视图组装 ====================

    private List<ReminderView> toViews(String viewerId, List<Reminder> rows) {
        if (rows == null || rows.isEmpty()) {
            return new ArrayList<ReminderView>();
        }
        List<String> ids = new ArrayList<String>();
        for (Reminder row : rows) {
            ids.add(row.getId());
        }
        Map<String, List<ReminderRecipient>> grouped = new HashMap<String, List<ReminderRecipient>>();
        for (ReminderRecipient recipient : mapper.selectRecipientsByReminderIds(ids)) {
            List<ReminderRecipient> list = grouped.get(recipient.getReminderId());
            if (list == null) {
                list = new ArrayList<ReminderRecipient>();
                grouped.put(recipient.getReminderId(), list);
            }
            list.add(recipient);
        }
        List<ReminderView> out = new ArrayList<ReminderView>();
        for (Reminder row : rows) {
            List<ReminderRecipient> recipients = grouped.get(row.getId());
            out.add(toView(viewerId, row, recipients == null
                    ? Collections.<ReminderRecipient>emptyList() : recipients));
        }
        return out;
    }

    private ReminderView toView(String viewerId, Reminder reminder, List<ReminderRecipient> recipients) {
        boolean creator = viewerId.equals(reminder.getCreatorId());
        boolean isRecipient = false;
        for (ReminderRecipient recipient : recipients) {
            if (viewerId.equals(recipient.getUserId())) {
                isRecipient = true;
                break;
            }
        }
        ReminderView view = new ReminderView();
        view.setId(reminder.getId());
        view.setObjectType(reminder.getObjectType());
        view.setObjectId(reminder.getObjectId());
        view.setObjectTitle(reminder.getObjectTitle());
        view.setReqId(reminder.getReqId());
        view.setCreatorId(reminder.getCreatorId());
        view.setCreatorName(displayName(reminder.getCreatorId()));
        view.setNote(reminder.getNote());
        view.setFireAt(reminder.getFireAt());
        view.setStatus(reminder.getStatus());
        view.setSentAt(reminder.getSentAt());
        view.setCreatedAt(reminder.getCreatedAt());
        view.setHref(href(reminder));
        view.setCreator(creator);
        view.setCanEdit(creator && STATUS_SCHEDULED.equals(reminder.getStatus()));
        view.setCanCancel(creator && STATUS_SCHEDULED.equals(reminder.getStatus()));
        view.setCanRemoveSelf(!creator && isRecipient && STATUS_SCHEDULED.equals(reminder.getStatus()));
        for (ReminderRecipient recipient : recipients) {
            if (!creator && !viewerId.equals(recipient.getUserId())) {
                continue;
            }
            view.getRecipients().add(new ReminderRecipientView(recipient.getUserId(),
                    recipient.getDisplayName() == null ? recipient.getUserId() : recipient.getDisplayName(),
                    recipient.getMailEnabled(), recipient.getDeliverStatus(),
                    recipient.getSkipReason(), recipient.getDeliveredAt()));
        }
        return view;
    }

    private static String href(Reminder reminder) {
        StringBuilder sb = new StringBuilder("#/go?kind=").append(reminder.getObjectType())
                .append("&id=").append(reminder.getObjectId());
        if (Texts.trimToNull(reminder.getWorkspaceId()) != null) {
            sb.append("&ws=").append(reminder.getWorkspaceId());
        }
        return sb.toString();
    }

    // ==================== 对象与权限 ====================

    private Target requireTarget(String workspaceId, String type, String id) {
        if (id == null) {
            throw AppException.badRequest("缺少对象ID");
        }
        Target target = resolveTarget(workspaceId, type, id);
        if (target == null) {
            throw AppException.notFound("对象不存在：" + id);
        }
        return target;
    }

    private Target resolveTarget(String workspaceId, String type, String id) {
        if (id == null) {
            return null;
        }
        if (TYPE_DEMAND.equals(type)) {
            Demand demand = demandMapper.selectById(id);
            if (demand == null || !workspaceId.equals(demand.getWorkspaceId())) {
                return null;
            }
            return new Target(id, demand.getTitle(), demand.getReqId(), null);
        }
        if (TYPE_TASK.equals(type)) {
            Task task = taskMapper.selectById(id);
            if (task == null || !workspaceId.equals(task.getWorkspaceId())) {
                return null;
            }
            return new Target(id, task.getTitle(), task.getReqId(), null);
        }
        if (TYPE_DOC.equals(type)) {
            RequirementDoc doc = docMapper.selectById(id);
            if (doc == null || !workspaceId.equals(doc.getWorkspaceId())) {
                return null;
            }
            return new Target(id, doc.getTitle(), doc.getReqId(), doc);
        }
        throw AppException.badRequest("不支持的对象类型：" + type);
    }

    private void requireVisible(String workspaceId, String userId, String type, Target target) {
        if (!canViewTarget(workspaceId, userId, type, target,
                TYPE_DOC.equals(type) ? docMapper.selectById(target.id) : null)) {
            throw AppException.notFound("对象不存在或你没有查看权限");
        }
    }

    private boolean canViewTarget(String workspaceId, String userId, String type, Target target, RequirementDoc doc) {
        if (target == null) {
            return false;
        }
        if (TYPE_DOC.equals(type)) {
            return doc != null && docVisible(workspaceId, userId, doc);
        }
        return projectAccess.canView(workspaceId, userId, target.reqId);
    }

    /** 文档可见性 = 项目可见 + 文档级可见范围；空间级文档（reqId 为空）也要过文档级判定。 */
    private boolean docVisible(String workspaceId, String userId, RequirementDoc doc) {
        if (doc == null) {
            return false;
        }
        Requirement project = doc.getReqId() == null ? null : requirementMapper.selectById(doc.getReqId());
        if (!projectAccess.canViewDocProject(workspaceId, userId, project)) {
            return false;
        }
        boolean member = RequirementDocService.VIS_MEMBERS.equals(doc.getVisibility())
                && docMapper.countVisibilityMember(doc.getId(), userId) > 0;
        return RequirementDocService.canSeeDoc(doc.getVisibility(), doc.getOwnerUserId(), doc.getPublishedAt(),
                userId, projectAccess.roleOf(workspaceId, userId), member);
    }

    // ==================== 参数处理 ====================

    private List<String> normalizeRecipients(String workspaceId, String creatorId, String type,
                                             Target target, List<String> rawIds) {
        Set<String> seen = new LinkedHashSet<String>();
        if (rawIds == null || rawIds.isEmpty()) {
            seen.add(creatorId);
        } else {
            for (String raw : rawIds) {
                String id = Texts.trimToNull(raw);
                if (id != null) {
                    seen.add(id);
                }
            }
        }
        if (seen.isEmpty()) {
            seen.add(creatorId);
        }
        if (seen.size() > 20) {
            throw AppException.badRequest("提醒对象最多 20 人");
        }
        RequirementDoc doc = TYPE_DOC.equals(type) ? docMapper.selectById(target.id) : null;
        for (String id : seen) {
            WorkspaceMember member = memberMapper.selectMember(workspaceId, id);
            if (member == null) {
                throw AppException.badRequest("提醒对象不是当前空间成员");
            }
            if (!canViewTarget(workspaceId, id, type, target, doc)) {
                throw AppException.badRequest("「" + memberName(member) + "」没有该对象的查看权限，不能提醒");
            }
        }
        return new ArrayList<String>(seen);
    }

    public static String normalizeObjectType(String raw) {
        String type = Texts.trimToNull(raw);
        if (TYPE_DEMAND.equals(type) || TYPE_TASK.equals(type) || TYPE_DOC.equals(type)) {
            return type;
        }
        throw AppException.badRequest("不支持的对象类型：" + raw);
    }

    private static String normalizeStatus(String raw) {
        String status = Texts.trimToNull(raw);
        if (status == null) {
            return null;
        }
        if ("all".equals(status) || STATUS_SCHEDULED.equals(status) || STATUS_SENT.equals(status)
                || STATUS_CANCELED.equals(status)) {
            return status;
        }
        return null;
    }

    /**
     * 解析提醒时间：支持 yyyy-MM-dd HH:mm / yyyy-MM-ddTHH:mm、
     * 「两小时后」「30 分钟后」「明天 9:00」「今天下午 3 点」「下周一 9:00」。
     * 解析不了就明确报错让用户改写法，不猜一个时间。
     */
    public LocalDateTime parseFireAt(String raw, LocalDateTime now) {
        String text = normalizeTimeText(raw);
        if (text.isEmpty()) {
            throw AppException.badRequest("请选择提醒时间");
        }
        LocalDateTime result = null;
        if (ISO_DATE_TIME.matcher(text).matches()) {
            String candidate = text.replace(' ', 'T');
            try {
                result = LocalDateTime.parse(candidate.length() == 16
                        ? candidate + ":00" : candidate);
            } catch (RuntimeException ignore) {
                result = null;
            }
        }
        if (result == null) {
            Matcher m = REL_MINUTES.matcher(text);
            if (m.matches()) {
                int minutes = "半".equals(m.group(1)) ? 30 : chineseNumber(m.group(1));
                result = now.plusMinutes(minutes);
            }
        }
        if (result == null) {
            Matcher m = REL_HOURS.matcher(text);
            if (m.matches()) {
                result = now.plusHours(chineseNumber(m.group(1)));
            }
        }
        if (result == null) {
            Matcher m = REL_DAYS.matcher(text);
            if (m.matches()) {
                result = now.plusDays(chineseNumber(m.group(1)));
            }
        }
        if (result == null) {
            Matcher m = DAY_WORD.matcher(text);
            if (m.matches()) {
                LocalDate date = dateOf(m.group(1), now.toLocalDate());
                int[] clock = parseClock(m.group(2));
                if (date != null) {
                    result = date.atTime(clock[0], clock[1]);
                }
            }
        }
        if (result == null) {
            throw AppException.badRequest("看不懂提醒时间，请写成「2026-12-09 14:30」「两小时后」或「明天 9:00」");
        }
        result = result.withSecond(0).withNano(0);
        if (!result.isAfter(now.plusMinutes(1))) {
            throw AppException.badRequest("提醒时间要晚于当前 1 分钟");
        }
        if (result.isAfter(now.plusYears(1))) {
            throw AppException.badRequest("提醒时间最远只能设到 1 年后");
        }
        return result;
    }

    private static LocalDate dateOf(String word, LocalDate today) {
        if ("今天".equals(word)) {
            return today;
        }
        if ("明天".equals(word)) {
            return today.plusDays(1);
        }
        if ("后天".equals(word)) {
            return today.plusDays(2);
        }
        if (word != null && word.startsWith("下周")) {
            String day = word.substring(2);
            int index = "一二三四五六日天".indexOf(day) + 1;
            if (index <= 0) {
                return null;
            }
            LocalDate nextMonday = today.with(TemporalAdjusters.next(DayOfWeek.MONDAY));
            return nextMonday.plusDays(index - 1L);
        }
        return null;
    }

    /** 返回 [hour, minute]；只写「明天」时默认 09:00，与快捷项口径一致。 */
    private static int[] parseClock(String raw) {
        String text = Texts.trimToNull(raw);
        if (text == null || text.isEmpty()) {
            return new int[]{9, 0};
        }
        Matcher m = CLOCK.matcher(text);
        if (!m.matches()) {
            return new int[]{9, 0};
        }
        String period = m.group(1);
        int hour = chineseNumber(m.group(2));
        int minute = m.group(3) == null || m.group(3).isEmpty() ? 0 : chineseNumber(m.group(3));
        if (("下午".equals(period) || "晚上".equals(period)) && hour < 12) {
            hour += 12;
        }
        if (hour > 23 || minute > 59) {
            return new int[]{9, 0};
        }
        return new int[]{hour, minute};
    }

    private static int chineseNumber(String raw) {
        if (raw == null || raw.isEmpty()) {
            return 0;
        }
        if (raw.matches("\\d+")) {
            return Integer.parseInt(raw);
        }
        String digits = "零一二三四五六七八九";
        if ("两".equals(raw)) {
            return 2;
        }
        int ten = raw.indexOf('十');
        if (ten >= 0) {
            int left = ten == 0 ? 1 : digits.indexOf(raw.charAt(0));
            int right = ten == raw.length() - 1 ? 0 : digits.indexOf(raw.charAt(raw.length() - 1));
            return Math.max(left, 0) * 10 + Math.max(right, 0);
        }
        if (raw.length() == 1) {
            int v = digits.indexOf(raw.charAt(0));
            return Math.max(v, 0);
        }
        return 0;
    }

    private static String normalizeTimeText(String raw) {
        if (raw == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if (c >= '０' && c <= '９') {
                sb.append((char) ('0' + (c - '０')));
            } else if (c == '：') {
                sb.append(':');
            } else if (c == '　') {
                sb.append(' ');
            } else {
                sb.append(c);
            }
        }
        return sb.toString().replaceAll("\\s+", " ").trim();
    }

    private Reminder requireInWorkspace(String workspaceId, String id) {
        Reminder reminder = mapper.selectById(id);
        if (reminder == null || !workspaceId.equals(reminder.getWorkspaceId())) {
            throw AppException.notFound("提醒不存在：" + id);
        }
        return reminder;
    }

    private Reminder requireMine(String workspaceId, String userId, String id) {
        Reminder reminder = requireInWorkspace(workspaceId, id);
        if (!userId.equals(reminder.getCreatorId())) {
            throw AppException.notFound("提醒不存在：" + id);
        }
        return reminder;
    }

    private String displayName(String userId) {
        if (userId == null) {
            return null;
        }
        AppUser user = userMapper.selectById(userId);
        return user == null ? null : Texts.trimToNull(user.getDisplayName());
    }

    private static String memberName(WorkspaceMember member) {
        if (member == null) {
            return "成员";
        }
        String name = Texts.trimToNull(member.getDisplayName());
        if (name == null) {
            name = Texts.trimToNull(member.getUsername());
        }
        return name == null ? member.getUserId() : name;
    }

    private static String objectTypeName(String type) {
        if (TYPE_DEMAND.equals(type)) {
            return "需求";
        }
        if (TYPE_TASK.equals(type)) {
            return "工作项";
        }
        return "文档";
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }

    private static String uuid32() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 32);
    }

    /** 对象快照：id 用于落库，title/reqId 用于校验与展示。 */
    public static final class Target {
        private final String id;
        private final String title;
        private final String reqId;
        private final RequirementDoc doc;

        Target(String id, String title, String reqId, RequirementDoc doc) {
            this.id = id;
            this.title = title;
            this.reqId = reqId;
            this.doc = doc;
        }

        public String getId() {
            return id;
        }

        public String getTitle() {
            return title;
        }

        public String getReqId() {
            return reqId;
        }

        public RequirementDoc getDoc() {
            return doc;
        }
    }
}

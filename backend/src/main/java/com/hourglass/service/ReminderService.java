package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Paging;
import com.hourglass.common.Texts;
import com.hourglass.dto.NotificationPreferenceItem;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReminderCandidateView;
import com.hourglass.dto.ReminderAnchor;
import com.hourglass.dto.ReminderAnchorView;
import com.hourglass.dto.ReminderCreateRequest;
import com.hourglass.dto.ReminderOptionView;
import com.hourglass.dto.ReminderPage;
import com.hourglass.dto.ReminderRecipientView;
import com.hourglass.dto.ReminderSuggestionView;
import com.hourglass.dto.ReminderTypeView;
import com.hourglass.dto.ReminderUpdateRequest;
import com.hourglass.dto.ReminderView;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Attachment;
import com.hourglass.entity.Reminder;
import com.hourglass.entity.ReminderRecipient;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.ReminderMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 定时提醒：个人提醒（无对象）或已注册类型的目标对象（需求 / 工作项 / 文档 / 版本 / 测试计划…）。
 *
 * <p>目标类型通过 {@link ReminderTargetProvider} 注册，新增一种可提醒对象只需加一个 Provider Bean，
 * 不需要改表、改创建流程或前端页签。没有注册的类型一律拒绝，避免用未知类型承载对象标题。
 *
 * <p>P1 只做单次提醒：一个目标 + 一个时间 + 一组收件人。对象类提醒的收件人必须是空间成员，
 * 且当前能查看该对象；对象删除或收件人失权时，扫描任务会跳过该收件人，
 * 不把对象标题发给看不到它的人（也不因此阻断其他人签收）。个人提醒只提醒设置人自己。
 */
@Service
public class ReminderService {

    private static final Logger log = LoggerFactory.getLogger(ReminderService.class);

    public static final String TYPE_PERSONAL = "personal";
    public static final String TYPE_DEMAND = "demand";
    public static final String TYPE_TASK = "task";
    public static final String TYPE_DOC = "doc";

    public static final String STATUS_SCHEDULED = "scheduled";
    public static final String STATUS_SENDING = "sending";
    public static final String STATUS_SENT = "sent";
    public static final String STATUS_CANCELED = "canceled";

    private static final String[] WEEKDAY_NAMES = {"一", "二", "三", "四", "五", "六", "日"};

    private static final String DELIVER_WAITING = "waiting";
    private static final String DELIVER_SENT = "sent";
    private static final String DELIVER_SKIPPED = "skipped";
    private static final String DELIVER_FAILED = "failed";

    /** 单轮扫描最多领取的提醒数；30 秒后再扫，避免一次长事务占住数据库 */
    private static final int SCAN_BATCH = 20;
    /** 单个提醒最多扫描次数：持续写库失败时停止重试并如实标记失败 */
    private static final int MAX_ATTEMPTS = 5;
    private static final int MAX_PER_USER = 100;
    /** 同一对象上的待提醒上限：只统计对象级（anchor_kind=''） */
    private static final int MAX_PER_OBJECT = 20;
    /** 同一对象、同一锚点上的待提醒上限 */
    private static final int MAX_PER_ANCHOR = 5;
    /** 投递正文里锚点引用的摘要长度 */
    private static final int ANCHOR_BODY_QUOTE = 60;
    private static final int MAX_LIST = 100;
    private static final int PAGE_SIZE = 20;
    private static final int LEASE_MINUTES = 3;

    /** 提醒一律按东八区排期，避免部署机 JVM 时区非东八时「明天 9:00」等相对时间整体偏移。 */
    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    private static final DateTimeFormatter SUGGEST_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    /** 类型值同时作为 #/go 的 kind：小写字母开头、最长 16（与 reminder.object_type 列宽一致）。 */
    private static final Pattern TYPE_KEY = Pattern.compile("^[a-z][a-z0-9_]{0,15}$");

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
    /** 每周重复：weekly:1@09:00（ISO 周几，1=周一…7=周日） */
    private static final Pattern WEEKLY_RULE = Pattern.compile("^weekly:([1-7])@(\\d{1,2}):(\\d{2})$");
    /** 相对截止/期望交付：due:1@09:00 / expect:3@09:00（提前天数 0–30） */
    private static final Pattern ANCHOR_RULE = Pattern.compile("^(due|expect):(\\d{1,2})@(\\d{1,2}):(\\d{2})$");

    private final ReminderMapper mapper;
    private final WorkspaceMemberMapper memberMapper;
    private final UserMapper userMapper;
    private final NotificationEventService notifications;
    private final UserNotificationPreferenceService preferences;
    private final AttachmentService attachmentService;
    private final Map<String, ReminderTargetProvider> providers;

    public ReminderService(ReminderMapper mapper, WorkspaceMemberMapper memberMapper, UserMapper userMapper,
                           NotificationEventService notifications,
                           UserNotificationPreferenceService preferences,
                           AttachmentService attachmentService,
                           List<ReminderTargetProvider> targetProviders) {
        this.mapper = mapper;
        this.memberMapper = memberMapper;
        this.userMapper = userMapper;
        this.notifications = notifications;
        this.preferences = preferences;
        this.attachmentService = attachmentService;
        this.providers = new LinkedHashMap<String, ReminderTargetProvider>();
        if (targetProviders != null) {
            for (ReminderTargetProvider provider : targetProviders) {
                providers.put(provider.type(), provider);
            }
        }
    }

    // ==================== 对外接口 ====================

    @Transactional
    public ReminderView create(String userId, String workspaceId, ReminderCreateRequest req) {
        String type = normalizeType(req.getObjectType());
        LocalDateTime now = now();
        Rule rule = parseRule(req.getRepeatRule());

        Reminder reminder = new Reminder();
        reminder.setId(uuid32());
        reminder.setWorkspaceId(workspaceId);
        reminder.setObjectType(type);
        reminder.setCreatorId(userId);
        reminder.setNote(Texts.trimToNull(req.getNote()));
        reminder.setRepeatRule(rule == null ? null : rule.raw);

        List<String> recipientIds;
        ReminderTargetProvider provider = TYPE_PERSONAL.equals(type) ? null : providers.get(type);
        Target target = null;
        ReminderAnchor anchor = null;
        if (TYPE_PERSONAL.equals(type)) {
            if (ReminderAnchors.kindOf(req.getAnchor()) != null) {
                throw AppException.badRequest("这类对象不支持按选中内容提醒");
            }
            reminder.setAnchorKind("");
            if (rule != null && rule.anchor != null) {
                throw AppException.badRequest("个人提醒没有截止日期，不能按截止日提前提醒");
            }
            String title = Texts.trimToNull(req.getTitle());
            if (title == null) {
                throw AppException.badRequest("请填写提醒标题");
            }
            reminder.setObjectTitle(Texts.cut(title, 120));
            recipientIds = selfOnly(userId, req.getRecipientIds(), "个人提醒只提醒自己");
        } else {
            if (provider == null) {
                throw AppException.badRequest("暂不支持该提醒类型：" + type);
            }
            target = requireTarget(provider, workspaceId, Texts.trimToNull(req.getObjectId()));
            requireVisible(provider, workspaceId, userId, target);
            reminder.setObjectId(target.id);
            reminder.setObjectTitle(Texts.cut(nz(target.title), 255));
            reminder.setReqId(target.reqId);
            recipientIds = normalizeRecipients(provider, workspaceId, userId, target, req.getRecipientIds());
            String anchorKind = ReminderAnchors.kindOf(req.getAnchor());
            if (anchorKind != null) {
                anchor = provider.normalizeAnchor(workspaceId, userId, target.id, req.getAnchor());
                if (anchor == null || ReminderAnchors.kindOf(anchor) == null
                        || Texts.trimToNull(anchor.getRef()) == null) {
                    throw AppException.badRequest("这类对象不支持按选中内容提醒");
                }
                reminder.setAnchorKind(anchor.getKind());
                reminder.setAnchorRef(anchor.getRef());
                reminder.setAnchorQuote(anchor.getQuote());
                reminder.setAnchorLabel(anchor.getLabel());
            } else {
                reminder.setAnchorKind("");
            }
        }
        RuleFire fire = rule == null
                ? new RuleFire(parseFireAt(req.getFireAt(), now), null)
                : fireForRule(rule, target, now);
        reminder.setFireAt(fire.fireAt);
        reminder.setRuleBase(fire.base);

        if (mapper.countPendingCreated(workspaceId, userId) >= MAX_PER_USER) {
            throw AppException.badRequest("待提醒已有 " + MAX_PER_USER + " 条，请先取消一些再设置");
        }
        if (reminder.getObjectId() != null) {
            if (anchor != null) {
                if (mapper.countPendingAnchor(workspaceId, type, reminder.getObjectId(),
                        anchor.getKind(), anchor.getRef()) >= MAX_PER_ANCHOR) {
                    throw AppException.badRequest("这个位置上的待提醒已有 " + MAX_PER_ANCHOR + " 条");
                }
            } else if (mapper.countPendingObject(workspaceId, type, reminder.getObjectId()) >= MAX_PER_OBJECT) {
                throw AppException.badRequest("这条对象上的待提醒已有 " + MAX_PER_OBJECT + " 条");
            }
        }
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

    public ReminderPage listMine(String userId, String workspaceId, String scope, String status,
                                 String objectType, Integer recentDays, int offset, int limit) {
        String normalizedScope = "received".equals(scope) ? "received" : "created";
        String normalizedStatus = normalizeStatus(status);
        String normalizedType = normalizeTypeFilter(objectType);
        /* 待提醒按「最近的先到」升序；已提醒/全部按「最近处理的在前」降序，避免历史被扎堆截断 */
        boolean descending = "sent".equals(normalizedStatus) || "all".equals(normalizedStatus);
        /* 已提醒默认只看最近 N 天，避免历史无限增长；传 null/0 表示全部 */
        LocalDateTime since = "sent".equals(normalizedStatus) && recentDays != null && recentDays > 0
                ? now().minusDays(recentDays) : null;
        int safeLimit = limit <= 0 ? PAGE_SIZE : Math.min(limit, MAX_LIST);
        int safeOffset = Math.max(offset, 0);
        List<Reminder> rows;
        int total;
        if ("received".equals(normalizedScope)) {
            rows = mapper.selectReceived(workspaceId, userId, normalizedStatus, normalizedType,
                    descending, since, safeLimit, safeOffset);
            total = mapper.countReceived(workspaceId, userId, normalizedStatus, normalizedType, since);
        } else {
            rows = mapper.selectCreated(workspaceId, userId, normalizedStatus, normalizedType,
                    descending, since, safeLimit, safeOffset);
            total = mapper.countCreated(workspaceId, userId, normalizedStatus, normalizedType, since);
        }
        ReminderPage page = new ReminderPage();
        page.setItems(toViews(userId, workspaceId, rows));
        page.setTotal(total);
        return page;
    }

    public List<ReminderView> listObject(String userId, String workspaceId,
                                         String objectType, String objectId, String status) {
        String type = normalizeType(objectType);
        String id = Texts.trimToNull(objectId);
        if (id == null) {
            throw AppException.badRequest("缺少对象ID");
        }
        ReminderTargetProvider provider = TYPE_PERSONAL.equals(type) ? null : providers.get(type);
        if (!TYPE_PERSONAL.equals(type) && provider == null) {
            throw AppException.badRequest("暂不支持该提醒类型：" + type);
        }
        if (provider != null) {
            requireVisible(provider, workspaceId, userId, requireTarget(provider, workspaceId, id));
        }
        List<Reminder> rows = mapper.selectByObject(workspaceId, type, id, userId,
                normalizeStatus(status), MAX_LIST);
        return toViews(userId, workspaceId, rows);
    }

    /** 对象上的提醒（分页）：按可见性校验后 COUNT 与当前页分离。 */
    public PageResult<ReminderView> listObjectPage(String userId, String workspaceId,
                                                   String objectType, String objectId, String status,
                                                   Integer offset, Integer limit) {
        String type = normalizeType(objectType);
        String id = Texts.trimToNull(objectId);
        if (id == null) {
            throw AppException.badRequest("缺少对象ID");
        }
        ReminderTargetProvider provider = TYPE_PERSONAL.equals(type) ? null : providers.get(type);
        if (!TYPE_PERSONAL.equals(type) && provider == null) {
            throw AppException.badRequest("暂不支持该提醒类型：" + type);
        }
        if (provider != null) {
            requireVisible(provider, workspaceId, userId, requireTarget(provider, workspaceId, id));
        }
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        String normalizedStatus = normalizeStatus(status);
        int total = mapper.countByObject(workspaceId, type, id, userId, normalizedStatus);
        List<Reminder> rows = total == 0 || off >= total
                ? new ArrayList<Reminder>()
                : mapper.selectByObjectPage(workspaceId, type, id, userId, normalizedStatus, off, lim);
        return PageResult.of(toViews(userId, workspaceId, rows), total, off, lim);
    }

    /**
     * AI 卡片只选到对象类型时，按标题关键词找回候选对象。
     * 搜索由类型 Provider 实现；没实现搜索的类型返回空列表，不直接扫表。
     */
    public List<ReminderOptionView> searchObjects(String userId, String workspaceId,
                                                  String objectType, String keyword) {
        String type = normalizeType(objectType);
        ReminderTargetProvider provider = providers.get(type);
        if (provider == null) {
            throw AppException.badRequest("暂不支持该提醒类型：" + type);
        }
        String query = Texts.trimToNull(keyword);
        if (query == null) {
            return new ArrayList<ReminderOptionView>();
        }
        return provider.search(workspaceId, userId, query);
    }

    /** AI 卡片按标题关键词找回候选对象（分页）；没实现搜索的类型返回空页。 */
    public PageResult<ReminderOptionView> searchObjectsPage(String userId, String workspaceId,
                                                            String objectType, String keyword,
                                                            Integer offset, Integer limit) {
        String type = normalizeType(objectType);
        ReminderTargetProvider provider = providers.get(type);
        if (provider == null) {
            throw AppException.badRequest("暂不支持该提醒类型：" + type);
        }
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        String query = Texts.trimToNull(keyword);
        if (query == null) {
            return PageResult.of(new ArrayList<ReminderOptionView>(), 0, off, lim);
        }
        return provider.searchPage(workspaceId, userId, query, off, lim);
    }

    @Transactional
    public ReminderView update(String userId, String workspaceId, String id, ReminderUpdateRequest req) {
        Reminder reminder = requireMine(workspaceId, userId, id);
        if (!STATUS_SCHEDULED.equals(reminder.getStatus())) {
            throw AppException.badRequest("提醒已发送或已取消，不能再修改");
        }
        boolean recProvided = req != null && req.getRecipientIds() != null;
        if (req == null || (req.getFireAt() == null && req.getNote() == null
                && req.getRepeatRule() == null && !recProvided)) {
            throw AppException.badRequest("没有需要修改的内容");
        }
        LocalDateTime now = now();
        /* 规则由服务端按对象当前日期重算；手动改时间且没带规则时改为一次性提醒 */
        String ruleRaw = req.getRepeatRule() == null ? reminder.getRepeatRule() : Texts.trimToNull(req.getRepeatRule());
        Rule rule = parseRule(ruleRaw);
        Target target = null;
        ReminderTargetProvider provider = TYPE_PERSONAL.equals(reminder.getObjectType())
                ? null : providers.get(reminder.getObjectType());
        if (rule != null) {
            if (provider != null) {
                target = requireTarget(provider, workspaceId, reminder.getObjectId());
            } else if (rule.anchor != null) {
                throw AppException.badRequest("个人提醒没有截止日期，不能按截止日提前提醒");
            }
        }
        RuleFire fire;
        if (rule != null) {
            fire = fireForRule(rule, target, now);
        } else {
            fire = new RuleFire(req.getFireAt() == null ? reminder.getFireAt()
                    : parseFireAt(req.getFireAt(), now), null);
        }
        String note = req.getNote() == null ? reminder.getNote() : Texts.trimToNull(req.getNote());
        if (mapper.updateSchedule(id, userId, fire.fireAt, note, rule == null ? null : rule.raw, fire.base) != 1) {
            throw AppException.conflict("提醒状态已变化，请刷新后重试");
        }
        if (recProvided) {
            /* 改收件人：按对象当前可见性重算，整体替换（沿用创建时的成员与权限校验） */
            List<String> recipientIds;
            if (provider == null) {
                recipientIds = selfOnly(userId, req.getRecipientIds(), "该提醒只提醒自己");
            } else {
                if (target == null) {
                    target = requireTarget(provider, workspaceId, reminder.getObjectId());
                }
                recipientIds = normalizeRecipients(provider, workspaceId, userId, target, req.getRecipientIds());
            }
            mapper.deleteRecipients(id);
            for (String recipientId : recipientIds) {
                ReminderRecipient r = new ReminderRecipient();
                r.setReminderId(id);
                r.setUserId(recipientId);
                r.setMailEnabled(Boolean.TRUE);
                mapper.insertRecipient(r);
            }
        }
        reminder.setFireAt(fire.fireAt);
        reminder.setRuleBase(fire.base);
        reminder.setRepeatRule(rule == null ? null : rule.raw);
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

    /**
     * 深链解析：按提醒 ID 取对象与锚点。只允许设置人或仍在册的收件人读取，
     * 且仍要通过对象的 canView；不存在 / 非参与者 404，失权 403。只服务深链，不返回列表。
     */
    public ReminderAnchorView anchorDetail(String userId, String workspaceId, String id) {
        Reminder reminder = mapper.selectById(id);
        if (reminder == null || !workspaceId.equals(reminder.getWorkspaceId())) {
            throw AppException.notFound("提醒不存在：" + id);
        }
        boolean participant = userId.equals(reminder.getCreatorId()) || mapper.countRecipient(id, userId) > 0;
        if (!participant) {
            throw AppException.notFound("提醒不存在：" + id);
        }
        String type = reminder.getObjectType();
        if (!TYPE_PERSONAL.equals(type)) {
            ReminderTargetProvider provider = providers.get(type);
            if (provider == null) {
                throw AppException.notFound("对象不存在");
            }
            Target target = provider.resolve(workspaceId, Texts.trimToNull(reminder.getObjectId()));
            if (target == null) {
                throw AppException.notFound("对象不存在");
            }
            if (!provider.canView(workspaceId, userId, target)) {
                throw AppException.forbidden("你没有该对象的查看权限");
            }
        }
        ReminderAnchorView view = new ReminderAnchorView();
        view.setId(reminder.getId());
        view.setObjectType(reminder.getObjectType());
        view.setObjectId(reminder.getObjectId());
        view.setObjectTitle(reminder.getObjectTitle());
        view.setHref(href(reminder));
        view.setAnchor(anchorOf(reminder, null));
        return view;
    }

    /** 可选收件人：同空间成员一人一行，不可选的带上原因；个人提醒或未注册类型只有自己。 */
    public List<ReminderCandidateView> candidates(String userId, String workspaceId,
                                                  String objectType, String objectId) {
        String type = normalizeType(objectType);
        ReminderTargetProvider provider = TYPE_PERSONAL.equals(type) ? null : providers.get(type);
        if (provider == null) {
            WorkspaceMember me = memberMapper.selectMember(workspaceId, userId);
            ReminderCandidateView only = new ReminderCandidateView(userId, memberName(me), false, null, true);
            applyCandidateOrg(only, me);
            return Collections.singletonList(only);
        }
        Target target = requireTarget(provider, workspaceId, Texts.trimToNull(objectId));
        requireVisible(provider, workspaceId, userId, target);
        List<WorkspaceMember> members = memberMapper.selectByWorkspace(workspaceId);
        List<ReminderCandidateView> out = new ArrayList<ReminderCandidateView>();
        Set<String> seen = new HashSet<String>();
        for (WorkspaceMember member : members) {
            String id = member == null ? null : Texts.trimToNull(member.getUserId());
            if (id == null || !seen.add(id)) {
                continue;
            }
            boolean can = provider.canView(workspaceId, id, target);
            String name = memberName(member);
            ReminderCandidateView view = new ReminderCandidateView(id, name, !can,
                    can ? null : "无该项目查看权限", id.equals(userId));
            applyCandidateOrg(view, member);
            out.add(view);
        }
        Collections.sort(out, new Comparator<ReminderCandidateView>() {
            @Override
            public int compare(ReminderCandidateView a, ReminderCandidateView b) {
                if (a.isMe() != b.isMe()) {
                    return a.isMe() ? -1 : 1;
                }
                return nz(a.getName()).compareTo(nz(b.getName()));
            }
        });
        return out;
    }

    /** 可选收件人（分页）：成员可见性过滤并按「我优先、姓名」排序后切片。 */
    public PageResult<ReminderCandidateView> candidatesPage(String userId, String workspaceId,
                                                            String objectType, String objectId,
                                                            Integer offset, Integer limit) {
        return Paging.slicePage(candidates(userId, workspaceId, objectType, objectId), offset, limit);
    }

    /** 类型列表：个人 + 已注册类型，顺序固定；前端据此渲染页签，新增类型不用改前端。 */
    public List<ReminderTypeView> types() {
        List<ReminderTypeView> out = new ArrayList<ReminderTypeView>();
        out.add(new ReminderTypeView(TYPE_PERSONAL, "个人"));
        List<ReminderTargetProvider> sorted = new ArrayList<ReminderTargetProvider>(providers.values());
        Collections.sort(sorted, new Comparator<ReminderTargetProvider>() {
            @Override
            public int compare(ReminderTargetProvider a, ReminderTargetProvider b) {
                int ra = typeRank(a.type());
                int rb = typeRank(b.type());
                return ra != rb ? ra - rb : a.type().compareTo(b.type());
            }
        });
        for (ReminderTargetProvider provider : sorted) {
            out.add(new ReminderTypeView(provider.type(), provider.label()));
        }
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

    /** 对象快照：供 AI 预检与调度二次校验共用。个人提醒或未注册类型返回 null。 */
    public Target targetOf(String workspaceId, String objectType, String objectId) {
        try {
            String type = normalizeType(objectType);
            ReminderTargetProvider provider = providers.get(type);
            String id = Texts.trimToNull(objectId);
            return provider == null || id == null ? null : provider.resolve(workspaceId, id);
        } catch (RuntimeException e) {
            return null;
        }
    }

    public boolean canView(String workspaceId, String userId, String objectType, String objectId) {
        try {
            String type = normalizeType(objectType);
            ReminderTargetProvider provider = providers.get(type);
            String id = Texts.trimToNull(objectId);
            if (provider == null || id == null) {
                return false;
            }
            Target target = provider.resolve(workspaceId, id);
            return target != null && provider.canView(workspaceId, userId, target);
        } catch (RuntimeException e) {
            return false;
        }
    }

    /**
     * 临期建议：打开对象时顺手提示「要不要明天 9:00 提醒你跟进」。
     * 只出建议不落库；已完成、不可见、没有截止/期望日期、还有 3 天以上、
     * 或本人已有未触发提醒时都返回 suggest=false。逾期超过 30 天的遗留项也不再提示，
     * 避免每次打开都打扰。任何异常都安静降级，不影响详情本身。
     */
    public ReminderSuggestionView suggest(String userId, String workspaceId,
                                          String objectType, String objectId) {
        try {
            String type = normalizeType(objectType);
            String id = Texts.trimToNull(objectId);
            if (type == null || id == null || TYPE_PERSONAL.equals(type)) {
                return ReminderSuggestionView.none();
            }
            if (!canView(workspaceId, userId, type, id)) {
                return ReminderSuggestionView.none();
            }
            Target target = targetOf(workspaceId, type, id);
            if (target == null || target.isDone()) {
                return ReminderSuggestionView.none();
            }
            boolean byDue = target.getDueDate() != null;
            LocalDate base = byDue ? target.getDueDate() : target.getExpectDate();
            if (base == null) {
                return ReminderSuggestionView.none();
            }
            LocalDateTime now = now();
            LocalDate today = now.toLocalDate();
            long days = ChronoUnit.DAYS.between(today, base);
            if (days > 3 || days < -30) {
                return ReminderSuggestionView.none();
            }
            if (mapper.countPendingMine(workspaceId, userId, type, id) > 0) {
                return ReminderSuggestionView.none();
            }
            /** 下一次 9:00：还没到就今天，过了就明天 */
            LocalDateTime fireAt = today.atTime(9, 0);
            if (!fireAt.isAfter(now)) {
                fireAt = today.plusDays(1).atTime(9, 0);
            }
            ReminderSuggestionView view = new ReminderSuggestionView();
            view.setSuggest(true);
            view.setObjectType(type);
            view.setObjectId(id);
            view.setTitle(target.getTitle());
            view.setDueDate(base.toString());
            view.setReason(suggestReason(days, byDue));
            view.setFireAt(fireAt.format(SUGGEST_FMT));
            String note = "跟进：" + (target.getTitle() == null ? "" : target.getTitle());
            view.setNote(note.length() > 200 ? note.substring(0, 200) : note);
            return view;
        } catch (RuntimeException e) {
            return ReminderSuggestionView.none();
        }
    }

    private static String suggestReason(long days, boolean byDue) {
        if (days < 0) {
            return byDue ? "已逾期 " + (-days) + " 天" : "已超过期望交付 " + (-days) + " 天";
        }
        if (days == 0) {
            return byDue ? "今天到期" : "期望交付就是今天";
        }
        if (days == 1) {
            return byDue ? "明天到期" : "距离期望交付还有 1 天";
        }
        return byDue ? "还有 " + days + " 天到期" : "距离期望交付还有 " + days + " 天";
    }

    // ==================== 扫描与投递 ====================

    /**
     * 扫描到期提醒：先用租约领取，再逐个收件人复核权限后投递。
     * 单个收件人失败只标记该人，下一轮只重试 waiting/failed；全部完成才把提醒置为 sent。
     */
    public int scanDue() {
        LocalDateTime now = now();
        int delivered = 0;
        for (Reminder due : mapper.selectDue(now, SCAN_BATCH)) {
            /* 相对规则先按对象当前日期改穿：日期推迟到未来就本轮不发，日期提前或没变继续投递 */
            if (!reanchorIfNeeded(due, now)) {
                continue;
            }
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
        LocalDateTime now = now();
        String type = reminder.getObjectType();
        boolean personal = TYPE_PERSONAL.equals(type);
        ReminderTargetProvider provider = personal ? null : providers.get(type);
        Target target = null;
        if (provider != null) {
            target = provider.resolve(reminder.getWorkspaceId(), Texts.trimToNull(reminder.getObjectId()));
            if (target == null) {
                mapper.cancelSystem(id, now);
                notifyRemoved(reminder);
                return 0;
            }
        }
        List<ReminderRecipient> recipients = mapper.selectRecipients(id);
        int delivered = 0;
        ReminderAnchor anchor = storedAnchor(reminder);
        boolean anchorStale = false;
        if (anchor != null && provider != null && target != null) {
            try {
                anchorStale = !provider.anchorAlive(reminder.getWorkspaceId(), reminder.getObjectId(), anchor);
            } catch (RuntimeException e) {
                log.warn("定时提醒锚点校验异常，按仍有效继续投递：reminder={}", id, e);
            }
        }
        for (ReminderRecipient recipient : recipients) {
            if (!DELIVER_WAITING.equals(recipient.getDeliverStatus())
                    && !DELIVER_FAILED.equals(recipient.getDeliverStatus())) {
                continue;
            }
            String userId = Texts.trimToNull(recipient.getUserId());
            if (userId == null || memberMapper.selectMember(reminder.getWorkspaceId(), userId) == null
                    || (provider != null && !provider.canView(reminder.getWorkspaceId(), userId, target))) {
                mapper.updateRecipient(id, userId, DELIVER_SKIPPED, "已不在空间或无查看权限", null);
                continue;
            }
            boolean self = userId.equals(reminder.getCreatorId());
            boolean mail = Boolean.TRUE.equals(recipient.getMailEnabled()) && mailAllowed(userId, self);
            boolean wecom = wecomAllowed(userId, self);
            String title = "定时提醒：" + Texts.cut(nz(reminder.getObjectTitle()), 80);
            String body = reminderBody(reminder, self, anchorStale);
            boolean ok = notifications.notifyReminder(userId, reminder.getWorkspaceId(), title, body,
                    personal ? null : type, personal ? null : reminder.getObjectId(), reminder.getReqId(),
                    anchor == null ? null : reminder.getId(), mail, wecom);
            if (ok) {
                mapper.updateRecipient(id, userId, DELIVER_SENT, null, now);
                delivered++;
            } else {
                mapper.updateRecipient(id, userId, DELIVER_FAILED, "投递失败", null);
            }
        }
        if (mapper.countUnfinishedRecipients(id) == 0) {
            if (mapper.markSent(id, token, now) == 1) {
                scheduleNextWeekly(reminder, recipients, target, now);
            }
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

    /**
     * 相对规则按对象当前日期改穿。
     * @return 本轮是否继续投递；日期被推迟到未来、对象已完成或日期被清空时返回 false。
     */
    private boolean reanchorIfNeeded(Reminder reminder, LocalDateTime now) {
        Rule rule = parseRuleSafe(reminder.getRepeatRule());
        if (rule == null || rule.anchor == null) {
            return true;
        }
        ReminderTargetProvider provider = providers.get(reminder.getObjectType());
        if (provider == null) {
            mapper.cancelSystem(reminder.getId(), now);
            notifyAutoCancel(reminder, "该对象类型已停止支持");
            return false;
        }
        Target target = null;
        try {
            target = provider.resolve(reminder.getWorkspaceId(), Texts.trimToNull(reminder.getObjectId()));
        } catch (RuntimeException e) {
            log.warn("相对提醒重算时读取对象失败，本轮跳过：reminder={}", reminder.getId(), e);
            return false;
        }
        if (target == null) {
            mapper.cancelSystem(reminder.getId(), now);
            notifyRemoved(reminder);
            return false;
        }
        if (target.isDone()) {
            mapper.cancelSystem(reminder.getId(), now);
            notifyAutoCancel(reminder, "对象已完成或已关闭");
            return false;
        }
        LocalDate base = "expect".equals(rule.anchor) ? target.getExpectDate() : target.getDueDate();
        if (base == null) {
            mapper.cancelSystem(reminder.getId(), now);
            notifyAutoCancel(reminder, "expect".equals(rule.anchor)
                    ? "对象已没有期望交付日期" : "对象已没有截止/计划完成日期");
            return false;
        }
        if (base.equals(reminder.getRuleBase())) {
            return true;
        }
        LocalDateTime newFire = base.minusDays(rule.days).atTime(rule.hour, rule.minute);
        mapper.updateAnchor(reminder.getId(), newFire, base, now);
        reminder.setFireAt(newFire);
        reminder.setRuleBase(base);
        /* 日期提前到当下或已过：本轮就发；推迟到未来：等新时间再扫 */
        return !newFire.isAfter(now);
    }

    /** 每周重复投递完成后，复制一条下一周的提醒；对象已完成则到此为止。 */
    private void scheduleNextWeekly(Reminder current, List<ReminderRecipient> recipients,
                                    Target target, LocalDateTime now) {
        Rule rule = parseRuleSafe(current.getRepeatRule());
        if (rule == null || rule.anchor != null) {
            return;
        }
        boolean personal = TYPE_PERSONAL.equals(current.getObjectType());
        if (!personal && target != null && target.isDone()) {
            return;
        }
        LocalDateTime base = current.getFireAt() == null ? now : current.getFireAt();
        LocalDateTime next = base.plusWeeks(1);
        while (!next.isAfter(now.plusMinutes(1))) {
            next = next.plusWeeks(1);
        }
        try {
            Reminder copy = new Reminder();
            copy.setId(uuid32());
            copy.setWorkspaceId(current.getWorkspaceId());
            copy.setObjectType(current.getObjectType());
            copy.setObjectId(current.getObjectId());
            copy.setObjectTitle(current.getObjectTitle());
            copy.setReqId(current.getReqId());
            copy.setCreatorId(current.getCreatorId());
            copy.setNote(current.getNote());
            copy.setRepeatRule(current.getRepeatRule());
            copy.setRuleBase(null);
            copy.setAnchorKind(current.getAnchorKind());
            copy.setAnchorRef(current.getAnchorRef());
            copy.setAnchorQuote(current.getAnchorQuote());
            copy.setAnchorLabel(current.getAnchorLabel());
            copy.setFireAt(next);
            mapper.insert(copy);
            for (ReminderRecipient recipient : recipients) {
                ReminderRecipient nextRecipient = new ReminderRecipient();
                nextRecipient.setReminderId(copy.getId());
                nextRecipient.setUserId(recipient.getUserId());
                nextRecipient.setMailEnabled(recipient.getMailEnabled());
                mapper.insertRecipient(nextRecipient);
            }
        } catch (RuntimeException e) {
            /* 下一次提醒没排上不影响本次已送达；留日志便于排查 */
            log.warn("每周提醒排下一次失败：reminder={} next={}", current.getId(), next, e);
        }
    }

    private void notifyAutoCancel(Reminder reminder, String reason) {
        try {
            notifications.notifySystem(reminder.getCreatorId(), reminder.getWorkspaceId(),
                    UserNotificationPreferenceService.SCHEDULED_REMINDER,
                    "定时提醒已自动取消",
                    "「" + nz(reminder.getObjectTitle()) + "」" + reason + "，原定提醒不再发送。",
                    null);
        } catch (Exception e) {
            log.warn("自动取消提醒后通知设置人失败：reminder={}", reminder.getId(), e);
        }
    }

    /** 企微与邮件同口径：他人默认推，自己只有显式保存过偏好才推；失败按不推处理。 */
    private boolean wecomAllowed(String userId, boolean self) {
        try {
            NotificationPreferenceItem pref = preferences.get(userId,
                    UserNotificationPreferenceService.SCHEDULED_REMINDER);
            if (!Boolean.TRUE.equals(pref.getWecom())) {
                return false;
            }
            return !self || preferences.hasSaved(userId, UserNotificationPreferenceService.SCHEDULED_REMINDER);
        } catch (Exception e) {
            log.warn("读取定时提醒企微偏好失败，按不发处理：user={} self={}", userId, self, e);
            return false;
        }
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

    private String reminderBody(Reminder reminder, boolean self, boolean anchorStale) {
        String note = Texts.trimToNull(reminder.getNote());
        String base;
        if (self) {
            if (note != null) {
                base = note;
            } else {
                base = TYPE_PERSONAL.equals(reminder.getObjectType())
                        ? "你设置的提醒到点了"
                        : "你设置的提醒到点了，记得查看这条" + objectTypeName(reminder.getObjectType());
            }
        } else {
            String creator = displayName(reminder.getCreatorId());
            base = "由" + (creator == null ? "同事" : creator) + "设置"
                    + (note == null ? "" : "：" + note);
        }
        String prefix = anchorPrefix(reminder);
        String body = prefix == null ? base : prefix + " " + base;
        if (prefix != null && anchorStale) {
            body = body + "（原评论已删除，打开对象查看）";
        }
        return body;
    }

    /** 锚点提醒的正文前缀：「关于{位置}：{引用摘要 ≤60 字}」；对象级提醒返回 null。 */
    private static String anchorPrefix(Reminder reminder) {
        String kind = Texts.trimToNull(reminder.getAnchorKind());
        if (kind == null) {
            return null;
        }
        String label = Texts.trimToNull(reminder.getAnchorLabel());
        String quote = Texts.trimToNull(reminder.getAnchorQuote());
        StringBuilder sb = new StringBuilder("关于").append(label == null ? "选中位置" : label).append("：");
        if (quote != null) {
            sb.append(quote.length() <= ANCHOR_BODY_QUOTE ? quote
                    : quote.substring(0, ANCHOR_BODY_QUOTE) + "…");
        }
        return sb.toString();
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

    private List<ReminderView> toViews(String viewerId, String workspaceId, List<Reminder> rows) {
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
        Map<String, List<Attachment>> attachments = new HashMap<String, List<Attachment>>();
        for (Attachment attachment : attachmentService.reminderAttachments(workspaceId, ids)) {
            List<Attachment> list = attachments.get(attachment.getTargetId());
            if (list == null) {
                list = new ArrayList<Attachment>();
                attachments.put(attachment.getTargetId(), list);
            }
            list.add(attachment);
        }
        List<ReminderView> out = new ArrayList<ReminderView>();
        Map<String, Boolean> aliveCache = new HashMap<String, Boolean>();
        for (Reminder row : rows) {
            List<ReminderRecipient> recipients = grouped.get(row.getId());
            out.add(toView(viewerId, row, recipients == null
                    ? Collections.<ReminderRecipient>emptyList() : recipients, attachments.get(row.getId()),
                    aliveCache));
        }
        return out;
    }

    private ReminderView toView(String viewerId, Reminder reminder, List<ReminderRecipient> recipients) {
        return toView(viewerId, reminder, recipients,
                attachmentService.attachmentsOf(reminder.getWorkspaceId(), reminder.getId(),
                        AttachmentService.KIND_REMINDER), null);
    }

    private ReminderView toView(String viewerId, Reminder reminder, List<ReminderRecipient> recipients,
                                List<Attachment> attachments, Map<String, Boolean> aliveCache) {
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
        view.setObjectTypeLabel(objectTypeName(reminder.getObjectType()));
        view.setObjectId(reminder.getObjectId());
        view.setObjectTitle(reminder.getObjectTitle());
        view.setReqId(reminder.getReqId());
        view.setCreatorId(reminder.getCreatorId());
        view.setCreatorName(displayName(reminder.getCreatorId()));
        view.setNote(reminder.getNote());
        view.setRepeatRule(reminder.getRepeatRule());
        view.setRepeatLabel(ruleLabel(reminder.getRepeatRule()));
        view.setFireAt(reminder.getFireAt());
        view.setStatus(reminder.getStatus());
        view.setSentAt(reminder.getSentAt());
        view.setCreatedAt(reminder.getCreatedAt());
        view.setHref(href(reminder));
        view.setAnchor(anchorOf(reminder, aliveCache));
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
        view.setAttachments(attachments == null ? new ArrayList<Attachment>() : attachments);
        return view;
    }

    /** 个人提醒没有可跳转的目标，返回 null；对象提醒统一走 #/go 深链。 */
    private String href(Reminder reminder) {
        String type = reminder.getObjectType();
        if (TYPE_PERSONAL.equals(type) || !providers.containsKey(type)) {
            return null;
        }
        String id = Texts.trimToNull(reminder.getObjectId());
        if (id == null) {
            return null;
        }
        StringBuilder sb = new StringBuilder("#/go?kind=").append(type).append("&id=").append(id);
        if (Texts.trimToNull(reminder.getWorkspaceId()) != null) {
            sb.append("&ws=").append(reminder.getWorkspaceId());
        }
        /* 版本深链默认会落到发布说明弹窗；带上提醒来源，通知入口才落到版本详情概览 */
        if ("version".equals(type)) {
            sb.append("&type=version_remind");
        }
        /* 有锚点时只追加提醒 ID：前端凭 r 解析锚点，不把引用文字塞进 URL（邮件链接不过长） */
        if (Texts.trimToNull(reminder.getAnchorKind()) != null) {
            sb.append("&r=").append(reminder.getId());
        }
        return sb.toString();
    }

    /** 库里存的锚点（不判有效）；对象级提醒返回 null。 */
    private static ReminderAnchor storedAnchor(Reminder reminder) {
        String kind = Texts.trimToNull(reminder.getAnchorKind());
        if (kind == null) {
            return null;
        }
        return new ReminderAnchor(kind, reminder.getAnchorRef(), reminder.getAnchorQuote(),
                reminder.getAnchorLabel(), false);
    }

    /** 视图里的锚点：附上 stale（评论已删 / 对象类型不再支持时为 true）。 */
    private ReminderAnchor anchorOf(Reminder reminder, Map<String, Boolean> aliveCache) {
        ReminderAnchor stored = storedAnchor(reminder);
        if (stored == null) {
            return null;
        }
        boolean stale = false;
        String type = reminder.getObjectType();
        ReminderTargetProvider provider = providers.get(type);
        String objectId = Texts.trimToNull(reminder.getObjectId());
        if (provider == null || objectId == null) {
            stale = true;
        } else {
            String key = type + "|" + objectId + "|" + stored.getKind() + "|" + nz(stored.getRef());
            Boolean alive = aliveCache == null ? null : aliveCache.get(key);
            if (alive == null) {
                try {
                    alive = provider.anchorAlive(reminder.getWorkspaceId(), objectId, stored);
                } catch (RuntimeException e) {
                    alive = Boolean.TRUE;
                }
                if (aliveCache != null) {
                    aliveCache.put(key, alive);
                }
            }
            stale = !Boolean.TRUE.equals(alive);
        }
        stored.setStale(stale);
        return stored;
    }

    // ==================== 目标与权限 ====================

    private Target requireTarget(ReminderTargetProvider provider, String workspaceId, String id) {
        if (id == null) {
            throw AppException.badRequest("缺少对象ID");
        }
        Target target = provider.resolve(workspaceId, id);
        if (target == null) {
            throw AppException.notFound("对象不存在：" + id);
        }
        return target;
    }

    private void requireVisible(ReminderTargetProvider provider, String workspaceId, String userId, Target target) {
        if (!provider.canView(workspaceId, userId, target)) {
            throw AppException.notFound("对象不存在或你没有查看权限");
        }
    }

    private List<String> selfOnly(String creatorId, List<String> rawIds, String message) {
        if (rawIds != null) {
            for (String raw : rawIds) {
                String id = Texts.trimToNull(raw);
                if (id != null && !id.equals(creatorId)) {
                    throw AppException.badRequest(message);
                }
            }
        }
        return Collections.singletonList(creatorId);
    }

    private List<String> normalizeRecipients(ReminderTargetProvider provider, String workspaceId,
                                             String creatorId, Target target, List<String> rawIds) {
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
        for (String id : seen) {
            WorkspaceMember member = memberMapper.selectMember(workspaceId, id);
            if (member == null) {
                throw AppException.badRequest("提醒对象不是当前空间成员");
            }
            if (!provider.canView(workspaceId, id, target)) {
                throw AppException.badRequest("「" + memberName(member) + "」没有该对象的查看权限，不能提醒");
            }
        }
        return new ArrayList<String>(seen);
    }

    // ==================== 参数处理 ====================

    public static String normalizeType(String raw) {
        String type = Texts.trimToNull(raw);
        if (type == null) {
            throw AppException.badRequest("缺少提醒类型");
        }
        if (!TYPE_KEY.matcher(type).matches()) {
            throw AppException.badRequest("提醒类型不合法：" + raw);
        }
        return type;
    }

    /** 列表筛选用：空或非法值一律当作「全部类型」，不报错。 */
    private static String normalizeTypeFilter(String raw) {
        String type = Texts.trimToNull(raw);
        if (type == null || !TYPE_KEY.matcher(type).matches()) {
            return null;
        }
        return type;
    }

    private static int typeRank(String type) {
        if (TYPE_DEMAND.equals(type)) {
            return 1;
        }
        if (TYPE_TASK.equals(type)) {
            return 2;
        }
        if (TYPE_DOC.equals(type)) {
            return 3;
        }
        if ("version".equals(type)) {
            return 4;
        }
        if ("test_plan".equals(type)) {
            return 5;
        }
        if ("release_plan".equals(type)) {
            return 6;
        }
        return 50;
    }

    /** 提醒排期统一按东八区当前时间。 */
    private static LocalDateTime now() {
        return LocalDateTime.now(ZONE);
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

    /** 解析相对/重复规则；空值返回 null。语法不合法直接报错，不猜规则。 */
    private static Rule parseRule(String raw) {
        String text = Texts.trimToNull(raw);
        if (text == null) {
            return null;
        }
        Matcher weekly = WEEKLY_RULE.matcher(text);
        if (weekly.matches()) {
            int hour = Integer.parseInt(weekly.group(2));
            int minute = Integer.parseInt(weekly.group(3));
            if (hour > 23 || minute > 59) {
                throw AppException.badRequest("提醒时间不合法：小时 0–23、分钟 0–59");
            }
            return new Rule(text, null, Integer.parseInt(weekly.group(1)), 0, hour, minute);
        }
        Matcher anchor = ANCHOR_RULE.matcher(text);
        if (anchor.matches()) {
            int days = Integer.parseInt(anchor.group(2));
            int hour = Integer.parseInt(anchor.group(3));
            int minute = Integer.parseInt(anchor.group(4));
            if (days > 30) {
                throw AppException.badRequest("最多只能提前 30 天提醒");
            }
            if (hour > 23 || minute > 59) {
                throw AppException.badRequest("提醒时间不合法：小时 0–23、分钟 0–59");
            }
            return new Rule(text, anchor.group(1), 0, days, hour, minute);
        }
        throw AppException.badRequest("看不懂提醒规则，请选择「截止前 1 天」「期望交付前 3 天」或「每周一 9:00」");
    }

    private static Rule parseRuleSafe(String raw) {
        try {
            return parseRule(raw);
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** 按规则算出首次触发时间与基准日；日期已过就明确报错，不静默顺延。 */
    private RuleFire fireForRule(Rule rule, Target target, LocalDateTime now) {
        if (rule.anchor != null) {
            if (target == null) {
                throw AppException.badRequest("请先选择提醒对象");
            }
            LocalDate base = "expect".equals(rule.anchor) ? target.getExpectDate() : target.getDueDate();
            if (base == null) {
                throw AppException.badRequest("expect".equals(rule.anchor)
                        ? "这条对象还没有期望交付日期，不能按期望交付提前提醒"
                        : "这条对象还没有截止/计划完成日期，不能按截止日提前提醒");
            }
            LocalDateTime fire = base.minusDays(rule.days).atTime(rule.hour, rule.minute);
            if (!fire.isAfter(now.plusMinutes(1))) {
                throw AppException.badRequest("按当前日期算出的提醒时间已过，请改用其他时间或「每周一 9:00」重复");
            }
            return new RuleFire(fire, base);
        }
        return new RuleFire(nextWeekly(rule, now), null);
    }

    private static LocalDateTime nextWeekly(Rule rule, LocalDateTime now) {
        LocalDate today = now.toLocalDate();
        int add = (rule.weekday - today.getDayOfWeek().getValue() + 7) % 7;
        LocalDateTime fire = today.plusDays(add).atTime(rule.hour, rule.minute);
        if (!fire.isAfter(now.plusMinutes(1))) {
            fire = fire.plusWeeks(1);
        }
        return fire;
    }

    /** 规则展示文案；未知规则返回 null，由前端回退绝对时间。 */
    private static String ruleLabel(String raw) {
        Rule rule = parseRuleSafe(raw);
        if (rule == null) {
            return null;
        }
        if (rule.anchor == null) {
            return "每周" + WEEKDAY_NAMES[rule.weekday - 1] + " " + clockText(rule.hour, rule.minute) + " 重复";
        }
        String base = "expect".equals(rule.anchor) ? "期望交付" : "截止";
        return rule.days == 0
                ? base + "当天 " + clockText(rule.hour, rule.minute)
                : base + "前 " + rule.days + " 天 " + clockText(rule.hour, rule.minute);
    }

    private static String clockText(int hour, int minute) {
        return (hour < 10 ? "0" : "") + hour + ":" + (minute < 10 ? "0" : "") + minute;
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

    /** 公司与岗位只是展示属性；前端统一按「姓名 + 岗位 + 公司·部门」渲染候选。 */
    private static void applyCandidateOrg(ReminderCandidateView view, WorkspaceMember member) {
        if (view == null || member == null) {
            return;
        }
        view.setCompany(Texts.trimToNull(member.getCompanyName()));
        view.setDepartment(Texts.trimToNull(member.getDepartment()));
        view.setRole(Texts.trimToNull(member.getJobTitle()));
    }

    private String objectTypeName(String type) {
        if (TYPE_PERSONAL.equals(type)) {
            return "个人";
        }
        ReminderTargetProvider provider = providers.get(type);
        return provider == null ? type : provider.label();
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }

    private static String uuid32() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 32);
    }

    /** 解析后的相对/重复规则；anchor 为空表示每周重复，否则为 due/expect。 */
    private static final class Rule {
        final String raw;
        final String anchor;
        final int weekday;
        final int days;
        final int hour;
        final int minute;

        Rule(String raw, String anchor, int weekday, int days, int hour, int minute) {
            this.raw = raw;
            this.anchor = anchor;
            this.weekday = weekday;
            this.days = days;
            this.hour = hour;
            this.minute = minute;
        }
    }

    private static final class RuleFire {
        final LocalDateTime fireAt;
        final LocalDate base;

        RuleFire(LocalDateTime fireAt, LocalDate base) {
            this.fireAt = fireAt;
            this.base = base;
        }
    }

    /** 对象快照：id 用于落库，title/reqId 用于校验与展示，日期与完成态用于相对规则与重复。 */
    public static final class Target {
        private final String id;
        private final String title;
        private final String reqId;
        /** 截止/计划完成日期：相对规则 due: 的基准 */
        private final LocalDate dueDate;
        /** 期望交付日期：相对规则 expect: 的基准（目前只有需求有） */
        private final LocalDate expectDate;
        /** 对象已完成/已关闭：每周重复提醒据此停止 */
        private final boolean done;

        Target(String id, String title, String reqId) {
            this(id, title, reqId, null, null, false);
        }

        public Target(String id, String title, String reqId,
                      LocalDate dueDate, LocalDate expectDate, boolean done) {
            this.id = id;
            this.title = title;
            this.reqId = reqId;
            this.dueDate = dueDate;
            this.expectDate = expectDate;
            this.done = done;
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

        public LocalDate getDueDate() {
            return dueDate;
        }

        public LocalDate getExpectDate() {
            return expectDate;
        }

        public boolean isDone() {
            return done;
        }
    }
}

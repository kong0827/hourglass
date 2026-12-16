package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.NotificationPreferenceItem;
import com.hourglass.dto.NotificationPreferenceUpdateRequest;
import com.hourglass.entity.UserNotificationPreference;
import com.hourglass.mapper.UserNotificationPreferenceMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 个人事件偏好。缺省：站内开启、邮件关闭（被点名的文档 @ 提及例外，邮件默认开启）。 */
@Service
public class UserNotificationPreferenceService {

    public static final String TASK_ASSIGNED = "task_assigned";
    public static final String TASK_UPDATED = "task_updated";
    /** 评论与@共用：任务新评论、评论中被 @ 提及 */
    public static final String TASK_COMMENT = "task_comment";
    /** 我关注的任务：新评论、列流转、移入回收站/恢复（独立于评论与任务变更开关） */
    public static final String TASK_WATCH = "task_watch";
    /** 需求与版本动态：需求状态、需求文档、分支状态、版本发布/删除合并为一个开关 */
    public static final String DEMAND_STATUS = "demand_status";
    /** 我关注的需求：状态流转、内容编辑、行内优先级/期望交付调整与新评论（独立于需求动态开关） */
    public static final String DEMAND_WATCH = "demand_watch";
    /** 每日站内汇总开关（只影响 task_due 汇总，不影响任务级提醒） */
    public static final String DAILY_DIGEST = "daily_digest";
    /** 测试计划指派：执行人变更后进入「我的工作 → 待我执行」 */
    public static final String TEST_PLAN_ASSIGNED = "test_plan_assigned";
    /** 测试计划待确认：计划内用例全部有结果后通知执行人（未指派则通知项目负责人）核对并确认完成 */
    public static final String TEST_PLAN_READY = "test_plan_ready";
    /** 发布准备：负责人收到推送、T-7/T-3/T-1 待确认汇总 */
    public static final String RELEASE_PREP = "release_prep";
    /** 我关注的发布计划：改期、范围变化、进入就绪与 T-0 发布日 */
    public static final String RELEASE_WATCH = "release_watch";
    /** 文档 @ 提及：需求文档（含表格）正文里被 @；邮件默认开启，因为被点名通常需要尽快知道 */
    public static final String DOC_MENTION = "doc_mention";
    /** 我关注的文档：新评论 / 回复（独立于 @ 提及开关） */
    public static final String DOC_WATCH = "doc_watch";
    /** 版本提测：被通知的人收到「某版本第 N 轮提测」，站内可直达版本测试页签接收 */
    public static final String VERSION_TEST_SUBMISSION = "version_test_submission";
    /** 我参与的版本：范围变化、手动提醒与逾期提醒（负责人/测试收件人/手动加入的人都算） */
    public static final String VERSION_WATCH = "version_watch";
    /** 用例评审：提交后通知项目负责人评审、通过/驳回后通知用例创建人 */
    public static final String CASE_REVIEW = "case_review";
    /** 里程碑提醒：目标日前 T-7/T-3/T-1/当天，逾期后每周；首期只开站内 */
    public static final String MILESTONE_REMINDER = "milestone_reminder";
    /** 对象级定时提醒：站内必收；他人提醒默认加发邮件，自己提醒只有显式开启才发 */
    public static final String SCHEDULED_REMINDER = "scheduled_reminder";

    public static final List<String> EVENT_TYPES = Collections.unmodifiableList(Arrays.asList(
            TASK_ASSIGNED, TASK_COMMENT, TASK_WATCH, TASK_UPDATED, DEMAND_STATUS, DEMAND_WATCH,
            TEST_PLAN_ASSIGNED, TEST_PLAN_READY, RELEASE_PREP, RELEASE_WATCH, DAILY_DIGEST, DOC_MENTION,
            DOC_WATCH, VERSION_TEST_SUBMISSION, VERSION_WATCH, CASE_REVIEW, MILESTONE_REMINDER,
            SCHEDULED_REMINDER));
    private static final Set<String> EVENT_SET = Collections.unmodifiableSet(new HashSet<String>(EVENT_TYPES));
    /**
     * 邮件默认开启的事件（其余事件缺省只开站内）；用户显式保存过偏好后以其选择为准。
     * 版本提测的发起弹窗默认勾选邮件，偏好默认也开，两层口径才一致；
     * 发起人本轮仍可只投站内，收件人也可在偏好里整体关掉。
     */
    private static final Set<String> EMAIL_DEFAULT_ON = Collections.unmodifiableSet(
            new HashSet<String>(Arrays.asList(DOC_MENTION, VERSION_TEST_SUBMISSION, SCHEDULED_REMINDER)));
    /**
     * 企微应用消息覆盖的事件：与邮件可开的事件对齐（仅站内的每日汇总、里程碑提醒除外）。
     * 关注类与后纳入的事件默认关闭，用户显式打开后才推，避免关注多了被企微刷屏。
     */
    private static final Set<String> WECOM_EVENTS = Collections.unmodifiableSet(new HashSet<String>(
            Arrays.asList(TASK_ASSIGNED, TASK_COMMENT, TASK_WATCH, TASK_UPDATED, DEMAND_STATUS, DEMAND_WATCH,
                    TEST_PLAN_ASSIGNED, TEST_PLAN_READY, RELEASE_PREP, RELEASE_WATCH, DOC_MENTION, DOC_WATCH,
                    VERSION_TEST_SUBMISSION, VERSION_WATCH, CASE_REVIEW, SCHEDULED_REMINDER)));
    /** 企微缺省开启的事件：升级前已在推的四类 + 定时提醒；其余企微支持的事件缺省关闭，需用户显式打开 */
    private static final Set<String> WECOM_DEFAULT_ON = Collections.unmodifiableSet(new HashSet<String>(
            Arrays.asList(TASK_ASSIGNED, TEST_PLAN_ASSIGNED, RELEASE_PREP, VERSION_TEST_SUBMISSION,
                    SCHEDULED_REMINDER)));

    private final UserNotificationPreferenceMapper mapper;

    public UserNotificationPreferenceService(UserNotificationPreferenceMapper mapper) {
        this.mapper = mapper;
    }

    public List<NotificationPreferenceItem> list(String userId) {
        Map<String, UserNotificationPreference> saved = new HashMap<String, UserNotificationPreference>();
        for (UserNotificationPreference p : mapper.selectByUser(userId)) {
            saved.put(p.getEventType(), p);
        }
        List<NotificationPreferenceItem> result = new ArrayList<NotificationPreferenceItem>();
        for (String eventType : EVENT_TYPES) {
            UserNotificationPreference p = saved.get(eventType);
            result.add(new NotificationPreferenceItem(eventType,
                    p == null || p.getInAppEnabled() == null || Boolean.TRUE.equals(p.getInAppEnabled()),
                    emailEnabled(p, eventType), wecomEnabled(p, eventType)));
        }
        return result;
    }

    @Transactional
    public List<NotificationPreferenceItem> update(String userId, NotificationPreferenceUpdateRequest req) {
        Set<String> seen = new HashSet<String>();
        for (NotificationPreferenceItem item : req.getPreferences()) {
            requireSupported(item.getEventType());
            if (!seen.add(item.getEventType())) {
                throw AppException.badRequest("通知事件重复：" + item.getEventType());
            }
            UserNotificationPreference p = new UserNotificationPreference();
            p.setUserId(userId);
            p.setEventType(item.getEventType());
            p.setInAppEnabled(item.getInApp());
            p.setEmailEnabled(item.getEmail());
            p.setWecomEnabled(WECOM_EVENTS.contains(item.getEventType())
                    ? (item.getWecom() == null
                    ? WECOM_DEFAULT_ON.contains(item.getEventType()) : item.getWecom())
                    : null);
            mapper.upsert(p);
        }
        return list(userId);
    }

    public NotificationPreferenceItem get(String userId, String eventType) {
        requireSupported(eventType);
        UserNotificationPreference p = mapper.selectOne(userId, eventType);
        return new NotificationPreferenceItem(eventType,
                p == null || p.getInAppEnabled() == null || Boolean.TRUE.equals(p.getInAppEnabled()),
                emailEnabled(p, eventType), wecomEnabled(p, eventType));
    }

    private static boolean emailEnabled(UserNotificationPreference p, String eventType) {
        if (p == null) {
            return EMAIL_DEFAULT_ON.contains(eventType);
        }
        return Boolean.TRUE.equals(p.getEmailEnabled());
    }

    /** 企微是否支持该事件；WeComNotifyService.pushable 复用此口径，避免两处白名单漂移 */
    public static boolean wecomSupported(String eventType) {
        return eventType != null && WECOM_EVENTS.contains(eventType);
    }

    /** 不支持企微的事件返回 null；支持的事件按 WECOM_DEFAULT_ON 决定缺省，保存过则以用户选择为准 */
    private static Boolean wecomEnabled(UserNotificationPreference p, String eventType) {
        if (!WECOM_EVENTS.contains(eventType)) {
            return null;
        }
        if (p == null || p.getWecomEnabled() == null) {
            return WECOM_DEFAULT_ON.contains(eventType);
        }
        return p.getWecomEnabled();
    }

    /**
     * 是否显式保存过该事件的偏好。
     * 定时提醒用它区分「默认开启」与「主动选择」：别人提醒我默认发邮件，
     * 自己给自己的提醒只有显式开启邮件偏好才发，避免默认给自己塞邮件。
     */
    public boolean hasSaved(String userId, String eventType) {
        try {
            return mapper.selectOne(userId, eventType) != null;
        } catch (Exception e) {
            return false;
        }
    }

    /** 读不到偏好时按开启处理：汇总属于低频增强，不应因一次读失败静默丢失 */
    public boolean inAppEnabled(String userId, String eventType) {
        try {
            return Boolean.TRUE.equals(get(userId, eventType).getInApp());
        } catch (Exception e) {
            return true;
        }
    }

    /** 与站内同口径：读失败按开启处理，只对企微白名单事件有意义 */
    public boolean wecomEnabled(String userId, String eventType) {
        try {
            return Boolean.TRUE.equals(get(userId, eventType).getWecom());
        } catch (Exception e) {
            return true;
        }
    }

    public static void requireSupported(String eventType) {
        if (eventType == null || !EVENT_SET.contains(eventType)) {
            throw AppException.badRequest("不支持的通知事件：" + eventType);
        }
    }
}

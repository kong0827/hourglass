package com.hourglass.service;

import com.hourglass.common.Texts;
import com.hourglass.dto.NotificationPreferenceItem;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import com.hourglass.wecom.WeComNotifyService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.util.UriUtils;

import java.nio.charset.StandardCharsets;
import java.util.List;

/** 同一业务事件按个人偏好同时投递站内通知与邮件 outbox。 */
@Service
public class NotificationEventService {

    private static final Logger log = LoggerFactory.getLogger(NotificationEventService.class);

    /** 系统/安全通知：不受个人偏好控制，始终尝试投递站内与邮件 */
    public static final String PROJECT_ACCESS = "project_access";
    public static final String MEMBER_ROLE = "member_role";
    public static final String MEMBER_REMOVED = "member_removed";

    /** @ 提及使用独立通知类型，便于「提及我」筛选与计数；个人偏好仍沿用评论开关。 */
    public static final String MENTION_TYPE = "task_mention";

    /** 站点根地址（含 context-path，如 https://host/hourglass/）；为空时邮件不附链接 */
    @Value("${app.mail.base-url:}")
    private String mailBaseUrl;

    private final UserNotificationPreferenceService preferenceService;
    private final AppNotificationService inAppService;
    private final UserMapper userMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final MailDeliveryService mailDeliveryService;
    private final ProjectAccessService projectAccess;
    private final WorkspaceMapper workspaceMapper;
    private final WeComNotifyService wecomNotify;

    public NotificationEventService(UserNotificationPreferenceService preferenceService,
                                    AppNotificationService inAppService, UserMapper userMapper,
                                    WorkspaceMemberMapper memberMapper, MailDeliveryService mailDeliveryService,
                                    ProjectAccessService projectAccess, WorkspaceMapper workspaceMapper,
                                    WeComNotifyService wecomNotify) {
        this.preferenceService = preferenceService;
        this.inAppService = inAppService;
        this.userMapper = userMapper;
        this.memberMapper = memberMapper;
        this.mailDeliveryService = mailDeliveryService;
        this.projectAccess = projectAccess;
        this.workspaceMapper = workspaceMapper;
        this.wecomNotify = wecomNotify;
    }

    public void notify(String recipientUserId, String workspaceId, String eventType,
                       String title, String body, String referenceId) {
        notify(recipientUserId, workspaceId, eventType, title, body, referenceId, null);
    }

    /** 投递任务类事件通知（referenceId 为任务 ID）。 */
    public void notify(String recipientUserId, String workspaceId, String eventType,
                       String title, String body, String referenceId, String targetReqId) {
        deliver(recipientUserId, workspaceId, eventType, title, body, referenceId, null, null, targetReqId);
    }

    /**
     * 邮件与站内分别给文案：站内保持一句短消息（列表只显示两行），
     * 邮件可带上操作人、工作项快照等详情。mailTitle/mailBody 传 null 时沿用站内文案。
     */
    public void notifyWithMail(String recipientUserId, String workspaceId, String eventType,
                               String title, String body, String referenceId, String targetReqId,
                               String mailTitle, String mailBody) {
        deliver(recipientUserId, workspaceId, eventType, eventType, title, body,
                referenceId, null, null, targetReqId, true, null, mailTitle, mailBody);
    }

    /**
     * 投递 @ 提及通知：站内类型为 {@link #MENTION_TYPE}，偏好与邮件链接仍按评论事件处理。
     * 这样「提及我」筛选能命中，同时不新增一个需要用户单独配置的偏好项。
     */
    public void notifyMention(String recipientUserId, String workspaceId, String title, String body,
                              String referenceId, String targetReqId) {
        notifyMention(recipientUserId, workspaceId, title, body, referenceId, null, targetReqId);
    }

    /** 同 {@link #notifyMention}，额外记录评论 ID（ref_sub_id），供「我发出的提及」按评论精确关联阅读状态。 */
    public void notifyMention(String recipientUserId, String workspaceId, String title, String body,
                              String referenceId, String refSubId, String targetReqId) {
        deliver(recipientUserId, workspaceId, UserNotificationPreferenceService.TASK_COMMENT, MENTION_TYPE,
                title, body, referenceId, null, null, targetReqId, true, null, null, null,
                true, true, refSubId, null, null);
    }

    /**
     * 投递非任务事件通知：refKind/refId 指向需求、文档、分支、版本等详情，通知中心与邮件共用深链。
     * @return false 表示投递过程出错；用于调用方决定是否撤回已写的去重记录。
     */
    public boolean notifyLinked(String recipientUserId, String workspaceId, String eventType,
                                String title, String body, String refKind, String refId, String targetReqId) {
        return notifyLinked(recipientUserId, workspaceId, eventType, title, body,
                refKind, refId, targetReqId, null);
    }

    /**
     * @param mailSuffix 只追加到邮件的深链文本（站内正文不显示）；调用方负责在未配置
     *                   base-url 时传 null，避免邮件出现半截地址。
     */
    public boolean notifyLinked(String recipientUserId, String workspaceId, String eventType,
                                String title, String body, String refKind, String refId,
                                String targetReqId, String mailSuffix) {
        return deliver(recipientUserId, workspaceId, eventType, eventType, title, body,
                null, refKind, refId, targetReqId, true, mailSuffix, null, null).ok;
    }

    /**
     * 同 {@link #notifyLinked}，额外记录子对象 ID（如文档评论 ID），站内通知与邮件深链都带到具体评论。
     */
    public boolean notifyLinkedRef(String recipientUserId, String workspaceId, String eventType,
                                   String title, String body, String refKind, String refId,
                                   String refSubId, String targetReqId) {
        return deliver(recipientUserId, workspaceId, eventType, eventType, title, body,
                null, refKind, refId, targetReqId, true, null, null, null, true, true, refSubId, null, null).ok;
    }

    /**
     * 事件偏好与通知中心类型分开：如版本发布沿用「需求与版本动态」偏好，但按「发布」分类展示。
     * @return false 表示没有投递出任何渠道（个人偏好关闭或投递失败）
     */
    public boolean notifyLinkedAs(String recipientUserId, String workspaceId, String eventType,
                                  String notificationType, String title, String body,
                                  String refKind, String refId, String targetReqId) {
        return notifyLinkedAs(recipientUserId, workspaceId, eventType, notificationType, title, body,
                refKind, refId, targetReqId, null);
    }

    /** @param mailSuffix 只追加到邮件正文的深链文本；未配置 base-url 时调用方应传 null */
    public boolean notifyLinkedAs(String recipientUserId, String workspaceId, String eventType,
                                  String notificationType, String title, String body,
                                  String refKind, String refId, String targetReqId, String mailSuffix) {
        return deliver(recipientUserId, workspaceId, eventType, notificationType, title, body,
                null, refKind, refId, targetReqId, true, mailSuffix, null, null).ok;
    }

    /** 同 {@link #notifyLinkedAs}，额外记录子对象 ID（如文档评论 ID），深链落到具体评论。 */
    public boolean notifyLinkedAsRef(String recipientUserId, String workspaceId, String eventType,
                                     String notificationType, String title, String body,
                                     String refKind, String refId, String refSubId, String targetReqId) {
        return deliver(recipientUserId, workspaceId, eventType, notificationType, title, body,
                null, refKind, refId, targetReqId, true, null, null, null, true, true, refSubId, null, null).ok;
    }

    /**
     * 文档评论通知：站内按「同一收件人 + 同一文档 + 30 分钟」聚合为一条摘要，
     * 邮件仍按每条评论投递。@ 提及不走这里（提及必须保持单条，否则「提及我」筛选会失效）。
     */
    public boolean notifyDocCommentDigest(String recipientUserId, String workspaceId, String eventType,
                                          String title, String body, String refKind, String refId,
                                          String refSubId, String targetReqId,
                                          String docTitle, String actorName) {
        return deliver(recipientUserId, workspaceId, eventType, UserNotificationPreferenceService.TASK_COMMENT,
                title, body, null, refKind, refId, targetReqId, true, null, null, null,
                true, true, refSubId, null, null, new DigestContext(docTitle, actorName)).ok;
    }

    /**
     * 人工事件：邮件与企微正文首行标注操作人，站内正文保持原样（通知列表正文只有两行）。
     * actorUserId 为空表示系统触发，不标注；账号缺显示名时写「同事」。
     */
    public void notifyActor(String actorUserId, String recipientUserId, String workspaceId,
                            String eventType, String title, String body,
                            String referenceId, String targetReqId) {
        deliver(recipientUserId, workspaceId, eventType, eventType, title, body,
                referenceId, null, null, targetReqId, true, null, null, null,
                true, true, null, actorLabel(actorUserId), null);
    }

    /** 同 {@link #notifyActor}，refKind/refId 指向非任务详情（需求、文档、分支等）。 */
    public boolean notifyLinkedActor(String actorUserId, String recipientUserId, String workspaceId,
                                     String eventType, String title, String body,
                                     String refKind, String refId, String targetReqId) {
        return deliver(recipientUserId, workspaceId, eventType, eventType, title, body,
                null, refKind, refId, targetReqId, true, null, null, null,
                true, true, null, actorLabel(actorUserId), null).ok;
    }

    /** 同 {@link #notifyLinkedActor}，额外只给邮件追加深链文本。 */
    public boolean notifyLinkedActor(String actorUserId, String recipientUserId, String workspaceId,
                                     String eventType, String title, String body,
                                     String refKind, String refId, String targetReqId, String mailSuffix) {
        return deliver(recipientUserId, workspaceId, eventType, eventType, title, body,
                null, refKind, refId, targetReqId, true, mailSuffix, null, null,
                true, true, null, actorLabel(actorUserId), null).ok;
    }

    /** 人工事件且事件偏好与通知分类不同（如版本动态 → 发布分类）。 */
    public boolean notifyLinkedAsActor(String actorUserId, String recipientUserId, String workspaceId,
                                       String eventType, String notificationType, String title, String body,
                                       String refKind, String refId, String targetReqId) {
        return deliver(recipientUserId, workspaceId, eventType, notificationType, title, body,
                null, refKind, refId, targetReqId, true, null, null, null,
                true, true, null, actorLabel(actorUserId), null).ok;
    }

    /**
     * 集级版本通知：版本所属容器可能对接收人不可见，但接收人可见任一覆盖项目时仍应送达。
     * targetReqId 用于深链归属展示，visibleReqIds 用于可见性门控与历史通知过滤落点。
     */
    public boolean notifyLinkedAsAny(String recipientUserId, String workspaceId, String eventType,
                                     String notificationType, String title, String body,
                                     String refKind, String refId, String targetReqId,
                                     List<String> visibleReqIds) {
        return deliver(recipientUserId, workspaceId, eventType, notificationType, title, body,
                null, refKind, refId, targetReqId, true, null, null, null,
                true, true, null, null, visibleReqIds).ok;
    }

    /** 同 {@link #notifyLinkedAsAny}，额外记录评论 ID（ref_sub_id），深链落到具体评论。 */
    public boolean notifyLinkedAsAnyRef(String recipientUserId, String workspaceId, String eventType,
                                        String notificationType, String title, String body,
                                        String refKind, String refId, String refSubId, String targetReqId,
                                        List<String> visibleReqIds) {
        return deliver(recipientUserId, workspaceId, eventType, notificationType, title, body,
                null, refKind, refId, targetReqId, true, null, null, null,
                true, true, refSubId, null, visibleReqIds).ok;
    }

    /** 同 {@link #notifyLinkedAsAny}，人工事件并标注操作人。 */
    public boolean notifyLinkedAsAnyActor(String actorUserId, String recipientUserId, String workspaceId,
                                          String eventType, String notificationType, String title, String body,
                                          String refKind, String refId, String targetReqId,
                                          List<String> visibleReqIds) {
        return deliver(recipientUserId, workspaceId, eventType, notificationType, title, body,
                null, refKind, refId, targetReqId, true, null, null, null,
                true, true, null, actorLabel(actorUserId), visibleReqIds).ok;
    }

    /**
     * 汇总类提醒：没有单一任务/对象，但需要按个人偏好投递站内与邮件。
     * refKind/refId 只用于通知中心打开对应页面（如 mywork）。
     *
     * @return 是否真的投递出至少一个渠道（站内写入或邮件入队），供「提醒 N 人」如实计数
     */
    public boolean notifySummary(String recipientUserId, String workspaceId, String eventType,
                                 String notificationType, String title, String body,
                                 String refKind, String refId) {
        return notifySummary(recipientUserId, workspaceId, eventType, notificationType, title, body,
                refKind, refId, true);
    }

    /**
     * @param allowInApp 空间级站内通知关闭时传 false：保留邮件，不写通知中心，
     *                   与周报等订阅报告的渠道口径一致。
     */
    public boolean notifySummary(String recipientUserId, String workspaceId, String eventType,
                                 String notificationType, String title, String body,
                                 String refKind, String refId, boolean allowInApp) {
        return deliver(recipientUserId, workspaceId, eventType, notificationType, title, body,
                null, refKind, refId, null, allowInApp, null, null, null).delivered;
    }

    /**
     * @param targetReqId 业务对象所属项目；接收人对该项目不可见（被设为"不可见"）时不投递，
     *                    避免撤销项目权限后仍通过站内信/邮件拿到对象内容。null 表示无项目归属。
     */
    private DeliveryOutcome deliver(String recipientUserId, String workspaceId, String eventType,
                                    String title, String body, String refTaskId, String refKind, String refId,
                                    String targetReqId) {
        return deliver(recipientUserId, workspaceId, eventType, eventType,
                title, body, refTaskId, refKind, refId, targetReqId, true);
    }

    private DeliveryOutcome deliver(String recipientUserId, String workspaceId, String eventType, String notificationType,
                                    String title, String body, String refTaskId, String refKind, String refId,
                                    String targetReqId) {
        return deliver(recipientUserId, workspaceId, eventType, notificationType, title, body,
                refTaskId, refKind, refId, targetReqId, true);
    }

    private DeliveryOutcome deliver(String recipientUserId, String workspaceId, String eventType, String notificationType,
                                    String title, String body, String refTaskId, String refKind, String refId,
                                    String targetReqId, boolean allowInApp) {
        return deliver(recipientUserId, workspaceId, eventType, notificationType, title, body,
                refTaskId, refKind, refId, targetReqId, allowInApp, null, null, null);
    }

    /**
     * @param eventType        决定个人偏好与邮件链接规则
     * @param notificationType 实际写入站内通知中心的类型（通常与 eventType 相同）
     * @param allowInApp       是否允许写站内通知；false 时仅按个人偏好投递邮件
     * @param mailTitle        邮件标题；null 时沿用站内标题
     * @param mailBody         邮件正文；null 时沿用站内正文
     */
    private DeliveryOutcome deliver(String recipientUserId, String workspaceId, String eventType, String notificationType,
                                    String title, String body, String refTaskId, String refKind, String refId,
                                    String targetReqId, boolean allowInApp, String mailSuffix,
                                    String mailTitle, String mailBody) {
        return deliver(recipientUserId, workspaceId, eventType, notificationType, title, body,
                refTaskId, refKind, refId, targetReqId, allowInApp, mailSuffix, mailTitle, mailBody,
                true, true, null, null, null);
    }

    /**
     * 版本提测：渠道开关由发起弹窗统一勾选（不是个人偏好），投递结果按单次返回。
     * @return 是否至少投递出一个渠道；收件人表用这个值记录「通知是否真的发出」
     */
    public boolean notifySubmission(String recipientUserId, String workspaceId, String title, String body,
                                    String submissionId, String targetReqId,
                                    boolean allowInApp, boolean allowMail, boolean allowWecom) {
        return notifySubmissionAny(recipientUserId, workspaceId, title, body, submissionId, targetReqId, null,
                allowInApp, allowMail, allowWecom);
    }

    /** 集级版本：任一覆盖项目可见即可接收，站内通知的 req_id 记到接收人实际可见的项目。 */
    public boolean notifySubmissionAny(String recipientUserId, String workspaceId, String title, String body,
                                       String submissionId, String targetReqId, List<String> visibleReqIds,
                                       boolean allowInApp, boolean allowMail, boolean allowWecom) {
        return deliver(recipientUserId, workspaceId,
                UserNotificationPreferenceService.VERSION_TEST_SUBMISSION,
                UserNotificationPreferenceService.VERSION_TEST_SUBMISSION,
                title, body, null, "version_test_submission", submissionId, targetReqId,
                allowInApp, null, null, null, allowMail, allowWecom, null, null, visibleReqIds).delivered;
    }

    /**
     * 定时提醒投递：站内必投（个人偏好与空间开关都不能关），邮件由调用方按提醒口径决定。
     * 对象可见性由 {@code ReminderService} 在投递前逐人复核，这里只校验空间成员：
     * 公共区文档的 reqId 可能是接收人不可直看的容器项目，不能再用项目可见性拦一次。
     * refSubId 为提醒 ID（仅锚点提醒传入）：站内通知的 ref_sub_id 写它，深链追加 &r=，
     * 前端据此解析并定位到对象内锚点；对象级提醒仍传 null，行为不变。
     */
    public boolean notifyReminder(String recipientUserId, String workspaceId, String title, String body,
                                  String refKind, String refId, String targetReqId, String refSubId,
                                  boolean allowMail, boolean allowWecom) {
        if (recipientUserId == null || workspaceId == null) {
            return false;
        }
        try {
            if (memberMapper.selectMember(workspaceId, recipientUserId) == null) {
                return false;
            }
        } catch (Exception e) {
            log.warn("校验定时提醒接收人失败：user={} workspace={}", recipientUserId, workspaceId, e);
            return false;
        }
        boolean delivered = false;
        /* 只固化接收人直接可见的项目：公共区文档可能通过同集项目阅读，
           其 req_id（容器项目）对接收人不可见，固化后反而会把刚送达的通知隐藏掉。 */
        String storageReqId = null;
        try {
            if (targetReqId != null && projectAccess.canView(workspaceId, recipientUserId, targetReqId)) {
                storageReqId = targetReqId;
            }
        } catch (Exception e) {
            log.warn("校验定时提醒通知归属项目失败，按无项目归属投递：user={} req={}",
                    recipientUserId, targetReqId, e);
        }
        try {
            AppNotificationService.PushResult result = inAppService.pushImmediate(recipientUserId,
                    workspaceId, UserNotificationPreferenceService.SCHEDULED_REMINDER,
                    title, body, null, refKind, refId, storageReqId, refSubId);
            delivered = result == AppNotificationService.PushResult.INSERTED;
        } catch (Exception e) {
            log.warn("定时提醒站内通知写入失败：user={} ref={}/{}", recipientUserId, refKind, refId, e);
        }
        String anchorSuffix = Texts.trimToNull(refSubId) == null ? null
                : linkSuffix(workspaceId, refKind, refId, UserNotificationPreferenceService.SCHEDULED_REMINDER,
                        null, refSubId);
        if (allowMail && enqueueMail(recipientUserId, workspaceId,
                UserNotificationPreferenceService.SCHEDULED_REMINDER,
                UserNotificationPreferenceService.SCHEDULED_REMINDER,
                title, body, null, refKind, refId, anchorSuffix, null, null)) {
            delivered = true;
        }
        if (allowWecom && WeComNotifyService.pushable(UserNotificationPreferenceService.SCHEDULED_REMINDER)) {
            try {
                NotificationPreferenceItem pref = preferenceService.get(recipientUserId,
                        UserNotificationPreferenceService.SCHEDULED_REMINDER);
                if (pref != null && Boolean.TRUE.equals(pref.getWecom())
                        && wecomNotify.enqueueForUser(workspaceId, recipientUserId,
                        UserNotificationPreferenceService.SCHEDULED_REMINDER, title, body,
                        wecomPath(workspaceId, null, refKind, refId,
                                UserNotificationPreferenceService.SCHEDULED_REMINDER, null, refSubId)) > 0) {
                    delivered = true;
                }
            } catch (Exception e) {
                log.warn("定时提醒企微入队失败（不影响站内/邮件）：user={} ref={}/{}",
                        recipientUserId, refKind, refId, e);
            }
        }
        return delivered;
    }

    /**
     * 任务级「提醒时间」的站外渠道：不重复写站内（站内由任务调度按 task_remind 去重投递）。
     * 邮件默认发（用户保存过偏好则以其选择为准），企微按个人开关，缺省与定时提醒一致。
     * @return 实际入队成功的渠道数，0 表示没有渠道可用（未配置/被关闭）
     */
    public int pushTaskRemindChannels(String recipientUserId, String workspaceId, String title, String body,
                                      String refKind, String refId, String targetReqId) {
        if (recipientUserId == null || workspaceId == null) {
            return 0;
        }
        boolean allowMail = true;
        boolean allowWecom = true;
        try {
            NotificationPreferenceItem pref = preferenceService.get(recipientUserId,
                    UserNotificationPreferenceService.SCHEDULED_REMINDER);
            /* 没保存过偏好时任务字段提醒仍发邮件；保存过就尊重用户选择 */
            allowMail = !preferenceService.hasSaved(recipientUserId,
                    UserNotificationPreferenceService.SCHEDULED_REMINDER)
                    || (pref != null && Boolean.TRUE.equals(pref.getEmail()));
            allowWecom = pref == null || !Boolean.FALSE.equals(pref.getWecom());
        } catch (Exception e) {
            log.warn("读取任务提醒渠道偏好失败，按默认邮件处理：user={}", recipientUserId, e);
        }
        String refTaskId = "task".equals(refKind) ? refId : targetReqId;
        int sent = 0;
        if (allowMail && enqueueMail(recipientUserId, workspaceId,
                UserNotificationPreferenceService.SCHEDULED_REMINDER,
                UserNotificationPreferenceService.SCHEDULED_REMINDER,
                title, body, refTaskId, refKind, refId, null, null, null)) {
            sent++;
        }
        if (allowWecom && WeComNotifyService.pushable(UserNotificationPreferenceService.SCHEDULED_REMINDER)
                && wecomNotify.enqueueForUser(workspaceId, recipientUserId,
                UserNotificationPreferenceService.SCHEDULED_REMINDER, title, body,
                wecomPath(workspaceId, refTaskId, refKind, refId,
                        UserNotificationPreferenceService.SCHEDULED_REMINDER, null)) > 0) {
            sent++;
        }
        return sent;
    }

    /** 评论聚合上下文：命中窗口内同一文档的评论通知时原站内消息改为摘要，邮件渠道不变 */
    private static final class DigestContext {
        final String docTitle;
        final String actorName;

        DigestContext(String docTitle, String actorName) {
            this.docTitle = docTitle;
            this.actorName = actorName;
        }
    }

    /**
     * @param allowMail   本次事件是否允许邮件渠道（版本提测按发起时勾选）
     * @param allowWecom  本次事件是否允许企微渠道（仍需事件在推送白名单内）
     * @param mailActor   邮件/企微正文首行的操作人显示名；null 表示系统事件，不标注
     */
    private DeliveryOutcome deliver(String recipientUserId, String workspaceId, String eventType, String notificationType,
                                    String title, String body, String refTaskId, String refKind, String refId,
                                    String targetReqId, boolean allowInApp, String mailSuffix,
                                    String mailTitle, String mailBody, boolean allowMail, boolean allowWecom,
                                    String refSubId, String mailActor, List<String> visibleReqIds) {
        return deliver(recipientUserId, workspaceId, eventType, notificationType, title, body, refTaskId,
                refKind, refId, targetReqId, allowInApp, mailSuffix, mailTitle, mailBody, allowMail, allowWecom,
                refSubId, mailActor, visibleReqIds, null);
    }

    private DeliveryOutcome deliver(String recipientUserId, String workspaceId, String eventType, String notificationType,
                                    String title, String body, String refTaskId, String refKind, String refId,
                                    String targetReqId, boolean allowInApp, String mailSuffix,
                                    String mailTitle, String mailBody, boolean allowMail, boolean allowWecom,
                                    String refSubId, String mailActor, List<String> visibleReqIds,
                                    DigestContext digest) {
        if (recipientUserId == null) {
            return DeliveryOutcome.NOTHING;
        }
        try {
            if (workspaceId == null || memberMapper.selectMember(workspaceId, recipientUserId) == null) {
                return DeliveryOutcome.NOTHING;
            }
        } catch (Exception e) {
            log.warn("校验通知接收人空间成员失败（不影响主业务）：user={} workspace={}", recipientUserId, workspaceId, e);
            return DeliveryOutcome.FAILED;
        }
        /* 站内通知按 req_id 做历史可见性过滤：优先落所属项目，否则落到接收人实际可见的覆盖项目 */
        String storageReqId = targetReqId;
        try {
            if (!projectAccess.canView(workspaceId, recipientUserId, targetReqId)) {
                storageReqId = null;
                if (visibleReqIds != null) {
                    for (String reqId : visibleReqIds) {
                        if (projectAccess.canView(workspaceId, recipientUserId, reqId)) {
                            storageReqId = reqId;
                            break;
                        }
                    }
                }
                if (storageReqId == null) {
                    return DeliveryOutcome.NOTHING;
                }
            }
        } catch (Exception e) {
            log.warn("校验通知接收人项目可见范围失败（不影响主业务）：user={} workspace={} req={}",
                    recipientUserId, workspaceId, targetReqId, e);
            return DeliveryOutcome.FAILED;
        }
        NotificationPreferenceItem preference;
        try {
            preference = preferenceService.get(recipientUserId, eventType);
        } catch (Exception e) {
            log.warn("读取通知偏好失败（不影响主业务）：user={} event={}", recipientUserId, eventType, e);
            return DeliveryOutcome.FAILED;
        }
        boolean ok = true;
        boolean delivered = false;
        if (allowInApp && Boolean.TRUE.equals(preference.getInApp()) && inAppEnabled(workspaceId)) {
            AppNotificationService.PushResult result = digest != null
                    ? inAppService.pushDocCommentDigest(recipientUserId, workspaceId, notificationType,
                            title, digest.docTitle, digest.actorName, body, refKind, refId, refSubId, storageReqId)
                    : inAppService.pushImmediate(recipientUserId,
                            workspaceId, notificationType, title, body, refTaskId, refKind, refId, storageReqId, refSubId);
            if (result == AppNotificationService.PushResult.INSERTED) {
                delivered = true;
            } else {
                ok = false;
            }
        }
        if (allowMail && Boolean.TRUE.equals(preference.getEmail())) {
            if (enqueueMail(recipientUserId, workspaceId, eventType, notificationType,
                    mailTitle != null ? mailTitle : title,
                    mailBody != null ? mailBody : body, refTaskId, refKind, refId, mailSuffix, refSubId, mailActor)) {
                delivered = true;
            } else {
                ok = false;
            }
        }
        /* 企微是与站内/邮件并列的独立渠道：只受自身开关约束，入队不阻塞当前请求。
           链接与邮件同一套 #/go 深链；开通免登的企业由 WeComNotifyService 包成 /wecom/entry 入口。 */
        if (allowWecom && WeComNotifyService.pushable(eventType) && Boolean.TRUE.equals(preference.getWecom())) {
            int queued = wecomNotify.enqueueForUser(workspaceId, recipientUserId, eventType,
                    mailTitle != null ? mailTitle : title,
                    withActorPrefix(mailBody != null ? mailBody : body, mailActor),
                    wecomPath(workspaceId, refTaskId, refKind, refId, notificationType, refSubId));
            if (queued > 0) {
                delivered = true;
            }
        }
        return new DeliveryOutcome(ok, delivered);
    }

    /** 企微消息的跳转路径：与邮件 linkSuffix 使用同一套 #/go 入口（任务优先，其次 refKind/refId）。 */
    private String wecomPath(String workspaceId, String refTaskId, String refKind, String refId,
                             String notificationType, String refSubId) {
        return wecomPath(workspaceId, refTaskId, refKind, refId, notificationType, refSubId, null);
    }

    /** remind 非空时追加 &r={提醒ID}（锚点提醒用），其余参数口径同上。 */
    private String wecomPath(String workspaceId, String refTaskId, String refKind, String refId,
                             String notificationType, String refSubId, String remind) {
        String kind = Texts.trimToNull(refTaskId) != null ? "task" : Texts.trimToNull(refKind);
        String id = Texts.trimToNull(refTaskId) != null ? refTaskId : refId;
        return goPath(workspaceId, kind, id, notificationType, refSubId, remind);
    }

    /**
     * 系统/安全通知：用于「收件人刚被移出空间」或「项目可见范围刚被收回」这类场景。
     * 不能复用 {@link #notify}——成员校验与项目可见性校验会把通知本身拦掉。
     * 不经个人偏好开关，站内必投；邮件在收件人有邮箱且 SMTP 已启用时投递。
     */
    public void notifySystem(String recipientUserId, String workspaceId, String eventType,
                             String title, String body, String referenceId) {
        notifySystem(recipientUserId, workspaceId, eventType, title, body, referenceId, null, null);
    }

    /** 系统通知也可带非任务深链（如项目可见范围 → 项目驾驶舱、成员角色 → 设置页）。 */
    public void notifySystem(String recipientUserId, String workspaceId, String eventType,
                             String title, String body, String referenceId,
                             String refKind, String refId) {
        notifySystemActor(null, recipientUserId, workspaceId, eventType, title, body,
                referenceId, refKind, refId);
    }

    /** 同 {@link #notifySystem}，邮件正文首行标注操作人；站内正文保持原样。 */
    public void notifySystemActor(String actorUserId, String recipientUserId, String workspaceId,
                                  String eventType, String title, String body, String referenceId) {
        notifySystemActor(actorUserId, recipientUserId, workspaceId, eventType, title, body,
                referenceId, null, null);
    }

    /** 管理员操作引发的权限/成员变更：收件人往往已无法进入空间，邮件是唯一可追溯的凭证。 */
    public void notifySystemActor(String actorUserId, String recipientUserId, String workspaceId,
                                  String eventType, String title, String body, String referenceId,
                                  String refKind, String refId) {
        if (recipientUserId == null || workspaceId == null) {
            return;
        }
        try {
            inAppService.pushImmediate(recipientUserId, workspaceId, eventType, title, body,
                    referenceId, refKind, refId);
        } catch (Exception e) {
            log.warn("系统站内通知写入失败（不影响主业务）：user={} event={}", recipientUserId, eventType, e);
        }
        String actor = actorLabel(actorUserId);
        enqueueMail(recipientUserId, workspaceId, eventType, eventType, title, body,
                null, refKind, refId, null, null, actor);
        try {
            wecomNotify.enqueueForUser(workspaceId, recipientUserId, eventType, title,
                    withActorPrefix(body, actor),
                    wecomPath(workspaceId, referenceId, refKind, refId, eventType, null));
        } catch (Exception e) {
            log.warn("系统企微通知入队失败（不影响主业务）：user={} event={}", recipientUserId, eventType, e);
        }
    }

    /**
     * 空间级「站内通知」开关（设置 → 通知）：关闭后事件类站内提醒一律不写通知中心，
     * 邮件仍按个人偏好投递。读取失败按开启处理，避免因配置读取异常静默丢通知。
     */
    private boolean inAppEnabled(String workspaceId) {
        if (workspaceId == null) {
            return true;
        }
        try {
            Workspace ws = workspaceMapper.selectById(workspaceId);
            return ws == null || !Boolean.FALSE.equals(ws.getNotifyInAppEnabled());
        } catch (Exception e) {
            log.warn("读取空间站内通知开关失败，按开启处理：workspace={}", workspaceId, e);
            return true;
        }
    }

    private boolean enqueueMail(String recipientUserId, String workspaceId, String eventType, String notificationType,
                                String title, String body, String refTaskId, String refKind, String refId,
                                String mailSuffix, String refSubId, String mailActor) {
        try {
            AppUser user = userMapper.selectById(recipientUserId);
            if (user != null) {
                String kind = Texts.trimToNull(refTaskId) != null ? "task" : Texts.trimToNull(refKind);
                String id = Texts.trimToNull(refTaskId) != null ? refTaskId : refId;
                String suffix = mailSuffix != null ? mailSuffix
                        : linkSuffix(workspaceId, kind, id, notificationType, refSubId);
                String text = withActorPrefix(body, mailActor) + suffix;
                return mailDeliveryService.enqueue(user.getEmail(), title,
                        text, eventType, Texts.trimToNull(refTaskId) != null ? refTaskId : refId, workspaceId);
            }
        } catch (Exception e) {
            log.warn("事件邮件入队失败（不影响主业务）：user={} event={}", recipientUserId, eventType, e);
        }
        return false;
    }

    /** 邮件/企微正文首行标注操作人；站内正文不带，避免挤占通知列表的两行。 */
    private static String withActorPrefix(String content, String mailActor) {
        if (mailActor == null) {
            return content == null ? "" : content;
        }
        String line = "操作人：" + mailActor;
        return content == null || content.length() == 0 ? line : line + "\n\n" + content;
    }

    /** 操作人显示名：账号缺显示名时给中性称呼，避免邮件里出现空白。 */
    private String actorLabel(String actorUserId) {
        String id = Texts.trimToNull(actorUserId);
        if (id == null) {
            return null;
        }
        try {
            AppUser user = userMapper.selectById(id);
            String name = user == null ? null : Texts.trimToNull(user.getDisplayName());
            return name == null ? "同事" : name;
        } catch (Exception e) {
            /* 通知是增强能力：查人失败就不标注，不能影响主业务 */
            log.warn("读取通知操作人失败，本轮不标注：user={}", id, e);
            return null;
        }
    }

    /** 邮件与站内通知共用稳定导航入口，由前端按对象类型解析并处理跨空间。 */
    public String linkSuffix(String workspaceId, String kind, String id, String type) {
        return linkSuffix(workspaceId, kind, id, type, null);
    }

    /** @param sub 子对象 ID（如文档评论 ID），带在链接上供前端精确定位；无则不追加。 */
    public String linkSuffix(String workspaceId, String kind, String id, String type, String sub) {
        return linkSuffix(workspaceId, kind, id, type, sub, null);
    }

    /** @param remind 跳过锚点解析用的提醒 ID，追加为 &r=；无则不追加。 */
    public String linkSuffix(String workspaceId, String kind, String id, String type, String sub, String remind) {
        String base = Texts.trimToNull(mailBaseUrl);
        String path = goPath(workspaceId, kind, id, type, sub, remind);
        if (base == null || path == null) {
            return "";
        }
        if (!base.endsWith("/")) {
            base = base + "/";
        }
        return "\n\n" + linkLabel(Texts.trimToNull(kind)) + "：" + base + path.substring(1);
    }

    /**
     * 邮件与企微共用的站内深链路径（不含站点根地址）；无有效对象时返回 null。
     * 企微侧由 {@code WeComNotifyService.absoluteUrl} 按企业回调根地址/站点根地址补全；
     * 开通免登的企业会包成 /wecom/entry 入口，其余直接拼站点根地址。
     */
    public String goPath(String workspaceId, String kind, String id, String type, String sub) {
        return goPath(workspaceId, kind, id, type, sub, null);
    }

    private String goPath(String workspaceId, String kind, String id, String type, String sub, String remind) {
        String safeKind = Texts.trimToNull(kind);
        String safeId = Texts.trimToNull(id);
        if (safeKind == null || (!"mywork".equals(safeKind) && safeId == null)) {
            return null;
        }
        StringBuilder path = new StringBuilder("/#/go?kind=")
                .append(UriUtils.encodeQueryParam(safeKind, StandardCharsets.UTF_8));
        if (safeId != null) {
            path.append("&id=").append(UriUtils.encodeQueryParam(safeId, StandardCharsets.UTF_8));
        }
        String safeWorkspace = Texts.trimToNull(workspaceId);
        if (safeWorkspace != null) {
            path.append("&ws=").append(UriUtils.encodeQueryParam(safeWorkspace, StandardCharsets.UTF_8));
        }
        String safeType = Texts.trimToNull(type);
        if (safeType != null) {
            path.append("&type=").append(UriUtils.encodeQueryParam(safeType, StandardCharsets.UTF_8));
        }
        String safeSub = Texts.trimToNull(sub);
        if (safeSub != null) {
            path.append("&sub=").append(UriUtils.encodeQueryParam(safeSub, StandardCharsets.UTF_8));
        }
        String safeRemind = Texts.trimToNull(remind);
        if (safeRemind != null) {
            path.append("&r=").append(UriUtils.encodeQueryParam(safeRemind, StandardCharsets.UTF_8));
        }
        return path.toString();
    }

    private static String linkLabel(String kind) {
        if ("task".equals(kind)) return "打开工作项";
        if ("demand".equals(kind)) return "打开需求";
        if ("doc".equals(kind)) return "打开文档";
        if ("version".equals(kind)) return "打开版本";
        if ("case".equals(kind)) return "打开用例";
        if ("test_plan".equals(kind)) return "打开测试计划";
        if ("version_test_submission".equals(kind)) return "打开提测";
        if ("release_plan".equals(kind)) return "打开发布计划";
        if ("milestone".equals(kind)) return "打开里程碑";
        if ("version_report".equals(kind)) return "打开发布说明";
        if ("branch".equals(kind)) return "打开分支";
        if ("project".equals(kind)) return "打开项目";
        if ("workspace".equals(kind)) return "打开空间设置";
        if ("member".equals(kind)) return "打开成员设置";
        if ("mywork".equals(kind)) return "打开我的工作";
        return "打开页面";
    }

    /** 投递结局：ok=过程无错（沿用旧布尔语义），delivered=确实写出至少一个渠道。 */
    private static final class DeliveryOutcome {
        static final DeliveryOutcome NOTHING = new DeliveryOutcome(true, false);
        static final DeliveryOutcome FAILED = new DeliveryOutcome(false, false);

        final boolean ok;
        final boolean delivered;

        DeliveryOutcome(boolean ok, boolean delivered) {
            this.ok = ok;
            this.delivered = delivered;
        }
    }
}

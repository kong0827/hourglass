package com.hourglass.service;

import com.hourglass.common.Texts;
import com.hourglass.entity.AppUser;
import com.hourglass.wecom.WeComNotifyService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * 账号安全通知：密码被重置/修改、登录邮箱变更、账号创建时通知本人。
 * 邮件走 outbox；企业微信按账号绑定企业直接入队（无空间归属），不写站内通知——账号级事件不属于某个空间。
 * SMTP 未启用或账号未填邮箱时，由 {@link MailDeliveryService#enqueue} 统一丢弃。
 */
@Service
public class AccountSecurityMailService {

    private static final Logger log = LoggerFactory.getLogger(AccountSecurityMailService.class);

    /** outbox 事件类型，便于排查"这封安全邮件从哪来" */
    public static final String EVENT_TYPE = "account_security";

    private static final String PASSWORD_RESET_SUBJECT = "你的登录密码已被管理员重置";
    private static final String PASSWORD_RESET_BODY =
            "管理员已重置你的登录密码。请使用新密码重新登录，并尽快在「个人设置」中修改为自己的密码。如非本人授权，请联系管理员。";
    private static final String PASSWORD_CHANGED_SUBJECT = "你的登录密码已修改";
    private static final String PASSWORD_CHANGED_BODY =
            "你的登录密码刚刚被修改，其他设备的登录会话已失效。如非本人操作，请立即联系管理员。";
    private static final String EMAIL_CHANGED_SUBJECT = "你的登录邮箱已变更";
    private static final String EMAIL_CHANGED_BODY = "你的账号登录邮箱已变更为 %s。如非本人操作，请立即联系管理员。";
    private static final String EMAIL_REMOVED_TEXT = "（已解除绑定）";
    private static final String WELCOME_SUBJECT = "你的账号已创建";
    private static final String WELCOME_BODY =
            "管理员已为你创建账号。请使用分配的登录名与密码访问系统，并在登录后尽快修改密码。";

    private final MailDeliveryService mailDeliveryService;
    private final WeComNotifyService wecomNotify;

    /** 站点根地址（含 context-path，如 https://host/hourglass/）；为空时不附登录链接 */
    @Value("${app.mail.base-url:}")
    private String mailBaseUrl;

    public AccountSecurityMailService(MailDeliveryService mailDeliveryService,
                                      WeComNotifyService wecomNotify) {
        this.mailDeliveryService = mailDeliveryService;
        this.wecomNotify = wecomNotify;
    }

    public void passwordReset(AppUser user) {
        notifyUser(user, emailOf(user), PASSWORD_RESET_SUBJECT, PASSWORD_RESET_BODY);
    }

    public void passwordChanged(AppUser user) {
        notifyUser(user, emailOf(user), PASSWORD_CHANGED_SUBJECT, PASSWORD_CHANGED_BODY);
    }

    /** 旧邮箱提示"不是你改的"，新邮箱确认绑定成功；解除绑定时只通知旧邮箱 */
    public void emailChanged(AppUser user, String oldEmail, String newEmail) {
        String oldTo = Texts.trimToNull(oldEmail);
        String newTo = Texts.trimToNull(newEmail);
        String body = String.format(EMAIL_CHANGED_BODY, newTo == null ? EMAIL_REMOVED_TEXT : newTo);
        if (oldTo != null && !oldTo.equalsIgnoreCase(newTo == null ? "" : newTo)) {
            enqueue(oldTo, EMAIL_CHANGED_SUBJECT, body + loginLink());
        }
        if (newTo != null) {
            enqueue(newTo, EMAIL_CHANGED_SUBJECT, body + loginLink());
        }
        if (oldTo != null || newTo != null) {
            notifyWecom(user, EMAIL_CHANGED_SUBJECT, body);
        }
    }

    public void welcome(AppUser user) {
        notifyUser(user, emailOf(user), WELCOME_SUBJECT, WELCOME_BODY);
    }

    /**
     * 线索注册申请审批通过：把登录名、初始密码（新建账号时）与登录地址发到申请邮箱。
     * @param initialPassword 已有账号时为 null（提示用原密码登录）
     * @return 是否真的写入了 outbox（SMTP 未启用或邮箱为空时为 false，由调用方一次性展示初始密码）
     */
    public boolean leadRegistrationApproved(String name, String username, String recipientEmail,
                                            String initialPassword, String workspaceName,
                                            String referenceId, String workspaceId) {
        String who = Texts.trimToNull(name);
        String ws = Texts.trimToNull(workspaceName);
        String space = ws == null ? "团队空间" : "「" + ws + "」";
        StringBuilder body = new StringBuilder();
        body.append(who == null ? "你好" : who + "，你好").append("：\n\n");
        body.append("你申请加入").append(space).append("的账号已审批通过。");
        if (initialPassword != null) {
            body.append("\n\n登录名：").append(username)
                .append("\n初始密码：").append(initialPassword)
                .append("\n\n请使用以上账号登录，并在登录后尽快到「个人设置」修改为自己的密码。");
        } else {
            body.append("\n\n你的邮箱已有账号，登录名：").append(username)
                .append("\n请使用原有密码登录，登录后切换到该空间即可。");
        }
        String subject = "你申请加入" + space + "的账号已通过";
        return mailDeliveryService.enqueue(recipientEmail, subject, body + loginLink(),
                EVENT_TYPE, referenceId, workspaceId);
    }

    /** 线索注册申请被拒绝：邮件告知申请人（可选），不创建任何账号。 */
    public boolean leadRegistrationRejected(String name, String recipientEmail, String workspaceName,
                                            String note, String referenceId, String workspaceId) {
        String who = Texts.trimToNull(name);
        String ws = Texts.trimToNull(workspaceName);
        String space = ws == null ? "团队空间" : "「" + ws + "」";
        StringBuilder body = new StringBuilder();
        body.append(who == null ? "你好" : who + "，你好").append("：\n\n");
        body.append("你申请加入").append(space).append("的账号申请暂未通过。");
        String reason = Texts.trimToNull(note);
        if (reason != null) {
            body.append("\n\n说明：").append(reason);
        }
        body.append("\n\n如有疑问，请直接联系邀请你提交线索的联系人。");
        String subject = "你申请加入" + space + "的账号暂未通过";
        return mailDeliveryService.enqueue(recipientEmail, subject, body.toString(),
                EVENT_TYPE, referenceId, workspaceId);
    }

    private String loginLink() {
        String base = Texts.trimToNull(mailBaseUrl);
        if (base == null) {
            return "";
        }
        if (!base.endsWith("/")) {
            base = base + "/";
        }
        return "\n\n登录地址：" + base + "login.html";
    }

    private static String emailOf(AppUser user) {
        return user == null ? null : user.getEmail();
    }

    private void enqueue(String recipient, String subject, String body) {
        mailDeliveryService.enqueue(recipient, subject, body, EVENT_TYPE, null, null);
    }

    private void notifyUser(AppUser user, String email, String subject, String body) {
        enqueue(email, subject, body + loginLink());
        notifyWecom(user, subject, body);
    }

    /** 企微与邮件同口径：账号安全事件不设个人偏好开关；卡片链接指向登录页，不做免登。 */
    private void notifyWecom(AppUser user, String subject, String body) {
        if (user == null || Texts.trimToNull(user.getId()) == null) {
            return;
        }
        try {
            wecomNotify.enqueueForUserAccount(user.getId(), EVENT_TYPE, subject, body, "/login.html");
        } catch (Exception e) {
            log.warn("账号安全企微通知入队失败（不影响主业务）：user={} subject={}",
                    user.getId(), subject, e);
        }
    }
}

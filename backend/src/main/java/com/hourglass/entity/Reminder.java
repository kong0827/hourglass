package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** 对象级定时提醒计划；收件人与投递状态见 {@link ReminderRecipient}。 */
@Data
public class Reminder {

    private String id;
    private String workspaceId;
    /** personal 或已注册的目标类型（demand | task | doc | version | test_plan）；见 ReminderTargetProvider */
    private String objectType;
    /** 个人提醒为空 */
    private String objectId;
    /** 对象标题快照：对象删除后仍能在「我的提醒」里说明是哪条 */
    private String objectTitle;
    private String reqId;
    private String creatorId;
    private String note;
    /** 相对/重复规则：weekly:1@09:00 / due:1@09:00 / expect:3@09:00；NULL 为一次性绝对时间 */
    private String repeatRule;
    /** 相对规则创建/上次重算时的基准日（截止或期望交付日期） */
    private LocalDate ruleBase;
    private LocalDateTime fireAt;
    /** scheduled | sending | sent | canceled */
    private String status;
    private Integer attempts;
    private String claimToken;
    private LocalDateTime claimUntil;
    private LocalDateTime sentAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}

package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 定时提醒的收件人与每人投递状态。 */
@Data
public class ReminderRecipient {

    private Long id;
    private String reminderId;
    private String userId;
    /** 设置人是否勾选邮件；实际是否发信还要看收件人个人偏好 */
    private Boolean mailEnabled;
    /** waiting | sent | skipped | failed */
    private String deliverStatus;
    private String skipReason;
    private LocalDateTime deliveredAt;
    private LocalDateTime createdAt;

    /** 非表字段：成员显示名 */
    private String displayName;
}

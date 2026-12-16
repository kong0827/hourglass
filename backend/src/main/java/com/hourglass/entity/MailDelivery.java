package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 持久化邮件 outbox；业务事务只负责写 pending，实际发送由定时扫描完成。 */
@Data
public class MailDelivery {

    private Long id;
    /** 所属空间 ID；账号级邮件（如账号安全通知）为空 */
    private String workspaceId;
    private String recipient;
    private String subject;
    private String body;
    private String eventType;
    private String referenceId;
    /** pending / sent / failed */
    private String status;
    private Integer attempts;
    private LocalDateTime nextAttemptAt;
    private String lastError;
    private LocalDateTime createdAt;
    private LocalDateTime sentAt;
}

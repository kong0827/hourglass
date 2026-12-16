package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 消息记录合并行：企业微信应用消息与事件邮件统一成同一结构，按时间倒序分页。 */
@Data
public class MessageRecord {

    /** wecom / email */
    private String channel;
    /** 渠道内主键：企微日志 ID 或邮件 outbox ID */
    private String id;
    private LocalDateTime createdAt;
    private String title;
    /** 企微接收 userid 文本 / 邮件收件邮箱 */
    private String recipient;
    /** 企微企业 CorpID；邮件为空 */
    private String corpId;
    private String eventType;
    private String status;
    private String errorMessage;
    private Integer attempts;
}

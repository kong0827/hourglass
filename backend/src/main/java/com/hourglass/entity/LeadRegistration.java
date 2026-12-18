package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 业务方账号注册申请：公开提线索页匿名提交，空间主/管理员审批通过后创建账号并邮件回告。 */
@Data
public class LeadRegistration {

    private String id;
    private String workspaceId;
    private String name;
    private String email;
    private String note;
    private String leadId;
    /** pending / approved / rejected */
    private String status;
    private String userId;
    private String username;
    private String handledBy;
    private String handledByName;
    private LocalDateTime handledAt;
    private String handleNote;
    private Boolean mailSent;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    /** 随线索提交时的线索编号（非表字段） */
    private String leadCode;
    /** 状态中文（非表字段） */
    private String statusLabel;
}

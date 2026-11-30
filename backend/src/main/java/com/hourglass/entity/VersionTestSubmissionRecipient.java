package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 提测单收件人：接收回执与投递结果；接收只代表认领本轮提测。 */
@Data
public class VersionTestSubmissionRecipient {

    private String id;
    private String workspaceId;
    private String submissionId;
    private String userId;
    private String userName;
    /** pending / received */
    private String status;
    private LocalDateTime receivedAt;
    private Boolean delivered;
    private LocalDateTime createdAt;
}

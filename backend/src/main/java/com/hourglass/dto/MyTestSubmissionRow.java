package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 「我的工作 → 待我接收的提测」的一行：收件人是我、尚未接收的版本提测单。
 * 只放排队决策需要的字段，详情与接收操作仍走版本测试页签。
 */
@Data
public class MyTestSubmissionRow {

    private String submissionId;
    private String submissionNo;
    private int roundNo;
    private String versionId;
    private String versionName;
    private String versionStatus;
    private String reqId;
    private String projectName;
    private String createdByName;
    private LocalDateTime createdAt;
    private int scopeCount;
}

package com.hourglass.dto;

import lombok.Data;

/** 版本列表用的提测摘要：最近一轮提测单与接收进度，未提测的版本不返回行。 */
@Data
public class VersionTestSubmissionSummary {
    private String versionId;
    private String submissionNo;
    private Integer roundNo;
    private Integer recipientCount;
    private Integer receivedCount;
}

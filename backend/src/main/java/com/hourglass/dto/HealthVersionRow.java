package com.hourglass.dto;

import lombok.Data;

/** 链路体检：已发布但发布快照里没有测试证据的版本。 */
@Data
public class HealthVersionRow {

    private String versionId;
    private String versionName;
    private String reqId;
    private String projectName;
    private String releasedAt;
    private Integer taskCount;
    private Integer planCount;
    private Integer executedCount;
    /** 由服务端按 planCount / executedCount 生成的人话原因 */
    private String reason;
}

package com.hourglass.dto;

import lombok.Data;

/** 版本列表用的测试计划摘要：每个版本取最新一条非草稿计划与执行结果，未关联计划的版本不返回行。 */
@Data
public class VersionTestPlanSummary {
    private String versionId;
    private String planId;
    private String status;
    private Integer caseCount;
    private Integer executedCount;
    private Integer failedCount;
    private Integer blockedCount;
}

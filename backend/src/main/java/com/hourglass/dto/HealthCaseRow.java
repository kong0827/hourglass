package com.hourglass.dto;

import lombok.Data;

/** 链路体检：用例不在任何非草稿测试计划。 */
@Data
public class HealthCaseRow {

    private String caseId;
    private Integer caseNo;
    private String title;
    private String reqId;
    private String projectName;
    private String moduleName;
    private String priority;
    private String demandId;
    private String demandTitle;
    private String latestStatus;
    private String lastRunAt;
    /** 近 90 天失败 / 阻塞次数，供列表排序与提示 */
    private Integer failedCount;
}

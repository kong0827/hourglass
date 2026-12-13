package com.hourglass.dto;

import lombok.Data;

/** 智能回归推荐中的一条候选用例。 */
@Data
public class RegressionCaseRow {

    private String caseId;
    private Integer caseNo;
    private String title;
    private String priority;
    private String moduleName;
    private String demandId;
    private String demandTitle;
    private String taskId;
    private String taskTitle;
    private String latestStatus;
    /** 近 90 天最近一次失败 / 阻塞的日期 */
    private String lastFailedAt;
    /** 近 90 天失败 / 阻塞次数 */
    private Integer failCount;
    /** 是否已在当前计划内：已存在的行只读展示，不再重复加入 */
    private boolean inPlan;
    /** 为什么推荐（规则生成，不冒充模型） */
    private String reason;
}

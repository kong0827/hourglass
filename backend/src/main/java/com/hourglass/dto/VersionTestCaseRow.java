package com.hourglass.dto;

import lombok.Data;

/** 版本 → 工作项 → 用例：带入计划的候选行（按用例去重，带验证工作项）。 */
@Data
public class VersionTestCaseRow {

    private String caseId;
    private Integer caseNo;
    private String title;
    private String priority;
    private String latestStatus;
    /** 展示快照（test_case.module） */
    private String moduleName;
    private String demandId;
    private String demandTitle;
    private String taskId;
    private String taskTitle;
}

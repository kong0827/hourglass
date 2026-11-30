package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** 计划列表/详情视图：计划本体 + 圈选与执行汇总（SQL 聚合一次带回）。 */
@Data
public class TestPlanView {

    private String id;
    private String workspaceId;
    private String reqId;
    private String name;
    private String versionId;
    private String versionName;
    private LocalDate plannedStart;
    private LocalDate plannedEnd;
    /** draft/running/done */
    private String status;
    private String note;
    private String createdBy;
    /** 执行人账号ID与显示名（空=未指派） */
    private String executorUserId;
    private String executorName;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    private int caseCount;
    private int executedCount;
    private int passedCount;
    private int failedCount;
    private int blockedCount;
    /** 跳过/不适用：计入已执行，但不计入通过率分母 */
    private int skippedCount;
    /** 发布必测条数（test_plan_case.required） */
    private int requiredCount;
    /** 计划内转出的缺陷数（口径：仍在计划内的用例、test_case_run.plan_id 关联、缺陷未进回收站，按缺陷去重） */
    private int defectCount;
}

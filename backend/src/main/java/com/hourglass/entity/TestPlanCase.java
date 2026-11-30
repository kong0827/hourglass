package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 测试计划圈选的用例：计划内最近结果回写在此，用例全局最近结果仍走 test_case。 */
@Data
public class TestPlanCase {

    private String id;
    private String planId;
    private String caseId;
    /** 发布必测：发布检查要求该用例执行通过 */
    private Boolean required;
    /** passed/failed/blocked，空=计划内未执行 */
    private String result;
    private String note;
    private String executedBy;
    private String executedByUserId;
    private LocalDateTime executedAt;
    /** 预分配执行人（空=未分配），与实际执行人 executedBy 分开保存 */
    private String assigneeUserId;
    private String assignee;
    private LocalDateTime createdAt;
}

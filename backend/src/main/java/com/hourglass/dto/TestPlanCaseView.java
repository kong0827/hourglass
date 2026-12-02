package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/** 计划详情的用例行：圈选状态 + 用例本体关键信息。 */
@Data
public class TestPlanCaseView {

    private String id;          // test_plan_case.id
    private String planId;
    private String caseId;
    private String result;      // 计划内最近结果，空=未执行
    private Boolean required;   // 发布必测
    private String note;
    private String executedBy;
    private LocalDateTime executedAt;
    private String assigneeUserId;
    private String assignee;

    private String title;
    private Integer caseNo;
    private String module;
    private String priority;
    private String demandId;
    private String demandTitle;
    /** 用例验证的工作项；空数组表示需求级覆盖 */
    private List<CaseTaskLink> tasks;
    /** 用例全局最近结果（与计划内结果可能不同轮，列表并列展示） */
    private String latestStatus;
    private String latestBugTaskId;

    /** 本计划内最近一轮执行：失败处理抽屉按该轮精确查看证据与缺陷 */
    private String planRunId;
    private String planRunEnvironment;
    private Integer planRunEvidenceCount;
    private String planRunBugTaskId;
    private String planRunBugTaskTitle;
    private String planRunBugTaskStatus;
}

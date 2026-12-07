package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 测试计划检查：发布前看必测、失败、阻塞与执行进度是否够格。
 *
 * <p>与用例完整性检查分工一致：硬门槛（必测未通过、失败、阻塞、未执行、跳过）
 * 由服务端按计划用例逐条统计并生成结论，模型只补充需求验收覆盖与修复建议，
 * 避免把"能不能发布"交给模型随口判断。
 */
@Data
public class AiPlanAuditResponse {

    private String planId;
    private String planName;
    private String reqId;
    private String planStatus;
    private String versionName;

    private int caseCount;
    private int executedCount;
    private int passedCount;
    private int failedCount;
    private int blockedCount;
    private int skippedCount;
    private int requiredCount;
    private int requiredPassedCount;
    private int requiredNotPassedCount;
    private int unexecutedCount;
    /** 通过率百分比，排除跳过；没有可计分用例时为 null */
    private Integer passRate;
    /** 本次实际交给模型的用例条数（受条数与字符预算限制） */
    private int analyzedCases;
    private boolean truncated;

    /** ready / at_risk / blocked，由硬门槛推导，不由模型决定 */
    private String verdict;
    private String summary;
    private String nextStep;

    /** 硬门槛发现（服务端生成）在前，模型补充的覆盖/修复建议在后 */
    private List<Finding> findings = new ArrayList<Finding>();
    private AiUsage usage;

    @Data
    public static class Finding {
        /** blocker / warn / info */
        private String level;
        private String title;
        private String detail;
        private String suggestion;
        /** 涉及的用例标题，最多 5 条 */
        private List<String> caseTitles = new ArrayList<String>();
    }
}

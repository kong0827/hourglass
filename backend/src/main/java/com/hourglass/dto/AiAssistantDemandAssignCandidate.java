package com.hourglass.dto;

import lombok.Data;

/**
 * 需求适配推荐候选成员：规则层按需求评审人/创建人、同模块与同项目历史工作项、
 * 相似需求与成员当前负载打分；只做推荐，不自动指派。
 */
@Data
public class AiAssistantDemandAssignCandidate {

    private String userId;
    private String name;
    /** demand_reviewer / demand_creator / category_history / project_history / similar_demand / workload */
    private String source;
    private double confidence;
    private String reason;
    /** confidence 低于阈值：仅供参考，不预填进新建工作项草稿 */
    private boolean lowConfidence;
    private Integer loadPct;
    private boolean overloaded;
    private String jobTitle;
    private String department;
}

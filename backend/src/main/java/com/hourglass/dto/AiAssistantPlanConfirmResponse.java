package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 计划执行回执：逐行状态 + 一句总结；部分失败时如实列出，已成功步骤不回滚 */
@Data
public class AiAssistantPlanConfirmResponse {

    private String planRequestId;
    private String runId;
    /** queued | running | completed | failed | canceled */
    private String status;
    private boolean cancelRequested;
    private String summary;
    /** 是否有步骤失败（供审计与前端显示重试入口） */
    private boolean failed;
    private List<AiAssistantPlanStepResult> results = new ArrayList<AiAssistantPlanStepResult>();
}

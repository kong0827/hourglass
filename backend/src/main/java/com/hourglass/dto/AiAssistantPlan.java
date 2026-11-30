package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 多步计划：一句话里的多个写操作按顺序整理成步骤；确认前不写入。
 *
 * <p>步骤只允许引用更早步骤的结果（如「拆分自第 1 步新建的需求」），
 * 执行时每步独立复核权限与状态，失败即停止后续。
 */
@Data
public class AiAssistantPlan {

    private String title;
    private String summary;
    private List<AiAssistantPlanStep> steps = new ArrayList<AiAssistantPlanStep>();
}

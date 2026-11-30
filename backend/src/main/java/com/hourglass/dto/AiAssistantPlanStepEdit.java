package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;
import java.time.LocalDate;

/**
 * 计划卡上的行内修改：只带用户改过的字段，未出现的按计划原值执行。
 *
 * <p>可改范围与页面允许改动的字段一致；项目、绑定目标等不开放自由填写，
 * 确认时仍按当前用户的可见 / 可写范围重新校验。
 */
@Data
public class AiAssistantPlanStepEdit {

    @NotNull(message = "步骤序号不合法")
    private Integer index;

    @Size(max = 80, message = "标题不能超过 80 字")
    private String title;

    @Size(max = 16, message = "缺陷严重度不合法")
    private String severity;

    @Size(max = 4, message = "优先级不合法")
    private String priority;

    /* ---- create_demand ---- */
    @Size(max = 16, message = "需求类型不合法")
    private String itemKind;
    @Size(max = 40, message = "来源不能超过 40 字")
    private String source;
    private LocalDate expectDate;
    /** 绑定目标「换一个」；按可见、同项目与写权限重新校验 */
    @Size(max = 32, message = "工作项ID不合法")
    private String bindTaskId;

    /* ---- demand_action ---- */
    @Size(max = 16, message = "需求动作不合法")
    private String demandAction;
    @Size(max = 500, message = "原因不能超过 500 字")
    private String note;
    @Size(max = 32, message = "版本ID不合法")
    private String versionId;
    private LocalDate plannedStart;
    private LocalDate plannedEnd;

    /* ---- move_task ---- */
    @Size(max = 16, message = "目标列不合法")
    private String targetColumn;
}

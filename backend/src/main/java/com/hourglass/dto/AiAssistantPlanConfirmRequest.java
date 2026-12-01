package com.hourglass.dto;

import lombok.Data;

import javax.validation.Valid;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;
import java.util.List;

/**
 * 确认执行计划：只接受服务端下发的 requestId，计划以服务端缓存为准。
 *
 * <p>skip 为本次不执行的步骤；steps 只带用户改过的字段。重复提交只会执行
 * 「未成功且本次选中」的步骤，已成功步骤直接返回缓存结果。
 */
@Data
public class AiAssistantPlanConfirmRequest {

    @NotBlank(message = "缺少计划凭据")
    @Size(max = 64, message = "计划凭据不合法")
    private String requestId;

    private List<Integer> skip;

    /** 后台/触发器入口：每个写动作仍须有该用户的 auto 授权 */
    private boolean background;

    @Valid
    private List<AiAssistantPlanStepEdit> steps;
}

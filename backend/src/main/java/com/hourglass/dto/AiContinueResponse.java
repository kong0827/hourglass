package com.hourglass.dto;

import lombok.Data;

/** 描述续写结果：continuation 为空表示静默降级（不弹灰字条） */
@Data
public class AiContinueResponse {

    private String continuation = "";
    /** 上游失败或内容不可用：前端按「不出条」处理，不打断输入 */
    private boolean degraded;
    private AiUsage usage;
}

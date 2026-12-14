package com.hourglass.dto;

import lombok.Data;

/** 计划执行后每行的结果：成功给目标与链接，失败给原因，未执行说明被哪一步挡住 */
@Data
public class AiAssistantPlanStepResult {

    private int index;
    /** ok | failed | skipped */
    private String status;
    /** task | demand（成功时） */
    private String kind;
    private String id;
    private String title;
    private String href;
    private String message;
    /** AI 操作台账记录 ID（可查看变更与撤销） */
    private String ledgerId;
}

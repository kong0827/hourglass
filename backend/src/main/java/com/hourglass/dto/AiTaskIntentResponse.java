package com.hourglass.dto;

import lombok.Data;

/** 工作项一句话解析结果：只回给表单，服务端不落库、不自动保存 */
@Data
public class AiTaskIntentResponse {

    private String title = "";
    private String description = "";
    private String priority = "";
    private String dueDate = "";
    /** 信息不足时的补充提示，正常可为空 */
    private String note = "";
    private AiUsage usage;
}

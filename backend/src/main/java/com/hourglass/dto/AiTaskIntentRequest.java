package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 工作项一句话解析：只带当前表单内容，不要求先保存 */
@Data
public class AiTaskIntentRequest {

    /** 工作项可暂不归属项目，但 AI 需要项目来校验写权限与模型来源 */
    @NotBlank(message = "请选择所属项目")
    @Size(max = 32, message = "所属项目ID不合法")
    private String projectId;

    @NotBlank(message = "请描述这个工作项")
    @Size(max = 500, message = "一句话不能超过 500 字")
    private String text;

    @Size(max = 60, message = "标题不能超过 60 字")
    private String title;

    @Size(max = 2000, message = "描述不能超过 2000 字")
    private String description;

    @Size(max = 8, message = "优先级不合法")
    private String priority;

    @Size(max = 10, message = "日期格式不合法")
    private String dueDate;
}

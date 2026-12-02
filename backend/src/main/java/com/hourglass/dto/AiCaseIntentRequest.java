package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 一句话新建用例：只带当前表单内容，不要求先保存 */
@Data
public class AiCaseIntentRequest {

    @NotBlank(message = "请选择所属项目")
    @Size(max = 32, message = "所属项目ID不合法")
    private String projectId;

    @NotBlank(message = "请描述这条用例")
    @Size(max = 500, message = "一句话不能超过 500 字")
    private String text;

    @Size(max = 100, message = "用例标题不能超过 100 字")
    private String title;

    @Size(max = 8, message = "优先级不合法")
    private String priority;

    @Size(max = 16, message = "用例类型不合法")
    private String caseType;

    @Size(max = 16, message = "适用阶段不合法")
    private String stage;

    @Size(max = 160, message = "标签不能超过 160 字")
    private String tags;

    @Size(max = 1000, message = "前置条件不能超过 1000 字")
    private String precondition;
}

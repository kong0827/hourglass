package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 一句话新建版本：只带当前表单内容，不要求先保存 */
@Data
public class AiVersionIntentRequest {

    @NotBlank(message = "请选择所属项目")
    @Size(max = 32, message = "所属项目ID不合法")
    private String projectId;

    @NotBlank(message = "请描述这个版本")
    @Size(max = 500, message = "一句话不能超过 500 字")
    private String text;

    @Size(max = 40, message = "版本名称不能超过 40 字")
    private String name;

    @Size(max = 500, message = "版本说明不能超过 500 字")
    private String description;

    @Size(max = 10, message = "日期格式不合法")
    private String startDate;

    @Size(max = 10, message = "日期格式不合法")
    private String targetDate;
}

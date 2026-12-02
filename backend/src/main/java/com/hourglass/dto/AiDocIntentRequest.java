package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 一句话新建文档：只带当前表单内容，不要求先保存 */
@Data
public class AiDocIntentRequest {

    @NotBlank(message = "请选择归属项目")
    @Size(max = 32, message = "归属项目ID不合法")
    private String projectId;

    @NotBlank(message = "请描述要建的文档")
    @Size(max = 500, message = "一句话不能超过 500 字")
    private String text;

    @Size(max = 100, message = "文档名称不能超过 100 字")
    private String title;

    @Size(max = 40, message = "分类名不能超过 40 字")
    private String categoryName;

    @Size(max = 16, message = "文档类型不合法")
    private String docType;

    @Size(max = 16, message = "可见范围不合法")
    private String visibility;
}

package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Pattern;
import javax.validation.constraints.Size;

/** 从现有文档另存为模板 */
@Data
public class DocTemplateSaveRequest {

    @NotBlank(message = "请填写模板名称")
    @Size(max = 20, message = "模板名称不能超过 20 字")
    private String name;

    /** 内置 code 或空间自定义名称，最长 16 字 */
    @Size(max = 16, message = "文档分类不合法")
    private String docType;

    @Pattern(regexp = "^(html|markdown)?$", message = "正文格式不合法")
    private String format;

    private String content;
}

package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 一句话填需求：把自然语言解析成需求表单字段草稿，只回给表单，不落库。 */
@Data
public class AiDemandIntentRequest {

    /** 所属项目：用于服务端写权限校验与分类匹配，也决定模型来源的解析空间 */
    @NotBlank(message = "请选择所属项目")
    @Size(max = 32, message = "所属项目ID不合法")
    private String projectId;

    @NotBlank(message = "先输入一句话")
    @Size(max = 500, message = "一句话不能超过 500 字")
    private String text;

    /** 当前表单内容：模型只补未填或需要改的字段，不重复改写已填内容 */
    @Size(max = 80, message = "标题不能超过 80 字")
    private String title;

    @Size(max = 2000, message = "描述不能超过 2000 字")
    private String description;

    @Size(max = 2000, message = "验收标准不能超过 2000 字")
    private String acceptText;

    @Size(max = 16, message = "需求类型不合法")
    private String itemKind;

    @Size(max = 8, message = "优先级不合法")
    private String priority;

    @Size(max = 10, message = "期望交付日期不合法")
    private String expectDate;

    @Size(max = 40, message = "需求来源不能超过 40 字")
    private String source;

    @Size(max = 40, message = "分类不能超过 40 字")
    private String categoryName;
}

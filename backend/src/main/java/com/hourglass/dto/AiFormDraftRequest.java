package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 新建表单 AI 补全：只读取当前填写内容，不要求先保存。 */
@Data
public class AiFormDraftRequest {

    @NotBlank(message = "请选择所属项目")
    @Size(max = 32, message = "所属项目ID不合法")
    private String projectId;

    @NotBlank(message = "请填写标题")
    @Size(max = 100, message = "标题不能超过 100 字")
    private String title;

    @NotBlank(message = "不支持的实体类型")
    private String entityType;

    @Size(max = 2000, message = "描述不能超过 2000 字")
    private String description;

    @Size(max = 2000, message = "已有描述不能超过 2000 字")
    private String existingDescription;

    @Size(max = 2000, message = "已有验收标准不能超过 2000 字")
    private String existingAcceptance;

    @Size(max = 2000, message = "已有复现步骤不能超过 2000 字")
    private String existingReproSteps;

    /** 本次补全的补充要求：只调整写法与重点，不落库；留空即原样重跑 */
    @Size(max = 200, message = "补充要求不能超过 200 字")
    private String instruction;
}

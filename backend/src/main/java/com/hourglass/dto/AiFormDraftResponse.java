package com.hourglass.dto;

import lombok.Data;

/** 新建表单 AI 补全草稿：只回给表单，不落库、不自动保存。 */
@Data
public class AiFormDraftResponse {

    private String entityType;
    private String description;
    private String acceptance;
    private String completion;
    private String reproSteps;
    private String note;
    private AiUsage usage;
}

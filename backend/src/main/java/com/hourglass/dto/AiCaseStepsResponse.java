package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 用例步骤生成结果：只回给表单，服务端不落库、不自动保存 */
@Data
public class AiCaseStepsResponse {

    private List<AiCaseStep> steps;
    private String note = "";
    private AiUsage usage;
}

package com.hourglass.dto;

import lombok.Data;

/** 版本说明改写结果：只回给表单，服务端不落库、不自动保存 */
@Data
public class AiVersionDescResponse {

    private String description = "";
    private String note = "";
    private AiUsage usage;
}

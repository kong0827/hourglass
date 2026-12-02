package com.hourglass.dto;

import lombok.Data;

/** 版本一句话解析结果：只回给表单，服务端不落库、不自动保存 */
@Data
public class AiVersionIntentResponse {

    private String name = "";
    private String description = "";
    private String startDate = "";
    private String targetDate = "";
    /** 信息不足时的补充提示，正常可为空 */
    private String note = "";
    private AiUsage usage;
}

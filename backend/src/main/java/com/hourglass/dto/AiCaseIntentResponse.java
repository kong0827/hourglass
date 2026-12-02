package com.hourglass.dto;

import lombok.Data;

/** 用例一句话解析结果：只回给表单，服务端不落库、不自动保存 */
@Data
public class AiCaseIntentResponse {

    private String title = "";
    private String priority = "";
    /** functional / api / perf / security / compat / usability */
    private String caseType = "";
    /** smoke / regress / accept / system（空串 = 不限定） */
    private String stage = "";
    /** 空格分隔，最多 8 个 */
    private String tags = "";
    private String precondition = "";
    /** 信息不足时的补充提示，正常可为空 */
    private String note = "";
    private AiUsage usage;
}

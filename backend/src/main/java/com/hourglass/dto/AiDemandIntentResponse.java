package com.hourglass.dto;

import lombok.Data;

/**
 * 一句话填需求的解析结果：空字符串表示该字段没有建议、保持表单原值。
 * 分类只回项目里确实存在的分类，避免模型自造分类名。
 */
@Data
public class AiDemandIntentResponse {

    private String title = "";
    private String description = "";
    private String acceptance = "";
    private String itemKind = "";
    private String priority = "";
    private String expectDate = "";
    private String source = "";
    private String categoryId = "";
    private String categoryName = "";
    /** 信息不足时的补充提示 */
    private String note = "";
    private AiUsage usage;
}

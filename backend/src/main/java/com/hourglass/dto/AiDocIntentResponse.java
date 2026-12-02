package com.hourglass.dto;

import lombok.Data;

/** 文档一句话解析结果：只回给表单，服务端不落库、不自动保存 */
@Data
public class AiDocIntentResponse {

    private String title = "";
    /** 只匹配当前项目已有分类，不新建 */
    private String categoryId = "";
    private String categoryName = "";
    /** requirement / technical / acceptance / other */
    private String docType = "";
    /** team / personal；指定成员需要用户手动选人，AI 不猜名单 */
    private String visibility = "";
    /** 信息不足时的补充提示，正常可为空 */
    private String note = "";
    private AiUsage usage;
}

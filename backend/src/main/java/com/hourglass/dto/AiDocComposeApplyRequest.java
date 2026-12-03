package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/**
 * 工作项 → 文档：人确认后落库。
 *
 * <p>正文用预览时前端提交的内容（与需求文档生成同一口径），服务端不重新调用模型；
 * 给了 demandTitle 时同时创建需求草稿，并把选中的工作项回填到该需求。
 */
@Data
public class AiDocComposeApplyRequest {

    private List<String> taskIds;
    private String reqId;
    private String title;
    private String content;
    /** requirement / technical / acceptance / other，空按 requirement */
    private String docType;
    /** 非空 = 同时反推需求草稿并回填 demand_id */
    private String demandTitle;
    private String demandDescription;
}

package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 投入结构 AI 总结请求：沿用报表的周期与筛选，圈人可选，补充说明可选。 */
@Data
public class AiInvestmentSummaryRequest {
    private String from;
    private String to;
    private String reqId;
    private String roleTitle;
    private String companyName;
    private List<String> memberUserIds;
    /** 管理者补充的事实，会写进总结素材（与 instruction 不同：这是事实，不是整理要求） */
    private String note;
    /** 本次总结的补充要求：只调整写法、结构与详略，不落库；留空即原样重跑 */
    private String instruction;
}
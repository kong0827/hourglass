package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 周期回顾 AI 对话结果：纯 Markdown 回复 + 周期口径 + 用量。 */
@Data
public class AiReviewChatResponse {

    private String period;
    private int offset;
    private String weekStart;
    private String weekEnd;
    private String label;
    private String prevLabel;
    private String rangeLabel;
    private String reqId;
    private String reqName;
    /** 聚焦成员；为空表示整体 */
    private String memberUserId;
    private String memberName;
    private String reply;
    /** 下一轮快捷追问，前端可原样展示 */
    private List<String> suggestions = new ArrayList<String>();
    private AiUsage usage;
}

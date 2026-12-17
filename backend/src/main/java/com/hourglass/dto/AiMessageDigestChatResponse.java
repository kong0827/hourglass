package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 通知中心页面内 AI 解读结果：纯 Markdown 回复 + 下一轮快捷追问 + 用量。 */
@Data
public class AiMessageDigestChatResponse {

    private String reply;
    /** 下一轮快捷追问，前端可原样展示 */
    private List<String> suggestions = new ArrayList<String>();
    private AiUsage usage;
}

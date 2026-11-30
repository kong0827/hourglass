package com.hourglass.dto;

import lombok.Data;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 助手识别出的页面 AI 能力：参数只来自服务端已校验的当前上下文。
 * 前端优先调用页面里已有的生成流程；没有可执行桥接的能力退回 href 让用户到页面操作。
 */
@Data
public class AiAssistantUiAction {

    private String capabilityId;
    private String label;
    /** 给人看的一句说明：会做什么、大概多久、是否需要确认 */
    private String hint;
    /** 页面直达链接；没有桥接的执行器时用它兜底 */
    private String href;
    private Map<String, String> params = new LinkedHashMap<String, String>();
}

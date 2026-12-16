package com.hourglass.dto;

import lombok.Data;

/**
 * 全文格式化建议：只回预览，不落库。
 *
 * <p>前端展示「原文与规范后正文对比」，人确认后才写回编辑器并走原有保存，
 * 保存自动留历史版本；因此这里不给任何直接写库的入口。
 */
@Data
public class AiDocFormatResponse {

    private String docId;
    private String title;
    /** html / markdown；在线文档与表格暂不支持格式化 */
    private String format;

    /** 规范化后的完整正文（与 format 一致），确认后由前端写回编辑器 */
    private String content;
    /** 与原文相比是否有实际差异；false 表示版式已经规范，无需替换 */
    private boolean changed;
    private int beforeChars;
    private int afterChars;
    private AiUsage usage;
}

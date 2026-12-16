package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 选区处理结果：只是**建议**，不回写文档。
 * 用户点「替换」后由前端写回编辑器，再走正常保存（保存时服务端自动留历史版本）。
 */
@Data
public class AiSelectionResponse {

    private String action;

    /** rewrite/shorten/expand/continue/polish/acceptance/translate/proofread：建议文本；explain：解释正文；format：规范化后的正文（Markdown 或 HTML 片段） */
    private String text;

    /** explain/expand/continue/acceptance：待确认说明或假设（只展示，不随替换写回）；polish：关键修改说明；rewrite/shorten 为空 */
    private List<String> notes = new ArrayList<String>();

    /** 仅 format：规范化结果与原文相比是否有实际差异；其他动作为 null */
    private Boolean changed;

    private int beforeChars;
    private int afterChars;
    private AiUsage usage;
}

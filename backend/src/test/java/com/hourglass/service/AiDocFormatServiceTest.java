package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDocFormatResponse;
import com.hourglass.entity.RequirementDoc;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 全文格式化：分块保护代码围栏、只改版式校验、无变化与不支持格式。 */
class AiDocFormatServiceTest {

    private final RequirementDocService docService = mock(RequirementDocService.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);

    private final AiDocFormatService service = new AiDocFormatService(docService, configService, client);

    @Test
    void markdownSegmentsKeepCodeFenceWithBlankLinesIntact() {
        String content = "# 标题\n第一段\n\n```java\nint a = 1;\n\nint b = 2;\n```\n\n- 项一\n- 项二";
        List<String> segs = AiDocFormatService.markdownSegments(content);
        assertEquals(3, segs.size());
        assertTrue(segs.get(1).startsWith("```java"));
        assertTrue(segs.get(1).contains("int a = 1;\n\nint b = 2;"));
        assertTrue(segs.get(1).endsWith("```"));
    }

    @Test
    void formatsMarkdownAndReturnsPreviewWithoutWriting() {
        doc("markdown", "#标题\n第一段\n\n-项一\n-项二\n");
        reply("# 标题\n\n第一段\n\n- 项一\n- 项二");

        AiDocFormatResponse res = service.propose("U1", "W1", "D1");

        assertEquals("markdown", res.getFormat());
        assertTrue(res.isChanged());
        assertTrue(res.getContent().contains("# 标题"));
        assertTrue(res.getContent().contains("- 项一"));
        assertEquals(6, res.getUsage().getTotalTokens());
    }

    @Test
    void formatsHtmlAndKeepsLinks() {
        doc("html", "<h2>标题</h2><p>正文 <a href=\"https://example.com/a\">链接</a></p>");
        reply("<h2>标题</h2>\n<p>正文 <a href=\"https://example.com/a\">链接</a></p>");

        AiDocFormatResponse res = service.propose("U1", "W1", "D1");

        assertEquals("html", res.getFormat());
        assertTrue(res.isChanged());
        assertTrue(res.getContent().contains("https://example.com/a"));
    }

    @Test
    void unchangedContentReportsNotChanged() {
        doc("markdown", "# 标题\n\n正文内容");
        reply("# 标题\n\n正文内容");

        AiDocFormatResponse res = service.propose("U1", "W1", "D1");

        assertFalse(res.isChanged());
        assertEquals("# 标题\n\n正文内容", res.getContent());
    }

    @Test
    void codeOnlyChunkDoesNotLoseFence() {
        String code = "```sh\necho hi\n```";
        doc("markdown", code);
        reply(code);

        AiDocFormatResponse res = service.propose("U1", "W1", "D1");

        assertEquals(code, res.getContent());
        assertFalse(res.isChanged());
    }

    /** 选区格式化直接整理传入片段，不受全文 32000 字上限约束，提示词按「选区」口径说明 */
    @Test
    void formatSelectionFormatsFragmentAndKeepsCodeFence() {
        AiConfig cfg = mock(AiConfig.class);
        String md = "```sh\necho hi\n```";
        reply(md);

        AiDocFormatService.FormatResult res = service.formatSelection(cfg, "文档", true, md);

        assertEquals(md, res.content);
        assertFalse(res.changed);
        assertEquals(6, res.usage.getTotalTokens());
        org.mockito.ArgumentCaptor<String> prompt = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), prompt.capture(), anyBoolean());
        assertTrue(prompt.getValue().contains("选区"));
        assertTrue(prompt.getValue().contains("选区之外的内容"));
    }

    @Test
    void formatSelectionRejectsRewrittenOutput() {
        AiConfig cfg = mock(AiConfig.class);
        reply("短");

        AppException e = assertThrows(AppException.class,
                () -> service.formatSelection(cfg, "文档", true, "功能点覆盖导出流程与审批规则说明"));
        assertEquals(502, e.getCode());
    }

    @Test
    void formatSelectionRejectsEmptyAndOverChunkedHtml() {
        AiConfig cfg = mock(AiConfig.class);
        assertEquals(400, assertThrows(AppException.class,
                () -> service.formatSelection(cfg, "文档", true, "   \n  ")).getCode());
        String longAttr = "<p style=\"" + repeat("a", 8001) + "\">文字</p>";
        assertEquals(400, assertThrows(AppException.class,
                () -> service.formatSelection(cfg, "文档", false, longAttr)).getCode());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    private static String repeat(String unit, int times) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < times; i++) {
            sb.append(unit);
        }
        return sb.toString();
    }

    @Test
    void rewrittenOutputIsRejected() {
        doc("markdown", "功能点覆盖导出流程与审批规则说明");
        reply("短");

        AppException e = assertThrows(AppException.class, () -> service.propose("U1", "W1", "D1"));
        assertEquals(502, e.getCode());
    }

    @Test
    void unsupportedFormatRejectedBeforeCallingModel() {
        doc("sheet", "{}");

        AppException e = assertThrows(AppException.class, () -> service.propose("U1", "W1", "D1"));
        assertEquals(400, e.getCode());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    private void doc(String format, String content) {
        RequirementDoc d = new RequirementDoc();
        d.setId("D1");
        d.setWorkspaceId("W1");
        d.setTitle("对账单导出");
        d.setFormat(format);
        d.setDocType("prd");
        d.setContent(content);
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(d);
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
    }

    private void reply(String content) {
        AiClient.Reply r = new AiClient.Reply();
        r.content = content;
        r.model = "test-model";
        r.promptTokens = 4;
        r.completionTokens = 2;
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean())).thenReturn(r);
    }
}

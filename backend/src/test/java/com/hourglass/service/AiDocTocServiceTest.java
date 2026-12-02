package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiTocResponse;
import com.hourglass.entity.RequirementDoc;
import org.junit.jupiter.api.Test;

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

/** 目录重排：顺序校验、整块移动、合并、编号重排与不支持格式。 */
class AiDocTocServiceTest {

    private final RequirementDocService docService = mock(RequirementDocService.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);

    private final AiDocTocService service = new AiDocTocService(docService, configService, client);

    @Test
    void markdownMovesBlocksAndRenumbers() {
        doc("markdown", "# 1 背景\n背景正文\n# 2 范围\n范围正文\n# 3 方案\n方案正文\n");
        reply("{\"order\":[1,3,2],\"levels\":{},\"merges\":[],\"reason\":\"先方案后范围\"}");

        AiTocResponse res = service.propose("U1", "W1", "D1");

        assertEquals("markdown", res.getFormat());
        assertEquals(3, res.getAfter().size());
        assertEquals("1 背景", res.getAfter().get(0).getTitle());
        assertEquals("2 方案", res.getAfter().get(1).getTitle());
        assertEquals("3 范围", res.getAfter().get(2).getTitle());
        assertEquals("自 3 移入", res.getAfter().get(1).getNote());
        assertTrue(res.getContent().indexOf("1 背景") < res.getContent().indexOf("2 方案"));
        assertTrue(res.getContent().indexOf("2 方案") < res.getContent().indexOf("3 范围"));
        assertEquals(2, res.getOps().size());
        assertTrue("move".equals(res.getOps().get(0).getKind()));
        assertEquals(6, res.getUsage().getTotalTokens());
    }

    @Test
    void mergeAppendsBodyAndDropsHeading() {
        doc("markdown", "## 5 风险\n若干风险\n## 6 追溯\n缺口说明\n");
        reply("{\"order\":[1,2],\"merges\":[{\"keep\":1,\"drop\":[2],\"title\":\"5 风险与追溯\"}]}");

        AiTocResponse res = service.propose("U1", "W1", "D1");

        assertEquals(1, res.getAfter().size());
        assertEquals("5 风险与追溯", res.getAfter().get(0).getTitle());
        assertEquals("合并 1 节", res.getAfter().get(0).getNote());
        assertTrue(res.getContent().contains("若干风险"));
        assertTrue(res.getContent().contains("缺口说明"));
        assertFalse(res.getContent().contains("## 6 追溯"));
        assertEquals("merge", res.getOps().get(0).getKind());
    }

    @Test
    void htmlMovesAndKeepsSanitizedMarkup() {
        doc("html", "<h2>1 背景</h2><p>a</p><h2>2 范围</h2><p>b</p>");
        reply("{\"order\":[2,1],\"merges\":[]}");

        AiTocResponse res = service.propose("U1", "W1", "D1");

        assertTrue(res.getContent().indexOf("1 范围") < res.getContent().indexOf("2 背景"));
        assertEquals("html", res.getFormat());
        assertEquals(2, res.getOps().size());
    }

    @Test
    void identityOrderReturnsOriginalWithoutOps() {
        String content = "# 背景\n正文\n# 范围\n正文\n";
        doc("markdown", content);
        reply("{\"order\":[1,2],\"levels\":{},\"merges\":[]}");

        AiTocResponse res = service.propose("U1", "W1", "D1");

        assertTrue(res.getOps().isEmpty());
        assertEquals(content, res.getContent());
    }

    @Test
    void invalidOrderIsRejected() {
        doc("markdown", "# 一\nx\n# 二\ny\n");
        reply("{\"order\":[1,1]}");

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

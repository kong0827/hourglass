package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDocAskResponse;
import com.hourglass.dto.AiDocSummaryResponse;
import com.hourglass.entity.DocSection;
import com.hourglass.entity.RequirementDoc;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 文档摘要与问答：分块、引用白名单、越权与无上下文。 */
class AiDocInsightServiceTest {

    private final RequirementDocService docService = mock(RequirementDocService.class);
    private final DocSectionService sectionService = mock(DocSectionService.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);

    private final AiDocInsightService service =
            new AiDocInsightService(docService, sectionService, configService, client);

    @Test
    void summaryChunksLongSectionsAndStitches() {
        RequirementDoc doc = doc("markdown", "内容");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        when(sectionService.list("W1", "D1")).thenReturn(Arrays.asList(
                section("s1", "背景", 1, repeat("背", AiDocInsightService.CHUNK_CHARS * 2 + 10)),
                section("s2", "约束", 2, "只读")));
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean()))
                .thenReturn(reply("- 要点一", 10, 5), reply("- 要点二", 20, 6), reply("- 要点三", 30, 7));

        AiDocSummaryResponse res = service.summary("U1", "W1", "D1", null);

        /* 单节就超过 3 块，第二节被截断；摘要只覆盖前 3 块 */
        assertTrue(res.isTruncated());
        assertEquals("- 要点一\n- 要点二\n- 要点三", res.getSummary());
        assertEquals(1, res.getSections().size());
        assertEquals("s1", res.getSections().get(0).getSlug());
        assertEquals(0, res.getSections().get(0).getHead());
        assertEquals(60, res.getUsage().getPromptTokens());
        assertEquals(18, res.getUsage().getCompletionTokens());
        verify(client, times(3)).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    @Test
    void summaryCarriesInstructionIntoPrompt() {
        RequirementDoc doc = doc("markdown", "正文");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        when(sectionService.list("W1", "D1")).thenReturn(Arrays.asList(section("s1", "背景", 1, "正文")));
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean()))
                .thenReturn(reply("- 要点", 5, 3));

        service.summary("U1", "W1", "D1", "  结论更短\n只留关键决定  ");

        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), prompt.capture(), anyBoolean());
        assertTrue(prompt.getValue().contains("本次补充要求"));
        assertTrue(prompt.getValue().contains("结论更短 只留关键决定"));
    }

    @Test
    void summaryRejectsEmptyDoc() {        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("markdown", "   "));
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        when(sectionService.list("W1", "D1")).thenReturn(Collections.<DocSection>emptyList());

        assertThrows(AppException.class, () -> service.summary("U1", "W1", "D1", null));
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    @Test
    void askOnlyAcceptsRetrievedSlugsAsCitations() {
        RequirementDoc doc = doc("markdown", "内容");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        DocSection hit = section("s1", "结算流程", 1, "按日汇总后统一对账");
        when(sectionService.list("W1", "D1")).thenReturn(Arrays.asList(
                hit, section("s2", "约束", 2, "只读")));
        when(sectionService.search("W1", "D1", "怎么对账", 8)).thenReturn(Collections.singletonList(hit));
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true))).thenReturn(reply(
                "{\"answer\":\"\\u6309\\u65e5\\u6c47\\u603b\\u540e\\u7edf\\u4e00\\u5bf9\\u8d26\","
                        + "\"citations\":[{\"slug\":\"s1\",\"quote\":\"\\u6309\\u65e5\\u6c47\\u603b\"},"
                        + "{\"slug\":\"s9\",\"quote\":\"\\u7f16\\u9020\\u7684\\u951a\\u70b9\"}]}", 30, 12));

        AiDocAskResponse res = service.ask("U1", "W1", "D1", "怎么对账");

        assertEquals("按日汇总后统一对账", res.getAnswer());
        assertEquals(1, res.getCitations().size());
        assertEquals("s1", res.getCitations().get(0).getSlug());
        assertEquals("按日汇总", res.getCitations().get(0).getQuote());
        assertEquals(2, res.getMatched());
    }

    @Test
    void askDropsFabricatedQuoteButKeepsCitation() {
        RequirementDoc doc = doc("markdown", "内容");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        DocSection hit = section("s1", "结算流程", 1, "按日汇总后统一对账");
        when(sectionService.list("W1", "D1")).thenReturn(Collections.singletonList(hit));
        when(sectionService.search("W1", "D1", "怎么对账", 8)).thenReturn(Collections.singletonList(hit));
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true))).thenReturn(reply(
                "{\"answer\":\"\\u6309\\u65e5\\u5bf9\\u8d26\","
                        + "\"citations\":[{\"slug\":\"s1\",\"quote\":\"\\u539f\\u6587\\u91cc\\u6ca1\\u6709\\u8fd9\\u53e5\\u8bdd\"}]}",
                10, 5));

        AiDocAskResponse res = service.ask("U1", "W1", "D1", "怎么对账");

        assertEquals(1, res.getCitations().size());
        assertEquals("s1", res.getCitations().get(0).getSlug());
        assertEquals("", res.getCitations().get(0).getQuote());
    }

    @Test
    void univerCitationHasNoJumpIndex() {
        RequirementDoc doc = doc("univer", "快照正文");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        DocSection hit = section("s1", "需求说明", 1, "快照正文");
        when(sectionService.list("W1", "D1")).thenReturn(Collections.singletonList(hit));
        when(sectionService.search("W1", "D1", "正文", 8)).thenReturn(Collections.singletonList(hit));
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true))).thenReturn(reply(
                "{\"answer\":\"\\u5feb\\u7167\\u6b63\\u6587\","
                        + "\"citations\":[{\"slug\":\"s1\",\"quote\":\"\\u5feb\\u7167\\u6b63\\u6587\"}]}", 10, 5));

        AiDocAskResponse res = service.ask("U1", "W1", "D1", "正文");

        assertEquals(1, res.getCitations().size());
        assertEquals(-1, res.getCitations().get(0).getHead());
        assertEquals("快照正文", res.getCitations().get(0).getQuote());
    }

    @Test
    void askFallsBackToPlainTextWhenJsonIsBroken() {
        RequirementDoc doc = doc("markdown", "内容");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        DocSection hit = section("s1", "结算流程", 1, "按日汇总后统一对账");
        when(sectionService.list("W1", "D1")).thenReturn(Collections.singletonList(hit));
        when(sectionService.search("W1", "D1", "怎么对账", 8)).thenReturn(Collections.singletonList(hit));
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true)))
                .thenReturn(reply("文档里没有找到这个接口的对账规则。", 10, 8));

        AiDocAskResponse res = service.ask("U1", "W1", "D1", "怎么对账");

        assertTrue(res.getAnswer().contains("没有找到"));
        assertTrue(res.getCitations().isEmpty());
    }

    @Test
    void askWithoutRetrievalFallsBackToFirstSections() {
        RequirementDoc doc = doc("markdown", "内容");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        when(sectionService.list("W1", "D1")).thenReturn(Arrays.asList(
                section("s1", "背景", 1, "背景正文"),
                section("s2", "约束", 2, "只读")));
        when(sectionService.search("W1", "D1", "完全没出现过的词", 8))
                .thenReturn(Collections.<DocSection>emptyList());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true)))
                .thenReturn(reply("{\"answer\":\"\\u6ca1\\u6709\\u627e\\u5230\",\"citations\":[]}", 10, 4));

        AiDocAskResponse res = service.ask("U1", "W1", "D1", "完全没出现过的词");

        assertEquals(2, res.getMatched());
        assertEquals("没有找到", res.getAnswer());
        assertTrue(res.getCitations().isEmpty());
    }

    @Test
    void askWithoutAnyContentDoesNotCallModel() {
        RequirementDoc doc = doc("markdown", "   ");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        when(sectionService.list("W1", "D1")).thenReturn(Collections.<DocSection>emptyList());

        AiDocAskResponse res = service.ask("U1", "W1", "D1", "问点什么");

        assertEquals(0, res.getMatched());
        assertTrue(res.getAnswer().contains("没有找到"));
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    @Test
    void askRejectsInvisibleDocBeforeSearching() {
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        when(docService.getVisible("W1", "U1", "D1")).thenThrow(AppException.notFound("文档不存在"));

        assertThrows(AppException.class, () -> service.ask("U1", "W1", "D1", "问题"));
        verify(sectionService, never()).search(anyString(), anyString(), anyString(), anyInt());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    @Test
    void summaryWithoutIndexRebuildsOnce() {
        RequirementDoc doc = doc("markdown", "# 背景\n正文");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        when(sectionService.list("W1", "D1")).thenReturn(
                Collections.<DocSection>emptyList(), Arrays.asList(section("s1", "背景", 1, "正文")));
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean()))
                .thenReturn(reply("- 要点", 5, 3));

        AiDocSummaryResponse res = service.summary("U1", "W1", "D1", null);

        verify(sectionService).rebuild(doc);
        assertFalse(res.isTruncated());
        assertEquals(1, res.getSections().size());
    }

    private static RequirementDoc doc(String format, String content) {
        RequirementDoc d = new RequirementDoc();
        d.setId("D1");
        d.setWorkspaceId("W1");
        d.setTitle("需求说明");
        d.setFormat(format);
        d.setContent(content);
        return d;
    }

    private static DocSection section(String slug, String heading, int order, String text) {
        DocSection s = new DocSection();
        s.setWorkspaceId("W1");
        s.setDocId("D1");
        s.setSlug(slug);
        s.setHeading(heading);
        s.setLevel(1);
        s.setSortOrder(order);
        s.setText(text);
        return s;
    }

    private static AiClient.Reply reply(String content, int prompt, int completion) {
        AiClient.Reply r = new AiClient.Reply();
        r.content = content;
        r.model = "test-model";
        r.promptTokens = prompt;
        r.completionTokens = completion;
        r.jsonModeUsed = true;
        r.sourceLabel = "个人 Key";
        return r;
    }

    private static String repeat(String unit, int times) {
        StringBuilder sb = new StringBuilder(unit.length() * times);
        for (int i = 0; i < times; i++) {
            sb.append(unit);
        }
        return sb.toString();
    }
}

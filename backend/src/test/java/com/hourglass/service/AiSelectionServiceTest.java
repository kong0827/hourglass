package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiSelectionRequest;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.mapper.TaskMapper;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 选区处理的纯函数口径：剥外壳 / 字数上限 / 操作类型归一 */
class AiSelectionServiceTest {

    /** 空间级文档没有归属项目，不能提工作项；提示要告诉用户先选项目，且不消耗模型调用 */
    @Test
    void tasksRejectsSpaceLevelDocBeforeCallingModel() {
        RequirementDocService docService = mock(RequirementDocService.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        RequirementDoc doc = new RequirementDoc();
        doc.setId("doc1");
        doc.setTitle("空间文档");
        doc.setReqId(null);
        when(docService.getVisible("w1", "u1", "doc1")).thenReturn(doc);

        AiSelectionService svc = new AiSelectionService(docService, configService, client, taskMapper,
                new AiDocFormatService(docService, configService, client));
        AiSelectionRequest req = new AiSelectionRequest();
        req.setAction("to_task");
        req.setSelection("这里是一段可以拆成任务的话");

        AppException ex = assertThrows(AppException.class, () -> svc.tasks("u1", "w1", "doc1", req));
        assertEquals(400, ex.getCode());
        assertEquals("空间级文档不属于任何项目，先给文档选一个归属项目，再提为工作项", ex.getMessage());
        verify(client, never()).chat(any(), any(), any(), anyBoolean());
    }

    @Test
    void sanitizeStripsCodeFenceAndQuotes() {
        assertEquals("先校验流水号，再出金。",
                AiSelectionService.sanitizeOutput("```text\n先校验流水号，再出金。\n```"));
        assertEquals("先校验流水号，再出金。",
                AiSelectionService.sanitizeOutput("“先校验流水号，再出金。”"));
        assertEquals("先校验流水号，再出金。",
                AiSelectionService.sanitizeOutput("\"先校验流水号，再出金。\""));
    }

    /** 引号只剥外壳：正文里本来就有的引号必须原样保留 */
    @Test
    void sanitizeKeepsInnerQuotesAndParagraphs() {
        String out = AiSelectionService.sanitizeOutput("他说“先校验”，再出金。\n\n\n第二段。");
        assertEquals("他说“先校验”，再出金。\n\n第二段。", out);
    }

    @Test
    void sanitizeEmptyAndNull() {
        assertEquals("", AiSelectionService.sanitizeOutput(null));
        assertEquals("", AiSelectionService.sanitizeOutput("   \n  "));
        assertEquals("", AiSelectionService.sanitizeOutput("```\n```"));
    }

    @Test
    void cleanSelectionRejectsTooShortAndTooLong() {
        assertEquals(400, assertThrows(AppException.class,
                () -> AiSelectionService.cleanSelection("短")).getCode());
        assertEquals(400, assertThrows(AppException.class,
                () -> AiSelectionService.cleanSelection(repeat("字", 2001))).getCode());
        assertEquals("四个字符", AiSelectionService.cleanSelection("  四个字符  "));
    }

    @Test
    void normalizeActionRejectsUnknown() {
        assertEquals("to_task", AiSelectionService.normalizeAction("TO_TASK"));
        assertEquals("expand", AiSelectionService.normalizeAction(" Expand "));
        assertEquals("continue", AiSelectionService.normalizeAction("CONTINUE"));
        assertEquals("polish", AiSelectionService.normalizeAction(" polish "));
        assertEquals("acceptance", AiSelectionService.normalizeAction("Acceptance"));
        assertEquals("summarize", AiSelectionService.normalizeAction("Summarize"));
        assertEquals(400, assertThrows(AppException.class,
                () -> AiSelectionService.normalizeAction("squash")).getCode());
    }

    @Test
    void normalizeActionAcceptsTranslateAndProofread() {
        assertEquals("translate", AiSelectionService.normalizeAction(" Translate "));
        assertEquals("proofread", AiSelectionService.normalizeAction("PROOFREAD"));
    }

    @Test
    void normalizeActionAcceptsFormat() {
        assertEquals("format", AiSelectionService.normalizeAction(" FORMAT "));
    }

    /** 格式化选区：放宽到 8000 字，7000 字结果不被通用选区的 6000 字截断，无差异时 changed=false */
    @Test
    void formatAcceptsLongMarkdownSelectionAndKeepsFullResult() {
        RequirementDocService docService = mock(RequirementDocService.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        RequirementDoc doc = new RequirementDoc();
        doc.setId("doc1");
        doc.setTitle("长文档");
        doc.setFormat("markdown");
        when(docService.getVisible("w1", "u1", "doc1")).thenReturn(doc);
        when(configService.resolve("u1", "w1")).thenReturn(new com.hourglass.dto.AiConfig());
        String text = repeat("字", 7000);
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = text;
        when(client.chat(any(), any(), any(), anyBoolean())).thenReturn(reply);

        AiSelectionService svc = new AiSelectionService(docService, configService, client, taskMapper,
                new AiDocFormatService(docService, configService, client));
        AiSelectionRequest req = new AiSelectionRequest();
        req.setAction("format");
        req.setSelection(text);

        com.hourglass.dto.AiSelectionResponse res = svc.transform("u1", "w1", "doc1", req);
        assertEquals("format", res.getAction());
        assertEquals(7000, AiSelectionService.charCount(res.getText()));
        assertEquals(7000, res.getBeforeChars());
        assertEquals(7000, res.getAfterChars());
        assertEquals(Boolean.FALSE, res.getChanged());
        org.mockito.ArgumentCaptor<String> prompt = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(), any(), prompt.capture(), anyBoolean());
        assertTrue(prompt.getValue().contains("选区"));
    }

    /** 富文本选区发送 HTML 片段，字数按可见文字计，提示词要求只整理这一段 */
    @Test
    void formatHtmlSelectionSendsHtmlAndCountsVisibleChars() {
        RequirementDocService docService = mock(RequirementDocService.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        RequirementDoc doc = new RequirementDoc();
        doc.setId("doc1");
        doc.setTitle("富文本文档");
        doc.setFormat("html");
        when(docService.getVisible("w1", "u1", "doc1")).thenReturn(doc);
        when(configService.resolve("u1", "w1")).thenReturn(new com.hourglass.dto.AiConfig());
        String html = "<p><strong>标题</strong></p><p>正文说明</p>";
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = html;
        when(client.chat(any(), any(), any(), anyBoolean())).thenReturn(reply);

        AiSelectionService svc = new AiSelectionService(docService, configService, client, taskMapper,
                new AiDocFormatService(docService, configService, client));
        AiSelectionRequest req = new AiSelectionRequest();
        req.setAction("format");
        req.setSelection(html);
        req.setFormat("html");

        com.hourglass.dto.AiSelectionResponse res = svc.transform("u1", "w1", "doc1", req);
        assertEquals("format", res.getAction());
        assertEquals(html, res.getText());
        assertEquals(Boolean.FALSE, res.getChanged());
        assertEquals(7, res.getBeforeChars());
        assertEquals(7, res.getAfterChars());
        org.mockito.ArgumentCaptor<String> prompt = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(), any(), prompt.capture(), anyBoolean());
        assertTrue(prompt.getValue().contains("<strong>标题</strong>"));
        assertTrue(prompt.getValue().contains("正文说明"));
        assertTrue(prompt.getValue().contains("选区之外的内容"));
    }

    /** 选区格式化拒绝超长选区和在线文档 / 表格，且都在调用模型前拒绝 */
    @Test
    void formatRejectsOversizedAndUnsupportedBeforeCallingModel() {
        RequirementDocService docService = mock(RequirementDocService.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        RequirementDoc md = new RequirementDoc();
        md.setId("doc1");
        md.setTitle("Markdown");
        md.setFormat("markdown");
        RequirementDoc univer = new RequirementDoc();
        univer.setId("doc2");
        univer.setTitle("在线文档");
        univer.setFormat("univer");
        when(docService.getVisible("w1", "u1", "doc1")).thenReturn(md);
        when(docService.getVisible("w1", "u1", "doc2")).thenReturn(univer);
        when(configService.resolve("u1", "w1")).thenReturn(new com.hourglass.dto.AiConfig());
        AiSelectionService svc = new AiSelectionService(docService, configService, client, taskMapper,
                new AiDocFormatService(docService, configService, client));

        AiSelectionRequest tooLong = new AiSelectionRequest();
        tooLong.setAction("format");
        tooLong.setSelection(repeat("字", 8001));
        assertEquals(400, assertThrows(AppException.class,
                () -> svc.transform("u1", "w1", "doc1", tooLong)).getCode());

        AiSelectionRequest univerReq = new AiSelectionRequest();
        univerReq.setAction("format");
        univerReq.setSelection("在线文档里选中的一段文字");
        assertEquals(400, assertThrows(AppException.class,
                () -> svc.transform("u1", "w1", "doc2", univerReq)).getCode());

        AiSelectionRequest reqUniver = new AiSelectionRequest();
        reqUniver.setAction("format");
        reqUniver.setSelection("富文本里选中的一段文字");
        reqUniver.setFormat("univer");
        RequirementDoc html = new RequirementDoc();
        html.setId("doc3");
        html.setTitle("富文本");
        html.setFormat("html");
        when(docService.getVisible("w1", "u1", "doc3")).thenReturn(html);
        assertEquals(400, assertThrows(AppException.class,
                () -> svc.transform("u1", "w1", "doc3", reqUniver)).getCode());
        verify(client, never()).chat(any(), any(), any(), anyBoolean());
    }

    /** 格式化输出被模型改写时整单 502 丢弃，不在改过的内容上继续 */
    @Test
    void formatRejectsRewrittenOutput() {
        RequirementDocService docService = mock(RequirementDocService.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        RequirementDoc doc = new RequirementDoc();
        doc.setId("doc1");
        doc.setTitle("Markdown");
        doc.setFormat("markdown");
        when(docService.getVisible("w1", "u1", "doc1")).thenReturn(doc);
        when(configService.resolve("u1", "w1")).thenReturn(new com.hourglass.dto.AiConfig());
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "改短了";
        when(client.chat(any(), any(), any(), anyBoolean())).thenReturn(reply);

        AiSelectionService svc = new AiSelectionService(docService, configService, client, taskMapper,
                new AiDocFormatService(docService, configService, client));
        AiSelectionRequest req = new AiSelectionRequest();
        req.setAction("format");
        req.setSelection("-  第一段说明文字\n-  第二段说明文字");

        AppException ex = assertThrows(AppException.class, () -> svc.transform("u1", "w1", "doc1", req));
        assertEquals(502, ex.getCode());
    }

    /** 选区格式化的字数口径：Markdown 按原文，富文本按可见文字且 HTML 载荷不超过 32000 字符 */
    @Test
    void cleanFormatSelectionCountsCharsByFormat() {
        assertEquals("四个字符", AiSelectionService.cleanFormatSelection("  四个字符  ", true));
        assertEquals(400, assertThrows(AppException.class,
                () -> AiSelectionService.cleanFormatSelection("三个字", true)).getCode());
        assertEquals(8000, AiSelectionService.charCount(
                AiSelectionService.cleanFormatSelection(repeat("字", 8000), true)));
        assertEquals(400, assertThrows(AppException.class,
                () -> AiSelectionService.cleanFormatSelection(repeat("字", 8001), true)).getCode());

        assertEquals("<p>四个字符</p>", AiSelectionService.cleanFormatSelection(" <p>四个字符</p> ", false));
        assertEquals(400, assertThrows(AppException.class,
                () -> AiSelectionService.cleanFormatSelection("<p>三个字</p>", false)).getCode());
        String longAttr = "<p style=\"" + repeat("a", 32000) + "\">四个字符</p>";
        assertEquals(400, assertThrows(AppException.class,
                () -> AiSelectionService.cleanFormatSelection(longAttr, false)).getCode());
    }

    /** 翻译：纯文本结果，提示词按语向给出；在线文档的 univer 格式也走这条链路 */
    @Test
    void translateReturnsPlainTextAndPromptsDirection() {
        RequirementDocService docService = mock(RequirementDocService.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        RequirementDoc doc = new RequirementDoc();
        doc.setId("doc1");
        doc.setTitle("发布说明");
        doc.setFormat("univer");
        when(docService.getVisible("w1", "u1", "doc1")).thenReturn(doc);
        when(configService.resolve("u1", "w1")).thenReturn(new com.hourglass.dto.AiConfig());
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "\"Enter production canary after test environment verification passes.\"";
        when(client.chat(any(), any(), any(), anyBoolean())).thenReturn(reply);

        AiSelectionService svc = new AiSelectionService(docService, configService, client, taskMapper,
                new AiDocFormatService(docService, configService, client));
        AiSelectionRequest req = new AiSelectionRequest();
        req.setAction("translate");
        req.setSelection("测试环境验证通过后进入生产灰度。");
        req.setFormat("univer");

        com.hourglass.dto.AiSelectionResponse res = svc.transform("u1", "w1", "doc1", req);
        assertEquals("translate", res.getAction());
        assertEquals("Enter production canary after test environment verification passes.", res.getText());
        assertEquals(0, res.getNotes().size());

        org.mockito.ArgumentCaptor<String> userPrompt = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(), any(), userPrompt.capture(), anyBoolean());
        assertTrue(userPrompt.getValue().contains("请翻译这段文字"));
    }

    /** 总结：只产出要点列表，纯文本结果、不带假设，也不参与替换写回 */
    @Test
    void summarizeReturnsPlainBullets() {
        RequirementDocService docService = mock(RequirementDocService.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        RequirementDoc doc = new RequirementDoc();
        doc.setId("doc1");
        doc.setTitle("结算说明");
        doc.setFormat("univer");
        when(docService.getVisible("w1", "u1", "doc1")).thenReturn(doc);
        when(configService.resolve("u1", "w1")).thenReturn(new com.hourglass.dto.AiConfig());
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "```text\n- 出金前先校验账户状态\n- 同一流水号只能出金一次\n```";
        when(client.chat(any(), any(), any(), anyBoolean())).thenReturn(reply);

        AiSelectionService svc = new AiSelectionService(docService, configService, client, taskMapper,
                new AiDocFormatService(docService, configService, client));
        AiSelectionRequest req = new AiSelectionRequest();
        req.setAction("summarize");
        req.setSelection("出金流程分为三步：先校验账户状态，再校验流水号，最后出金。");

        com.hourglass.dto.AiSelectionResponse res = svc.transform("u1", "w1", "doc1", req);
        assertEquals("summarize", res.getAction());
        assertEquals("- 出金前先校验账户状态\n- 同一流水号只能出金一次", res.getText());
        assertEquals(0, res.getNotes().size());

        org.mockito.ArgumentCaptor<String> userPrompt = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(), any(), userPrompt.capture(), anyBoolean());
        assertTrue(userPrompt.getValue().contains("请总结这段文字"));
    }

    /** 校对：正文与「校对发现」分开；发现项只展示，不随替换写回 */
    @Test
    void proofreadKeepsNotesOutOfText() {
        RequirementDocService docService = mock(RequirementDocService.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        RequirementDoc doc = new RequirementDoc();
        doc.setId("doc1");
        doc.setTitle("发布说明");
        doc.setFormat("univer");
        when(docService.getVisible("w1", "u1", "doc1")).thenReturn(doc);
        when(configService.resolve("u1", "w1")).thenReturn(new com.hourglass.dto.AiConfig());
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "{\"text\":\"测试环境验证通过后，再进入生产灰度。\",\"notes\":[\"「后进入」→「再进入」\"]}";
        when(client.chat(any(), any(), any(), anyBoolean())).thenReturn(reply);

        AiSelectionService svc = new AiSelectionService(docService, configService, client, taskMapper,
                new AiDocFormatService(docService, configService, client));
        AiSelectionRequest req = new AiSelectionRequest();
        req.setAction("proofread");
        req.setSelection("测试环境验证通过后进入生产灰度。");

        com.hourglass.dto.AiSelectionResponse res = svc.transform("u1", "w1", "doc1", req);
        assertEquals("proofread", res.getAction());
        assertEquals("测试环境验证通过后，再进入生产灰度。", res.getText());
        assertEquals(1, res.getNotes().size());
        assertEquals("「后进入」→「再进入」", res.getNotes().get(0));
    }

    /** 续写：正文与假设分开；补验收标准：正文是列表、假设单独展示 */
    @Test
    void continueAndAcceptanceKeepNotesOutOfText() {
        RequirementDocService docService = mock(RequirementDocService.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        RequirementDoc doc = new RequirementDoc();
        doc.setId("doc1");
        doc.setTitle("结算说明");
        doc.setFormat("markdown");
        when(docService.getVisible("w1", "u1", "doc1")).thenReturn(doc);
        when(configService.resolve("u1", "w1")).thenReturn(new com.hourglass.dto.AiConfig());

        AiClient.Reply continued = new AiClient.Reply();
        continued.content = "{\"text\":\"出金前先校验账户状态。\",\"assumptions\":[\" 账户状态枚举待确认 \"]}";
        when(client.chat(any(), any(), any(), anyBoolean())).thenReturn(continued);
        AiSelectionService svc = new AiSelectionService(docService, configService, client, taskMapper,
                new AiDocFormatService(docService, configService, client));

        AiSelectionRequest req = new AiSelectionRequest();
        req.setAction("continue");
        req.setSelection("出金流程分为三步。");
        com.hourglass.dto.AiSelectionResponse res = svc.transform("u1", "w1", "doc1", req);
        assertEquals("continue", res.getAction());
        assertEquals("出金前先校验账户状态。", res.getText());
        assertEquals("账户状态枚举待确认", res.getNotes().get(0));

        AiClient.Reply acceptance = new AiClient.Reply();
        acceptance.content = "{\"text\":\"- 流水号重复时返回 409。\",\"assumptions\":[\"错误码未在原文定义\"]}";
        when(client.chat(any(), any(), any(), anyBoolean())).thenReturn(acceptance);
        AiSelectionRequest req2 = new AiSelectionRequest();
        req2.setAction("acceptance");
        req2.setSelection("同一流水号只能出金一次。");
        com.hourglass.dto.AiSelectionResponse res2 = svc.transform("u1", "w1", "doc1", req2);
        assertEquals("- 流水号重复时返回 409。", res2.getText());
        assertEquals("错误码未在原文定义", res2.getNotes().get(0));
    }

    /** 待确认假设的清洗口径：去空白、按字截断、超过 4 条丢弃；非数组或全空返回空列表 */
    @Test
    void textListCleansAndCapsItems() throws Exception {
        com.fasterxml.jackson.databind.ObjectMapper om = new com.fasterxml.jackson.databind.ObjectMapper();
        com.fasterxml.jackson.databind.JsonNode root = om.readTree(
                "{\"assumptions\":[\" 需要确认超时时间 \",\"\",\"   \",\""
                        + repeat("字", 70) + "\",\"第四条\",\"第五条\"]}");
        java.util.List<String> out = AiSelectionService.textList(root, "assumptions", 40, 4);
        assertEquals(4, out.size());
        assertEquals("需要确认超时时间", out.get(0));
        assertEquals(40, AiSelectionService.charCount(out.get(1)));
        assertEquals("第四条", out.get(2));
        assertEquals("第五条", out.get(3));
        assertEquals(0, AiSelectionService.textList(root, "missing", 40, 4).size());
        assertEquals(0, AiSelectionService.textList(null, "assumptions", 40, 4).size());
    }

    /** 字数按码点算：一个 emoji 算一个字，和前端「N 字」口径一致 */
    @Test
    void charCountUsesCodePoints() {
        assertEquals(2, AiSelectionService.charCount("字😀"));
        assertEquals(0, AiSelectionService.charCount(null));
    }

    /** 超长截断按码点切：不能把 emoji 的代理对切成半个字符写回文档 */
    @Test
    void sanitizeTruncatesAtCodePointBoundary() {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 5999; i++) {
            sb.append('a');
        }
        sb.append("😀").append('b');
        String out = AiSelectionService.sanitizeOutput(sb.toString());
        assertEquals(6000, AiSelectionService.charCount(out));
        assertEquals("😀", out.substring(out.length() - 2));
    }

    /** 扩写：正文与待确认假设分开返回，替换只用到 text */
    @Test
    void expandKeepsAssumptionsOutOfText() {
        RequirementDocService docService = mock(RequirementDocService.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        RequirementDoc doc = new RequirementDoc();
        doc.setId("doc1");
        doc.setTitle("字段说明");
        doc.setFormat("markdown");
        when(docService.getVisible("w1", "u1", "doc1")).thenReturn(doc);
        when(configService.resolve("u1", "w1")).thenReturn(new com.hourglass.dto.AiConfig());
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "{\"text\":\"字段说明表列出三个字段。\",\"assumptions\":[\" 超时策略待确认 \",\"\"]}";
        when(client.chat(any(), any(), any(), anyBoolean())).thenReturn(reply);

        AiSelectionService svc = new AiSelectionService(docService, configService, client, taskMapper,
                new AiDocFormatService(docService, configService, client));
        AiSelectionRequest req = new AiSelectionRequest();
        req.setAction("expand");
        req.setSelection("字段说明表列出三个字段：id、status、updatedAt。");

        com.hourglass.dto.AiSelectionResponse res = svc.transform("u1", "w1", "doc1", req);
        assertEquals("expand", res.getAction());
        assertEquals("字段说明表列出三个字段。", res.getText());
        assertEquals(1, res.getNotes().size());
        assertEquals("超时策略待确认", res.getNotes().get(0));
    }

    /** 模型不按 JSON 返回时降级为纯文本建议，不能直接报错丢掉结果 */
    @Test
    void expandFallsBackToPlainTextWhenJsonMissing() {
        RequirementDocService docService = mock(RequirementDocService.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        RequirementDoc doc = new RequirementDoc();
        doc.setId("doc1");
        doc.setTitle("字段说明");
        doc.setFormat("markdown");
        when(docService.getVisible("w1", "u1", "doc1")).thenReturn(doc);
        when(configService.resolve("u1", "w1")).thenReturn(new com.hourglass.dto.AiConfig());
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "```text\n字段说明表列出三个字段。\n```";
        when(client.chat(any(), any(), any(), anyBoolean())).thenReturn(reply);

        AiSelectionService svc = new AiSelectionService(docService, configService, client, taskMapper,
                new AiDocFormatService(docService, configService, client));
        AiSelectionRequest req = new AiSelectionRequest();
        req.setAction("expand");
        req.setSelection("字段说明表列出三个字段：id、status、updatedAt。");

        com.hourglass.dto.AiSelectionResponse res = svc.transform("u1", "w1", "doc1", req);
        assertEquals("字段说明表列出三个字段。", res.getText());
        assertEquals(0, res.getNotes().size());
    }

    /** 「提要求」：用户补的一句话必须进入提示词，而不是只存在前端 */
    @Test
    void instructionReachesRewritePrompt() {
        RequirementDocService docService = mock(RequirementDocService.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        RequirementDoc doc = new RequirementDoc();
        doc.setId("doc1");
        doc.setTitle("字段说明");
        doc.setFormat("html");
        when(docService.getVisible("w1", "u1", "doc1")).thenReturn(doc);
        when(configService.resolve("u1", "w1")).thenReturn(new com.hourglass.dto.AiConfig());
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "建议文本";
        when(client.chat(any(), any(), any(), anyBoolean())).thenReturn(reply);

        AiSelectionService svc = new AiSelectionService(docService, configService, client, taskMapper,
                new AiDocFormatService(docService, configService, client));
        AiSelectionRequest req = new AiSelectionRequest();
        req.setAction("rewrite");
        req.setSelection("字段说明表列出三个字段：id、status、updatedAt。");
        req.setInstruction("面向非技术读者，语气更正式");

        svc.transform("u1", "w1", "doc1", req);

        org.mockito.ArgumentCaptor<String> userPrompt = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(), any(), userPrompt.capture(), anyBoolean());
        assertTrue(userPrompt.getValue().contains("面向非技术读者，语气更正式"));
    }

    private static String repeat(String unit, int times) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < times; i++) {
            sb.append(unit);
        }
        return sb.toString();
    }
}

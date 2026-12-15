package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiCommentConclusionApplyRequest;
import com.hourglass.dto.AiCommentConclusionApplyResponse;
import com.hourglass.dto.AiCommentConclusionResponse;
import com.hourglass.dto.AiCommentConclusionUndoRequest;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.ReqDocCommentView;
import com.hourglass.dto.ReqDocSaveRequest;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.mapper.RequirementDocHistoryMapper;
import com.hourglass.mapper.UserMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 划线评论结论写回正文：提炼只读线程、歧视口径、位置插入与撤销。 */
class AiDocConclusionServiceTest {

    private final RequirementDocService docService = mock(RequirementDocService.class);
    private final RequirementDocCommentService commentService = mock(RequirementDocCommentService.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);
    private final RequirementDocHistoryMapper historyMapper = mock(RequirementDocHistoryMapper.class);
    private final ProjectAccessService projectAccess = mock(ProjectAccessService.class);
    private final UserMapper userMapper = mock(UserMapper.class);

    private final AiDocConclusionService service = new AiDocConclusionService(
            docService, commentService, configService, client, historyMapper, projectAccess, userMapper);

    private static final LocalDateTime BASE = LocalDateTime.of(2026, 12, 15, 10, 30, 0);

    // ==================== 提炼 ====================

    @Test
    void extractBuildsConsensusConclusionFromThreadOnly() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("提高出金比例", "markdown",
                "## 2. 计算口径\n\n出金比例按自然月计算，取当月生效的补偿规则。\n"));
        ReqDocCommentView root = rootWithReplies();
        when(commentService.threadViews("W1", "U1", "D1", "C1")).thenReturn(root);
        when(historyMapper.maxVersionNo("D1")).thenReturn(11);
        when(client.chat(any(), anyString(), anyString(), anyBoolean())).thenReturn(reply(
                "{\"consensus\":true,\"conclusion\":\"跨月任务统一按任务创建时间归属，取创建时生效的补偿规则；已创建任务不追溯重算。\","
                        + "\"participants\":[{\"name\":\"李明\",\"stance\":\"提出按创建时间\"},"
                        + "{\"name\":\"王琳\",\"stance\":\"同意按创建时间\"},{\"name\":\"编造的人\",\"stance\":\"同意\"}],"
                        + "\"openPositions\":[],\"missing\":\"\"}"));

        AiCommentConclusionResponse res = service.extract("U1", "W1", "D1", "C1", null);

        assertEquals("D1", res.getDocId());
        assertEquals("提高出金比例", res.getDocTitle());
        assertEquals("C1", res.getCommentId());
        assertEquals("出金比例按自然月计算，取当月生效的补偿规则。", res.getQuoteText());
        assertEquals("李明", res.getQuoteAuthor());
        assertEquals(BASE.toString(), res.getDocUpdatedAt());
        assertEquals(12, res.getDocVersion(), "当前版本 = 最大历史版本 + 1");
        assertEquals(2, res.getReplyCount());
        assertEquals(3, res.getBasis().size());
        assertTrue(res.isConsensus());
        assertTrue(res.getConclusion().startsWith("跨月任务统一按任务创建时间归属"));
        assertEquals(2, res.getParticipants().size(), "模型编的名字必须丢弃");
        assertEquals("李明", res.getParticipants().get(0).getName());
        assertEquals("王琳", res.getParticipants().get(1).getName());
        assertTrue(res.getOpenPositions().isEmpty());
        assertNull(res.getMissing());
        assertEquals(7, res.getUsage().getTotalTokens());

        ArgumentCaptor<String> user = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(), anyString(), user.capture(), eq(true));
        assertTrue(user.getValue().contains("讨论条数：3"));
        assertTrue(user.getValue().contains("#C2"));
        assertTrue(user.getValue().contains("王琳"));
        assertTrue(user.getValue().contains("引用原句：「出金比例按自然月计算"));
    }

    @Test
    void extractForcesOpenWhenDissentOrOpenPositions() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("提高出金比例", "markdown", "正文"));
        when(commentService.threadViews("W1", "U1", "D1", "C1")).thenReturn(rootWithReplies());
        when(historyMapper.maxVersionNo("D1")).thenReturn(0);
        when(client.chat(any(), anyString(), anyString(), anyBoolean())).thenReturn(reply(
                "{\"consensus\":true,\"conclusion\":\"按执行月份归属\","
                        + "\"participants\":[{\"name\":\"李明\",\"stance\":\"同意按执行月份\"},"
                        + "{\"name\":\"王琳\",\"stance\":\"保留不同意见\"}],"
                        + "\"openPositions\":[\"跨月任务按创建时间归属\",\"跨月任务按执行月份归属\"],"
                        + "\"missing\":\"财务对账口径没有确认\"}"));

        AiCommentConclusionResponse res = service.extract("U1", "W1", "D1", "C1", null);

        assertFalse(res.isConsensus(), "有分歧时不得当作一致结论");
        assertEquals("", res.getConclusion());
        assertEquals(2, res.getOpenPositions().size());
        assertEquals("财务对账口径没有确认", res.getMissing());
        assertEquals(1, res.getDocVersion());
    }

    @Test
    void extractWithoutConclusionOrEmptyThreadFails() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("提高出金比例", "markdown", "正文"));
        ReqDocCommentView onlyRoot = comment("C1", "李明", "怎么算？", false);
        when(commentService.threadViews("W1", "U1", "D1", "C1")).thenReturn(onlyRoot);

        AppException noReply = assertThrows(AppException.class,
                () -> service.extract("U1", "W1", "D1", "C1", null));
        assertEquals(400, noReply.getCode());
        assertTrue(noReply.getMessage().contains("还没有回复"));

        ReqDocCommentView resolved = rootWithReplies();
        resolved.setResolved(true);
        when(commentService.threadViews("W1", "U1", "D1", "C1")).thenReturn(resolved);
        AppException done = assertThrows(AppException.class,
                () -> service.extract("U1", "W1", "D1", "C1", null));
        assertEquals(400, done.getCode());
        assertTrue(done.getMessage().contains("已解决"));

        when(commentService.threadViews("W1", "U1", "D1", "C1")).thenReturn(rootWithReplies());
        when(historyMapper.maxVersionNo("D1")).thenReturn(0);
        when(client.chat(any(), anyString(), anyString(), anyBoolean())).thenReturn(reply("这不是 JSON"));
        AppException bad = assertThrows(AppException.class,
                () -> service.extract("U1", "W1", "D1", "C1", null));
        assertEquals(502, bad.getCode());
    }

    // ==================== 写入 ====================

    @Test
    void applyEndWritesBlockAfterNewHeadingWithForcedVersion() {
        RequirementDoc doc = doc("提高出金比例", "markdown",
                "## 1. 背景\n\n说明\n\n## 2. 计算口径\n\n出金比例按自然月计算，取当月生效的补偿规则。\n\n## 3. 接口与字段\n\n字段说明\n");
        doc.setReqId("P1");
        doc.setDocType("spec");
        doc.setStatus("active");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(commentService.threadViews("W1", "U1", "D1", "C1")).thenReturn(rootWithReplies());
        when(userMapper.selectById("U1")).thenReturn(user("刘恬恬"));
        when(historyMapper.maxVersionNo("D1")).thenReturn(11, 12);
        when(docService.update(eq("U1"), eq("W1"), eq("D1"), any(ReqDocSaveRequest.class)))
                .thenAnswer(inv -> {
                    RequirementDoc saved = doc("提高出金比例", "markdown", "saved");
                    saved.setUpdatedAt(BASE.plusMinutes(1));
                    return saved;
                });

        AiCommentConclusionApplyRequest req = new AiCommentConclusionApplyRequest();
        req.setCommentId("C1");
        req.setConclusion("跨月任务统一按任务创建时间归属。");
        req.setLocation("end");
        req.setBaseUpdatedAt(BASE.toString());

        AiCommentConclusionApplyResponse res = service.apply("U1", "W1", "D1", req);

        ArgumentCaptor<ReqDocSaveRequest> save = ArgumentCaptor.forClass(ReqDocSaveRequest.class);
        verify(docService).update(eq("U1"), eq("W1"), eq("D1"), save.capture());
        assertTrue(Boolean.TRUE.equals(save.getValue().getForceVersion()), "结论写入必须强制留历史版本");
        assertEquals(BASE.toString(), save.getValue().getUpdatedAt());
        assertEquals("markdown", save.getValue().getFormat());
        assertEquals("active", save.getValue().getStatus());
        assertNull(save.getValue().getMemberIds(), "不传名单，沿用原名单");
        String content = save.getValue().getContent();
        assertTrue(content.contains("## 4. 结论与决策"), "按已有编号追加下一节标题");
        assertTrue(content.contains("hg-conclusion"));
        assertTrue(content.contains("hgc-" + res.getBlockId()));
        assertTrue(content.contains("hgcc-C1"));
        assertTrue(content.contains("hgl-end"));
        assertTrue(content.contains("第 13 版 · "), "结论块里记录写入后的版本号");
        assertTrue(content.indexOf("## 4. 结论与决策") < content.indexOf("hg-conclusion"));
        assertEquals(13, res.getVersionNo(), "旧最大版本 11 → 快照 12 → 当前第 13 版");
        assertEquals(BASE.plusMinutes(1).toString(), res.getUpdatedAt());
        assertEquals("end", res.getLocation());
    }

    @Test
    void applyInlineWritesBelowQuoteParagraph() {
        String body = "## 1. 背景\n\n说明。\n\n## 2. 计算口径\n\n**出金比例按自然月计算**，取当月生效的补偿规则。\n\n下一段不受影响。\n";
        RequirementDoc doc = doc("提高出金比例", "markdown", body);
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(commentService.threadViews("W1", "U1", "D1", "C1")).thenReturn(rootWithReplies());
        when(userMapper.selectById("U1")).thenReturn(user("刘恬恬"));
        when(historyMapper.maxVersionNo("D1")).thenReturn(3, 4);
        when(docService.update(anyString(), anyString(), anyString(), any(ReqDocSaveRequest.class)))
                .thenAnswer(inv -> {
                    RequirementDoc saved = doc("提高出金比例", "markdown", "saved");
                    saved.setUpdatedAt(BASE.plusMinutes(1));
                    return saved;
                });

        AiCommentConclusionApplyRequest req = new AiCommentConclusionApplyRequest();
        req.setCommentId("C1");
        req.setConclusion("跨月任务统一按任务创建时间归属。");
        req.setLocation("inline");
        req.setBaseUpdatedAt(BASE.toString());

        AiCommentConclusionApplyResponse res = service.apply("U1", "W1", "D1", req);

        ArgumentCaptor<ReqDocSaveRequest> save = ArgumentCaptor.forClass(ReqDocSaveRequest.class);
        verify(docService).update(eq("U1"), eq("W1"), eq("D1"), save.capture());
        String content = save.getValue().getContent();
        int para = content.indexOf("取当月生效的补偿规则。");
        int block = content.indexOf("hg-conclusion");
        int next = content.indexOf("下一段不受影响。");
        assertTrue(para > 0 && block > para && next > block, "结论块应位于引用段落之后、下一段之前");
        assertTrue(content.contains("**出金比例按自然月计算**，取当月生效的补偿规则。"), "原句与格式保留不动");
        assertFalse(content.contains("## 4. 结论与决策"), "就近写入不再追加文末标题");
        assertTrue(content.contains("hgl-inline"));
        assertTrue(content.contains("来自评论 #C1"));
        assertEquals("inline", res.getLocation());
    }

    @Test
    void applyRejectsStaleVersionUnsupportedFormatAndMissingQuote() {
        RequirementDoc doc = doc("提高出金比例", "markdown", "正文");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);

        AiCommentConclusionApplyRequest req = new AiCommentConclusionApplyRequest();
        req.setCommentId("C1");
        req.setConclusion("结论");
        req.setLocation("end");
        req.setBaseUpdatedAt(BASE.minusMinutes(5).toString());

        AppException stale = assertThrows(AppException.class, () -> service.apply("U1", "W1", "D1", req));
        assertEquals(409, stale.getCode());
        assertTrue(stale.getMessage().contains("重新提炼"));

        RequirementDoc sheet = doc("表格", "sheet", "{}");
        when(docService.getVisible("W1", "U1", "D2")).thenReturn(sheet);
        req.setBaseUpdatedAt(BASE.toString());
        AppException format = assertThrows(AppException.class, () -> service.apply("U1", "W1", "D2", req));
        assertEquals(400, format.getCode());
        assertTrue(format.getMessage().contains("暂不支持写入结论"));

        RequirementDoc markdown = doc("提高出金比例", "markdown", "完全不相关的正文");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(markdown);
        when(commentService.threadViews("W1", "U1", "D1", "C1")).thenReturn(rootWithReplies());
        req.setLocation("inline");
        AppException quote = assertThrows(AppException.class, () -> service.apply("U1", "W1", "D1", req));
        assertEquals(400, quote.getCode());
        assertTrue(quote.getMessage().contains("定位到引用原句"));
        verify(docService, never()).update(anyString(), anyString(), anyString(), any(ReqDocSaveRequest.class));
    }

    // ==================== 撤销 ====================

    @Test
    void undoRemovesBlockAndEmptySectionHeading() {
        String block = AiDocConclusionService.renderBlockHtml("C1-abc", "C1", "结论文字", "end",
                12, "2026-12-15 10:31", "刘恬恬");
        String body = "## 1. 背景\n\n说明\n\n## 2. 结论与决策\n\n" + block + "\n";
        RequirementDoc doc = doc("提高出金比例", "markdown", body);
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(historyMapper.maxVersionNo("D1")).thenReturn(12, 13);
        when(docService.update(anyString(), anyString(), anyString(), any(ReqDocSaveRequest.class)))
                .thenAnswer(inv -> {
                    ReqDocSaveRequest savedReq = inv.getArgument(3);
                    RequirementDoc saved = doc("提高出金比例", "markdown", savedReq.getContent());
                    saved.setUpdatedAt(BASE.plusMinutes(1));
                    return saved;
                });

        AiCommentConclusionUndoRequest req = new AiCommentConclusionUndoRequest();
        req.setBlockId("C1-abc");
        req.setCommentId("C1");
        req.setBaseUpdatedAt(BASE.toString());

        AiCommentConclusionApplyResponse res = service.undo("U1", "W1", "D1", req);

        ArgumentCaptor<ReqDocSaveRequest> save = ArgumentCaptor.forClass(ReqDocSaveRequest.class);
        verify(docService).update(eq("U1"), eq("W1"), eq("D1"), save.capture());
        assertEquals("## 1. 背景\n\n说明\n", save.getValue().getContent(), "撤销后连自动追加且变空的标题一起移除");
        assertTrue(Boolean.TRUE.equals(save.getValue().getForceVersion()));
        assertEquals(13, res.getVersionNo(), "撤销同样记为新版本");
        assertEquals("已撤销写入", res.getMessage());
    }

    @Test
    void undoMissingBlockIsNotFound() {
        RequirementDoc doc = doc("提高出金比例", "markdown", "没有结论块的正文");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        AiCommentConclusionUndoRequest req = new AiCommentConclusionUndoRequest();
        req.setBlockId("C1-abc");
        req.setBaseUpdatedAt(BASE.toString());

        AppException e = assertThrows(AppException.class, () -> service.undo("U1", "W1", "D1", req));
        assertEquals(404, e.getCode());
        verify(docService, never()).update(anyString(), anyString(), anyString(), any(ReqDocSaveRequest.class));
    }

    // ==================== 纯函数：块 HTML / 插入 / 移除 ====================

    @Test
    void blockHtmlEscapesTextAndEncodesMarkersInClasses() {
        String html = AiDocConclusionService.renderBlockHtml("C1-abc", "C1", "交付 <a> & \"确认\"", "end",
                12, "2026-12-15 10:31", "刘恬恬");
        assertTrue(html.contains("class=\"hg-conclusion hgc-C1-abc hgcc-C1 hgl-end\""));
        assertTrue(html.contains("交付 &lt;a&gt; &amp; &quot;确认&quot;"));
        assertFalse(html.contains("<a>"), "结论正文必须转义");
        assertTrue(html.contains("第 12 版 · 2026-12-15 10:31"));
        assertTrue(html.contains("✦ AI 提炼结论"), "结论块徽标明确标示 AI 提炼");
        assertTrue(html.contains("由 AI 基于评论 #C1 的讨论提炼，经 刘恬恬 确认写入"), "脚注同时标明 AI 提炼与人工确认");
        assertTrue(html.contains("hgct-C1"));
    }

    @Test
    void insertEndMarkdownUsesExistingSectionOrNextHeadingNumber() {
        String block = "<div class=\"hg-conclusion\">B</div>";

        String fresh = AiDocConclusionService.insertEndMarkdown("## 1. 背景\n\n内容\n\n## 2. 方案\n\n内容\n", block);
        assertTrue(fresh.contains("## 3. 结论与决策\n\n" + block));

        String existing = AiDocConclusionService.insertEndMarkdown(
                "## 1. 背景\n\n内容\n\n## 4. 结论与决策\n\n已有结论\n\n## 5. 附录\n\n附录内容\n", block);
        assertTrue(existing.contains("已有结论\n\n" + block + "\n\n## 5. 附录"), "已有小节时追加到小节末尾");
        assertFalse(existing.contains("## 5. 结论与决策"));

        String empty = AiDocConclusionService.insertEndMarkdown(null, block);
        assertTrue(empty.startsWith("## 1. 结论与决策\n\n" + block));
    }

    @Test
    void insertInlineMarkdownLocatesQuoteThroughInlineFormattingAndKeepsOriginal() {
        String body = "## 1. 背景\n\n前文。\n\n## 2. 计算口径\n\n**出金比例**按[自然月](https://x)计算，取当月生效的补偿规则。\n换行续写。\n\n## 3. 后续\n\n后文。\n";
        String block = "<div class=\"hg-conclusion\">B</div>";

        String out = AiDocConclusionService.insertInlineMarkdown(body, "出金比例按自然月计算，取当月生效的补偿规则。", block);
        assertNotNull(out);
        int quoteEnd = out.indexOf("换行续写。");
        int inserted = out.indexOf("hg-conclusion");
        int nextSection = out.indexOf("## 3. 后续");
        assertTrue(quoteEnd > 0 && inserted > quoteEnd && nextSection > inserted, "插入到整段之后");
        assertTrue(out.contains("**出金比例**按[自然月](https://x)计算"), "原句与格式原样保留");
        assertNull(AiDocConclusionService.insertInlineMarkdown(body, "正文里没有这句", block));

        String listBody = "- 第一条：出金比例按自然月计算。\n- 第二条：其它说明。\n";
        String listOut = AiDocConclusionService.insertInlineMarkdown(listBody, "出金比例按自然月计算。", block);
        assertNotNull(listOut);
        assertTrue(listOut.indexOf("hg-conclusion") < listOut.indexOf("- 第二条"), "列表项内只插到该项之后");
    }

    @Test
    void insertEndHtmlAndInlineHtmlUseSanitizableMarkup() {
        String block = "<div class=\"hg-conclusion hgc-B hgcc-C1 hgl-end\"><div class=\"hgc-text\">结论</div></div>";

        String end = AiDocConclusionService.insertEndHtml("<h1>1. 背景</h1><p>内容</p>", block);
        assertTrue(end.contains("<h2>2. 结论与决策</h2>\n" + block));

        String html = "<h2>2. 计算口径</h2><p><span>出金比例按自然月计算，取当月生效的补偿规则。</span></p><p>后续段落。</p>";
        String inline = AiDocConclusionService.insertInlineHtml(html, "出金比例按自然月计算，取当月生效的补偿规则。", block);
        assertNotNull(inline);
        int paraClose = inline.indexOf("</p>", inline.indexOf("出金比例"));
        int inserted = inline.indexOf("hg-conclusion");
        int nextPara = inline.indexOf("<p>后续段落。");
        assertTrue(paraClose > 0 && inserted > paraClose && nextPara > inserted, "插在引用段落 </p> 之后");
        assertNull(AiDocConclusionService.insertInlineHtml(html, "不存在的原句", block));
    }

    @Test
    void removeBlockHandlesInlineAndHtmlAndMissing() {
        String block = AiDocConclusionService.renderBlockHtml("C1-abc", "C1", "结论", "inline",
                5, "2026-12-15 10:31", "刘恬恬");
        String md = "前段。\n\n" + block + "\n\n后段。\n";
        assertEquals("前段。\n\n后段。\n", AiDocConclusionService.removeBlock(md, "C1-abc", "markdown"));

        String htmlDoc = "<p>前段</p>\n" + block + "\n<p>后段</p>";
        String removed = AiDocConclusionService.removeBlock(htmlDoc, "C1-abc", "html");
        assertNotNull(removed);
        assertFalse(removed.contains("hg-conclusion"));
        assertTrue(removed.contains("<p>前段</p>") && removed.contains("<p>后段</p>"));

        assertNull(AiDocConclusionService.removeBlock(md, "other-id", "markdown"));
        assertNull(AiDocConclusionService.removeBlock(md, "C1", "markdown"), "前缀相同但边界不符不算命中");
    }

    // ==================== 辅助 ====================

    private static RequirementDoc doc(String title, String format, String content) {
        RequirementDoc d = new RequirementDoc();
        d.setId("D1");
        d.setWorkspaceId("W1");
        d.setTitle(title);
        d.setFormat(format);
        d.setContent(content);
        d.setUpdatedAt(BASE);
        return d;
    }

    private static ReqDocCommentView rootWithReplies() {
        ReqDocCommentView root = comment("C1", "李明", "跨月任务按哪个月算？", false);
        root.setQuoteText("出金比例按自然月计算，取当月生效的补偿规则。");
        root.setCreatedAt(BASE.minusHours(1));
        ReqDocCommentView r1 = comment("C2", "王琳", "同意按创建时间，和现在对账口径一致。", false);
        r1.setParentId("C1");
        r1.setCreatedAt(BASE.minusMinutes(30));
        ReqDocCommentView r2 = comment("C3", "陈默", "接口不变，没问题。", false);
        r2.setParentId("C1");
        r2.setCreatedAt(BASE.minusMinutes(10));
        List<ReqDocCommentView> replies = new ArrayList<ReqDocCommentView>(Arrays.asList(r1, r2));
        root.setReplies(replies);
        return root;
    }

    private static ReqDocCommentView comment(String id, String user, String content, boolean resolved) {
        ReqDocCommentView v = new ReqDocCommentView();
        v.setId(id);
        v.setUserName(user);
        v.setContent(content);
        v.setResolved(resolved);
        return v;
    }

    private static AiClient.Reply reply(String content) {
        AiClient.Reply r = new AiClient.Reply();
        r.content = content;
        r.model = "m";
        r.promptTokens = 3;
        r.completionTokens = 4;
        return r;
    }

    private static com.hourglass.entity.AppUser user(String name) {
        com.hourglass.entity.AppUser u = new com.hourglass.entity.AppUser();
        u.setId("U1");
        u.setDisplayName(name);
        return u;
    }
}

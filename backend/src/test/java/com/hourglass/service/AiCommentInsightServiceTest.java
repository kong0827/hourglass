package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiCommentSummaryResponse;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.DemandCommentView;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReqDocCommentView;
import com.hourglass.entity.Demand;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Task;
import com.hourglass.entity.TaskComment;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 评论 AI：总结只依据评论、丢弃模型编的评论 id、空结果报错。 */
class AiCommentInsightServiceTest {

    private final RequirementDocService docService = mock(RequirementDocService.class);
    private final RequirementDocCommentService commentService = mock(RequirementDocCommentService.class);
    private final DemandService demandService = mock(DemandService.class);
    private final DemandCommentService demandCommentService = mock(DemandCommentService.class);
    private final TaskQueryService taskQueryService = mock(TaskQueryService.class);
    private final TaskCommentService taskCommentService = mock(TaskCommentService.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);

    private final AiCommentInsightService service = new AiCommentInsightService(
            docService, commentService, demandService, demandCommentService,
            taskQueryService, taskCommentService, configService, client);

    @Test
    void emptyDocumentSkipsModel() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("对账中心"));
        when(commentService.list("W1", "U1", "D1", false, 0, 100))
                .thenReturn(PageResult.<ReqDocCommentView>of(new ArrayList<ReqDocCommentView>(), 0, 0, 100));

        AppException e = assertThrows(AppException.class, () -> service.commentSummary("U1", "W1", "D1"));

        assertEquals(400, e.getCode());
        assertTrue(e.getMessage().contains("还没有评论"));
        verify(client, never()).chat(any(), anyString(), anyString(), anyBoolean());
    }

    @Test
    void summaryKeepsOnlyRealCommentIdsAndUnresolvedSuggestions() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("对账中心"));
        ReqDocCommentView c1 = comment("C1", "李明", "按月对账可行吗", false);
        c1.setReplies(Collections.singletonList(comment("C2", "王琳", "可以，先确认口径", true)));
        when(commentService.list("W1", "U1", "D1", false, 0, 100))
                .thenReturn(PageResult.of(Collections.singletonList(c1), 2, 0, 100));
        when(client.chat(any(), anyString(), anyString(), anyBoolean())).thenReturn(reply(
                "{\"decisions\":[\"采用按月对账\"],"
                        + "\"openIssues\":[{\"text\":\"是否支持跨月\",\"people\":[\"王琳\"]}],"
                        + "\"todos\":[{\"text\":\"补充接口字段\",\"owner\":\"李明\",\"commentId\":\"C1\"},"
                        + "{\"text\":\"写用例\",\"commentId\":\"C9\"}],"
                        + "\"risks\":[\"依赖方接口未定\"],"
                        + "\"suggestions\":[{\"commentId\":\"C1\",\"text\":\"先确认口径再开工\"},"
                        + "{\"commentId\":\"C9\",\"text\":\"编出来的编号\"},"
                        + "{\"commentId\":\"C2\",\"text\":\"已解决不该再建议\"}]}"));

        AiCommentSummaryResponse res = service.commentSummary("U1", "W1", "D1");

        assertEquals("对账中心", res.getDocTitle());
        assertEquals(2, res.getCommentCount());
        assertEquals(1, res.getUnresolvedCount());
        assertFalse(res.isTruncated());
        assertEquals(Arrays.asList("采用按月对账"), res.getDecisions());
        assertEquals("王琳", res.getOpenIssues().get(0).getPeople().get(0));
        assertEquals("C1", res.getTodos().get(0).getCommentId());
        assertEquals("李明", res.getTodos().get(0).getOwner());
        assertNull(res.getTodos().get(1).getCommentId(), "模型编的评论编号必须丢弃");
        assertEquals(1, res.getSuggestions().size());
        assertEquals("C1", res.getSuggestions().get(0).getCommentId());
        assertEquals(7, res.getUsage().getTotalTokens());
    }

    @Test
    void tooManyCommentsAreTruncatedInPrompt() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("对账中心"));
        List<ReqDocCommentView> many = new ArrayList<ReqDocCommentView>();
        for (int i = 0; i < AiCommentInsightService.MAX_COMMENTS + 1; i++) {
            many.add(comment("C" + i, "李明", "第 " + i + " 条", false));
        }
        when(commentService.list("W1", "U1", "D1", false, 0, 100))
                .thenReturn(PageResult.of(many, many.size(), 0, 100));
        when(client.chat(any(), anyString(), anyString(), anyBoolean()))
                .thenReturn(reply("{\"decisions\":[\"继续讨论\"],\"openIssues\":[],\"todos\":[],\"risks\":[]}"));

        AiCommentSummaryResponse res = service.commentSummary("U1", "W1", "D1");

        assertTrue(res.isTruncated());
        assertEquals(AiCommentInsightService.MAX_COMMENTS, res.getCommentCount());
        ArgumentCaptor<String> user = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(), anyString(), user.capture(), eq(true));
        assertTrue(user.getValue().contains("只取了最近一部分"));
    }

    @Test
    void invalidJsonFallsBackToPlainText() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("对账中心"));
        when(commentService.list("W1", "U1", "D1", false, 0, 100))
                .thenReturn(PageResult.of(Collections.singletonList(comment("C1", "李明", "先确认口径", false)), 1, 0, 100));
        when(client.chat(any(), anyString(), anyString(), anyBoolean()))
                .thenReturn(reply("先确认口径\n再补字段"));

        AiCommentSummaryResponse res = service.commentSummary("U1", "W1", "D1");

        assertEquals(Arrays.asList("先确认口径", "再补字段"), res.getDecisions());
        assertTrue(res.getTodos().isEmpty());
    }

    @Test
    void instructionIsPassedCleanedAndTruncated() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("对账中心"));
        when(commentService.list("W1", "U1", "D1", false, 0, 100))
                .thenReturn(PageResult.of(Collections.singletonList(comment("C1", "李明", "先确认口径", false)), 1, 0, 100));
        when(client.chat(any(), anyString(), anyString(), anyBoolean()))
                .thenReturn(reply("{\"decisions\":[\"继续讨论\"],\"openIssues\":[],\"todos\":[],\"risks\":[]}"));

        StringBuilder longReq = new StringBuilder("结论更短\n\t待办按负责人分组 ");
        while (longReq.length() < AiCommentInsightService.MAX_INSTRUCTION + 30) {
            longReq.append('补');
        }
        service.commentSummary("U1", "W1", "D1", longReq.toString());

        ArgumentCaptor<String> user = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(), anyString(), user.capture(), eq(true));
        assertTrue(user.getValue().contains("本次补充要求"));
        assertTrue(user.getValue().contains("结论更短 待办按负责人分组"), "换行与制表符压成单个空格");
        assertFalse(user.getValue().contains("\t"));
        int at = user.getValue().indexOf("本次补充要求");
        String tail = user.getValue().substring(at);
        assertEquals(AiCommentInsightService.MAX_INSTRUCTION, countCodePoints(tail.split("\n\n请输出总结 JSON")[0].split("\n", 2)[1]));
    }

    @Test
    void blankInstructionKeepsPromptUnchanged() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("对账中心"));
        when(commentService.list("W1", "U1", "D1", false, 0, 100))
                .thenReturn(PageResult.of(Collections.singletonList(comment("C1", "李明", "先确认口径", false)), 1, 0, 100));
        when(client.chat(any(), anyString(), anyString(), anyBoolean()))
                .thenReturn(reply("{\"decisions\":[\"继续讨论\"],\"openIssues\":[],\"todos\":[],\"risks\":[]}"));

        service.commentSummary("U1", "W1", "D1", "   \n ");

        ArgumentCaptor<String> user = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(), anyString(), user.capture(), eq(true));
        assertFalse(user.getValue().contains("本次补充要求"));
    }

    private static int countCodePoints(String s) {
        return s.codePointCount(0, s.length());
    }

    @Test
    void emptySummaryIsReported() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("对账中心"));
        when(commentService.list("W1", "U1", "D1", false, 0, 100))
                .thenReturn(PageResult.of(Collections.singletonList(comment("C1", "李明", "随便说说", false)), 1, 0, 100));
        when(client.chat(any(), anyString(), anyString(), anyBoolean()))
                .thenReturn(reply("{\"decisions\":[],\"openIssues\":[],\"todos\":[],\"risks\":[],\"suggestions\":[]}"));

        AppException e = assertThrows(AppException.class, () -> service.commentSummary("U1", "W1", "D1"));

        assertEquals(502, e.getCode());
    }

    @Test
    void todoMetadataInsideTextIsRecoveredAndStripped() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("对账中心"));
        ReqDocCommentView c1 = comment("DCMcmp1", "李明", "触发条件再确认一下", false);
        when(commentService.list("W1", "U1", "D1", false, 0, 100))
                .thenReturn(PageResult.of(Collections.singletonList(c1), 1, 0, 100));
        when(client.chat(any(), anyString(), anyString(), anyBoolean())).thenReturn(reply(
                "{\"decisions\":[],\"openIssues\":[],"
                        + "\"todos\":[{\"text\":\"更新企微消息触发条件（owner: 狄兴汪, owner: 蔡秀芬, commentId: #DCMcmp1）\"},"
                        + "{\"text\":\"补充导出模板（commentId: #DCMnosuchid）\",\"owner\":\"owner: 刘恬恬、王磊\"}],"
                        + "\"risks\":[\"依赖方接口未定\"]}"));

        AiCommentSummaryResponse res = service.commentSummary("U1", "W1", "D1");

        AiCommentSummaryResponse.Todo first = res.getTodos().get(0);
        assertEquals("更新企微消息触发条件", first.getText(), "正文里不该留 owner/commentId 原文");
        assertEquals("狄兴汪、蔡秀芬", first.getOwner());
        assertEquals("DCMcmp1", first.getCommentId());
        AiCommentSummaryResponse.Todo second = res.getTodos().get(1);
        assertEquals("补充导出模板", second.getText());
        assertEquals("刘恬恬、王磊", second.getOwner());
        assertNull(second.getCommentId(), "不存在的评论编号不能回填");
    }

    @Test
    void cleanAndCutAreSafeForListsAndEmoji() {
        assertEquals("确认口径", AiCommentInsightService.clean(" - “确认口径” "));
        assertEquals("两个", AiCommentInsightService.cut("两个😀字符", 2));
    }

    @Test
    void demandSummaryUsesResolvedStateAndRealIds() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        Demand d = new Demand();
        d.setId("DM1");
        d.setTitle("对账中心");
        when(demandService.getVisible("W1", "U1", "DM1")).thenReturn(d);
        DemandCommentView c1 = demandComment("DC1", "李明", "按月还是按季", false);
        c1.setReplies(Collections.singletonList(demandComment("DC2", "王琳", "按月", true)));
        when(demandCommentService.list("W1", "U1", "DM1", false, 0, 100))
                .thenReturn(PageResult.of(Collections.singletonList(c1), 2, 0, 100));
        when(client.chat(any(), anyString(), anyString(), anyBoolean())).thenReturn(reply(
                "{\"decisions\":[\"按月对账\"],\"todos\":[{\"text\":\"补口径\",\"commentId\":\"DC1\"}],"
                        + "\"suggestions\":[{\"commentId\":\"DC1\",\"text\":\"先对齐口径\"},"
                        + "{\"commentId\":\"DC2\",\"text\":\"已解决\"}]}"));

        AiCommentSummaryResponse res = service.demandSummary("U1", "W1", "DM1");

        assertEquals("demand", res.getTargetKind());
        assertEquals("DM1", res.getTargetId());
        assertNull(res.getDocId());
        assertTrue(res.isSupportsResolve());
        assertEquals(1, res.getUnresolvedCount());
        assertEquals("DC1", res.getTodos().get(0).getCommentId());
        assertEquals(1, res.getSuggestions().size());
        ArgumentCaptor<String> user = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(), anyString(), user.capture(), eq(true));
        assertTrue(user.getValue().startsWith("需求标题：对账中心"));
    }

    @Test
    void taskSummaryTreatsAllCommentsAsOpenAndKeepsAttachmentNoise() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        Task t = new Task();
        t.setId("T1");
        t.setTitle("导出对账单");
        when(taskQueryService.forDeepLink("U1", "T1")).thenReturn(t);
        TaskComment c = new TaskComment();
        c.setId(101L);
        c.setAuthorName("李明");
        c.setCurrentAuthorName("李明（产品）");
        c.setContent("页脚要带公司名");
        when(taskCommentService.list("W1", "U1", "T1", 0, 100))
                .thenReturn(PageResult.of(Collections.singletonList(c), 1, 0, 100));
        when(client.chat(any(), anyString(), anyString(), anyBoolean())).thenReturn(reply(
                "{\"decisions\":[\"页脚带公司名\"],\"todos\":[{\"text\":\"改模板\",\"commentId\":\"101\"}]}"));

        AiCommentSummaryResponse res = service.taskSummary("U1", "W1", "T1");

        assertEquals("task", res.getTargetKind());
        assertEquals("导出对账单", res.getTargetTitle());
        assertFalse(res.isSupportsResolve());
        assertEquals(0, res.getUnresolvedCount());
        assertEquals(1, res.getCommentCount());
        assertTrue(res.getSuggestions().isEmpty());
        ArgumentCaptor<String> user = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(), anyString(), user.capture(), eq(true));
        assertTrue(user.getValue().contains("李明（产品）"));
        assertTrue(user.getValue().startsWith("工作项标题：导出对账单"));
        assertFalse(user.getValue().contains("未解决"));
    }

    @Test
    void taskSummaryRejectsInvisibleTask() {
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(taskQueryService.forDeepLink("U1", "T9")).thenReturn(null);

        AppException e = assertThrows(AppException.class, () -> service.taskSummary("U1", "W1", "T9"));

        assertEquals(404, e.getCode());
        verify(client, never()).chat(any(), anyString(), anyString(), anyBoolean());
    }

    private static DemandCommentView demandComment(String id, String user, String content, boolean resolved) {
        DemandCommentView v = new DemandCommentView();
        v.setId(id);
        v.setUserName(user);
        v.setContent(content);
        v.setResolved(resolved);
        return v;
    }

    private static RequirementDoc doc(String title) {
        RequirementDoc d = new RequirementDoc();
        d.setId("D1");
        d.setTitle(title);
        return d;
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
}

package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiCommentSummaryResponse;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReqDocCommentView;
import com.hourglass.entity.RequirementDoc;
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
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);

    private final AiCommentInsightService service =
            new AiCommentInsightService(docService, commentService, configService, client);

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
    void cleanAndCutAreSafeForListsAndEmoji() {
        assertEquals("确认口径", AiCommentInsightService.clean(" - “确认口径” "));
        assertEquals("两个", AiCommentInsightService.cut("两个😀字符", 2));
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

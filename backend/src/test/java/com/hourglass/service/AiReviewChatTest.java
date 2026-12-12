package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiReviewChatRequest;
import com.hourglass.dto.AiReviewChatResponse;
import com.hourglass.dto.ReviewResponse;
import com.hourglass.dto.ReviewTeamMemberItem;
import com.hourglass.dto.ReviewTeamMemberPage;
import com.hourglass.dto.ReviewTeamResponse;
import com.hourglass.entity.Category;
import com.hourglass.entity.Task;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 周期回顾 AI 对话：事实拼装、成员聚焦、无数据不调模型、历史压平。 */
class AiReviewChatTest {

    private final ReviewService reviewService = mock(ReviewService.class);
    private final ReviewTeamService reviewTeamService = mock(ReviewTeamService.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);
    private final WorkspaceMetaCache metaCache = mock(WorkspaceMetaCache.class);

    private final AiReviewService service = new AiReviewService(reviewService, reviewTeamService,
            configService, client, metaCache);

    @Test
    void teamSummaryFeedsFactsAndHonorsAdjustment() {
        when(reviewTeamService.team(any(), any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(sample());
        reply("## 整体进展\n完成 5 个工作项。");

        AiReviewChatRequest req = new AiReviewChatRequest();
        req.setScope("team");
        req.setPeriod("week");
        req.setMessage("再简短些");
        AiReviewChatResponse res = service.chat("U1", "W1", req);

        assertEquals("## 整体进展\n完成 5 个工作项。", res.getReply());
        assertEquals("上周", res.getLabel());
        assertEquals(5, res.getSuggestions().size());
        assertEquals("test-model", res.getUsage().getModel());

        String prompt = promptCaptor().getValue();
        assertTrue(prompt.contains("成员（快照与本期事件）："), prompt);
        assertTrue(prompt.contains("张三"), prompt);
        assertTrue(prompt.contains("完成工作项 5（上期 3）"), prompt);
        assertTrue(prompt.contains("本轮要求：再简短些"), prompt);
    }

    @Test
    void memberSummaryIncludesFourTabs() {
        when(reviewTeamService.team(any(), any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(sample());
        when(reviewTeamService.member(any(), any(), any(), any(), any(), any(), any(), any(),
                eq("M1"), eq("done"), eq(0), eq(8))).thenReturn(page("done", 3, 2, 1, 90));
        when(reviewTeamService.member(any(), any(), any(), any(), any(), any(), any(), any(),
                eq("M1"), eq("open"), eq(0), eq(8))).thenReturn(page("open", 3, 2, 0, 90));
        when(reviewTeamService.member(any(), any(), any(), any(), any(), any(), any(), any(),
                eq("M1"), eq("risk"), eq(0), eq(8))).thenReturn(page("risk", 3, 2, 1, 90));
        when(reviewTeamService.member(any(), any(), any(), any(), any(), any(), any(), any(),
                eq("M1"), eq("hours"), eq(0), eq(8))).thenReturn(page("hours", 3, 2, 0, 90));
        reply("张三本周完成 3 项。");

        AiReviewChatRequest req = new AiReviewChatRequest();
        req.setScope("team");
        req.setMemberUserId("M1");
        AiReviewChatResponse res = service.chat("U1", "W1", req);

        assertEquals("张三", res.getMemberName());
        assertEquals(4, res.getSuggestions().size());
        String prompt = promptCaptor().getValue();
        assertTrue(prompt.contains("复盘对象：张三"), prompt);
        assertTrue(prompt.contains("本期完成（共 2 项）"), prompt);
        assertTrue(prompt.contains("当前在手（共 2 项）"), prompt);
        assertTrue(prompt.contains("风险与阻塞（共 2 项）"), prompt);
        assertTrue(prompt.contains("工时记录（共 2 项）"), prompt);
        assertTrue(prompt.contains("本期完成 3 项（上期 1）"), prompt);
    }

    @Test
    void emptyPeriodSkipsModel() {
        when(reviewTeamService.team(any(), any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(new ReviewTeamResponse());

        AiReviewChatRequest req = new AiReviewChatRequest();
        req.setScope("team");
        AiReviewChatResponse res = service.chat("U1", "W1", req);

        assertTrue(res.getReply().contains("没有新增"), res.getReply());
        assertTrue(res.getUsage() == null);
        assertFalse(res.getSuggestions().isEmpty());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    @Test
    void personalScopeUsesReviewService() {
        when(metaCache.categories(eq("W1"))).thenReturn(new ArrayList<Category>());
        when(reviewService.review(any(), any(), any(), any(), any(), any(), any(), any(), eq(true)))
                .thenReturn(personal());
        reply("我本周完成 1 项。");

        AiReviewChatRequest req = new AiReviewChatRequest();
        req.setScope("me");
        AiReviewChatResponse res = service.chat("U1", "W1", req);

        assertEquals("我本周完成 1 项。", res.getReply());
        verify(reviewTeamService, never()).team(any(), any(), any(), any(), any(), any(), any(), any(), any());
        String prompt = promptCaptor().getValue();
        assertTrue(prompt.contains("周期：上周"), prompt);
        assertTrue(prompt.contains("已完成（共 1 项）"), prompt);
        assertTrue(prompt.contains("登录改造"), prompt);
    }

    @Test
    void historyKeepsLatestTurnsAndTruncates() {
        when(reviewTeamService.team(any(), any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(sample());
        reply("好的。");

        AiReviewChatRequest req = new AiReviewChatRequest();
        req.setScope("team");
        List<AiReviewChatRequest.Turn> turns = new ArrayList<AiReviewChatRequest.Turn>();
        for (int i = 0; i < 10; i++) {
            AiReviewChatRequest.Turn t = new AiReviewChatRequest.Turn();
            t.setRole(i % 2 == 0 ? "user" : "assistant");
            t.setContent("OLD-TURN-" + i + longText(i == 9));
            turns.add(t);
        }
        req.setHistory(turns);
        service.chat("U1", "W1", req);

        String prompt = promptCaptor().getValue();
        assertTrue(prompt.contains("最近对话"), prompt);
        assertTrue(prompt.contains("助手："), prompt);
        assertFalse(prompt.contains("OLD-TURN-0"), prompt);
        assertFalse(prompt.contains("OLD-TURN-1"), prompt);
        assertTrue(prompt.contains("OLD-TURN-9"), prompt);
        assertTrue(prompt.contains("…"), prompt);
    }

    private String longText(boolean longOne) {
        if (!longOne) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 500; i++) {
            sb.append("长");
        }
        return sb.toString();
    }

    private ArgumentCaptor<String> promptCaptor() {
        ArgumentCaptor<String> user = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), user.capture(), anyBoolean());
        return user;
    }

    private ReviewTeamMemberPage page(String tab, int done, int open, int risk, int minutes) {
        ReviewTeamMemberPage p = new ReviewTeamMemberPage();
        p.setUserId("M1");
        p.setName("张三");
        p.setRoleTitle("后端");
        p.setTab(tab);
        p.setLabel("上周");
        p.setPrevLabel("上上周");
        p.setRangeLabel("12-01 — 12-07");
        p.setWeekStart("2026-12-01");
        p.setWeekEnd("2026-12-07");
        p.setDone(done);
        p.setOpen(open);
        p.setOverdue(risk);
        p.setBlocked(0);
        p.setMinutes(minutes);
        p.setPrevDone(1);
        p.setPrevMinutes(60);
        p.setTotal(2);
        p.getItems().add(item("完成登录改造"));
        p.getItems().add(item("修复支付回调"));
        return p;
    }

    private ReviewTeamMemberItem item(String title) {
        ReviewTeamMemberItem it = new ReviewTeamMemberItem();
        it.setId(title);
        it.setTitle(title);
        it.setProjectName("沙漏");
        it.setAt("12-05");
        it.setMinutes(45);
        return it;
    }

    private ReviewResponse personal() {
        ReviewResponse d = new ReviewResponse();
        d.setLabel("上周");
        d.setWeekStart("2026-12-01");
        d.setWeekEnd("2026-12-07");
        d.setRangeLabel("12-01 — 12-07");
        d.setStats(new ReviewResponse.Stats());
        d.getStats().setDone(1);
        Task t = new Task();
        t.setTitle("登录改造");
        t.setOwner("我");
        t.setCompletedAt(LocalDateTime.of(2026, 12, 5, 10, 0));
        t.setDueDate(LocalDate.of(2026, 12, 6));
        d.getCompleted().add(t);
        return d;
    }

    private ReviewTeamResponse sample() {
        ReviewTeamResponse d = new ReviewTeamResponse();
        d.setOffset(-1);
        d.setLabel("上周");
        d.setWeekStart("2026-12-01");
        d.setWeekEnd("2026-12-07");
        d.setPrevLabel("上上周");
        d.setRangeLabel("12-01 — 12-07");
        ReviewTeamResponse.Demands dm = new ReviewTeamResponse.Demands();
        dm.setCreated(3);
        dm.setCompleted(2);
        dm.setReleased(1);
        ReviewTeamResponse.Work w = new ReviewTeamResponse.Work();
        w.setCreated(8);
        w.setCompleted(5);
        w.setTransitionEvents(11);
        w.setTransitionItems(6);
        ReviewTeamResponse.Tests t = new ReviewTeamResponse.Tests();
        t.setNewCases(9);
        t.setRuns(12);
        t.setPassRate(83);
        t.setFailed(2);
        t.setNewDefects(3);
        t.setFixed(2);
        t.setPendingRetest(1);
        ReviewTeamResponse.DocSummary doc = new ReviewTeamResponse.DocSummary();
        doc.setCreated(4);
        doc.setUpdated(7);
        doc.setPublished(2);
        doc.setDraftBacklog(3);
        d.getStats().setDemands(dm);
        d.getStats().setWorkItems(w);
        d.getStats().setTests(t);
        d.getStats().setDocs(doc);

        d.getPace().setMinutes(600);
        d.getPace().setDueTotal(6);
        d.getPace().setDueOnTime(4);
        d.getPace().setDueLate(2);
        d.getPace().setDueRate(67);
        d.getPace().setTestPlanTotal(2);
        d.getPace().setTestPlanDone(1);

        ReviewTeamResponse.Risks r = d.getRisks();
        r.setOverdue(2);
        r.setBlocked(1);
        r.setP0(1);
        r.setPendingRelease(1);
        r.setTestPlanOverdue(1);
        r.setNextRange("12-08 — 12-14");

        ReviewTeamResponse.Compare c = d.getCompare();
        c.setCompleted(5);
        c.setPrevCompleted(3);
        c.setDemandCompleted(2);
        c.setPrevDemandCompleted(1);
        c.setMinutes(600);
        c.setPrevMinutes(480);
        c.setOnTimeRate(67);
        c.setPrevOnTimeRate(50);

        ReviewTeamResponse.MemberRow m = new ReviewTeamResponse.MemberRow();
        m.setUserId("M1");
        m.setName("张三");
        m.setRoleTitle("后端");
        m.setDone(3);
        m.setCreated(4);
        m.setStarted(2);
        m.setOpen(5);
        m.setMinutes(240);
        m.setOverdue(1);
        m.setBlocked(1);
        d.setMembers(Collections.singletonList(m));
        return d;
    }

    private void reply(String content) {
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        AiClient.Reply r = new AiClient.Reply();
        r.content = content;
        r.model = "test-model";
        r.promptTokens = 4;
        r.completionTokens = 2;
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean())).thenReturn(r);
    }
}

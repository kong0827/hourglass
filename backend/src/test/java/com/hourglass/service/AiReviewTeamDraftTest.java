package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiTeamDraftResponse;
import com.hourglass.dto.ReviewTeamResponse;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 团队周回顾 AI 起草：事实拼装、JSON 解析与"无数据不调模型"。 */
class AiReviewTeamDraftTest {

    private final ReviewService reviewService = mock(ReviewService.class);
    private final ReviewTeamService reviewTeamService = mock(ReviewTeamService.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);
    private final WorkspaceMetaCache metaCache = mock(WorkspaceMetaCache.class);

    private final AiReviewService service = new AiReviewService(reviewService, reviewTeamService,
            configService, client, metaCache);

    @Test
    void draftParsesFencedJsonAndCountsSource() {
        when(reviewTeamService.team("W1", "U1", null, -1, "all")).thenReturn(sample());
        reply("```json\n{\"summary\":\"- 完成 5 个工作项\\n- 通过率 83%\","
                + "\"nextFocus\":\"- 回归 1 个待测缺陷\\n- 关注 2 项逾期\"}\n```");

        AiTeamDraftResponse res = service.teamDraft("U1", "W1", null, null);

        assertEquals("- 完成 5 个工作项\n- 通过率 83%", res.getSummary());
        assertEquals("- 回归 1 个待测缺陷\n- 关注 2 项逾期", res.getNextFocus());
        assertEquals("上周", res.getLabel());
        assertEquals(3 + 8, res.getSource().getCreated());
        assertEquals(2 + 5, res.getSource().getCompleted());
        assertEquals(11, res.getSource().getTransitions());
        assertEquals(12, res.getSource().getTests());
        assertEquals(4 + 7, res.getSource().getDocs());
        assertTrue(res.getSource().getRisks() >= 5);
        assertTrue(res.getSource().getChars() > 0);
        assertEquals("test-model", res.getUsage().getModel());
    }

    @Test
    void factsCarryTeamNumbers() {
        String facts = service.buildTeamFacts(sample());
        assertTrue(facts.contains("新增 8 个"), facts);
        assertTrue(facts.contains("流转 11 次"), facts);
        assertTrue(facts.contains("执行 12 次"), facts);
        assertTrue(facts.contains("草稿积压 3 篇"), facts);
        assertTrue(facts.contains("逾期 2 项"), facts);
        assertTrue(facts.contains("下周（12-08 — 12-14）"), facts);
    }

    @Test
    void noDataSkipsModel() {
        when(reviewTeamService.team("W1", "U1", null, -1, "all")).thenReturn(empty());

        AppException e = assertThrows(AppException.class, () -> service.teamDraft("U1", "W1", null, null));
        assertEquals(400, e.getCode());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    @Test
    void invalidJsonIsRejected() {
        when(reviewTeamService.team("W1", "U1", null, -1, "all")).thenReturn(sample());
        reply("这不是 JSON");

        AppException e = assertThrows(AppException.class, () -> service.teamDraft("U1", "W1", null, null));
        assertEquals(502, e.getCode());
    }

    private ReviewTeamResponse sample() {
        ReviewTeamResponse d = new ReviewTeamResponse();
        d.setWeekOffset(-1);
        d.setLabel("上周");
        d.setWeekStart("2026-12-01");
        d.setWeekEnd("2026-12-07");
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

        ReviewTeamResponse.Pace p = d.getPace();
        p.setDueTotal(6);
        p.setDueOnTime(4);
        p.setDueLate(2);
        p.setDueRate(67);
        p.setTestPlanTotal(2);
        p.setTestPlanDone(1);

        ReviewTeamResponse.Risks r = d.getRisks();
        r.setOverdue(2);
        r.setBlocked(1);
        r.setP0(1);
        r.setPendingRelease(1);
        r.setReleaseOverdue(0);
        r.setTestPlanOverdue(1);
        r.setNextRange("12-08 — 12-14");
        ReviewTeamResponse.DetailItem it = new ReviewTeamResponse.DetailItem();
        it.setTitle("登录改造");
        it.setAt("12-09");
        r.getNextItems().add(it);
        return d;
    }

    private ReviewTeamResponse empty() {
        ReviewTeamResponse d = new ReviewTeamResponse();
        d.setLabel("上周");
        d.setWeekStart("2026-12-01");
        d.setWeekEnd("2026-12-07");
        d.setRisks(new ReviewTeamResponse.Risks());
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

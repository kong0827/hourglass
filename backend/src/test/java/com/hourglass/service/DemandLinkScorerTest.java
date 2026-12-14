package com.hourglass.service;

import com.hourglass.dto.DemandCandidateRow;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 工作项 → 需求打分：标题为主、描述小幅修正；排序、截断与 0 分丢弃 */
class DemandLinkScorerTest {

    @Test
    void identicalTitleAndDescriptionScoreOne() {
        assertEquals(1.0, DemandLinkScorer.pairScore(
                "导出对账单", "点击导出后页面无响应", "导出对账单", "点击导出后页面无响应"), 0.0001);
    }

    @Test
    void titleOnlyMatchKeepsTitleWeight() {
        assertEquals(0.85, DemandLinkScorer.pairScore("导出对账单", "", "导出对账单", ""), 0.0001);
    }

    @Test
    void descriptionAloneCannotReachThreshold() {
        double score = DemandLinkScorer.pairScore("导出对账单", "点击导出后页面无响应",
                "登录白屏", "点击导出后页面无响应");
        assertEquals(0.15, score, 0.0001);
    }

    @Test
    void htmlDescriptionComparesByPlainSnippet() {
        assertEquals(1.0, DemandLinkScorer.pairScore("登录后白屏", "<p>点击<b>登录</b>按钮后白屏</p>",
                "登录后白屏", "点击登录按钮后白屏"), 0.0001);
    }

    @Test
    void rankOrdersByScoreDropsZeroAndRespectsLimit() {
        DemandCandidateRow exact = row("D1", "导出对账单");
        DemandCandidateRow close = row("D2", "导出对账单失败");
        DemandCandidateRow unrelated = row("D3", "登录白屏");
        List<DemandLinkScorer.Scored> ranked = DemandLinkScorer.rankTaskToDemands(
                "导出对账单", "", Arrays.asList(close, unrelated, exact), 3);
        assertEquals(2, ranked.size(), "0 分候选不应返回");
        assertEquals("D1", ranked.get(0).getDemand().getId());
        assertEquals("D2", ranked.get(1).getDemand().getId());
        assertTrue(ranked.get(0).getScore() > ranked.get(1).getScore());

        List<DemandLinkScorer.Scored> topOne = DemandLinkScorer.rankTaskToDemands(
                "导出对账单", "", Arrays.asList(close, exact), 1);
        assertEquals(1, topOne.size());
        assertEquals("D1", topOne.get(0).getDemand().getId());
    }

    @Test
    void emptyOrNullPoolReturnsEmpty() {
        assertTrue(DemandLinkScorer.rankTaskToDemands("导出对账单", "", null, 3).isEmpty());
        assertTrue(DemandLinkScorer.rankTaskToDemands("导出对账单", "",
                new ArrayList<DemandCandidateRow>(), 3).isEmpty());
        assertTrue(DemandLinkScorer.rankTaskToDemands("导出对账单", "",
                Arrays.asList(row("D1", "导出对账单")), 0).isEmpty());
    }

    private static DemandCandidateRow row(String id, String title) {
        DemandCandidateRow d = new DemandCandidateRow();
        d.setId(id);
        d.setTitle(title);
        d.setDescription("");
        return d;
    }
}

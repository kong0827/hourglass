package com.hourglass.service;

import com.hourglass.common.SimilarityText;
import com.hourglass.dto.DemandCandidateRow;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * 工作项 → 需求的字面匹配打分：抽屉推荐与关联治理共用同一口径。
 *
 * <p>标题为主（85%）、描述只做小幅修正（15%），描述取纯文本前 300 字。
 * 分数只表示字面重合，不代表语义相同，也不替用户判定归属。
 */
public final class DemandLinkScorer {

    /** 默认最多给 3 个候选：再多就变成噪音 */
    public static final int MAX_CANDIDATES = 3;
    private static final double TITLE_WEIGHT = 0.85;
    private static final double DESC_WEIGHT = 0.15;
    private static final int COMPARE_CHARS = 300;

    private DemandLinkScorer() {
    }

    /** 一条需求与一个工作项的字面相似度（0~1，保留两位小数） */
    public static double pairScore(String demandTitle, String demandDesc,
                                   String taskTitle, String taskDesc) {
        double title = SimilarityText.titleScore(demandTitle, taskTitle);
        String taskDescNorm = SimilarityText.normalize(SimilarityText.plainSnippet(taskDesc, COMPARE_CHARS));
        double desc = taskDescNorm.isEmpty() ? 0 : SimilarityText.dice(taskDescNorm,
                SimilarityText.normalize(SimilarityText.plainSnippet(demandDesc, COMPARE_CHARS)));
        return round(title * TITLE_WEIGHT + desc * DESC_WEIGHT);
    }

    /** 按分数倒序取前 limit 个；0 分的候选不返回 */
    public static List<Scored> rankTaskToDemands(String taskTitle, String taskDescription,
                                                 List<DemandCandidateRow> demands, int limit) {
        List<Scored> scored = new ArrayList<Scored>();
        if (demands == null || limit <= 0) {
            return scored;
        }
        String taskDesc = SimilarityText.normalize(SimilarityText.plainSnippet(taskDescription, COMPARE_CHARS));
        for (DemandCandidateRow d : demands) {
            if (d == null) {
                continue;
            }
            double title = SimilarityText.titleScore(d.getTitle(), taskTitle);
            double desc = taskDesc.isEmpty() ? 0 : SimilarityText.dice(taskDesc,
                    SimilarityText.normalize(SimilarityText.plainSnippet(d.getDescription(), COMPARE_CHARS)));
            double score = round(title * TITLE_WEIGHT + desc * DESC_WEIGHT);
            if (score <= 0) {
                continue;
            }
            scored.add(new Scored(d, score));
        }
        Collections.sort(scored, new Comparator<Scored>() {
            @Override
            public int compare(Scored a, Scored b) {
                return Double.compare(b.getScore(), a.getScore());
            }
        });
        return scored.size() <= limit ? scored : new ArrayList<Scored>(scored.subList(0, limit));
    }

    public static double round(double v) {
        return Math.round(clamp(v) * 100.0) / 100.0;
    }

    private static double clamp(double v) {
        return v < 0 ? 0 : (v > 1 ? 1 : v);
    }

    /** 候选需求与打分的组合，避免调用方各自复制字段 */
    public static final class Scored {
        private final DemandCandidateRow demand;
        private final double score;

        Scored(DemandCandidateRow demand, double score) {
            this.demand = demand;
            this.score = score;
        }

        public DemandCandidateRow getDemand() {
            return demand;
        }

        public double getScore() {
            return score;
        }
    }
}

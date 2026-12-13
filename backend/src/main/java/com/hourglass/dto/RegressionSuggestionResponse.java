package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 智能回归范围推荐：依据版本变更范围、近 90 天失败记录与用例覆盖缺口生成候选。
 *
 * <p>只生成候选，不自动写入计划；勾选后由人工确认加入。
 */
@Data
public class RegressionSuggestionResponse {

    private String planId;
    private String planName;
    private String reqId;
    private String versionId;
    private String versionName;
    private String generatedAt;

    /** 变更直连：版本工作项 → 用例 */
    private List<RegressionCaseRow> direct = new ArrayList<RegressionCaseRow>();
    /** 同模块历史失败：与版本工作项同一目录下、近 90 天失败过、且不在当前计划 */
    private List<RegressionCaseRow> failed = new ArrayList<RegressionCaseRow>();
    /** 覆盖缺口：版本需求没有任何用例（不直接加入计划，先补用例） */
    private List<RegressionDemandRow> gaps = new ArrayList<RegressionDemandRow>();

    private Counts counts = new Counts();
    private Coverage coverage = new Coverage();
    private List<String> notes = new ArrayList<String>();

    @Data
    public static class Counts {
        private int direct;
        private int failed;
        private int gaps;
        private int total;
        private int already;
    }

    @Data
    public static class Coverage {
        private int demands;
        private int covered;
        private int missing;
    }
}

package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 项目用例执行概览：按每个用例最近一次执行结果统计 */
@Data
public class CaseStatsView {

    private int total;
    private int passed;
    private int failed;
    private int blocked;
    /** 跳过/不适用：本次不执行的用例，不计入通过率分母 */
    private int skipped;
    private int untested;
    /** 已执行用例里最早 / 最晚的一次执行时间：说明「每用例最近一次」可能跨轮次 */
    private LocalDateTime latestAtMin;
    private LocalDateTime latestAtMax;
    /** 已执行但最近一次执行早于 30 天的用例数（不含从未执行） */
    private int stale30;
}

package com.hourglass.dto;

import lombok.Data;

/** 需求覆盖率汇总：按需求池需求统计「有用例 / 已执行 / 全通过」，服务端聚合一并返回。 */
@Data
public class CaseCoverageSummary {

    /** 需求总数（不含未关联需求的用例汇总行） */
    private int total;
    /** 至少有一条用例的需求数 */
    private int covered;
    /** 至少执行过一次（通过/失败/阻塞/跳过）的需求数 */
    private int executed;
    /** 全部用例均已执行且无失败/阻塞的需求数 */
    private int verified;
    /** covered / total 的百分比取整 */
    private int pct;

    public void normalize() {
        pct = total > 0 ? Math.round(covered * 100.0f / total) : 0;
    }
}

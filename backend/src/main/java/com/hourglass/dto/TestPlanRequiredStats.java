package com.hourglass.dto;

import lombok.Data;

/** 单个测试计划内「发布必测」用例的结果分布：报告证据区只读汇总。 */
@Data
public class TestPlanRequiredStats {

    private int total;
    private int passed;
    /** 失败 + 阻塞 */
    private int failed;
    /** 未执行 + 跳过 */
    private int untested;
}

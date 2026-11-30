package com.hourglass.dto;

import lombok.Data;

/** 用例有效性：在「最近一轮结果」概览之上补充转缺陷与陈旧用例，衡量用例是否真正在发现问题。 */
@Data
public class CaseEffectivenessView {

    private int total;
    /** 已执行 = 最近一轮有结果（通过/失败/阻塞/跳过） */
    private int executed;
    private int untested;
    private int passed;
    private int failed;
    private int blocked;
    private int skipped;
    /** 曾转出过缺陷的用例数（按执行流水 bug_task_id 去重） */
    private int caseWithBug;
    /** 缺陷转出次数（失败执行里每次转缺陷记一次） */
    private int bugRuns;
    /** 长期未执行：从未执行，或最近执行早于 90 天 */
    private int stale;
}

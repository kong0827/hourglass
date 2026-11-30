package com.hourglass.dto;

import lombok.Data;

/** 计划详情的「按执行人」进度：一次聚合出每人分到的用例与执行结果 */
@Data
public class PlanAssigneeStat {

    private String assigneeUserId;
    private String assignee;
    private int total;
    private int executed;
    private int passed;
    private int failed;
    private int blocked;
    private int skipped;
}

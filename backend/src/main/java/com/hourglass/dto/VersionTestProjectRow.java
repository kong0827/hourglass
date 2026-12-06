package com.hourglass.dto;

import lombok.Data;

/** 版本测试编排：按覆盖项目汇总测试范围与关联计划，供「一键为缺计划的覆盖项目建计划」。 */
@Data
public class VersionTestProjectRow {

    private String projectId;
    private String projectName;
    /** 当前用户可见的版本工作项数量 */
    private int taskCount;
    private int inQueue;
    private int tested;
    private int dev;
    /** 关联到本版本的测试计划数（含草稿） */
    private int planCount;
    private int caseCount;
    private int requiredCount;
    /** 已有计划时优先打开的最近一个 */
    private String firstPlanId;
    /** 版本范围内本项目工作项已关联的用例数（决定是否还有可带入内容） */
    private int candidateCount;
    /** 当前用户对项目有建/管测试计划权限 */
    private Boolean canCreate;
}

package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 版本详情「测试」页签的首屏聚合：范围与计数、提测单、计划与通知候选。 */
@Data
public class VersionTestOverviewResponse {

    private String versionId;
    private String versionName;
    private String versionStatus;
    private String reqId;
    private String currentUserId;
    /** 版本可发起提测：计划中/开发中且内容未冻结 */
    private Boolean canSubmit;
    private List<VersionTestTaskRow> tasks = new ArrayList<VersionTestTaskRow>();
    private int total;
    private int inQueue;
    private int tested;
    private int dev;
    /** 计划内用例总数（关联用例 · 计划内） */
    private int caseTotal;
    private int requiredCount;
    private List<TestPlanView> plans = new ArrayList<TestPlanView>();
    /** 覆盖项目测试编排：按项目汇总范围与计划，缺计划的覆盖项目可一键补建 */
    private List<VersionTestProjectRow> projects = new ArrayList<VersionTestProjectRow>();
    /** 最近 20 轮，轮次倒序 */
    private List<VersionTestSubmissionView> submissions = new ArrayList<VersionTestSubmissionView>();
    private List<VersionTestMemberOption> members = new ArrayList<VersionTestMemberOption>();
}

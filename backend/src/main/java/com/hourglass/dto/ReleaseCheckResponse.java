package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * 发布检查：按项目策略把必测用例与需求/工作项覆盖折算成阻断与提醒。
 *
 * <p>检查是只读推导：不修改用例、计划或任务（动态分组会按规则自愈成员引用）。确认发布时同一口径的结论会冻结进
 * version_release.plan_snapshot.testEvidence，历史记录不随之后的结果变化。
 */
@Data
public class ReleaseCheckResponse {

    private String versionId;
    private String planId;
    private Long planRevision;
    /** strict / standard / loose */
    private String policy;
    /** pass 通过 / warn 有提醒 / block 有阻断 */
    private String verdict;

    private List<String> blockers = new ArrayList<String>();
    private List<String> reminders = new ArrayList<String>();

    private Integer caseTotal;
    private Integer caseExecuted;
    private Integer casePassed;
    private Integer caseFailed;
    private Integer caseBlocked;
    private Integer caseSkipped;
    private Integer caseUntested;

    private Integer requiredTotal;
    private Integer requiredPassed;
    private Integer requiredFailed;
    private Integer requiredUntested;

    /** 需求级覆盖：至少一条用例关联该需求 */
    private Integer demandsTotal;
    private Integer demandsCovered;
    /** 工作项级覆盖：至少一条用例明确验证该工作项 */
    private Integer workItemsTotal;
    private Integer workItemsCovered;

    /** 版本范围内未关闭的缺陷（不限严重程度） */
    private Integer defectOpen;
    /** 未关闭的致命/严重缺陷；strict 策略下所有未关闭缺陷都进入阻断判定 */
    private Integer defectBlocking;
    /** 按严重程度排序的需处理缺陷，最多 20 条，供清单直接展示 */
    private List<ReleaseCheckDefect> blockingDefects = new ArrayList<ReleaseCheckDefect>();

    private List<ReleaseCheckCase> requiredFailures = new ArrayList<ReleaseCheckCase>();
    private List<ReleaseCheckCase> requiredUnexecuted = new ArrayList<ReleaseCheckCase>();
    /** 计划内需求范围（由计划用例主需求派生） */
    private List<String> demandTitles = new ArrayList<String>();

    /**
     * 团队共享用例分组的结果分布（id / name / kind / total / passed / failed / blocked / skipped / untested）。
     * 个人与指定成员分组不进证据，否则同一版本两个人算出的数字会不一致；只呈现，不参与阻断判定。
     */
    private List<java.util.Map<String, Object>> caseSets = new ArrayList<java.util.Map<String, Object>>();

    /** CI / 自动化测试回传汇总：只取每个套件的最近一次结果，不参与阻断判定，仅呈现在发布证据里 */
    private Integer ciSuiteCount;
    private Integer ciTestTotal;
    private Integer ciTestPassed;
    private Integer ciTestFailed;
    private Integer ciTestSkipped;
    private String ciLatestAt;
    private List<java.util.Map<String, Object>> ciSuites = new ArrayList<java.util.Map<String, Object>>();

    private LocalDateTime checkedAt;
}

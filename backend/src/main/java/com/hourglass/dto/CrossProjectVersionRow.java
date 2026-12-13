package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/** 跨项目版本清单：可见项目下的版本、工作项数、需求覆盖、下一计划与管理权限。 */
@Data
public class CrossProjectVersionRow {
    private String reqId;
    private String projectName;
    private String versionId;
    private String versionName;
    private String versionStatus;
    private LocalDate startDate;
    private LocalDate targetDate;
    private LocalDateTime releasedAt;
    private LocalDateTime updatedAt;
    /** 创建时间：集级版本列表默认按它倒序，编辑版本不改变位置 */
    private LocalDateTime createdAt;
    /** 项目负责人显示名：版本本身没有负责人字段，列表沿用所属项目负责人。 */
    private String ownerName;
    private Integer taskCount;
    /** 同口径已完成工作项数（board_column='done'），计划向导按版本显示「已完成/总数」。 */
    private Integer doneTaskCount;
    /** 未完成且没估时的工作项数：用来生成「N 项工作项未估时」待办。 */
    private Integer unestimatedTaskCount;
    /** 未关闭/未驳回/未取消的目标需求数，与需求覆盖分母同口径。 */
    private Integer demandCount;
    /** 至少有一条用例的需求数，与发布检查的需求级覆盖同口径。 */
    private Integer coveredDemandCount;
    private LocalDateTime nextPlanAt;
    private String nextPlanEnvironment;
    private String nextPlanStatus;
    private Integer productionSuccessCount;
    private Integer stagingSuccessCount;
    private LocalDate latestReleaseDate;
    /** 交付说明四个对外表述（摘要/变更/缺陷/验收）全部确认过：列表只用它决定是否露「交付说明已确认」。 */
    private Boolean deliveryConfirmed;
    private Boolean canManage;
    /** 系统自动汇总的待办条数：前端只展示数量，明细仍进版本详情。 */
    private Integer todoCount;
    /** 最近一轮版本级提测：未发起过轮次为 0，接收进度只做追溯与催办，不参与发布卡点。 */
    private Integer testRoundNo;
    private String testSubmissionNo;
    private Integer testRecipientCount;
    private Integer testReceivedCount;
    /** 提测阶段：UNSUBMITTED/SUBMITTED/TESTING/REGRESSION_PENDING/TEST_DONE，由最近一轮提测与最新测试计划派生。 */
    private String testStage;
    /** 最新测试计划的用例与执行进度：只用于列表副行展示，不参与发布卡点。 */
    private Integer testCaseCount;
    private Integer testExecutedCount;
    private Integer testFailedCount;
    private Integer testBlockedCount;
    /** 覆盖项目与逐项目就绪事实；存量单项目版本回落到自身 reqId。 */
    private List<VersionCoverageView> coverageProjects;
    /** 当前查看者是否已关注该版本（列表星标用）。 */
    private Boolean watching;
}

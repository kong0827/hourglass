package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Max;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * 确认执行：只接受服务端下发的 requestId，草稿以服务端缓存为准。
 *
 * <p>下列字段允许用户在卡片上改选/补填，但每一项都会在服务端按当前用户的可见/可写范围
 * 与目标当前状态重新校验；客户端无法借这些字段越权或指定隐藏目标。
 */
@Data
public class AiAssistantConfirmRequest {

    @NotBlank(message = "缺少草稿凭据")
    @Size(max = 64, message = "草稿凭据不合法")
    private String requestId;

    /** 卡片上改选的项目（创建类）；仍按可写范围重新校验 */
    @Size(max = 32, message = "项目ID不合法")
    private String reqId;

    @Size(max = 80, message = "标题不能超过 80 字")
    private String title;

    @Size(max = 16, message = "缺陷严重度不合法")
    private String severity;

    @Size(max = 4, message = "优先级不合法")
    private String priority;

    /* ---- create_demand ---- */
    @Size(max = 16, message = "需求类型不合法")
    private String itemKind;
    @Size(max = 40, message = "来源不能超过 40 字")
    private String source;
    private LocalDate expectDate;
    /** 提交后要绑定的工作项；仍按可见、同项目与写权限重新校验 */
    @Size(max = 32, message = "工作项ID不合法")
    private String bindTaskId;

    /* ---- create_version ---- */
    /** 版本目标发布日期；名称复用 title，项目复用 reqId */
    private LocalDate targetDate;

    /* ---- demand_action ---- */
    @Size(max = 32, message = "需求ID不合法")
    private String demandId;
    @Size(max = 16, message = "需求动作不合法")
    private String demandAction;
    @Size(max = 500, message = "原因不能超过 500 字")
    private String note;
    @Size(max = 32, message = "版本ID不合法")
    private String versionId;
    private LocalDate plannedStart;
    private LocalDate plannedEnd;

    /* ---- update_task ---- */
    @Size(max = 32, message = "负责人账号ID不合法")
    private String ownerUserId;
    @Size(max = 16, message = "工作项类型不合法")
    private String itemType;
    @Size(max = 32, message = "分类ID不合法")
    private String categoryId;
    private LocalDate startDate;
    private LocalDate dueDate;
    @Size(max = 2000, message = "描述不能超过 2000 字")
    private String description;
    /** 关联需求：须与工作项同项目，确认时按可见范围重新校验 */
    @Size(max = 32, message = "需求ID不合法")
    private String linkDemandId;

    /* ---- update_demand / add_subtask / add_dependency / add_comment / log_time ---- */
    @Size(max = 2000, message = "验收标准不能超过 2000 字")
    private String acceptText;
    /* ---- update_demand 补充字段：分类 / 提出日期 / WSJF / 评审人 ---- */
    private LocalDate proposedDate;
    @Min(value = 0, message = "WSJF 分值不能小于 0")
    @Max(value = 10, message = "WSJF 分值不能大于 10")
    private Integer wsjfBusiness;
    @Min(value = 0, message = "WSJF 分值不能小于 0")
    @Max(value = 10, message = "WSJF 分值不能大于 10")
    private Integer wsjfUrgency;
    @Min(value = 0, message = "WSJF 分值不能小于 0")
    @Max(value = 10, message = "WSJF 分值不能大于 10")
    private Integer wsjfRisk;
    @Min(value = 1, message = "WSJF 工作量不能小于 1")
    @Max(value = 10, message = "WSJF 工作量不能大于 10")
    private Integer wsjfEffort;
    @Size(max = 32, message = "评审人ID不合法")
    private String reviewerUserId;

    /* ---- update_doc ---- */
    @Size(max = 32, message = "文档ID不合法")
    private String docId;
    @Size(max = 100, message = "文档标题不能超过 100 字")
    private String docTitle;
    @Size(max = 32, message = "文档分类ID不合法")
    private String docCategoryId;
    @Size(max = 32, message = "父文档ID不合法")
    private String docParentId;

    /* ---- update_case ---- */
    @Size(max = 32, message = "用例ID不合法")
    private String caseId;
    @Size(max = 100, message = "用例标题不能超过 100 字")
    private String caseTitle;
    @Size(max = 1000, message = "前置条件不能超过 1000 字")
    private String precondition;
    @Size(max = 1000, message = "测试数据不能超过 1000 字")
    private String testData;
    @Size(max = 16, message = "用例类型不合法")
    private String caseType;
    @Size(max = 16, message = "适用阶段不合法")
    private String stage;
    @Size(max = 32, message = "用例目录ID不合法")
    private String moduleId;
    private List<Map<String, String>> steps;
    @Size(max = 32, message = "前驱工作项ID不合法")
    private String dependsOnTaskId;
    @Size(max = 2, message = "依赖类型不合法")
    private String dependencyType;
    private Integer lagDays;
    @Size(max = 16, message = "评论目标类型不合法")
    private String commentTargetType;
    @Size(max = 500, message = "评论不能超过 500 字")
    private String content;
    private List<String> mentionUserIds;
    private LocalDate timeDate;
    @Min(value = 1, message = "工时必须至少 1 分钟")
    @Max(value = 1440, message = "单条工时不能超过 1440 分钟")
    private Integer minutes;
    @Size(max = 32, message = "工时记录人ID不合法")
    private String forUserId;
    @Size(max = 200, message = "工时说明不能超过 200 字")
    private String timeNote;

    /* ---- 测试计划：卡片上补选计划 / 目标状态；确认时仍按可测试能力与计划当前状态复核 ---- */
    @Size(max = 32, message = "测试计划ID不合法")
    private String planId;
    @Size(max = 16, message = "计划状态不合法")
    private String planStatus;

    /* ---- move_task ---- */
    @Size(max = 32, message = "工作项ID不合法")
    private String taskId;
    @Size(max = 16, message = "目标列不合法")
    private String targetColumn;

    /* ---- batch_update_tasks ---- */
    private List<String> taskIds;
    private List<String> taskQueries;

    /* ---- remove_test_plan_cases：卡片上勾选最终要移出的用例 ---- */
    private List<String> planCaseIds;

    /* ---- save_release_plan ---- */
    @Size(max = 32, message = "发布计划ID不合法")
    private String releasePlanId;
    private java.time.LocalDateTime plannedAt;
    @Size(max = 16, message = "发布环境不合法")
    private String environment;
    @Size(max = 16, message = "覆盖范围不合法")
    private String coverage;
    private List<String> targetKeys;
    private List<String> plannedTaskIds;
    @Size(max = 16, message = "发布计划状态不合法")
    private String releasePlanStatus;
    @Size(max = 2000, message = "发布说明过长")
    private String notes;
    @Size(max = 1000, message = "风险说明过长")
    private String risks;

    /* ---- update_version_scope / backfill_version_demands ---- */
    @Size(max = 16, message = "版本范围动作不合法")
    private String versionAction;
    private List<String> versionTaskIds;
    private List<String> backfillTaskIds;

    /* ---- set_reminder ---- */
    /** 卡片上改选的提醒对象（类型 + ID）；确认时仍按当前用户可见范围重新校验 */
    @Size(max = 16, message = "提醒对象类型不合法")
    private String reminderObjectType;
    @Size(max = 32, message = "提醒对象ID不合法")
    private String reminderObjectId;
    /** 卡片上改填的提醒时间，支持与页面相同的自然语言短句 */
    @Size(max = 32, message = "提醒时间不合法")
    private String reminderFireAt;
    @Size(max = 20, message = "提醒对象最多 20 人")
    private List<String> reminderRecipientIds;
    @Size(max = 200, message = "提醒备注不能超过 200 字")
    private String reminderNote;

    /* ---- watch_object ---- */
    /** 卡片上改选的关注动作：follow|unfollow */
    @Size(max = 16, message = "关注动作不合法")
    private String watchAction;

    /* ---- 版本聚合带入：attach_version_demands / attach_demand_tasks / attach_version_cases ---- */
    @Size(max = 200, message = "需求数量过多")
    private List<String> attachDemandIds;
    @Size(max = 200, message = "工作项数量过多")
    private List<String> attachTaskIds;
    @Size(max = 50, message = "测试计划数量过多")
    private List<String> attachPlanIds;
    @Size(max = 100, message = "文档数量过多")
    private List<String> attachDocIds;

    /* ---- run_test_case / batch_run_test_plan / review_test_cases ---- */
    @Size(max = 16, message = "执行结果不合法")
    private String runStatus;
    @Size(max = 500, message = "执行备注过长")
    private String runNote;
    /** 逐步执行结果：非空时服务端以步骤推导总结果，与页面勾选同口径 */
    @javax.validation.Valid
    private List<CaseRunStepResult> stepResults;
    @Size(max = 16, message = "评审结论不合法")
    private String reviewDecision;
    @Size(max = 64, message = "批量执行凭据不合法")
    private String batchRunKey;
    private List<String> caseIds;

    /* ---- save_milestone ---- */
    @Size(max = 32, message = "里程碑ID不合法")
    private String milestoneId;
    @Size(max = 16, message = "里程碑类型不合法")
    private String milestoneKind;

    /* ---- save_category ---- */
    @Size(max = 32, message = "上级分类ID不合法")
    private String categoryParentId;

    /* ---- grant_project_access ---- */
    @Size(max = 16, message = "项目权限不合法")
    private String grantAccess;

    /* ---- create_doc / update_doc ---- */
    @Size(max = 16, message = "文档可见范围不合法")
    private String visibility;
    private List<String> memberIds;
    @Size(max = 16, message = "文档类型不合法")
    private String docType;

    /** 更新卡上明确留空的字段；这些字段不参与本次更新 */
    @Size(max = 16, message = "清空字段列表不合法")
    private List<String> clearFields;

    /* ---- 风险登记：save_risk ---- */
    private String riskId;
    private String riskTitle;
    private String riskDescription;
    private String riskProbability;
    private String riskImpact;
    private String riskResponse;
    private java.time.LocalDate riskReviewDate;
    private String riskStatus;
    private String riskCloseNote;
    private Long riskRevision;

    /* ---- 版本状态流转：version_action ---- */
    /** start|close|cancel */
    private String lifecycleAction;
    private String versionLifecycleReason;

    /* ---- 分支状态流转：set_branch_status ---- */
    private String branchId;
    /** dev|testing|merging|released */
    private String branchStatus;
    private String branchNote;

    /* ---- 人工发布标记：publication_judge ---- */
    @Size(max = 16, message = "发布标记动作不合法")
    private String publicationAction;
    /** tasks|project；project 时用最终动作与范围重算工作项 */
    @Size(max = 16, message = "发布标记方式不合法")
    private String publicationMode;
    /** done|all */
    @Size(max = 16, message = "完成范围不合法")
    private String publicationScopeCompletion;
    /** published|unpublished|all */
    @Size(max = 16, message = "发布态范围不合法")
    private String publicationScopePubState;
    @Size(max = 100, message = "单次最多处理 100 个工作项")
    private List<String> publicationTaskIds;
    private LocalDate publicationEffectiveOn;
    @Size(max = 500, message = "标记原因不能超过 500 字")
    private String publicationNote;
}
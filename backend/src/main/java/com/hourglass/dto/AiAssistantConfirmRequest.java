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
    /** hold：预计恢复日期；defer：复核日期 */
    private LocalDate holdUntil;
    private LocalDate decisionDueDate;
    /* ---- demand_trash / manage_demand_docs / reorder_demand / manage_comment ---- */
    @Size(max = 16, message = "需求删除动作不合法")
    private String demandTrashAction;
    @Size(max = 16, message = "文档关联动作不合法")
    private String demandDocAction;
    @Size(max = 16, message = "排序位置不合法")
    private String demandOrderPosition;
    @Size(max = 32, message = "参照需求ID不合法")
    private String demandOrderAnchorId;
    @Size(max = 16, message = "评论动作不合法")
    private String commentAction;
    @Size(max = 32, message = "评论ID不合法")
    private String commentId;
    @Size(max = 500, message = "评论不能超过 500 字")
    private String commentContent;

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

    /* ---- task_lifecycle ---- */
    @Size(max = 16, message = "工作项动作不合法")
    private String taskLifecycleAction;
    @Size(max = 16, message = "取消原因不合法")
    private String taskLifecycleReason;
    @Size(max = 250, message = "原因说明不能超过 250 字")
    private String taskLifecycleNote;
    private Boolean taskForce;

    /* ---- copy_task ---- */
    @Size(max = 60, message = "新标题不能超过 60 字")
    private String taskCopyTitle;

    /* ---- move_task_project ---- */
    @Size(max = 32, message = "目标项目ID不合法")
    private String targetProjectId;

    /* ---- subtask_action ---- */
    private Long subtaskId;
    @Size(max = 16, message = "检查项动作不合法")
    private String subtaskAction;
    @Size(max = 60, message = "检查项内容不能超过 60 字")
    private String subtaskTitle;

    /* ---- claim_test ---- */
    @Size(max = 16, message = "测试负责人动作不合法")
    private String testClaimAction;
    @Size(max = 32, message = "测试负责人ID不合法")
    private String testerUserId;

    /* ---- timer_control ---- */
    @Size(max = 16, message = "计时动作不合法")
    private String timerAction;

    /* ---- manage_watchers ---- */
    @Size(max = 16, message = "关注者动作不合法")
    private String watcherAction;
    @Size(max = 16, message = "关注对象类型不合法")
    private String watcherTargetType;
    @Size(max = 32, message = "关注对象ID不合法")
    private String watcherTargetId;
    @Size(max = 32, message = "成员ID不合法")
    private String watcherUserId;
    /** 预估耗时（分钟，0=清空） */
    private Integer estimateMinutes;
    private Integer testEstimateMinutes;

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

    /* ---- update_doc_body / manage_doc ---- */
    @Size(max = 16, message = "正文写入方式不合法")
    private String docBodyMode;
    @Size(max = 16, message = "文档动作不合法")
    private String docAction;
    @Size(max = 16, message = "文档状态不合法")
    private String docStatus;
    @Size(max = 100, message = "文档复制标题不能超过 100 字")
    private String docCopyTitle;
    @Size(max = 32, message = "目标项目不合法")
    private String docMoveProjectId;
    @Size(max = 32, message = "历史版本不合法")
    private String docHistoryId;
    @Size(max = 16, message = "排序位置不合法")
    private String docOrderPosition;
    @Size(max = 32, message = "参照文档不合法")
    private String docOrderAnchorId;

    /* ---- manage_doc_share ---- */
    @Size(max = 16, message = "分享动作不合法")
    private String shareAction;
    private Integer shareDays;
    private Boolean shareAllowCopy;
    @Size(max = 100, message = "水印文字不能超过 100 字")
    private String shareWatermark;
    private Integer shareMaxVisits;
    @Size(max = 16, message = "通知范围不合法")
    private String shareNotifyScope;
    @Size(max = 50, message = "单次最多通知 50 人")
    private List<String> shareUserIds;
    @Size(max = 100, message = "通知附言不能超过 100 字")
    private String shareNote;

    /* ---- manage_doc_comments ---- */
    @Size(max = 16, message = "评论动作不合法")
    private String docCommentAction;
    @Size(max = 32, message = "评论 ID 不合法")
    private String docCommentId;
    @Size(max = 1000, message = "评论不能超过 1000 字")
    private String docCommentContent;
    @Size(max = 16, message = "表情不合法")
    private String docEmoji;
    @Size(max = 20, message = "单次最多 @ 20 人")
    private List<String> docMentionUserIds;

    /* ---- manage_doc_category ---- */
    @Size(max = 16, message = "分类动作不合法")
    private String docCategoryAction;
    @Size(max = 32, message = "目标分类不合法")
    private String docCategoryTargetId;
    @Size(max = 50, message = "分类名称不能超过 50 字")
    private String docCategoryNameValue;
    @Size(max = 32, message = "上级分类不合法")
    private String docCategoryParentId;
    @Size(max = 16, message = "分类可见范围不合法")
    private String docCategoryVisibility;
    @Size(max = 100, message = "指定成员过多")
    private List<String> docCategoryMemberIds;

    /* ---- manage_doc_template / create_doc ---- */
    @Size(max = 16, message = "模板动作不合法")
    private String docTemplateAction;
    @Size(max = 32, message = "模板 ID 不合法")
    private String docTemplateId;
    @Size(max = 20, message = "模板名称不能超过 20 字")
    private String docTemplateName;
    @Size(max = 16, message = "模板类型不合法")
    private String docTemplateType;
    @Size(max = 16, message = "模板格式不合法")
    private String docTemplateFormat;
    @Size(max = 20000, message = "模板正文不能超过 20000 字")
    private String docTemplateContent;
    @Size(max = 32, message = "模板 ID 不合法")
    private String templateId;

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

    /* ---- 记录正式发布：record_release ---- */
    @Size(max = 16, message = "发布结果不合法")
    private String releaseResult;
    @Size(max = 16, message = "发布环境不合法")
    private String releaseEnvironment;
    @Size(max = 16, message = "发布操作不合法")
    private String releaseOperation;
    /** 卡片未选实际工作项时留空，按预览候选执行 */
    @Size(max = 500, message = "实际发布工作项最多 500 项")
    private List<String> releaseTaskIds;
    @Size(max = 2000, message = "发布说明不能超过 2000 字")
    private String releaseNotes;
    @Size(max = 1000, message = "失败原因不能超过 1000 字")
    private String releaseFailureReason;
    @Size(max = 1000, message = "偏差原因不能超过 1000 字")
    private String releaseDeviationReason;

    /* ---- 发布计划动作：release_plan_action ---- */
    @Size(max = 16, message = "发布计划动作不合法")
    private String releasePlanAction;
    @Size(max = 500, message = "操作原因不能超过 500 字")
    private String releasePlanActionNote;

    /* ---- 人工交付判定：demand_delivery_judge ---- */
    @Size(max = 16, message = "交付判定动作不合法")
    private String deliveryAction;
    @Size(max = 16, message = "判定阶段不合法")
    private String deliveryStage;
    private LocalDate deliveryEffectiveOn;
    @Size(max = 500, message = "判定原因不能超过 500 字")
    private String deliveryNote;
    private Long deliveryRevision;

    /* ---- 批次5：测试用例 / 计划 / 用例集 / 目录 / 评论 ---- */
    @Size(max = 24, message = "用例动作不合法")
    private String caseAction;
    private List<String> caseTargetIds;
    private List<String> caseOrderIds;
    @Size(max = 8, message = "排序位置不合法")
    private String caseOrderPosition;
    private String caseMoveModuleId;
    private boolean caseModuleAll;

    @Size(max = 24, message = "计划动作不合法")
    private String planAction;
    private List<String> planTargetIds;
    @Size(max = 16, message = "计划状态不合法")
    private String planBatchStatus;
    private String planBatchVersionId;
    private Boolean planRequired;
    @Size(max = 500, message = "原因不能超过 500 字")
    private String planBatchReason;

    @Size(max = 24, message = "用例集动作不合法")
    private String caseSetAction;
    private String caseSetId;
    @Size(max = 50, message = "用例集名称不能超过 50 字")
    private String caseSetName;
    @Size(max = 16, message = "用例集类型不合法")
    private String caseSetKind;
    @Size(max = 16, message = "可见范围不合法")
    private String caseSetVisibility;
    private List<String> caseSetMemberIds;
    @Size(max = 500, message = "说明不能超过 500 字")
    private String caseSetNote;
    private String caseSetParentId;
    private List<String> caseSetOrderIds;

    @Size(max = 24, message = "目录动作不合法")
    private String caseModuleAction;
    private String caseModuleNodeId;
    @Size(max = 50, message = "目录名称不能超过 50 字")
    private String caseModuleNodeName;
    private String caseModuleParentId;
    private String caseModuleTargetId;
    private List<String> caseModuleOrderIds;
    @Size(max = 8, message = "排序位置不合法")
    private String caseModuleOrderPosition;

    @Size(max = 16, message = "评论动作不合法")
    private String caseCommentAction;
    private Long caseCommentId;

    /* ---- 批次6：版本人员 / 评论 / 挂载文档 / 提测接收 / 交付说明 / 发布计划分享 ---- */
    @Size(max = 16, message = "版本人员动作不合法")
    private String versionMemberAction;
    private String versionMemberId;
    private List<String> versionMemberIds;

    @Size(max = 16, message = "版本评论动作不合法")
    private String versionCommentAction;
    private String versionCommentId;
    private String versionCommentQuery;

    @Size(max = 8, message = "版本文档动作不合法")
    private String versionDocAction;
    private String versionDocId;

    private String versionSubmissionId;
    private Integer versionSubmissionRound;

    @Size(max = 16, message = "交付说明动作不合法")
    private String deliveryNoteAction;
    private String deliveryNoteAudience;
    private String deliveryNoteSupportContact;
    private String deliveryNoteAcceptance;
    private String deliveryNoteSummary;
    private String deliveryNoteNote;
    private String deliveryNoteTone;
    private String deliveryNoteSnapshotId;
    private Long deliveryNoteRevision;
    private Integer deliveryShareDays;
    private Boolean deliveryShareAllowDownload;
    private String deliveryShareWatermark;

    @Size(max = 16, message = "分享动作不合法")
    private String planShareAction;

    /* ---- 批次7：分支管理 / 里程碑动作 / 分类删除排序 / 依赖管理 ---- */
    @Size(max = 16, message = "分支动作不合法")
    private String branchAction;
    @Size(max = 80, message = "分支名不能超过 80 字")
    private String branchName;
    @Size(max = 80, message = "目标分支不能超过 80 字")
    private String branchTargetBranch;
    private Boolean branchDeleteRemote;

    @Size(max = 16, message = "里程碑动作不合法")
    private String milestoneAction;
    @Size(max = 500, message = "原因不能超过 500 字")
    private String milestoneReason;

    @Size(max = 16, message = "分类动作不合法")
    private String categoryAction;
    @Size(max = 32, message = "迁移目标分类ID不合法")
    private String categoryMoveTargetId;
    @Size(max = 16, message = "排序位置不合法")
    private String categoryOrderPosition;
    @Size(max = 32, message = "参照分类ID不合法")
    private String categoryOrderAnchorId;

    @Size(max = 16, message = "依赖动作不合法")
    private String dependencyAction;
    @Size(max = 32, message = "依赖ID不合法")
    private String dependencyId;

    /* ---- 批次8：项目 / 项目集 / 看板列 / 流转矩阵 ---- */
    @Size(max = 16, message = "项目动作不合法")
    private String projectAction;
    @Size(max = 32, message = "项目ID不合法")
    private String projectId;
    @Size(max = 60, message = "项目查询词过长")
    private String projectQuery;
    @Size(max = 40, message = "项目名称不能超过 40 字")
    private String projectName;
    @Size(max = 1000, message = "项目描述不能超过 1000 字")
    private String projectDescription;
    @Size(max = 400, message = "项目目标不能超过 400 字")
    private String projectObjective;
    @Size(max = 32, message = "项目负责人不合法")
    private String projectOwnerUserId;
    @Size(max = 32, message = "项目集不合法")
    private String projectSetId;
    @Size(max = 16, message = "项目状态不合法")
    private String projectStatus;
    @Size(max = 16, message = "项目模板不合法")
    private String projectTemplate;
    private Boolean projectArchived;
    @Size(max = 40, message = "确认项目名不能超过 40 字")
    private String projectDeleteConfirm;
    @Size(max = 16, message = "排序位置不合法")
    private String projectOrderPosition;
    @Size(max = 32, message = "参照项目ID不合法")
    private String projectOrderAnchorId;
    private LocalDate firstReleaseDate;

    @Size(max = 16, message = "项目集动作不合法")
    private String setAction;
    @Size(max = 32, message = "项目集ID不合法")
    private String setId;
    @Size(max = 60, message = "项目集查询词过长")
    private String setQuery;
    @Size(max = 60, message = "项目集名称不能超过 60 字")
    private String setName;
    @Size(max = 1000, message = "项目集说明不能超过 1000 字")
    private String setDescription;
    @Size(max = 32, message = "项目集负责人不合法")
    private String setOwnerUserId;
    @Size(max = 16, message = "项目集状态不合法")
    private String setStatus;
    @Size(max = 7, message = "标识色不合法")
    private String setColor;
    private LocalDate setPlannedStart;
    private LocalDate setPlannedEnd;
    @Size(max = 16, message = "排序位置不合法")
    private String setOrderPosition;
    @Size(max = 32, message = "参照项目集ID不合法")
    private String setOrderAnchorId;

    @Size(max = 16, message = "看板列动作不合法")
    private String columnAction;
    @Size(max = 32, message = "看板列ID不合法")
    private String columnId;
    @Size(max = 32, message = "看板列查询词过长")
    private String columnQuery;
    @Size(max = 12, message = "列名不能超过 12 字")
    private String columnName;
    @Size(max = 7, message = "列颜色不合法")
    private String columnColor;
    @Size(max = 16, message = "处理规则不合法")
    private String columnRule;
    @Size(max = 16, message = "排序位置不合法")
    private String columnOrderPosition;
    @Size(max = 32, message = "参照列ID不合法")
    private String columnOrderAnchorId;

    @Size(max = 16, message = "流转动作不合法")
    private String transitionAction;
    @Size(max = 12, message = "来源列不合法")
    private String transitionFrom;
    @Size(max = 12, message = "目标列不合法")
    private String transitionTo;
    @Size(max = 8, message = "流转规则不合法")
    private String transitionRule;

    /* ---- 批次8：空间成员 ---- */
    @Size(max = 16, message = "成员动作不合法")
    private String memberAction;
    @Size(max = 32, message = "成员ID不合法")
    private String memberUserId;
    @Size(max = 100, message = "一次最多批量操作 100 位成员")
    private List<String> memberUserIds;
    @Size(max = 16, message = "空间角色不合法")
    private String memberRole;
    @Size(max = 64, message = "公司名称不能超过 64 个字符")
    private String memberCompany;
    @Size(max = 32, message = "岗位不能超过 32 个字符")
    private String memberJobTitle;
    @Size(max = 32, message = "部门不能超过 32 个字符")
    private String memberDepartment;
    @Size(max = 40, message = "确认姓名不能超过 40 个字符")
    private String memberDeleteConfirm;

    /* ---- 批次8：邀请链接 ---- */
    @Size(max = 16, message = "邀请动作不合法")
    private String inviteAction;
    @Size(max = 254, message = "受邀邮箱不能超过 254 个字符")
    private String inviteEmail;
    @Size(max = 100, message = "邀请定位过长")
    private String inviteQuery;
    @Size(max = 100, message = "一次最多预分配 100 个项目")
    private List<String> inviteGrantProjectIds;
    @Size(max = 100, message = "一次最多预分配 100 个项目")
    private List<String> inviteGrantAccesses;

    /* ---- 批次8：共享空间设置 ---- */
    @Size(max = 16, message = "空间动作不合法")
    private String spaceAction;
    @Size(max = 20, message = "空间名称不能超过 20 字")
    private String spaceName;
    @Size(max = 40, message = "确认名称不能超过 40 个字符")
    private String spaceDeleteConfirm;

    /* ---- 批次8：空间权限策略与成员标签字典 ---- */
    @Size(max = 24, message = "策略动作不合法")
    private String policyAction;
    @Size(max = 8, message = "身份选项过多")
    private List<String> policyScopes;
    @Size(max = 8, message = "能力选项过多")
    private List<String> policyWriteCaps;
    @Size(max = 8, message = "能力选项过多")
    private List<String> policyTestCaps;
    @Size(max = 16, message = "标签类别不合法")
    private String policyLabelKind;
    @Size(max = 16, message = "标签动作不合法")
    private String policyLabelAction;
    @Size(max = 100, message = "每类字典最多 100 项")
    private List<String> policyLabelValues;

    /* ---- 批次8：个人资料 / 通知偏好 / 计时设置 ---- */
    @Size(max = 32, message = "显示名不能超过 32 字")
    private String profileDisplayName;
    @Size(max = 254, message = "邮箱不能超过 254 个字符")
    private String profileEmail;
    @Size(max = 32, message = "通知事件不合法")
    private String notifyPrefEventType;
    private Boolean notifyPrefInApp;
    private Boolean notifyPrefEmail;
    private Boolean notifyPrefWecom;
    @Min(value = 0, message = "上班时间需在 0-23 点之间")
    @Max(value = 23, message = "上班时间需在 0-23 点之间")
    private Integer workStartHour;
    @Min(value = 1, message = "下班时间需在 1-24 点之间")
    @Max(value = 24, message = "下班时间需在 1-24 点之间")
    private Integer workEndHour;
    @Min(value = 1, message = "每天上限需在 1-24 小时之间")
    @Max(value = 24, message = "每天上限需在 1-24 小时之间")
    private Integer workMaxHours;

    /* ---- 批次8：自动化规则 / 报告订阅 ---- */
    @Size(max = 16, message = "自动化动作不合法")
    private String automationAction;
    private Map<String, Boolean> automationRules;
    @Min(value = 1, message = "逾期天数需在 1–30 天之间")
    @Max(value = 30, message = "逾期天数需在 1–30 天之间")
    private Integer automationOverdueDays;
    @Size(max = 16, message = "报告类型不合法")
    private String reportType;
    private Boolean reportEnabled;
    @Size(max = 8, message = "发送渠道不合法")
    private String reportChannels;
    @Min(value = 1, message = "发送星期需在 1–7 之间")
    @Max(value = 7, message = "发送星期需在 1–7 之间")
    private Integer reportWeekday;
    @Min(value = 0, message = "发送小时需在 0–23 之间")
    @Max(value = 23, message = "发送小时需在 0–23 之间")
    private Integer reportSendHour;
    @Size(max = 32, message = "版本ID不合法")
    private String reportVersionId;

    /* ---- 批次8：管理催办 ---- */
    @Size(max = 100, message = "一次最多催办 100 个工作项")
    private List<String> nudgeTaskIds;
    @Size(max = 20, message = "一次最多点名 20 个工作项")
    private List<String> nudgeQueries;
    private Boolean nudgeAll;

    /* ---- 批次8：空间推送开关 ---- */
    private Boolean notifyEnabled;
    private Boolean notifyInAppEnabled;
    @Size(max = 16, message = "推送渠道不合法")
    private String notifyChannel;

    /* ---- 批次8：甘特只读分享 ---- */
    @Size(max = 16, message = "分享动作不合法")
    private String ganttShareAction;

    /* ---- 批次9：工作项转风险 / 甘特基线 / 分支人工判定 ---- */
    @Size(max = 16, message = "风险来源不合法")
    private String riskFromTaskKind;
    @Size(max = 16, message = "基线动作不合法")
    private String baselineAction;
    @Size(max = 16, message = "判定结果不合法")
    private String branchOutcome;
    @Size(max = 32, message = "判定理由不能超过 32 字")
    private String branchOutcomeReason;
    @Size(max = 200, message = "判定备注不能超过 200 字")
    private String branchOutcomeNote;
    @Size(max = 20, message = "一次最多判定 20 个分支")
    private List<String> branchQueries;
    @Size(max = 20, message = "一次最多判定 20 个分支")
    private List<String> branchOutcomeIds;

    /* ---- 批次9：发布准备 ---- */
    @Size(max = 16, message = "发布准备动作不合法")
    private String prepAction;
    @Size(max = 16, message = "通知范围不合法")
    private String prepScope;
    private Boolean prepOnlyUnconfirmed;
    @Size(max = 3, message = "通知渠道过多")
    private List<String> prepChannels;
    @Size(max = 8, message = "确认状态不合法")
    private String prepState;
    @Size(max = 32, message = "工作项ID不合法")
    private String prepTaskId;
    @Size(max = 120, message = "工作项关键词过长")
    private String prepTaskQuery;
    @Size(max = 500, message = "说明不能超过 500 字")
    private String prepNote;

    /* ---- 批次9：优先级字典 ---- */
    @Size(max = 16, message = "优先级动作不合法")
    private String priorityAction;
    @Size(max = 8, message = "优先级档位不合法")
    private String priorityCode;
    @Size(max = 12, message = "优先级显示名不能超过 12 字")
    private String priorityName;
    @Size(max = 16, message = "颜色格式不合法")
    private String priorityColor;

    /* ---- create_demand_tasks：为缺口需求批量新建工作项 ---- */
    @javax.validation.Valid
    @Size(max = 20, message = "单次最多为 20 条需求新建工作项")
    private List<AiAssistantDemandTaskItem> demandTasks;

    /* ---- 批次9：周五补记 ---- */
    @Size(max = 16, message = "补记动作不合法")
    private String catchupAction;
    @Size(max = 16, message = "补记周格式不合法")
    private String catchupWeek;
    @Size(max = 64, message = "补记对象不合法")
    private String catchupDraftKey;
    @Size(max = 16, message = "补记对象类型不合法")
    private String catchupKind;
    @Size(max = 16, message = "补记决策不合法")
    private String catchupDecision;
    @Size(max = 16, message = "补记状态不合法")
    private String catchupAnswer;
    @Size(max = 120, message = "补记标题不能超过 120 字")
    private String catchupTitle;
    @Size(max = 500, message = "补记备注不能超过 500 字")
    private String catchupNote;
    @Size(max = 28, message = "工时归属格子过多")
    private List<CatchupTimeRequest.Cell> catchupTimeCells;
    private Boolean noOtherRiskValue;
}
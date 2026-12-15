package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 助手整理出的待确认草稿；按 {@link #action} 区分动作，字段由服务端校验后才可确认执行。
 *
 * <p>动作：create_task（建工作项）/ create_demand（提需求）/ demand_action（需求状态流转）/
 * move_task（工作项列流转）/ update_task（更新工作项）/ update_demand（更新需求）/
 * add_subtask（新增子任务）/ add_dependency（新增依赖）/ add_comment（评论并@）/ log_time（补记工时）/
 * create_version（新建版本）。
 * 带 «展示» 注释的字段由服务端解析后回填，仅供卡片显示，
 * 确认时不接受客户端回传；选项列表 likewise 只来自服务端已校验的可见集合。
 */
@Data
public class AiAssistantDraft {

    /** create_task | create_demand | demand_action | move_task | update_task | update_demand | add_subtask | add_dependency | add_comment | log_time | create_version | query */
    private String action;

    /* ---- 创建类共用 ---- */
    private String title;
    private String description;
    private String reqId;
    private String priority;

    /* ---- create_task ---- */
    private String itemType;
    private LocalDate startDate;
    private LocalDate dueDate;
    private String severity;
    private String boardColumn;
    /** 从需求拆分：demandId 即关联需求，项目固定为需求所在项目，确认时复核可写与未关闭、未完成 */
    private boolean fromDemand;

    /* ---- create_demand ---- */
    private String itemKind;
    private String source;
    private LocalDate expectDate;
    private String acceptText;
    /** 用户要求为当前工作项新建需求并绑定：项目强制为工作项所在项目，确认时追加关联 */
    private boolean bindTask;
    private String bindTaskId;

    /* ---- create_version / update_version ---- */
    /** 目标发布日期；版本名称复用 title，用户没有明确给出名称时由卡片补填，助手不自行编造 */
    private LocalDate targetDate;
    /** title 是模型按现有版本习惯推断的建议名称（用户原话里没有）：卡片标注可改，计划摘要不得当成规则 */
    private Boolean titleSuggested;
    /** update_version：模型写出的版本名称关键词与已解析目标 */
    private String versionQuery;
    private String versionTitle;
    private List<AiAssistantOption> versionCandidates = new ArrayList<AiAssistantOption>();

    /* ---- version_action：版本状态流转（开始 / 关闭 / 取消） ---- */
    /** start|close|cancel */
    private String lifecycleAction;
    /** 关闭或取消原因；start 不需要 */
    private String versionLifecycleReason;
    /** 服务端回填的当前版本状态（展示用，确认时不回传） */
    private String versionCurrentStatus;

    /* ---- update_doc：重命名 / 调整分类 / 调整父级（均限同项目） ---- */
    private String docId;
    private String docQuery;
    private String docTitle;
    private String docCategoryId;
    private String docCategoryName;
    private String docCategoryQuery;
    private String docParentId;
    private String docParentTitle;
    private String docParentQuery;
    private List<AiAssistantOption> docCandidates = new ArrayList<AiAssistantOption>();
    private List<AiAssistantOption> docCategoryOptions = new ArrayList<AiAssistantOption>();
    private List<AiAssistantOption> docParentCandidates = new ArrayList<AiAssistantOption>();
    /** update_doc / create_doc：可见范围 team|members|personal 与成员名单 */
    private String docVisibility;
    private List<String> docMemberIds = new ArrayList<String>();
    private List<AiAssistantOption> docMemberOptions = new ArrayList<AiAssistantOption>();
    private String docType;
    private String docFormat;

    /* ---- update_doc_body：正文替换 / 追加 / 前置，仅 Markdown 与富文本 ---- */
    /** replace|append|prepend */
    private String docBodyMode;

    /* ---- create_doc / update_doc_body：来源留痕（助手对话上传文件时由服务端回填） ---- */
    /** ai_file：正文直接来自本轮上传文件，确认时落库 requirement_doc.source_kind */
    private String docSourceKind;
    /** 来源文件清单 JSON（name/ext/chars/truncated 数组） */
    private String docSourceFiles;
    /** 来源文件个数（卡片展示用） */
    private Integer docSourceFileCount;

    /* ---- manage_doc：发布 / 状态 / 收藏 / 复制 / 回收站 / 换项目 / 历史版本 / 同级排序 ---- */
    /** publish|unpublish|status|favorite|unfavorite|duplicate|trash|restore|purge|move_project|restore_version|reorder */
    private String docAction;
    /** status 动作的目标状态：draft|active|done */
    private String docStatus;
    /** 展示：文档当前状态与发布态（确认时不回传） */
    private String docCurrentStatus;
    private Boolean docPublished;
    /** 回收站里的文档（trash 之后的 restore/purge 专用） */
    private boolean docTrashed;
    private String docCopyTitle;
    private String docMoveProjectQuery;
    private String docMoveProjectId;
    private String docMoveProjectName;
    private List<AiAssistantOption> docMoveProjectOptions = new ArrayList<AiAssistantOption>();
    private String docHistoryId;
    private String docHistoryTitle;
    private List<AiAssistantOption> docHistoryCandidates = new ArrayList<AiAssistantOption>();
    private String docOrderPosition;
    private String docOrderAnchorId;
    private String docOrderAnchorTitle;
    private String docOrderAnchorQuery;
    private List<AiAssistantOption> docOrderAnchorCandidates = new ArrayList<AiAssistantOption>();

    /* ---- manage_doc_share：只读分享链接 / 撤销 / 通知成员 ---- */
    /** create|revoke|notify */
    private String shareAction;
    private Integer shareDays;
    private Boolean shareAllowCopy;
    private String shareWatermark;
    private Integer shareMaxVisits;
    private String shareNotifyScope;
    private List<String> shareUserIds = new ArrayList<String>();
    private List<String> shareUserNames = new ArrayList<String>();
    private List<AiAssistantOption> shareUserOptions = new ArrayList<AiAssistantOption>();
    private String shareNote;
    /** 展示：现有分享链接是否有效（确认时不回传） */
    private Boolean shareActive;

    /* ---- manage_doc_comments：文档评论 ---- */
    /** create|edit|delete|resolve|unresolve|react|to_task */
    private String docCommentAction;
    private String docCommentId;
    private String docCommentQuery;
    private String docCommentContent;
    private String docEmoji;
    private List<AiAssistantOption> docCommentCandidates = new ArrayList<AiAssistantOption>();
    private List<String> docMentionUserIds = new ArrayList<String>();
    private List<String> docMentionNames = new ArrayList<String>();
    private List<AiAssistantOption> docMentionOptions = new ArrayList<AiAssistantOption>();

    /* ---- manage_doc_category：文档分类（项目级 / 空间级） ---- */
    /** create|rename|visibility|delete */
    private String docCategoryAction;
    private String docCategoryTargetId;
    private String docCategoryTargetName;
    private String docCategoryNameValue;
    private String docCategoryParentId;
    private String docCategoryParentQuery;
    private List<AiAssistantOption> docCategoryParentOptions = new ArrayList<AiAssistantOption>();
    private String docCategoryVisibility;
    private List<String> docCategoryMemberIds = new ArrayList<String>();
    private List<AiAssistantOption> docCategoryMemberOptions = new ArrayList<AiAssistantOption>();

    /* ---- manage_doc_template：自定义文档模板 ---- */
    /** save|delete */
    private String docTemplateAction;
    private String docTemplateId;
    private String docTemplateName;
    private String docTemplateQuery;
    private String docTemplateType;
    private String docTemplateFormat;
    private String docTemplateContent;
    private List<AiAssistantOption> docTemplateCandidates = new ArrayList<AiAssistantOption>();

    /* ---- update_case：标题 / 前置 / 测试数据 / 优先级 / 类型 / 阶段 / 目录 / 步骤 ---- */
    private String caseId;
    private String caseQuery;
    private String caseTitle;
    private String precondition;
    private String testData;
    private String caseType;
    private String stage;
    private String caseModuleId;
    private String caseModuleName;
    private String caseModuleQuery;
    /** 步骤：action 操作、expected 预期；确认时整体替换 */
    private List<Map<String, String>> steps;
    private List<AiAssistantOption> caseCandidates = new ArrayList<AiAssistantOption>();
    private List<AiAssistantOption> caseModuleOptions = new ArrayList<AiAssistantOption>();

    /* ---- demand_action ---- */
    private String demandId;
    /** pass | rej | plan | replan | unpass | unplan | cancel | restore | reopen |
        claim_review | candidate | uncandidate | hold | unhold | defer */
    private String demandAction;
    private String note;
    private String versionId;
    private LocalDate plannedStart;
    private LocalDate plannedEnd;
    /** hold：预计恢复日期；defer：复核日期 */
    private LocalDate demandHoldUntil;
    private LocalDate demandDecisionDueDate;
    /** 展示用：冻结状态、版本候选与评审人 */
    private Boolean demandHeld;
    private String demandCandidateVersionName;
    private String demandReviewerName;

    /* ---- demand_trash / manage_demand_docs / reorder_demand / manage_comment ---- */
    /** delete | undelete | purge */
    private String demandTrashAction;
    /** attach | detach */
    private String demandDocAction;
    /** first | last | before | after */
    private String demandOrderPosition;
    private String demandOrderAnchorId;
    private String demandOrderAnchorTitle;
    private String demandOrderAnchorQuery;
    private List<AiAssistantOption> demandOrderAnchorCandidates = new ArrayList<AiAssistantOption>();
    /** edit | delete | resolve | unresolve | to_task */
    private String commentAction;
    private String commentId;
    private String commentQuery;
    private String commentContent;
    private String commentTargetTitle;
    private List<AiAssistantOption> commentCandidates = new ArrayList<AiAssistantOption>();

    /* ---- move_task ---- */
    private String taskId;
    private String taskQuery;
    private String targetColumn;
    private String reason;

    /* ---- batch_update_tasks：一次调整多条工作项的公共字段 ---- */
    /** 确认结果：服务端按 taskQueries 唯一命中后回填的任务 ID（展示与确认都用它） */
    private List<String> taskIds = new ArrayList<String>();
    /** 模型写出的标题关键词，按顺序与 taskIds 对应；未唯一命中的保留在 taskQueries 里提示用户 */
    private List<String> taskQueries = new ArrayList<String>();
    /** 展示：已解析的任务标题，确认时不回传 */
    private List<String> taskTitles = new ArrayList<String>();

    /* ---- query / update_task ---- */
    private String queryTool;
    private AiAssistantContext context;
    private Map<String, String> queryArgs = new java.util.LinkedHashMap<String, String>();
    private String ownerUserId;
    private String ownerName;
    private List<AiAssistantOption> ownerOptions = new ArrayList<AiAssistantOption>();

    /* ---- update_task 关联需求：linkDemandId 为确认值，query 为模型写出的关键词 ---- */
    private String linkDemandId;
    private String linkDemandQuery;
    /** 展示：已解析需求标题，确认时不回传 */
    private String linkDemandTitle;
    /* ---- update_task 分类：按项目模块名解析 ---- */
    private String taskCategoryId;
    private String taskCategoryName;
    private String taskCategoryQuery;
    private List<AiAssistantOption> taskCategoryOptions = new ArrayList<AiAssistantOption>();
    /** update_task 预估工时（分钟，0=清空） */
    private Integer taskEstimateMinutes;
    private Integer taskTestEstimateMinutes;

    /* ---- task_lifecycle：取消 / 恢复 / 取消完成 / 回收站 ---- */
    private String taskLifecycleAction;
    private String taskLifecycleReason;
    private String taskLifecycleNote;
    private Boolean taskLifecycleForce;
    /** 展示：工作项当前列名，确认时不回传 */
    private String taskCurrentColumnName;

    /* ---- copy_task：复制后的新标题（为空用原标题（副本）） ---- */
    private String taskCopyTitle;

    /* ---- move_task_project：目标项目 ---- */
    private String taskMoveProjectQuery;
    private String taskMoveProjectId;
    private String taskMoveProjectName;
    private List<AiAssistantOption> taskMoveProjectOptions = new ArrayList<AiAssistantOption>();

    /* ---- subtask_action：检查项勾选 / 重命名 / 删除 ---- */
    private String subtaskAction;
    private String subtaskQuery;
    private String subtaskId;
    private String subtaskTitle;
    private List<AiAssistantOption> subtaskCandidates = new ArrayList<AiAssistantOption>();

    /* ---- claim_test：认领 / 改派 / 清空测试负责人 ---- */
    private String testClaimAction;
    private String testerUserId;
    private String testerName;
    private List<AiAssistantOption> testerOptions = new ArrayList<AiAssistantOption>();

    /* ---- timer_control：开始 / 停止计时 ---- */
    private String timerAction;
    private Boolean taskTimerRunning;

    /* ---- manage_watchers：代他人添加 / 移除关注者 ---- */
    private String watcherAction;
    private String watcherTargetType;
    private String watcherTargetQuery;
    private String watcherTargetId;
    private String watcherTargetName;
    private List<AiAssistantOption> watcherTargetCandidates = new ArrayList<AiAssistantOption>();
    private String watcherUserId;
    private String watcherUserName;
    private String watcherMemberQuery;
    private List<AiAssistantOption> watcherUserOptions = new ArrayList<AiAssistantOption>();

    /* ---- update_demand / add_subtask / add_dependency / add_comment / log_time ---- */
    private String demandQuery;
    /* ---- update_demand：分类、业务提出日期、WSJF 四分量、评审人 ---- */
    private String categoryId;
    private String categoryName;
    private String categoryQuery;
    private List<AiAssistantOption> categoryOptions = new ArrayList<AiAssistantOption>();
    private LocalDate proposedDate;
    private Integer wsjfBusiness;
    private Integer wsjfUrgency;
    private Integer wsjfRisk;
    private Integer wsjfEffort;
    private String reviewerUserId;
    private String reviewerName;
    private String reviewerQuery;
    private List<AiAssistantOption> reviewerOptions = new ArrayList<AiAssistantOption>();
    private String dependsOnTaskId;
    private String dependsOnTaskTitle;
    private String dependsOnTaskQuery;
    private String dependencyType;
    private Integer lagDays;
    private String commentTargetType;
    private String content;
    private List<String> mentionUserIds = new ArrayList<String>();
    private List<String> mentionNames = new ArrayList<String>();
    private List<AiAssistantOption> mentionOptions = new ArrayList<AiAssistantOption>();
    private LocalDate timeDate;
    private Integer minutes;
    private String forUserId;
    private String forUserName;
    private String timeNote;

    /* ---- 测试计划：create_test_plan / set_test_plan_status / add_test_plan_cases / assign_test_plan_cases ---- */
    /** 已解析的计划 ID 与标题；确认时据此重新加载并复核权限与状态 */
    private String planId;
    private String planTitle;
    /** 模型写出的计划名称关键词，用于在同项目内检索 */
    private String planQuery;
    /** 目标状态 draft|running|done（create_test_plan 不填） */
    private String planStatus;
    /** 服务端回填的计划当前状态与状态名（展示用，确认时不回传） */
    private String planCurrentStatus;
    private String planCurrentStatusName;
    /** 加入用例后计划内用例数（展示用） */
    private Integer planCaseCount;
    /** 计划有多条候选时供用户选择 */
    private List<AiAssistantOption> planCandidates = new ArrayList<AiAssistantOption>();

    /* ---- remove_test_plan_cases：按标题关键词在计划内匹配到的用例 ---- */
    private List<String> planCaseQueries = new ArrayList<String>();
    private List<String> planCaseIds = new ArrayList<String>();
    private List<String> planCaseTitles = new ArrayList<String>();
    /** 没有匹配到用例的关键词，卡片上如实提示 */
    private List<String> planCaseUnmatched = new ArrayList<String>();
    /** 计划内可点名的用例候选（设置必测时供选择） */
    private List<AiAssistantOption> planCaseCandidates = new ArrayList<AiAssistantOption>();

    /* ---- 版本范围：create_task/update_task 关联版本；update_version_scope 批量增删 ---- */
    /** add|remove；create_task 只支持 add，update_task 两者都支持 */
    private String versionAction;
    /** 调整版本的原因；服务端在成员关系变化时要求填写 */
    private String versionChangeReason;
    /** update_version_scope：已解析的工作项与无法唯一匹配的关键词 */
    private List<String> versionTaskIds = new ArrayList<String>();
    private List<String> versionTaskTitles = new ArrayList<String>();
    private List<String> versionUnmatchedQueries = new ArrayList<String>();
    private List<AiAssistantOption> versionTaskCandidates = new ArrayList<AiAssistantOption>();

    /* ---- set_branch_status：分支状态流转（dev / testing / merging / released） ---- */
    private String branchId;
    private String branchQuery;
    private String branchTitle;
    /** 服务端回填的当前分支状态（展示用） */
    private String branchCurrentStatus;
    /** 目标状态：dev|testing|merging|released */
    private String branchStatus;
    /** 写进时间线的状态说明（≤80） */
    private String branchNote;
    private List<AiAssistantOption> branchCandidates = new ArrayList<AiAssistantOption>();

    /* ---- 发布计划：save_release_plan ---- */
    private String releasePlanId;
    private String releasePlanQuery;
    private String releasePlanName;
    /** 模型给出的目标状态 draft|ready|canceled；completed 保留原值以便确认时明确拒绝手工设置 */
    private String releasePlanStatus;
    /** 服务端回填的当前状态（展示用，确认时不回传） */
    private String releasePlanCurrentStatus;
    private String releasePlanEnvironment;
    private List<String> releasePlanTargets = new ArrayList<String>();
    private String releasePlanCoverage;
    private LocalDate releasePlanDate;
    private String releasePlanTime;
    private LocalDateTime releasePlanPlannedAt;
    private String releasePlanOwnerUserId;
    private String releasePlanOwnerName;
    private String releasePlanNotes;
    private String releasePlanRisks;
    /** 调整就绪计划或取消计划的原因 */
    private String releasePlanReason;
    private Long releasePlanRevision;
    private List<String> releasePlanTaskIds = new ArrayList<String>();
    private List<String> releasePlanTaskTitles = new ArrayList<String>();
    /** 计划链里版本尚未创建时先存原始关键词，确认时按真实版本范围解析 */
    private List<String> releasePlanTaskQueries = new ArrayList<String>();
    /** 没有唯一匹配到工作项的关键词：卡片提示用户换词或从候选选 */
    private List<String> releasePlanUnmatchedQueries = new ArrayList<String>();
    private List<AiAssistantOption> releasePlanCandidates = new ArrayList<AiAssistantOption>();

    /* ---- 版本需求补齐：backfill_version_demands ---- */
    private List<String> backfillTaskIds = new ArrayList<String>();
    private List<String> backfillTaskTitles = new ArrayList<String>();

    /* ---- 版本聚合带入：attach_version_demands / attach_demand_tasks / attach_version_cases ---- */
    /** 版本工作项对应的需求：逐条带状态与将执行的动作（candidate / plan） */
    private List<String> attachDemandIds = new ArrayList<String>();
    private List<String> attachDemandTitles = new ArrayList<String>();
    private List<String> attachDemandStatuses = new ArrayList<String>();
    private List<String> attachDemandActions = new ArrayList<String>();
    private List<String> attachDemandSkipped = new ArrayList<String>();
    /** 版本需求下的工作项：补进版本范围 */
    private List<String> attachTaskIds = new ArrayList<String>();
    private List<String> attachTaskTitles = new ArrayList<String>();
    private List<String> attachTaskSkipped = new ArrayList<String>();
    /** 版本工作项关联的用例：带入版本下已存在测试计划 */
    private List<String> attachPlanIds = new ArrayList<String>();
    private List<String> attachPlanTitles = new ArrayList<String>();
    private List<Integer> attachPlanCaseCounts = new ArrayList<Integer>();
    /** 与 attachPlanIds 同序：每个计划本次将新增的用例（展示用，如「TC-012 · 标题」） */
    private List<List<String>> attachPlanCaseTitles = new ArrayList<List<String>>();
    private List<String> attachPlanSkipped = new ArrayList<String>();
    /** 版本级显式挂载的交付文档（技术方案 / 上线清单等）；与附件文档列表同序 */
    private List<String> attachDocIds = new ArrayList<String>();
    private List<String> attachDocTitles = new ArrayList<String>();
    private List<String> attachDocTypes = new ArrayList<String>();
    private List<String> attachDocProjects = new ArrayList<String>();
    private List<String> attachDocSkipped = new ArrayList<String>();

    /* ---- 测试执行与评审：run_test_case / batch_run_test_plan / file_case_defect / review_test_cases ---- */
    private String runStatus;
    private String runEnvironment;
    private String runNote;
    /** run_test_case：用例步骤（只读展示，逐步结果由卡片勾选后随确认提交） */
    private List<Map<String, String>> runSteps = new ArrayList<Map<String, String>>();
    private String reviewDecision;
    private String reviewNote;
    private List<String> reviewCaseIds = new ArrayList<String>();
    private List<String> reviewCaseTitles = new ArrayList<String>();
    /** 没有唯一匹配到用例的关键词：卡片提示用户换词或从候选选 */
    private List<String> reviewMissingQueries = new ArrayList<String>();
    private String defectTitle;
    private String defectDescription;
    private String defectSeverity;
    private String batchRunKey;

    /* ---- 项目治理：save_milestone / save_category / grant_project_access ---- */
    private String milestoneId;
    private String milestoneQuery;
    private String milestoneName;
    private String milestoneKind;
    private LocalDate milestoneTargetDate;
    private Long milestoneRevision;
    private String milestoneVersionId;
    private String milestoneVersionName;
    private List<String> milestoneTaskIds = new ArrayList<String>();
    private List<String> milestoneTaskTitles = new ArrayList<String>();
    private List<AiAssistantOption> milestoneCandidates = new ArrayList<AiAssistantOption>();
    private String categoryAction;
    private String categoryTargetId;
    private String categoryTargetName;
    private String categoryNameValue;
    private String categoryParentId;
    private String categoryParentQuery;
    private List<AiAssistantOption> categoryTargetOptions = new ArrayList<AiAssistantOption>();
    private String grantAccess;
    private List<AiAssistantOption> grantProjectOptions = new ArrayList<AiAssistantOption>();

    /* ---- 定时提醒：set_reminder ---- */
    /** demand|task|doc */
    private String reminderObjectType;
    private String reminderObjectId;
    private String reminderObjectQuery;
    private String reminderObjectTitle;
    /** 用户原话里的时间，确认时由服务端重新解析 */
    private String reminderFireAtRaw;
    private LocalDateTime reminderFireAt;
    private List<String> reminderRecipientIds = new ArrayList<String>();
    /** 没有唯一匹配到收件人的名字：卡片提示换人或从列表选 */
    private List<String> reminderRecipientNames = new ArrayList<String>();
    private List<AiAssistantOption> reminderRecipientOptions = new ArrayList<AiAssistantOption>();
    private String reminderNote;

    /* ---- 关注/取关：watch_object（对象复用 reminderObject* 字段） ---- */
    /** follow|unfollow；空按 follow 处理 */
    private String watchAction;

    /* ---- 人工发布标记：publication_judge ---- */
    /** mark|revoke；空表示还要追问 */
    private String publicationAction;
    /** tasks=点名工作项；project=按项目范围（执行时用最终动作重算范围，避免卡片停留后过期） */
    private String publicationMode;
    /** done|all */
    private String publicationScopeCompletion;
    /** published|unpublished|all */
    private String publicationScopePubState;
    private List<String> publicationTaskIds = new ArrayList<String>();
    private List<String> publicationTaskTitles = new ArrayList<String>();
    private int publicationCount;
    /** 用户点名但没有唯一匹配的工作项关键词 */
    private List<String> publicationMissingQueries = new ArrayList<String>();
    private LocalDate publicationEffectiveOn;
    private String publicationNote;
    /** 卡片展示的范围说明，例如「已完成 · 未发布」 */
    private String publicationScopeText;

    /* ---- 记录正式发布：record_release ---- */
    /** success|failed */
    private String releaseResult;
    /** production|staging|test */
    private String releaseEnvironment;
    /** deploy|redeploy|rollback */
    private String releaseOperation;
    /** 展示用：默认现在 */
    private LocalDateTime releaseOccurredAt;
    private List<String> releaseTaskIds = new ArrayList<String>();
    private List<String> releaseTaskTitles = new ArrayList<String>();
    private int releaseTaskCount;
    /** 计划锁定后的候选范围，卡片只做展示 */
    private List<AiAssistantOption> releaseCandidates = new ArrayList<AiAssistantOption>();
    private String releaseNotes;
    private String releaseFailureReason;
    private String releaseDeviationReason;
    /** 预览阶段的提示：需要偏差原因或发布检查阻断 */
    private boolean releaseNeedsDeviation;
    private List<String> releaseWarnings = new ArrayList<String>();

    /* ---- 发布计划动作：release_plan_action ---- */
    /** complete|reopen|delete */
    private String releasePlanAction;
    private String releasePlanActionNote;

    /* ---- 人工交付判定：demand_delivery_judge ---- */
    /** judge|revoke */
    private String deliveryAction;
    /** donePending|delivered */
    private String deliveryStage;
    private String deliveryStageName;
    private LocalDate deliveryEffectiveOn;
    private String deliveryNote;
    private Long deliveryRevision;

    /* ---- 风险登记：save_risk ---- */
    private String riskId;
    private String riskQuery;
    private String riskTitle;
    private String riskDescription;
    /** low|medium|high */
    private String riskProbability;
    private String riskImpact;
    private String riskResponse;
    private LocalDate riskReviewDate;
    /** open|monitoring|closed */
    private String riskStatus;
    private String riskCurrentStatus;
    private String riskCloseNote;
    private Long riskRevision;
    private List<AiAssistantOption> riskCandidates = new ArrayList<AiAssistantOption>();

    /* ---- 计划内依赖：只能引用更早步骤，确认时用前序结果注入 ---- */
    /** create_task 拆分自 / demand_action 目标：前序步骤新建的需求序号 */
    private Integer demandIdFromStep;
    /** move_task / update_task / add_subtask / add_dependency / add_comment / log_time 目标：前序步骤新建的工作项序号 */
    private Integer taskIdFromStep;
    /** add_dependency 前驱：前序步骤新建的工作项序号 */
    private Integer dependsOnTaskIdFromStep;
    /** create_task / create_demand 所属项目：前序步骤新建需求所在项目的序号 */
    private Integer reqIdFromStep;
    /** save_release_plan 目标版本：前序步骤新建版本的序号 */
    private Integer versionIdFromStep;

    /* ---- 展示：服务端解析回填，确认时不回传 ---- */
    private String projectName;
    private String demandTitle;
    private String demandStatus;
    private String demandStatusName;
    /** 已关闭需求的关闭前阶段：恢复目标随之回到待评审或已通过 */
    private String demandCloseStage;
    private String targetStatusName;
    private String actionName;
    private String taskTitle;
    private String dependsOnTaskTitleDisplay;
    /** create_demand 绑定目标的展示标题：服务端解析后回填，不回传 */
    private String bindTaskTitle;
    private String currentColumn;
    private String currentColumnName;
    private String targetColumnName;
    private String versionName;
    /** 当前用户对该需求所在项目是否有排期/发布管理权 */
    private boolean canManage;

    /* ---- 卡片选项：只来自服务端已校验的可见集合 ---- */
    private List<AiAssistantOption> allowedActions = new ArrayList<AiAssistantOption>();
    private List<AiAssistantOption> columns = new ArrayList<AiAssistantOption>();
    private List<AiAssistantOption> versions = new ArrayList<AiAssistantOption>();
    private List<AiAssistantOption> demandCandidates = new ArrayList<AiAssistantOption>();
    private List<AiAssistantOption> taskCandidates = new ArrayList<AiAssistantOption>();

    /* ---- 批次5：测试用例 ---- */
    /** manage_test_case 动作：copy|delete|batch_delete|batch_update|move|reorder */
    private String caseAction;
    private String caseActionName;
    private List<String> caseTargetIds = new ArrayList<String>();
    private List<String> caseTargetTitles = new ArrayList<String>();
    private List<String> caseTargetQueries = new ArrayList<String>();
    private List<String> caseUnmatchedQueries = new ArrayList<String>();
    private List<String> caseOrderIds = new ArrayList<String>();
    private String caseOrderPosition;
    private String caseMoveModuleId;
    private String caseMoveModuleName;
    private String caseMoveModuleQuery;
    /** 批量动作时是否按目录全部用例处理（模型给了目录但没点名具体用例） */
    private boolean caseModuleAll;

    /* ---- 批次5：测试计划 ---- */
    /** manage_test_plan 动作：update|delete|batch_status|batch_version|batch_delete|set_required|add_cases|add_regression */
    private String planAction;
    private String planActionName;
    private List<String> planTargetIds = new ArrayList<String>();
    private List<String> planTargetTitles = new ArrayList<String>();
    private List<String> planTargetQueries = new ArrayList<String>();
    private List<String> planUnmatchedQueries = new ArrayList<String>();
    private String planBatchStatus;
    private String planBatchVersionId;
    private String planBatchVersionName;
    private String planBatchVersionQuery;
    private List<AiAssistantOption> planBatchVersionOptions = new ArrayList<AiAssistantOption>();
    private Boolean planRequired;
    private String planBatchReason;

    /* ---- 批次5：用例集 ---- */
    /** manage_case_set 动作：create|update|delete|delete_pack|order|add_members|remove_members */
    private String caseSetAction;
    private String caseSetActionName;
    private String caseSetId;
    private String caseSetName;
    private String caseSetQuery;
    private String caseSetCurrentName;
    private String caseSetKind;
    private String caseSetVisibility;
    private List<String> caseSetMemberIds = new ArrayList<String>();
    private List<AiAssistantOption> caseSetMemberOptions = new ArrayList<AiAssistantOption>();
    private String caseSetNote;
    private String caseSetParentId;
    private String caseSetParentName;
    private String caseSetParentQuery;
    private List<AiAssistantOption> caseSetParentOptions = new ArrayList<AiAssistantOption>();
    private List<AiAssistantOption> caseSetCandidates = new ArrayList<AiAssistantOption>();
    private List<String> caseSetOrderIds = new ArrayList<String>();
    private int caseSetCaseCount;

    /* ---- 批次5：用例目录 ---- */
    /** manage_test_module 动作：create|rename|move|delete|order */
    private String caseModuleAction;
    private String caseModuleActionName;
    private String caseModuleNodeId;
    private String caseModuleNodeName;
    private String caseModuleNodeQuery;
    private String caseModuleParentId;
    private String caseModuleParentName;
    private String caseModuleParentQuery;
    private String caseModuleTargetId;
    private String caseModuleTargetName;
    private String caseModuleTargetQuery;
    private List<String> caseModuleOrderIds = new ArrayList<String>();
    private String caseModuleOrderPosition;
    private List<AiAssistantOption> caseModuleCandidates = new ArrayList<AiAssistantOption>();

    /* ---- 批次5：用例评论 ---- */
    /** manage_case_comment 动作：create|delete */
    private String caseCommentAction;
    private String caseCommentActionName;
    private Long caseCommentId;
    private String caseCommentQuery;
    private String caseCommentPreview;
    private List<AiAssistantOption> caseCommentCandidates = new ArrayList<AiAssistantOption>();

    /* ---- 批次6：版本相关人员 ---- */
    /** manage_version_member 动作：add|remove|remind */
    private String versionMemberAction;
    private String versionMemberActionName;
    /** remove 的目标成员（只允许手动名单） */
    private String versionMemberId;
    private String versionMemberName;
    /** remove 的成员姓名关键词 */
    private String versionMemberQuery;
    /** add 的成员；无法唯一匹配的名称留在 names 里提示 */
    private List<String> versionMemberIds = new ArrayList<String>();
    private List<String> versionMemberNames = new ArrayList<String>();
    /** remove 候选：当前手动名单 */
    private List<AiAssistantOption> versionMemberOptions = new ArrayList<AiAssistantOption>();
    /** add 候选：空间可分配成员 */
    private List<AiAssistantOption> versionMemberAddOptions = new ArrayList<AiAssistantOption>();
    private int versionMemberCurrentCount;

    /* ---- 批次6：版本评论 ---- */
    /** manage_version_comment 动作：create|edit|delete|resolve|unresolve */
    private String versionCommentAction;
    private String versionCommentActionName;
    private String versionCommentId;
    private String versionCommentQuery;
    private String versionCommentPreview;
    private List<AiAssistantOption> versionCommentCandidates = new ArrayList<AiAssistantOption>();

    /* ---- 批次6：版本级显式挂载文档 ---- */
    /** manage_version_docs 动作：link|unlink */
    private String versionDocAction;
    private String versionDocActionName;
    private String versionDocId;
    private String versionDocQuery;
    private String versionDocTitle;
    private List<AiAssistantOption> versionDocCandidates = new ArrayList<AiAssistantOption>();

    /* ---- 批次6：接收提测 ---- */
    private String versionSubmissionId;
    private Integer versionSubmissionRound;
    private List<AiAssistantOption> versionSubmissionOptions = new ArrayList<AiAssistantOption>();
    private int versionSubmissionRecipientCount;
    private int versionSubmissionReceivedCount;

    /* ---- 批次6：交付说明 ---- */
    /** manage_delivery_note 动作：save|snapshot|share|revoke */
    private String deliveryNoteAction;
    private String deliveryNoteActionName;
    private String deliveryNoteAudience;
    private String deliveryNoteSupportContact;
    private String deliveryNoteAcceptance;
    private String deliveryNoteSummary;
    private String deliveryNoteNote;
    private String deliveryNoteTone;
    private String deliveryNoteSnapshotId;
    private String deliveryNoteDocNo;
    private Long deliveryNoteRevision;
    private List<AiAssistantOption> deliveryNoteSnapshotOptions = new ArrayList<AiAssistantOption>();
    private Integer deliveryShareDays;
    private Boolean deliveryShareAllowDownload;
    private String deliveryShareWatermark;

    /* ---- 批次6：发布计划只读分享 ---- */
    /** manage_release_plan_share 动作：create|revoke */
    private String planShareAction;
    private String planShareActionName;
    private String planShareUrl;

    /* ---- 批次7：分支管理 ---- */
    /** manage_branch 动作：create|update|delete */
    private String branchAction;
    private String branchActionName;
    /** create：分支名；update：新分支名（留空保持） */
    private String branchName;
    private String branchTargetBranch;
    /** 是否同时删除 GitLab 远程分支；默认否，远程删除要外部服务可用 */
    private Boolean branchDeleteRemote;

    /* ---- 批次7：里程碑动作 ---- */
    /** milestone_action 动作：reschedule|cancel|achieve|revoke */
    private String milestoneAction;
    private String milestoneActionName;
    private String milestoneReason;
    /** 服务端回填的当前状态名（展示用） */
    private String milestoneCurrentStatusName;

    /* ---- 批次7：分类删除与同级排序 ---- */
    /** categoryAction 复用 save_category 的字段，这里取 delete|reorder */
    private String categoryMoveTargetId;
    private String categoryMoveTargetName;
    private String categoryMoveTargetQuery;
    private List<AiAssistantOption> categoryMoveTargetOptions = new ArrayList<AiAssistantOption>();
    /** first|last|before|after */
    private String categoryOrderPosition;
    private String categoryOrderAnchorId;
    private String categoryOrderAnchorName;
    private String categoryOrderAnchorQuery;
    private List<AiAssistantOption> categoryOrderAnchorOptions = new ArrayList<AiAssistantOption>();
    private int categorySiblingCount;

    /* ---- 批次7：甘特依赖管理 ---- */
    /** manage_dependency 动作：update|delete */
    private String dependencyAction;
    private String dependencyActionName;
    private String dependencyId;
    private String dependencyCurrentType;
    private Integer dependencyCurrentLagDays;

    /* ---- 批次8：项目 / 项目集 ---- */
    /** manage_project 动作：create|update|archive|restore|delete|move_set|reorder|first_release */
    private String projectAction;
    private String projectActionName;
    private String projectId;
    private String projectQuery;
    private String projectTitle;
    private List<AiAssistantOption> projectCandidates = new ArrayList<AiAssistantOption>();
    private String projectNameValue;
    private String projectDescription;
    private String projectObjective;
    private String projectOwnerUserId;
    private String projectSetId;
    private String projectSetName;
    private String projectSetQuery;
    private List<AiAssistantOption> projectSetOptions = new ArrayList<AiAssistantOption>();
    private String projectStatus;
    private String projectTemplate;
    private LocalDate projectPlannedStart;
    private LocalDate projectPlannedEnd;
    private Boolean projectArchived;
    private String projectDeleteConfirm;
    private String projectOrderPosition;
    private String projectOrderAnchorId;
    private String projectOrderAnchorName;
    private String projectOrderAnchorQuery;
    private List<AiAssistantOption> projectOrderAnchorCandidates = new ArrayList<AiAssistantOption>();
    private LocalDate projectFirstReleaseDate;

    /** manage_project_set 动作：create|update|delete|reorder */
    private String setAction;
    private String setActionName;
    private String setId;
    private String setQuery;
    private String setName;
    private List<AiAssistantOption> setCandidates = new ArrayList<AiAssistantOption>();
    private String setNameValue;
    private String setDescription;
    private String setOwnerUserId;
    private String setStatus;
    private String setColor;
    private LocalDate setPlannedStart;
    private LocalDate setPlannedEnd;
    private String setOrderPosition;
    private String setOrderAnchorId;
    private String setOrderAnchorName;
    private String setOrderAnchorQuery;
    private List<AiAssistantOption> setOrderAnchorCandidates = new ArrayList<AiAssistantOption>();

    /* ---- 批次8：看板列与流转矩阵 ---- */
    /** manage_column 动作：create|update|order|delete */
    private String columnAction;
    private String columnActionName;
    private String columnId;
    private String columnQuery;
    private String columnCurrentName;
    private List<AiAssistantOption> columnCandidates = new ArrayList<AiAssistantOption>();
    private String columnNameValue;
    private String columnColor;
    private String columnRule;
    private String columnOrderPosition;
    private String columnOrderAnchorId;
    private String columnOrderAnchorName;
    private String columnOrderAnchorQuery;
    private List<AiAssistantOption> columnOrderAnchorCandidates = new ArrayList<AiAssistantOption>();

    /** manage_transition 动作：save|reset */
    private String transitionAction;
    private String transitionActionName;
    private String transitionFromId;
    private String transitionFromName;
    private List<AiAssistantOption> transitionFromOptions = new ArrayList<AiAssistantOption>();
    private String transitionToId;
    private String transitionToName;
    private List<AiAssistantOption> transitionToOptions = new ArrayList<AiAssistantOption>();
    private String transitionRule;

    /* ---- 批次8：空间成员 ---- */
    /** manage_member 动作：role|department|company|job_title|remove */
    private String memberAction;
    private String memberActionName;
    private String memberUserId;
    private String memberQuery;
    private String memberName;
    private String memberUsername;
    private String memberCurrentRole;
    private boolean memberSelf;
    private List<AiAssistantOption> memberCandidates = new ArrayList<AiAssistantOption>();
    private List<AiAssistantOption> memberOptions = new ArrayList<AiAssistantOption>();
    /** role/department 批量目标（已解析）；memberNames 与之一一对应 */
    private List<String> memberUserIds = new ArrayList<String>();
    private List<String> memberNames = new ArrayList<String>();
    private List<String> memberUnresolvedQueries = new ArrayList<String>();
    private String memberRole;
    private String memberCompany;
    private String memberJobTitle;
    private String memberDepartment;
    private String memberDeleteConfirm;

    /* ---- 批次8：邀请链接 ---- */
    /** manage_invite 动作：create|revoke */
    private String inviteAction;
    private String inviteActionName;
    private String inviteEmail;
    /** revoke：受邀邮箱或邀请码 */
    private String inviteQuery;
    private String inviteTargetId;
    private String inviteTargetName;
    private List<AiAssistantOption> inviteCandidates = new ArrayList<AiAssistantOption>();
    private List<String> inviteGrantProjectIds = new ArrayList<String>();
    private List<String> inviteGrantProjectNames = new ArrayList<String>();
    private List<String> inviteGrantAccesses = new ArrayList<String>();
    private List<AiAssistantOption> inviteGrantProjectOptions = new ArrayList<AiAssistantOption>();
    private List<String> inviteUnresolvedGrants = new ArrayList<String>();

    /* ---- 批次8：共享空间设置 ---- */
    /** manage_space 动作：rename|delete */
    private String spaceAction;
    private String spaceActionName;
    private String spaceName;
    private String spaceCurrentName;
    private String spaceDeleteConfirm;
    private boolean spacePersonal;
    private boolean spaceSoleOwner;

    /* ---- 批次8：空间权限策略与成员标签字典 ---- */
    /** manage_policy 动作：release_access|publication_access|bug_close_access|access_policy|member_labels */
    private String policyAction;
    private String policyActionName;
    private List<AiAssistantOption> policyScopeOptions = new ArrayList<AiAssistantOption>();
    private List<String> policyScopes = new ArrayList<String>();
    private List<String> policyCurrentScopes = new ArrayList<String>();
    private List<String> policyUnresolvedScopes = new ArrayList<String>();
    private List<AiAssistantOption> policyTierOptions = new ArrayList<AiAssistantOption>();
    /** access_policy：卡片默认展开的档位 write|test */
    private String policyTier;
    /** access_policy：用户给了增量指令但没指明档位时为 true，用于提示补充档位 */
    private boolean policyCapChangeRequested;
    private List<AiAssistantOption> policyCapOptions = new ArrayList<AiAssistantOption>();
    private List<String> policyWriteCaps = new ArrayList<String>();
    private List<String> policyTestCaps = new ArrayList<String>();
    private List<String> policyCurrentWriteCaps = new ArrayList<String>();
    private List<String> policyCurrentTestCaps = new ArrayList<String>();
    private List<String> policyUnresolvedCaps = new ArrayList<String>();
    private List<AiAssistantOption> policyLabelKindOptions = new ArrayList<AiAssistantOption>();
    private String policyLabelKind;
    private String policyLabelAction;
    private List<String> policyLabelValues = new ArrayList<String>();
    private List<String> policyLabelCurrentValues = new ArrayList<String>();

    /* ---- 批次8：个人资料 / 通知偏好 / 计时设置 ---- */
    private String profileDisplayName;
    private String profileCurrentDisplayName;
    private String profileEmail;
    private String profileCurrentEmail;
    private List<AiAssistantOption> notifyPrefEventOptions = new ArrayList<AiAssistantOption>();
    private String notifyPrefEventType;
    private String notifyPrefEventName;
    private Boolean notifyPrefInApp;
    private Boolean notifyPrefEmail;
    private Boolean notifyPrefWecom;
    private boolean notifyPrefCurrentInApp;
    private boolean notifyPrefCurrentEmail;
    private Boolean notifyPrefCurrentWecom;
    private Integer workStartHour;
    private Integer workEndHour;
    private Integer workMaxHours;
    private Integer workCurrentStartHour;
    private Integer workCurrentEndHour;
    private Integer workCurrentMaxHours;

    /* ---- 批次8：自动化规则 / 报告订阅 ---- */
    /** manage_automation 动作：rules|report|report_send */
    private String automationAction;
    private String automationActionName;
    private List<AiAssistantOption> automationRuleOptions = new ArrayList<AiAssistantOption>();
    private Map<String, Boolean> automationRules = new LinkedHashMap<String, Boolean>();
    private Map<String, Boolean> automationCurrentRules = new LinkedHashMap<String, Boolean>();
    private Integer automationOverdueDays;
    private Integer automationCurrentOverdueDays;
    private String reportType;
    private String reportTypeName;
    private List<AiAssistantOption> reportTypeOptions = new ArrayList<AiAssistantOption>();
    private Boolean reportEnabled;
    private boolean reportCurrentEnabled;
    private String reportChannels;
    private String reportCurrentChannels;
    private Integer reportWeekday;
    private Integer reportCurrentWeekday;
    private Integer reportSendHour;
    private Integer reportCurrentSendHour;
    private boolean reportMailEnabled = true;
    private String reportVersionId;
    private String reportVersionTitle;
    private List<AiAssistantOption> reportVersionCandidates = new ArrayList<AiAssistantOption>();

    /* ---- 批次8：管理催办 ---- */
    private List<String> nudgeTaskIds = new ArrayList<String>();
    private List<String> nudgeTaskTitles = new ArrayList<String>();
    private List<String> nudgeQueries = new ArrayList<String>();
    private List<String> nudgeUnresolvedQueries = new ArrayList<String>();
    private List<AiAssistantOption> nudgeCandidates = new ArrayList<AiAssistantOption>();
    private int nudgeOverdueCount;
    private boolean nudgeAll;

    /* ---- 批次8：空间推送开关 ---- */
    private Boolean notifyEnabled;
    private boolean notifyCurrentEnabled;
    private Boolean notifyInAppEnabled;
    private boolean notifyCurrentInAppEnabled;
    private String notifyChannel;
    private String notifyCurrentChannel;
    private List<AiAssistantOption> notifyChannelOptions = new ArrayList<AiAssistantOption>();
    private boolean notifyConfigured;

    /* ---- 批次8：甘特只读分享 ---- */
    private String ganttShareAction;
    private String ganttShareActionName;
    private boolean ganttShareActive;
    private String ganttShareExpiresAt;
    private String ganttShareUrl;

    /* ---- 批次9：工作项转风险 ---- */
    /** overdue|blocked|stagnant */
    private String riskKind;
    private String riskKindName;

    /* ---- 批次9：甘特基线 ---- */
    /** capture|clear */
    private String baselineAction;
    private String baselineActionName;
    private Integer baselineCount;
    private String baselineAt;

    /* ---- 批次9：分支人工判定 ---- */
    /** done|canceled|ignored|clear */
    private String branchOutcome;
    private String branchOutcomeName;
    private String branchOutcomeReason;
    private String branchOutcomeNote;
    private List<String> branchQueries = new ArrayList<String>();
    private List<String> branchOutcomeIds = new ArrayList<String>();
    private List<String> branchOutcomeTitles = new ArrayList<String>();
    private List<String> branchUnmatchedQueries = new ArrayList<String>();
    private List<AiAssistantOption> branchOutcomeCandidates = new ArrayList<AiAssistantOption>();

    /* ---- 批次9：发布准备 ---- */
    /** notify|receipt|check|uncheck */
    private String prepAction;
    private String prepActionName;
    /** owners|all */
    private String prepScope;
    private Boolean prepOnlyUnconfirmed;
    private List<String> prepChannels = new ArrayList<String>();
    /** check：ok|risk */
    private String prepState;
    private Integer prepRecipientCount;
    private Integer prepUnconfirmedCount;
    private Boolean prepEmailAvailable;
    private String prepTaskQuery;
    private String prepTaskId;
    private String prepTaskTitle;
    private List<AiAssistantOption> prepTaskCandidates = new ArrayList<AiAssistantOption>();
    private Integer prepMineTotal;
    private Integer prepMinePending;
    private String prepReceiptState;

    /* ---- 批次9：优先级字典 ---- */
    /** update|reset */
    private String priorityAction;
    private String priorityActionName;
    private String priorityCode;
    private String priorityName;
    private String priorityColor;
    private String priorityCurrentName;
    private String priorityCurrentColor;
    private List<AiAssistantOption> priorityRows = new ArrayList<AiAssistantOption>();

    /* ---- 需求缺口补齐：create_demand_tasks ---- */
    /** 每条缺口需求默认新建一个工作项；服务端解析后回填，确认时按 demandTasks 重新校验 */
    private List<AiAssistantDemandTaskItem> demandTaskItems = new ArrayList<AiAssistantDemandTaskItem>();
    private Integer demandTaskTotal;

    /* ---- 批次9：周五补记 ---- */
    /** start|submit|undo|skip|no_other_risk|decision|time */
    private String catchupAction;
    private String catchupActionName;
    /** 目标周任意一天 yyyy-MM-dd，空=本周 */
    private String catchupWeek;
    private String catchupWeekStart;
    private String catchupWeekEnd;
    /** none|draft|skipped|submitted */
    private String catchupStatus;
    private String catchupStatusLabel;
    private String catchupDraftKey;
    private String catchupDraftTitle;
    /** work|risk */
    private String catchupKind;
    /** accept|skip|merge|answer|edit|confirm|record|ignore|unblock|clear */
    private String catchupDecision;
    private String catchupDecisionName;
    /** 完成|进行中|阻塞|不是工作项 */
    private String catchupAnswer;
    private String catchupTitle;
    private String catchupNote;
    private List<AiAssistantOption> catchupDraftOptions = new ArrayList<AiAssistantOption>();
    private List<String> catchupUnmatchedQueries = new ArrayList<String>();
    private List<CatchupTimeRequest.Cell> catchupTimeCells = new ArrayList<CatchupTimeRequest.Cell>();
    /** 与 catchupTimeCells 一一对应的展示文案 */
    private List<String> catchupTimeLabels = new ArrayList<String>();
    private Boolean catchupNoOtherRiskValue;
    private Integer catchupPendingCount;
    private Integer catchupTotalCount;
}
package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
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
    /** pass | rej | plan | replan | unpass | unplan | cancel | restore | reopen */
    private String demandAction;
    private String note;
    private String versionId;
    private LocalDate plannedStart;
    private LocalDate plannedEnd;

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
}
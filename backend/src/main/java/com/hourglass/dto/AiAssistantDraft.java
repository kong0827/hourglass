package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;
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

    /* ---- 计划内依赖：只能引用更早步骤，确认时用前序结果注入 ---- */
    /** create_task 拆分自 / demand_action 目标：前序步骤新建的需求序号 */
    private Integer demandIdFromStep;
    /** move_task / update_task / add_subtask / add_dependency / add_comment / log_time 目标：前序步骤新建的工作项序号 */
    private Integer taskIdFromStep;
    /** add_dependency 前驱：前序步骤新建的工作项序号 */
    private Integer dependsOnTaskIdFromStep;
    /** create_task / create_demand 所属项目：前序步骤新建需求所在项目的序号 */
    private Integer reqIdFromStep;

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
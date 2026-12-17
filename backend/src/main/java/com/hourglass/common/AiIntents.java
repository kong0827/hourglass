package com.hourglass.common;

/**
 * AI 用量类型：能力注册表与各个控制器共用一份字符串。
 *
 * <p>这些值已经写进 ai_usage_daily，管理员看板的分类口径靠它；改名等于改历史数据，
 * 新增能力时只追加常量，不要在控制器里手写字符串。
 */
public final class AiIntents {

    public static final String REQDOC_SPLIT = "feature:reqdoc_split";
    public static final String REQDOC_AUDIT = "feature:reqdoc_audit";
    public static final String REQDOC_SELECTION = "feature:selection";
    public static final String REQDOC_SELECTION_TASKS = "feature:selection_tasks";
    public static final String REQDOC_TESTCASES = "feature:testcase_gen";
    /** 用例完整性检查：对照需求与工作项，找当前筛选用例集的覆盖缺口 */
    public static final String CASE_AUDIT = "feature:case_audit";
    /** 测试计划检查：发布前看必测、失败、阻塞与执行进度是否够格 */
    public static final String PLAN_AUDIT = "feature:plan_audit";
    public static final String REQDOC_SUMMARY = "feature:reqdoc_summary";
    public static final String REQDOC_ASK = "feature:reqdoc_ask";
    /** 文档评论 AI 总结：结论、未决、待办与风险、逐条建议 */
    public static final String REQDOC_COMMENT_SUMMARY = "feature:reqdoc_comment_summary";
    /** 单条划线讨论提炼结论并写回正文 */
    public static final String REQDOC_COMMENT_CONCLUSION = "feature:reqdoc_comment_conclusion";
    /** 需求池评论 AI 总结 */
    public static final String DEMAND_COMMENT_SUMMARY = "feature:demand_comment_summary";
    /** 工作项评论 AI 总结 */
    public static final String TASK_COMMENT_SUMMARY = "feature:task_comment_summary";
    public static final String DEMAND_SPLIT = "feature:demand_split";
    public static final String WEEKLY = "feature:weekly";
    /** 团队周回顾「AI 起草」：按团队流转/测试/文档事实出总结与下周关注点 */
    public static final String TEAM_WEEKLY = "feature:team_weekly";
    /** 周期回顾 AI 对话：整体 / 按人总结、风险与推进分析，可继续追问调整 */
    public static final String REVIEW_CHAT = "feature:review_chat";
    /** 通知中心 AI 解读：未读消息与到期工作项的只读总结，可继续追问调整 */
    public static final String MESSAGE_DIGEST_CHAT = "feature:message_digest_chat";
    public static final String INVESTMENT = "feature:investment";
    public static final String PORTFOLIO = "feature:portfolio";
    public static final String RELEASE_SUMMARY = "feature:release_summary";
    /** 发布通知：按交付说明事实生成一段可直接发群的通知 */
    public static final String RELEASE_NOTICE = "feature:release_notice";
    /** 权限说明：解释成员在空间 / 项目里的角色、可见与可写来源 */
    public static final String ACCESS_EXPLAIN = "feature:access_explain";
    /** 项目周报摘要：项目健康 + 需求缺口 + 测试覆盖 + 风险合成一段 */
    public static final String PROJECT_DIGEST = "feature:project_digest";
    /** 缺陷分诊：按严重度、逾期与阻塞给出处理顺序 */
    public static final String BUG_TRIAGE = "feature:bug_triage";
    /** 跨文档检索：在可见文档里按关键词检索并带章节引用 */
    public static final String DOC_SEARCH = "feature:doc_search";
    /** 语义检索：跨文档/需求/工作项/用例的本地混合检索 */
    public static final String KNOWLEDGE_SEARCH = "feature:knowledge_search";
    /** 知识库问答：检索可见资料后带引用作答（未配模型时退回本地摘要） */
    public static final String KNOWLEDGE_ASK = "feature:knowledge_ask";
    /** 发布记录 / 工作台被校验拦住时，按报错与候选清单给出可确认的字段修正 */
    public static final String RELEASE_FIX = "feature:release_fix";
    public static final String DRAFT_ACCEPTANCE = "draft:acceptance";
    public static final String DRAFT_TASK_DONE = "draft:task_done";
    public static final String DRAFT_FORM = "draft:form";
    public static final String DRAFT_DEMAND_INTENT = "draft:demand_intent";
    /** 按工作项起草关联需求：把工作项标题/描述整理成需求表单草稿，人工确认后新建并关联 */
    public static final String DRAFT_DEMAND_FROM_TASK = "draft:demand_from_task";
    /** 按测试用例起草关联需求：把用例标题/前置条件/步骤整理成需求表单草稿，人工确认后新建并关联 */
    public static final String DRAFT_DEMAND_FROM_CASE = "draft:demand_from_case";
    public static final String DRAFT_TASK_INTENT = "draft:task_intent";
    public static final String DRAFT_DOC_INTENT = "draft:doc_intent";
    public static final String DRAFT_VERSION_INTENT = "draft:version_intent";
    public static final String DRAFT_CASE_INTENT = "draft:case_intent";
    public static final String DRAFT_VERSION_DESC = "draft:version_desc";
    public static final String DRAFT_CASE_STEPS = "draft:case_steps";
    /** 确认台自然语言调整：只回字段补丁，最终创建仍走原 apply 接口 */
    public static final String DRAFT_ADJUST = "draft:adjust";
    public static final String GOVERNANCE_ATTRIBUTION = "feature:governance_attribution";
    public static final String REQDOC_TOC = "feature:reqdoc_toc";
    /** 全文格式化：只统一标题 / 列表 / 表格 / 段落版式，不改写内容 */
    public static final String REQDOC_FORMAT = "feature:reqdoc_format";
    public static final String REQDOC_COMPOSE = "feature:reqdoc_compose";
    public static final String REQDOC_REFRESH = "feature:reqdoc_refresh";
    public static final String DEMAND_PRD = "feature:demand_prd";
    public static final String DESCRIBE_CONTINUE = "feature:describe_continue";
    /** 缺陷改派建议：规则出候选（需求评审人/创建人、同类历史指派），模型只复核，人工确认后才改负责人 */
    public static final String DEFECT_ASSIGN = "feature:defect_assign";

    private AiIntents() {
    }
}

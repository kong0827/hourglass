package com.hourglass.service;

import com.hourglass.common.AiDomains;
import com.hourglass.common.AiIntents;
import com.hourglass.common.AiReadiness;
import com.hourglass.dto.AiCapabilitiesView;
import com.hourglass.dto.AiCapability;
import com.hourglass.dto.AiCapabilityParam;
import com.hourglass.dto.AiConfigView;
import com.hourglass.dto.ReqProgress;
import org.springframework.beans.BeanUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * AI 能力注册表：页面按钮、助手与用量看板共用同一份能力定义。
 *
 * <p>这里只声明「有哪些能力、怎么调用、要什么权限、产出什么」；
 * 是否可用由当前用户的 AI 配置、项目写权限与当日额度决定，不信任前端传来的任何能力标识。
 * 新增能力时在 {@link #buildSpecs()} 里加一条并补 {@link com.hourglass.common.AiIntents} 常量，
 * 控制器只引用能力 id，不再各写一份 intent 字符串。
 */
@Service
public class AiCapabilityRegistry {

    /** 页面上下文：前端按当前页面筛能力，助手路由后续也复用这些标识 */
    public static final String CTX_REQDOC_READER = "reqdoc.reader";
    public static final String CTX_REQDOC_EDITOR = "reqdoc.editor";
    public static final String CTX_REQDOC_NEW = "reqdoc.new";
    public static final String CTX_DEMAND_DETAIL = "demand.detail";
    public static final String CTX_DEMAND_FORM = "demand.form";
    /** 需求池列表（清单/看板行）：行级 AI 动作从这里发起，复用详情页同一批能力 */
    public static final String CTX_DEMAND_LIST = "demand.list";
    /** 缺陷清单（测试 → 缺陷）：分诊类只读能力从这里发起；缺陷详情复用工作项抽屉，不另设上下文 */
    public static final String CTX_DEFECT_LIST = "defect.list";
    public static final String CTX_TASK_DRAWER = "task.drawer";
    public static final String CTX_TASK_LIST = "tasks.list";
    public static final String CTX_VERSION_DRAWER = "version.drawer";
    public static final String CTX_CASE_DRAWER = "case.drawer";
    /** 用例清单（筛选后的列表页）：分析范围取当前筛选，不依赖打开的某条用例 */
    public static final String CTX_CASE_LIST = "case.list";
    public static final String CTX_PLAN_DETAIL = "plan.detail";
    /** 测试计划列表（测试 → 计划）：跨计划的批量检查从这里发起；单计划检查仍走计划详情 plan.detail */
    public static final String CTX_PLAN_LIST = "plan.list";
    public static final String CTX_RELEASE_DETAIL = "release.detail";
    public static final String CTX_REPORT_WEEKLY = "report.weekly";
    public static final String CTX_REPORT_INVESTMENT = "report.investment";
    public static final String CTX_REPORT_PORTFOLIO = "report.portfolio";
    /** 治理面板：归因等治理建议只在治理入口出现，不混进全局，避免「全局」一名两用 */
    public static final String CTX_GOVERNANCE = "governance";
    /** 通知中心：消息页与顶栏通知面板共用未读/到期事实 */
    public static final String CTX_MESSAGES = "messages";
    public static final String CTX_GLOBAL = "global";

    private static final List<AiCapability> SPECS = buildSpecs();
    private static final Map<String, AiCapability> BY_ID = index(SPECS);

    private final AiConfigService configService;
    private final AiUsageService usageService;
    private final RequirementService requirementService;
    private final ProjectAccessService projectAccess;
    private final AiDomainSettingService domainSettings;

    /** 同一空间同一能力的每日调用上限；0 = 不限额（默认，保持既有行为） */
    @Value("${app.ai.capability.daily-limit:0}")
    private int dailyLimit;

    public AiCapabilityRegistry(AiConfigService configService, AiUsageService usageService,
                                RequirementService requirementService, ProjectAccessService projectAccess,
                                AiDomainSettingService domainSettings) {
        this.configService = configService;
        this.usageService = usageService;
        this.requirementService = requirementService;
        this.projectAccess = projectAccess;
        this.domainSettings = domainSettings;
    }

    public AiCapabilitiesView view(String userId, String workspaceId) {
        AiConfigView cfg = configService.view(userId, workspaceId);
        String role = projectAccess.roleOf(workspaceId, userId);
        return assemble(SPECS, AiReadiness.ready(cfg), cfg.getStatus(), cfg.getSource(), cfg.getSourceName(),
                role, canWriteAnyProject(workspaceId, userId, role),
                usageService.callsToday(workspaceId), dailyLimit,
                domainSettings.disabledDomains(workspaceId));
    }

    /** 按当前用户的配置、写权限与额度解析一项能力；未知 id 或不可用时返回带原因的副本 */
    public AiCapability resolve(String userId, String workspaceId, String id) {
        if (id == null || !BY_ID.containsKey(id)) {
            return null;
        }
        for (AiCapability c : view(userId, workspaceId).getCapabilities()) {
            if (id.equals(c.getId())) {
                return c;
            }
        }
        return null;
    }

    /** 控制器按 id 取能力的静态定义（只读），未知 id 属于编码错误，直接报出来 */
    public static AiCapability find(String id) {
        AiCapability c = BY_ID.get(id);
        if (c == null) {
            throw new IllegalArgumentException("未注册的 AI 能力：" + id);
        }
        return c;
    }

    public static List<AiCapability> all() {
        return SPECS;
    }

    /**
     * 组装下发视图：复制静态定义后补齐额度与可用性，避免把请求态写回共享定义。
     * 纯函数，便于单测直接覆盖权限 / 额度的组合。
     */
    static AiCapabilitiesView assemble(List<AiCapability> specs, boolean aiReady, String aiStatus,
                                      String aiSource, String aiSourceName, String role, boolean canWrite,
                                      Map<String, Integer> usedToday, int limit) {
        return assemble(specs, aiReady, aiStatus, aiSource, aiSourceName, role, canWrite, usedToday, limit,
                Collections.<String>emptySet());
    }

    /** 带能力域覆盖的组装：关闭的域置为不可用并给出原因，其余逻辑与不限额版本一致。 */
    static AiCapabilitiesView assemble(List<AiCapability> specs, boolean aiReady, String aiStatus,
                                      String aiSource, String aiSourceName, String role, boolean canWrite,
                                      Map<String, Integer> usedToday, int limit, Set<String> disabledDomains) {
        AiCapabilitiesView v = new AiCapabilitiesView();
        v.setAiReady(aiReady);
        v.setAiStatus(aiStatus);
        v.setAiSource(aiSource);
        v.setAiSourceName(aiSourceName);
        v.setRole(role);
        v.setCanWriteAnyProject(canWrite);

        List<AiCapability> out = new ArrayList<AiCapability>();
        for (AiCapability spec : specs) {
            AiCapability c = new AiCapability();
            BeanUtils.copyProperties(spec, c);
            c.setContexts(new ArrayList<String>(spec.getContexts()));
            c.setParams(new ArrayList<AiCapabilityParam>(spec.getParams()));

            int effectiveLimit = spec.getUsageIntent() != null ? Math.max(0, limit) : 0;
            Integer used = spec.getUsageIntent() == null || usedToday == null
                    ? null : valueOf(usedToday.get(spec.getUsageIntent()));
            c.setDailyLimit(effectiveLimit > 0 ? effectiveLimit : null);
            c.setUsedToday(used);
            c.setRemainingToday(effectiveLimit > 0 && used != null
                    ? Math.max(0, effectiveLimit - used) : null);

            String domain = spec.getDomain();
            boolean domainDisabled = domain != null && disabledDomains != null && disabledDomains.contains(domain);
            boolean writeOk = !spec.isRequiresWrite() || canWrite;
            boolean quotaOk = effectiveLimit <= 0 || (used != null && used < effectiveLimit);
            c.setAvailable(aiReady && writeOk && quotaOk && !domainDisabled);
            c.setUnavailableReason(reason(aiReady, aiStatus, writeOk, quotaOk, effectiveLimit,
                    domainDisabled ? AiDomains.name(domain) : null));
            out.add(c);
        }
        v.setCapabilities(out);
        return v;
    }

    private static String reason(boolean aiReady, String aiStatus, boolean writeOk, boolean quotaOk, int limit,
                                 String disabledDomainName) {
        if (disabledDomainName != null) {
            return "「" + disabledDomainName + "」能力已在本空间关闭，联系空间管理员开启";
        }
        if (!aiReady) {
            return aiStatus == null || aiStatus.trim().isEmpty()
                    ? "还没有可用的 AI，请先到「个人设置 → AI 设置」配置" : aiStatus;
        }
        if (!writeOk) {
            return "当前空间没有你可写的项目";
        }
        if (!quotaOk) {
            return "今日 AI 次数已用完（" + limit + " 次），明天再试或联系管理员调整额度";
        }
        return null;
    }

    private boolean canWriteAnyProject(String workspaceId, String userId, String role) {
        if (ProjectAccessService.isPrivileged(role)) {
            return true;
        }
        if (role == null || ProjectAccessService.isViewer(role)) {
            return false;
        }
        for (ReqProgress p : requirementService.list(workspaceId, userId)) {
            if (p != null && p.getId() != null && p.getArchivedAt() == null
                    && projectAccess.canWrite(workspaceId, userId, p.getId())) {
                return true;
            }
        }
        return false;
    }

    private static Integer valueOf(Integer n) {
        return n == null ? Integer.valueOf(0) : n;
    }

    private static Map<String, AiCapability> index(List<AiCapability> specs) {
        Map<String, AiCapability> map = new LinkedHashMap<String, AiCapability>();
        for (AiCapability c : specs) {
            if (map.put(c.getId(), c) != null) {
                throw new IllegalStateException("AI 能力 id 重复：" + c.getId());
            }
        }
        return map;
    }

    private static List<AiCapability> buildSpecs() {
        List<AiCapability> list = new ArrayList<AiCapability>();

        list.add(spec("reqdoc.split", "拆成工作项", "把文档拆成可执行的工作项草稿，勾选确认后再创建",
                "doc", Arrays.asList(CTX_REQDOC_READER, CTX_REQDOC_EDITOR), "task_draft",
                "/api/ai/reqdoc/{id}/split", "/api/ai/reqdoc/{id}/tasks",
                AiIntents.REQDOC_SPLIT, true, false, true, 40,
                params(AiCapabilityParam.of("docId", true, "需求文档 ID"),
                        AiCapabilityParam.of("maxTasks", false, "最多生成条数，服务端另有上限"))));

        list.add(spec("reqdoc.audit", "检查完成度", "检查文档里的功能点是否都有工作项覆盖",
                "doc", Arrays.asList(CTX_REQDOC_READER, CTX_REQDOC_EDITOR), "audit",
                "/api/ai/reqdoc/{id}/audit", null,
                AiIntents.REQDOC_AUDIT, false, false, true, 40,
                params(AiCapabilityParam.of("docId", true, "需求文档 ID"))));

        list.add(spec("reqdoc.summary", "生成摘要", "按章节分块生成文档摘要，只读草稿，不写正文",
                "doc", Arrays.asList(CTX_REQDOC_READER, CTX_REQDOC_EDITOR), "markdown",
                "/api/ai/reqdoc/{id}/summary", null,
                AiIntents.REQDOC_SUMMARY, false, false, true, 60,
                params(AiCapabilityParam.of("docId", true, "需求文档 ID"))));

        list.add(spec("reqdoc.ask", "提问文档", "只在本篇文档的章节里检索并带引用回答",
                "doc", Arrays.asList(CTX_REQDOC_READER, CTX_REQDOC_EDITOR), "answer",
                "/api/ai/reqdoc/{id}/ask", null,
                AiIntents.REQDOC_ASK, false, false, false, 30,
                params(AiCapabilityParam.of("docId", true, "需求文档 ID"),
                        AiCapabilityParam.of("question", true, "问题，最多 500 字"))));

        list.add(spec("reqdoc.comment_summary", "总结评论", "总结文档评论的结论、未决问题、待办与风险，并给逐条处理建议；只读不发表",
                "doc", Arrays.asList(CTX_REQDOC_READER, CTX_REQDOC_EDITOR), "markdown",
                "/api/ai/reqdoc/{id}/comments/summary", null,
                AiIntents.REQDOC_COMMENT_SUMMARY, false, false, true, 40,
                params(AiCapabilityParam.of("docId", true, "需求文档 ID"))));

        list.add(spec("reqdoc.comment_conclusion", "提炼评论结论", "提炼单条划线讨论的一致结论，预览确认后写回文档正文；不改原句与评论状态",
                "doc", Arrays.asList(CTX_REQDOC_READER, CTX_REQDOC_EDITOR), "conclusion",
                "/api/ai/reqdoc/{id}/comments/conclusion", "/api/ai/reqdoc/{id}/comments/conclusion/apply",
                AiIntents.REQDOC_COMMENT_CONCLUSION, false, false, true, 40,
                params(AiCapabilityParam.of("docId", true, "需求文档 ID"),
                        AiCapabilityParam.of("commentId", true, "线程里的评论 ID（根评论或回复）"))));

        list.add(spec("reqdoc.selection", "选区改写", "改写、缩写、扩写、续写、润色、补验收标准、解释、总结、翻译、校对或格式化选中的文字，只给建议不自动改文档",
                "doc", Arrays.asList(CTX_REQDOC_EDITOR), "text",
                "/api/ai/reqdoc/{id}/selection", null,
                AiIntents.REQDOC_SELECTION, true, false, false, 15,
                params(AiCapabilityParam.of("docId", true, "需求文档 ID"),
                        AiCapabilityParam.of("action",
                                true, "rewrite / shorten / expand / continue / polish / acceptance / explain / summarize / translate / proofread / format"),
                        AiCapabilityParam.of("selection", true, "选中的原文（format 支持 Markdown 与富文本，最多 8000 字）"))));

        list.add(spec("reqdoc.selection_tasks", "选区提工作项", "把选中的一段文字拆成工作项草稿，确认后再创建",
                "doc", Arrays.asList(CTX_REQDOC_EDITOR), "task_draft",
                "/api/ai/reqdoc/{id}/selection/tasks", "/api/ai/reqdoc/{id}/tasks",
                AiIntents.REQDOC_SELECTION_TASKS, true, false, true, 40,
                params(AiCapabilityParam.of("docId", true, "需求文档 ID"),
                        AiCapabilityParam.of("selection", true, "选中的原文"))));

        list.add(spec("reqdoc.testcases", "生成测试用例", "从文档生成测试用例草稿，勾选确认后创建到文档所在项目",
                "doc", Arrays.asList(CTX_REQDOC_READER, CTX_REQDOC_EDITOR, CTX_CASE_LIST), "testcase_draft",
                "/api/ai/testcases/generate", "/api/ai/testcases/apply",
                AiIntents.REQDOC_TESTCASES, true, true, true, 60,
                params(AiCapabilityParam.of("docId", true, "来源文档 ID"),
                        AiCapabilityParam.of("maxCases", false, "最多生成条数，服务端另有上限"))));

        list.add(spec("demand.split", "拆成工作项", "读需求描述与验收标准，拆成工作项草稿，确认后再创建",
                "demand", Arrays.asList(CTX_DEMAND_DETAIL, CTX_DEMAND_FORM, CTX_DEMAND_LIST), "task_draft",
                "/api/ai/demands/{id}/split", "/api/ai/demands/{id}/tasks",
                AiIntents.DEMAND_SPLIT, true, false, true, 40,
                params(AiCapabilityParam.of("demandId", true, "需求池条目 ID"),
                        AiCapabilityParam.of("maxTasks", false, "最多生成条数，服务端另有上限"))));

        list.add(spec("demand.comment_summary", "总结评论", "总结需求评论的结论、未决问题、待办与风险，并给逐条处理建议；只读不发表",
                "demand", Arrays.asList(CTX_DEMAND_DETAIL), "markdown",
                "/api/ai/demands/{id}/comments/summary", null,
                AiIntents.DEMAND_COMMENT_SUMMARY, false, false, true, 40,
                params(AiCapabilityParam.of("demandId", true, "需求池条目 ID"))));

        list.add(spec("field.acceptance", "验收标准草稿", "根据标题与描述生成可核对的验收标准，回填表单不自动保存",
                "field", Arrays.asList(CTX_DEMAND_FORM), "field_items",
                "/api/ai/drafts/acceptance", null,
                AiIntents.DRAFT_ACCEPTANCE, true, false, false, 15,
                params(AiCapabilityParam.of("projectId", true, "所属项目 ID"),
                        AiCapabilityParam.of("title", true, "需求标题"),
                        AiCapabilityParam.of("description", false, "需求描述"),
                        AiCapabilityParam.of("existing", false, "已有验收标准，避免重复"))));

        list.add(spec("field.task_done", "完成标准草稿", "根据工作项标题与描述生成完成标准，回填编辑器不自动保存",
                "field", Arrays.asList(CTX_TASK_DRAWER), "field_items",
                "/api/ai/drafts/task-done", null,
                AiIntents.DRAFT_TASK_DONE, true, false, false, 15,
                params(AiCapabilityParam.of("projectId", true, "所属项目 ID"),
                        AiCapabilityParam.of("title", true, "工作项标题"),
                        AiCapabilityParam.of("description", false, "工作项描述"))));

    list.add(spec("field.form_draft", "AI 补全表单", "根据标题与已有内容生成描述、验收或完成标准、复现步骤草稿，逐项采纳不自动保存",
                "field", Arrays.asList(CTX_DEMAND_FORM, CTX_TASK_DRAWER), "form_draft",
                "/api/ai/drafts/form", null,
                AiIntents.DRAFT_FORM, true, true, false, 20,
                params(AiCapabilityParam.of("projectId", true, "所属项目 ID"),
                        AiCapabilityParam.of("entityType", true, "demand / task / bug"),
                        AiCapabilityParam.of("title", true, "标题"),
                        AiCapabilityParam.of("description", false, "当前描述"))));

        list.add(spec("demand.intent", "一句话填需求", "把一句话解析成标题、描述、验收标准等字段草稿，先对比再写入表单",
                "demand", Arrays.asList(CTX_DEMAND_FORM), "form_draft",
                "/api/ai/drafts/demand-intent", null,
                AiIntents.DRAFT_DEMAND_INTENT, true, true, false, 20,
                params(AiCapabilityParam.of("projectId", true, "所属项目 ID"),
                        AiCapabilityParam.of("text", true, "一句话需求，最多 500 字"))));

        list.add(spec("demand.from_task", "AI 建需求并关联", "根据工作项标题与描述起草一条需求，打开新建表单确认后创建并自动关联到当前工作项",
                "demand", Arrays.asList(CTX_TASK_DRAWER), "form_draft",
                "/api/ai/drafts/demand-from-task", null,
                AiIntents.DRAFT_DEMAND_FROM_TASK, true, true, false, 20,
                params(AiCapabilityParam.of("projectId", true, "所属项目 ID"),
                        AiCapabilityParam.of("title", true, "工作项标题"),
                        AiCapabilityParam.of("description", false, "工作项描述"),
                        AiCapabilityParam.of("hint", false, "补充线索，最多 500 字"))));

        list.add(spec("demand.from_case", "AI 建需求并关联", "根据测试用例标题、前置条件与步骤起草一条需求，打开新建表单确认后创建并自动关联到当前用例",
                "demand", Arrays.asList(CTX_CASE_DRAWER, CTX_CASE_LIST), "form_draft",
                "/api/ai/drafts/demand-from-case", null,
                AiIntents.DRAFT_DEMAND_FROM_CASE, true, true, false, 20,
                params(AiCapabilityParam.of("projectId", true, "所属项目 ID"),
                        AiCapabilityParam.of("title", true, "测试用例标题"),
                        AiCapabilityParam.of("precondition", false, "前置条件"),
                        AiCapabilityParam.of("steps", false, "执行步骤，最多 4000 字"),
                        AiCapabilityParam.of("hint", false, "补充线索，最多 500 字"))));

        list.add(spec("task.intent", "一句话填工作项", "把一句话解析成标题、描述、优先级与计划日期草稿，先对比再写入表单",
                "task", Arrays.asList(CTX_TASK_DRAWER), "form_draft",
                "/api/ai/drafts/task-intent", null,
                AiIntents.DRAFT_TASK_INTENT, true, true, false, 20,
                params(AiCapabilityParam.of("projectId", true, "所属项目 ID"),
                        AiCapabilityParam.of("text", true, "一句话工作项，最多 500 字"))));

        list.add(spec("task.comment_summary", "总结评论", "总结工作项评论里的结论、待办与风险，并给逐条处理建议；只读不发表",
                "task", Arrays.asList(CTX_TASK_DRAWER), "markdown",
                "/api/ai/tasks/{id}/comments/summary", null,
                AiIntents.TASK_COMMENT_SUMMARY, false, false, true, 40,
                params(AiCapabilityParam.of("taskId", true, "工作项 ID"))));

        list.add(spec("doc.intent", "一句话新建文档", "把一句话解析成文档名称、分类、类型与可见范围草稿，先对比再写入表单",
                "doc", Arrays.asList(CTX_REQDOC_NEW), "form_draft",
                "/api/ai/drafts/doc-intent", null,
                AiIntents.DRAFT_DOC_INTENT, true, true, false, 20,
                params(AiCapabilityParam.of("projectId", true, "归属项目 ID"),
                        AiCapabilityParam.of("text", true, "一句话文档，最多 500 字"))));

        list.add(spec("version.intent", "一句话新建版本", "把一句话解析成版本名称、说明与计划日期草稿，先对比再写入表单",
                "version", Arrays.asList(CTX_VERSION_DRAWER), "form_draft",
                "/api/ai/drafts/version-intent", null,
                AiIntents.DRAFT_VERSION_INTENT, true, true, false, 20,
                params(AiCapabilityParam.of("projectId", true, "所属项目 ID"),
                        AiCapabilityParam.of("text", true, "一句话版本，最多 500 字"))));

        list.add(spec("version.desc", "改写版本说明", "润色、精简或扩写已有版本说明，只依据现有事实，不自动保存",
                "version", Arrays.asList(CTX_VERSION_DRAWER), "text",
                "/api/ai/drafts/version-desc", null,
                AiIntents.DRAFT_VERSION_DESC, true, true, false, 15,
                params(AiCapabilityParam.of("projectId", true, "所属项目 ID"),
                        AiCapabilityParam.of("name", true, "版本名称"),
                        AiCapabilityParam.of("action", true, "polish / shorten / expand"),
                        AiCapabilityParam.of("current", true, "当前版本说明"))));

        list.add(spec("case.intent", "一句话新建用例", "把一句话解析成用例标题、优先级、类型、阶段与前置条件草稿，先对比再写入表单",
                "case", Arrays.asList(CTX_CASE_DRAWER), "form_draft",
                "/api/ai/drafts/case-intent", null,
                AiIntents.DRAFT_CASE_INTENT, true, true, false, 20,
                params(AiCapabilityParam.of("projectId", true, "所属项目 ID"),
                        AiCapabilityParam.of("text", true, "一句话用例，最多 500 字"))));

        list.add(spec("case.steps", "生成执行步骤", "按用例标题与前置条件生成可执行步骤与预期，回填表单不自动保存",
                "case", Arrays.asList(CTX_CASE_DRAWER), "field_items",
                "/api/ai/drafts/case-steps", null,
                AiIntents.DRAFT_CASE_STEPS, true, true, false, 20,
                params(AiCapabilityParam.of("projectId", true, "所属项目 ID"),
                        AiCapabilityParam.of("title", true, "用例标题"),
                        AiCapabilityParam.of("precondition", false, "前置条件"),
                        AiCapabilityParam.of("existing", false, "已有步骤，避免重复"),
                        AiCapabilityParam.of("count", false, "期望条数，服务端另有上限"))));

        /* 确认台自然语言调整：只回字段补丁，用户看过标记后仍手动点创建 */
        list.add(spec("draft.adjust", "自然语言调整", "在确认台上按一句话修改工作项或用例草稿的字段，只回补丁不落库",
                "field", Arrays.asList(CTX_DEMAND_DETAIL, CTX_REQDOC_READER, CTX_REQDOC_EDITOR,
                        CTX_CASE_LIST, CTX_CASE_DRAWER), "field_changes",
                "/api/ai/drafts/adjust", null,
                AiIntents.DRAFT_ADJUST, true, true, false, 20,
                params(AiCapabilityParam.of("kind", true, "task = 工作项草稿，case = 用例草稿"),
                        AiCapabilityParam.of("text", true, "一句话调整要求，最多 500 字"),
                        AiCapabilityParam.of("items", true, "当前确认台上的草稿"))));

        /* 完整性检查：读当前筛选的用例集与关联需求/工作项，只给覆盖结论与补充建议，不改任何数据 */
        list.add(spec("case.audit", "检查用例完整性", "对照需求与工作项，检查当前筛选的用例还缺哪些验证点，只读不修改",
                "case", Arrays.asList(CTX_CASE_LIST), "case_audit",
                "/api/ai/test-cases/audit", null,
                AiIntents.CASE_AUDIT, false, true, true, 40,
                params(AiCapabilityParam.of("reqId", true, "用例所属项目 ID"),
                        AiCapabilityParam.of("limit", false, "分析条数上限，服务端固定最多 100 条"))));

        /* 测试计划检查：按计划逐条统计硬门槛，模型只补需求覆盖与修复建议，不改任何数据 */
        list.add(spec("plan.audit", "检查测试计划", "按必测、失败、阻塞与执行进度检查计划是否具备发布条件，只读不修改",
                "case", Arrays.asList(CTX_PLAN_DETAIL, CTX_PLAN_LIST), "plan_audit",
                "/api/ai/test-plans/audit", null,
                AiIntents.PLAN_AUDIT, false, true, true, 40,
                params(AiCapabilityParam.of("planId", true, "测试计划 ID"))));

        list.add(spec("release.summary", "生成发布说明", "以交付说明的系统事实为依据，生成可编辑的变更摘要",
                "release", Arrays.asList(CTX_RELEASE_DETAIL), "markdown",
                "/api/ai/release-summary", null,
                AiIntents.RELEASE_SUMMARY, false, false, false, 30,
                params(AiCapabilityParam.of("versionId", true, "版本 ID"),
                        AiCapabilityParam.of("planId", false, "发布计划 ID"))));

        /* 发布通知：同一份交付事实，换成可以直接发群里的短通知；同样只读不落库 */
        list.add(spec("release.notice", "生成发布通知", "按当前交付说明生成一段可直接发到群里的发布通知，只读不保存",
                "release", Arrays.asList(CTX_RELEASE_DETAIL), "markdown",
                "/api/ai/release-notice", null,
                AiIntents.RELEASE_NOTICE, false, false, false, 30,
                params(AiCapabilityParam.of("versionId", true, "版本 ID"),
                        AiCapabilityParam.of("planId", false, "发布计划 ID"))));

        /* 项目周报摘要：把四个只读聚合合成一段话，不生成文档、不改数据 */
        list.add(spec("project.digest", "项目周报摘要", "把项目健康、需求缺口、测试覆盖与风险合成一段周报摘要，只读不生成文档",
                "report", Arrays.asList(CTX_REPORT_WEEKLY), "text",
                "/api/ai/insights/project-digest", null,
                AiIntents.PROJECT_DIGEST, false, false, false, 8,
                params(AiCapabilityParam.of("projectId", false, "项目 ID（缺省按当前页 / 提问解析）"))));

        /* 缺陷分诊：按严重度、逾期与阻塞排序，只给处理顺序；工作项列表与缺陷清单共用 */
        list.add(spec("bug.triage", "缺陷分诊", "汇总缺陷的严重度、逾期、阻塞与未关闭数量，按项目与严重度给出处理建议",
                "task", Arrays.asList(CTX_TASK_LIST, CTX_DEFECT_LIST), "text",
                "/api/ai/insights/bug-triage", null,
                AiIntents.BUG_TRIAGE, false, false, false, 8,
                params(AiCapabilityParam.of("projectId", false, "项目 ID（缺省按当前筛选 / 提问解析）"))));

        /* 缺陷改派建议：规则出候选（关联需求评审人/创建人、同模块历史指派众数），模型只复核；
           只读不落库，人工确认后前端逐条走既有工作项保存接口，权限不在这里复制 */
        list.add(spec("defect.assign", "AI 改派建议", "为勾选的缺陷推荐处理人候选（关联需求评审人/创建人、同模块历史指派），确认后逐条改负责人",
                "task", Arrays.asList(CTX_DEFECT_LIST), "assign_suggest",
                "/api/ai/defects/assign-suggest", null,
                AiIntents.DEFECT_ASSIGN, false, false, true, 20,
                params(AiCapabilityParam.of("taskIds", true, "工作项 ID 列表，最多 20 个"))));

        /* 权限说明：解释「为什么看不到 / 能不能写」，只读配置与实际解析结果 */
        list.add(spec("access.explain", "权限说明", "解释自己或成员在空间与项目中的角色、可见范围、配置权限与实际权限来源",
                "governance", Arrays.asList(CTX_GOVERNANCE), "text",
                "/api/ai/insights/access-explain", null,
                AiIntents.ACCESS_EXPLAIN, false, false, false, 8,
                params(AiCapabilityParam.of("projectId", false, "项目 ID"),
                        AiCapabilityParam.of("member", false, "成员姓名/登录名/账号 ID；留空表示自己"))));

        /* 跨文档检索：复用全局搜索的可见范围与章节命中，回答带文档与章节引用 */
        list.add(spec("doc.search", "跨文档检索", "在可见文档里按关键词检索，汇总命中章节并带引用回答，只读不改文档",
                "doc", Arrays.asList(CTX_REQDOC_READER, CTX_REQDOC_EDITOR), "text",
                "/api/ai/insights/doc-search", null,
                AiIntents.DOC_SEARCH, false, false, false, 8,
                params(AiCapabilityParam.of("question", true, "要检索的问题或关键词"))));

        /* 语义检索 / 知识库问答：本地分块索引 + 关键词与向量无关的混合打分，权限按当前用户实时过滤 */
        list.add(spec("knowledge.search", "语义检索", "在可见的文档、需求、工作项与用例里做本地语义检索，返回相关片段与出处，只读",
                "doc", Arrays.asList(CTX_GLOBAL, CTX_REQDOC_READER, CTX_REQDOC_EDITOR), "search",
                "/api/ai/knowledge/search", null,
                AiIntents.KNOWLEDGE_SEARCH, false, false, false, 8,
                params(AiCapabilityParam.of("q", true, "检索问题或关键词"))));

        list.add(spec("knowledge.ask", "知识库问答", "先按语义检索可见资料，再带引用回答；未配置模型时退回本地检索摘要，只读",
                "doc", Arrays.asList(CTX_GLOBAL), "text",
                "/api/ai/knowledge/ask", null,
                AiIntents.KNOWLEDGE_ASK, false, false, false, 20,
                params(AiCapabilityParam.of("q", true, "要回答的问题"))));

        list.add(spec("release.fix", "AI 修正发布表单", "校验拦住时按报错与候选清单给出可确认的字段修正，只回填表单不自动保存",
                "release", Arrays.asList(CTX_RELEASE_DETAIL), "field_changes",
                "/api/ai/release-fix", null,
                AiIntents.RELEASE_FIX, true, true, false, 20,
                params(AiCapabilityParam.of("projectId", true, "所属项目 ID"),
                        AiCapabilityParam.of("mode", true, "record = 发布记录，workbench = 发布工作台"),
                        AiCapabilityParam.of("versionName", false, "版本名称"),
                        AiCapabilityParam.of("error", true, "校验拦截的报错文案"))));

        list.add(spec("report.weekly", "润色周报", "把这一周的回顾数据润色成可以直接发出去的周报",
                "report", Arrays.asList(CTX_REPORT_WEEKLY), "text",
                "/api/ai/review/polish", null,
                AiIntents.WEEKLY, false, false, false, 30,
                params(AiCapabilityParam.of("weekOffset", false, "相对本周的偏移，0 = 本周"),
                        AiCapabilityParam.of("reqId", false, "只看某个项目"))));

        /* 团队周回顾起草：只用团队页现有统计，产出两段草稿，人工编辑后另存，不自动入正文 */
        list.add(spec("report.team_draft", "起草周回顾", "按团队本周流转/测试/文档事实起草「总结」与「下周关注点」，人工编辑后保存",
                "report", Arrays.asList(CTX_REPORT_WEEKLY), "text",
                "/api/ai/review/team-draft", null,
                AiIntents.TEAM_WEEKLY, false, false, false, 30,
                params(AiCapabilityParam.of("weekOffset", false, "相对本周的偏移，默认上周"),
                        AiCapabilityParam.of("reqId", false, "只看某个项目"))));

        /* 周期回顾对话：整体 / 按人总结风险、测试、发布与成员状态，可继续追问调整写法 */
        /* 通知中心 AI 解读：未读消息与到期工作项只读总结，支持继续追问调整；不改已读状态 */
        list.add(spec("message.digest_chat", "消息解读", "解读通知中心的未读消息与到期工作项，给出优先处理建议，可继续追问调整",
                "report", Arrays.asList(CTX_MESSAGES), "markdown",
                "/api/ai/message-digest/chat", null,
                AiIntents.MESSAGE_DIGEST_CHAT, false, false, false, 40,
                params(AiCapabilityParam.of("message", false, "本轮问题或调整要求；留空按默认结构总结"))));

        list.add(spec("report.review_chat", "复盘对话", "按所选周期的事实总结整体与成员情况，可继续追问调整详略与视角",
                "report", Arrays.asList(CTX_REPORT_WEEKLY), "markdown",
                "/api/ai/review/chat", null,
                AiIntents.REVIEW_CHAT, false, false, false, 40,
                params(AiCapabilityParam.of("period", false, "week / month / range，默认 week"),
                        AiCapabilityParam.of("offset", false, "周或月偏移；缺省自动定位最近有记录的周期"),
                        AiCapabilityParam.of("from", false, "区间开始日期（period=range）"),
                        AiCapabilityParam.of("to", false, "区间结束日期（period=range）"),
                        AiCapabilityParam.of("reqId", false, "只看某个项目"),
                        AiCapabilityParam.of("memberUserId", false, "聚焦某个成员"),
                        AiCapabilityParam.of("message", false, "本轮问题或调整要求"))));

        list.add(spec("report.investment", "生成投入总结", "把当前周期与筛选下的投入事实写成团队工作总结",
                "report", Arrays.asList(CTX_REPORT_INVESTMENT), "markdown",
                "/api/ai/investment/summary", null,
                AiIntents.INVESTMENT, false, false, false, 30,
                params(AiCapabilityParam.of("from", false, "统计开始日期（缺省最近 30 天）"),
                        AiCapabilityParam.of("to", false, "统计结束日期（缺省今天）"),
                        AiCapabilityParam.of("projectId", false, "项目筛选"))));

        list.add(spec("report.portfolio", "生成组合分析", "把跨项目统计写成结论、主要风险与建议动作",
                "report", Arrays.asList(CTX_REPORT_PORTFOLIO), "markdown",
                "/api/ai/portfolio/summary", null,
                AiIntents.PORTFOLIO, false, false, false, 40,
                params()));

        /*
         * 关联治理：规则层先给同项目候选，模型只复核置信度与理由；
         * 写入必须人工逐项确认，人员只推荐不自动指派。
         */
        list.add(spec("governance.attribute", "关联归因建议", "为未关联需求的工作项列出同项目候选需求与推荐负责人，人工确认后批量写入",
                "governance", Arrays.asList(CTX_GOVERNANCE), "attribution",
                "/api/governance/suggest", "/api/governance/apply",
                AiIntents.GOVERNANCE_ATTRIBUTION, true, false, false, 20,
                params(AiCapabilityParam.of("taskIds", true, "工作项 ID 列表，最多 20 个"))));

        /* 目录重排：只给移动 / 层级 / 合并建议，前端预览确认后才走原有保存 */
        list.add(spec("reqdoc.toc", "整理目录", "读标题树，提出整块移动 / 升降级 / 合并建议，预览确认后才写入正文",
                "doc", Arrays.asList(CTX_REQDOC_READER, CTX_REQDOC_EDITOR), "toc_plan",
                "/api/ai/reqdoc/{id}/toc", null,
                AiIntents.REQDOC_TOC, true, false, true, 30,
                params(AiCapabilityParam.of("docId", true, "需求文档 ID"))));

        /* 全文格式化：只统一版式，不改写事实与措辞；预览确认后才走原有保存 */
        list.add(spec("reqdoc.format", "全文格式化", "统一全文的标题层级、列表、表格与段落版式，不改写事实与措辞；预览确认后才写入正文",
                "doc", Arrays.asList(CTX_REQDOC_READER, CTX_REQDOC_EDITOR), "markdown",
                "/api/ai/reqdoc/{id}/format", null,
                AiIntents.REQDOC_FORMAT, true, false, true, 40,
                params(AiCapabilityParam.of("docId", true, "需求文档 ID"))));

        /* 工作项整理成文档：按模块聚章，预览确认后才建文档，可选反推需求草稿 */
        list.add(spec("reqdoc.compose", "整理成文档", "把勾选的工作项按模块聚成章节，预览确认后保存为文档草稿，可选反推需求草稿",
                "task", Arrays.asList(CTX_TASK_LIST, CTX_TASK_DRAWER), "doc_draft",
                "/api/ai/tasks/doc-draft", "/api/ai/tasks/doc-apply",
                AiIntents.REQDOC_COMPOSE, true, true, true, 40,
                params(AiCapabilityParam.of("taskIds", true, "工作项 ID 列表，最多 20 个"),
                        AiCapabilityParam.of("title", false, "文档标题，留空由服务端给建议"))));

        /* 陈旧修订：文档关联对象变更后，按节给修订草稿；预览勾选后才走原有保存 */
        list.add(spec("reqdoc.refresh", "修订过时内容", "关联需求或工作项变更后，按节给出修订草稿，勾选确认后才写入正文",
                "doc", Arrays.asList(CTX_REQDOC_READER), "refresh_plan",
                "/api/ai/reqdoc/{id}/refresh", null,
                AiIntents.REQDOC_REFRESH, true, false, true, 40,
                params(AiCapabilityParam.of("docId", true, "需求文档 ID"))));

        /* 需求成文：按固定六段给草稿，确认后走新建文档接口落草稿态，不自动发布 */
        list.add(spec("demand.prd", "生成需求文档", "按六段模板把需求字段、关联工作项与用例整理成需求文档草稿，确认后才创建",
                "demand", Arrays.asList(CTX_DEMAND_DETAIL, CTX_DEMAND_LIST), "prd_draft",
                "/api/ai/demands/{id}/prd", null,
                AiIntents.DEMAND_PRD, false, false, true, 40,
                params(AiCapabilityParam.of("demandId", true, "需求池条目 ID"))));

        /* 描述续写：只给一句灰字，采纳才插入；失败静默不出条 */
        list.add(spec("describe.continue", "描述续写", "停顿或 Ctrl+Space 时给一句灰字续写，采纳才插入编辑器，不自动保存",
                "field", Arrays.asList(CTX_DEMAND_DETAIL, CTX_DEMAND_FORM, CTX_TASK_DRAWER), "text",
                "/api/ai/describe/continue", null,
                AiIntents.DESCRIBE_CONTINUE, false, false, false, 8,
                params(AiCapabilityParam.of("kind", true, "demand / task"),
                        AiCapabilityParam.of("id", true, "对象 ID"),
                        AiCapabilityParam.of("field", true, "description / acceptText"),
                        AiCapabilityParam.of("before", false, "光标前的正文"))));

        /* 助手是复合能力：内部按问题路由只读查询与草稿，走自己的限流，不按能力次数计量 */
        list.add(spec("assistant.chat", "问 AI 助手", "用自然语言查询数据、起草工作项或需求",
                "assistant", Arrays.asList(CTX_GLOBAL), "assistant",
                "/api/ai/assistant/chat/stream", null,
                null, false, false, true, 30,
                params(AiCapabilityParam.of("question", true, "自然语言问题"),
                        AiCapabilityParam.of("projectId", false, "当前页面所属项目"))));

        return list;
    }

    private static AiCapability spec(String id, String name, String summary, String group,
                                     List<String> contexts, String resultKind,
                                     String generate, String apply, String intent,
                                     boolean requiresWrite, boolean requiresProject,
                                     boolean longRunning, int seconds, List<AiCapabilityParam> params) {
        AiCapability c = new AiCapability();
        c.setId(id);
        c.setName(name);
        c.setSummary(summary);
        c.setGroup(group);
        c.setContexts(contexts);
        c.setResultKind(resultKind);
        c.setGenerateEndpoint(generate);
        c.setApplyEndpoint(apply);
        c.setUsageIntent(intent);
        c.setRequiresWrite(requiresWrite);
        c.setRequiresProject(requiresProject);
        c.setLongRunning(longRunning);
        c.setEstimatedSeconds(seconds);
        c.setParams(params);
        c.setDomain(AiDomains.domainOf(id));
        return c;
    }

    private static List<AiCapabilityParam> params(AiCapabilityParam... items) {
        return new ArrayList<AiCapabilityParam>(Arrays.asList(items));
    }
}

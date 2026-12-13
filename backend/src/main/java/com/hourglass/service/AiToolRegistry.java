package com.hourglass.service;

import com.hourglass.dto.AiAssistantConfirmRequest;
import com.hourglass.dto.AiAssistantConfirmResponse;
import com.hourglass.dto.AiAssistantDraft;
import com.hourglass.dto.AiAssistantPreview;
import com.hourglass.dto.AiCapability;
import com.hourglass.dto.AiCapabilityParam;
import com.hourglass.dto.AiToolSpec;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * AI 工具注册表：助手动作、只读查询与页面能力的唯一静态来源。
 *
 * <p>三件事由它统一：
 * <ol>
 *   <li>提示词：{@link #promptWriteSection()} / {@link #promptReadSection()} 从 spec 生成动作与查询段落，
 *       替换 {@code AiAssistantService#systemPrompt()} 里手写的 60 行字符串；加模块只改注册表。</li>
 *   <li>分发：{@link #bind(String, Executor)} 在启动时把 {@code AiAssistantService} 的 confirmX 适配器按 id 绑进来，
 *       {@code executeAction} 改为查表，不再 if/switch。</li>
 *   <li>派生集合：{@link #planActions()} 供多步计划白名单，{@link #autoActions()} 供治理 auto 判定。</li>
 * </ol>
 *
 * <p>设计取舍：注册表只放静态元数据，执行器实例放本 Bean 的实例 Map，不塞静态字段。
 * 这样 AiAssistantService 可以持有本注册表并 bind，而注册表不反向依赖它，避免循环依赖。
 *
 * <p>B0 阶段只接入存量：10 个写动作 + 8 个只读查询 + 桥接 {@link AiCapabilityRegistry} 的页面能力，
 * 行为零变化；新模块在后续批次按同样的 spec + bind 方式追加。
 */
@Service
public class AiToolRegistry {

    private static final List<AiToolSpec> SPECS = build();
    private static final Map<String, AiToolSpec> BY_ID = index(SPECS);
    /** 提示词里每个动作/查询的原文说明；与 spec 分开维护，便于保留既有措辞不外泄到菜单 */
    private static final Map<String, String> PROMPT_HINTS = buildPromptHints();

    /** 执行器按 id 绑定；未绑定即视为编码错误，{@link #requireExecutor} 会直接抛出来 */
    private final Map<String, Executor> executors = new ConcurrentHashMap<String, Executor>();

    /** 写动作适配器：形参顺序与各 confirmX 一致（req 在前、draft 在后），可直接用方法引用绑定 */
    @FunctionalInterface
    public interface Executor {
        AiAssistantConfirmResponse execute(String userId, String workspaceId,
                                           AiAssistantConfirmRequest req, AiAssistantDraft draft);
    }

    /** 只读预检适配器：与各 previewX 对齐 */
    @FunctionalInterface
    public interface Previewer {
        void preview(AiAssistantPreview out, String userId, String workspaceId,
                     AiAssistantConfirmRequest req, AiAssistantDraft draft);
    }

    // ==================== 执行器绑定（实例） ====================

    /** query 是只读查询的统一动作名，作为伪工具单独绑定，不在 spec 列表里 */
    public static final String QUERY = "query";

    public void bind(String id, Executor executor) {
        if (!QUERY.equals(id) && !BY_ID.containsKey(id)) {
            throw new IllegalArgumentException("未注册的 AI 工具：" + id);
        }
        executors.put(id, executor);
    }

    public Executor executor(String id) {
        return id == null ? null : executors.get(id);
    }

    public Executor requireExecutor(String id) {
        Executor e = executor(id);
        if (e == null) {
            throw new IllegalStateException("AI 工具未绑定执行器：" + id);
        }
        return e;
    }

    // ==================== 元数据查询（静态） ====================

    public static AiToolSpec find(String id) {
        AiToolSpec s = BY_ID.get(id);
        if (s == null) {
            throw new IllegalArgumentException("未注册的 AI 工具：" + id);
        }
        return s;
    }

    public static boolean has(String id) {
        return id != null && BY_ID.containsKey(id);
    }

    public static List<AiToolSpec> all() {
        return SPECS;
    }

    public static List<AiToolSpec> byKind(AiToolSpec.Kind kind) {
        List<AiToolSpec> out = new ArrayList<AiToolSpec>();
        for (AiToolSpec s : SPECS) {
            if (s.getKind() == kind) {
                out.add(s);
            }
        }
        return out;
    }

    /** 多步计划的动作白名单：所有支持计划拆分的写动作 + 只读 query */
    public static List<String> planActions() {
        List<String> ids = new ArrayList<String>();
        for (AiToolSpec s : SPECS) {
            if (s.getKind() == AiToolSpec.Kind.WRITE && s.isSupportsPlan()) {
                ids.add(s.getId());
            }
        }
        ids.add("query");
        return ids;
    }

    /** 治理 auto 授权的动作集合：仅显式声明 AUTO_OPTIONAL 的写动作 */
    public static Set<String> autoActions() {
        Set<String> ids = new LinkedHashSet<String>();
        for (AiToolSpec s : SPECS) {
            if (s.getConfirm() == AiToolSpec.ConfirmPolicy.AUTO_OPTIONAL) {
                ids.add(s.getId());
            }
        }
        return ids;
    }

    /** 写动作 id 顺序拼接，供提示词里 JSON intent 枚举使用；新增写工具自动纳入 */
    public static String writeIntentPattern() {
        List<String> ids = new ArrayList<String>();
        for (AiToolSpec s : SPECS) {
            if (s.getKind() == AiToolSpec.Kind.WRITE) {
                ids.add(s.getId());
            }
        }
        return String.join("|", ids);
    }

    // ==================== 动态提示词片段（后续抽到 AiAssistantPromptBuilder） ====================

    public static String promptWriteSection() {
        return promptSection(AiToolSpec.Kind.WRITE);
    }

    public static String promptReadSection() {
        return promptSection(AiToolSpec.Kind.READ);
    }

    private static String promptSection(AiToolSpec.Kind kind) {
        StringBuilder sb = new StringBuilder();
        for (AiToolSpec s : SPECS) {
            if (s.getKind() != kind) {
                continue;
            }
            sb.append("- ").append(s.getId()).append(" ");
            String hint = PROMPT_HINTS.get(s.getId());
            if (hint != null) {
                sb.append(hint);
            } else {
                /* 新工具没写提示词时退回「标签：说明；参数」，不至于漏项 */
                sb.append(s.getLabel()).append("：").append(s.getSummary());
                appendParams(sb, s.getParams());
            }
            sb.append("\n");
        }
        return sb.toString();
    }

    /** 与 systemPrompt 原文逐字对齐，保证提示词从注册表生成后模型行为不变 */
    private static Map<String, String> buildPromptHints() {
        Map<String, String> m = new LinkedHashMap<String, String>();
        m.put("create_task", "建工作项：提取 title/description/itemType/reqId/priority/startDate/dueDate/severity/ownerUserId。startDate/dueDate 只在用户明确给出日期时填写，没提到就留空，不要按今天或历史习惯补。用户要求分配负责人时，把明确给出的成员姓名、登录名或账号 ID 原样放进 ownerUserId，由系统按当前空间启用成员解析；不要猜 ID。从某条需求拆分工作项时（如「把需求X拆一个开发任务」）在 create_task 里用 demandQuery 写需求标题关键词；说「这条需求」且给了当前需求ID时把它放进 demandId。项目由系统按需求所在项目确定。");
        m.put("create_demand", "提需求：提取 title/description/reqId/itemKind(新功能|体验优化|缺陷|其他)/source/priority/expectDate/acceptText。expectDate 只在用户明确给出期望日期时填写。用户要求「给当前工作项建一个需求并绑定」时把 bindTask 置 true；能确定是哪个工作项时填 bindTaskId，说「这个/当前工作项」时留空，由系统用当前页面的工作项，项目随之确定。");
        m.put("demand_action", "需求状态流转：给出 demandAction(pass通过|rej拒绝|plan排期|replan调期|unpass撤回评审|unplan撤排|cancel取消|restore恢复|reopen重新打开)，用 demandQuery 写需求标题关键词由系统检索，不要编造 demandId；rej/replan/unplan/cancel/restore 需要 note 原因，note 只写用户给出的理由，不要替用户编；plan/replan 可带 versionId/plannedStart/plannedEnd，日期只在用户明确给出时填写。");
        m.put("move_task", "工作项列流转：用 taskQuery 写工作项标题关键词由系统检索，不要编造 taskId；targetColumn 用列名(如 待处理/进行中/待测试/测试中/已完成)，可带 reason。");
        m.put("update_task", "更新工作项字段：taskQuery 写标题关键词，不要编造 taskId；可带 title/itemType(task|story|bug|epic)/severity(blocker|critical|major|minor)/categoryQuery(分类名)/priority(P0|P1|P2|P3)/ownerUserId(负责人姓名、登录名或账号 ID，由系统按当前空间启用成员解析)/startDate/dueDate/description；要关联需求时用 linkDemandQuery 写需求标题或编号关键词（由系统按同项目可见需求解析，不要编造 ID），只改用户明确指定的字段，日期也只在用户明确给出时填写。");
        m.put("update_demand", "更新需求：用 demandQuery 写需求标题关键词；可带 title/description/acceptText/source/itemKind/categoryQuery(分类名)/priority/expectDate/proposedDate/plannedStart/plannedEnd/wsjfBusiness/wsjfUrgency/wsjfRisk/wsjfEffort(WSJF 四分量 0-10，工作量 1-10)/reviewerUserId(评审人姓名、登录名或账号ID)，只改用户明确指定的字段，日期也只在用户明确给出时填写；非待评审状态只允许内容字段与优先级、期望日期、评审人，其余由系统明确拒绝，不要承诺已修改。");
        m.put("update_doc", "更新文档：用 docQuery 写文档标题关键词；可带 title(改名)/categoryQuery(目标分类名)/parentDocQuery(目标父文档标题)；只移动/改分类/改名，不跨项目；空间级文档只能选空间级目录。");
        m.put("update_case", "更新测试用例：用 caseQuery 写用例标题关键词，reqId 写所属项目（当前页有项目时可留空由系统带入）；可带 title/precondition/testData/priority/caseType/stage/moduleQuery(目录名)/steps(数组，元素 {action,expected})，只改用户明确指定的字段。");
        m.put("create_test_case", "新建测试用例：reqId 写项目（当前页有项目可留空由系统带入），title 写用例标题；可带 precondition/testData/priority/caseType/stage/moduleQuery(目录名)/steps(数组，元素 {action,expected})；只填用户明确给出的内容，不要编造步骤或预期结果。");
        m.put("update_version", "更新版本：用 versionQuery 写版本名称关键词，reqId 写所属项目；可带 title(新名称)/description/startDate/targetDate，只改用户明确指定的字段，日期也只在用户明确给出时填写；改名前必须先确认用户说过新名称，没说过就留空。已发布、已关闭或已有成功正式交付的版本不能编辑，不要承诺成功。");
        m.put("add_subtask", "新增子任务：taskQuery 写所属工作项标题关键词，title 写子任务标题。");
        m.put("add_dependency", "新增依赖：taskQuery 写后继工作项，dependsOnTaskQuery 写前驱工作项；dependencyType 取 FS|SS|FF|SF（默认 FS），lagDays 为整数天数（默认 0，只填用户明确给出的值）。");
        m.put("batch_update_tasks", "批量调整工作项：taskQueries 写用户点名的工作项标题关键词数组（最多 20 条），可带 ownerUserId/priority/dueDate；只改用户明确说出的公共字段，逐条按权限复核，单条失败不影响其它。");
        m.put("add_comment", "评论并@：commentTargetType 取 demand|task，对应 demandQuery 或 taskQuery 写目标关键词；content 为评论正文，只能整理用户原话，不要替用户代写没说过的话；mentionUserIds 为用户明确要 @ 的成员姓名、登录名或账号 ID 数组，没有要求就不要填。");
        m.put("log_time", "补记工时：taskQuery 写工作项，timeDate 必须为用户明确给出的 yyyy-MM-dd，minutes 为 1–1440 的分钟数；没有明确日期就留空让系统追问，不要自行推算；forUserId 可为成员姓名、登录名或账号 ID，timeNote 为说明。");
        m.put("create_version", "新建版本：reqId 或 projectName 写所属项目，title 写版本名称，targetDate 写目标发布日期(yyyy-MM-dd)。用户没有明确给出版本名称时：优先参考系统给出的「现有版本」命名习惯提出建议，并在 answer/plan.summary 里注明是建议，不要把建议写成「名称格式为…」的规则；没有可参考的习惯时把 title 留空，由系统追问，不要按日期、序号或「V1」自行命名。多个项目要各建版本时，每个版本单独一步（同一个项目每个发布日期也各算一步）。");
        m.put("create_test_plan", "新建测试计划：提取 title(计划名称)/reqId(项目)/versionId/plannedStart/plannedEnd/note/executorUserId。plannedStart/plannedEnd 只在用户明确给出时填写，没提到就留空。计划一律从草稿开始；项目由系统按可见范围解析（测试计划走可测试能力，不要求工作项写权限），不要猜 ID。");
        m.put("set_test_plan_status", "测试计划状态流转：用 planQuery 写计划名称关键词、reqId 写所属项目，由系统在同项目内检索，不要编造 planId；planStatus 取 draft|running|done（草稿|进行中|已完成）；从已完成回退需要 note 原因。");
        m.put("add_test_plan_cases", "按版本带入用例：用 planQuery 写计划名称、reqId 写项目，把计划关联版本的候选用例带入（已在计划内自动跳过）；计划必须已关联版本。");
        m.put("assign_test_plan_cases", "分派计划内用例：用 planQuery 写计划名称、reqId 写项目，executorUserId 写执行人姓名、登录名或账号ID；把计划内全部用例分派给该成员，人员由系统解析，不要编造 ID。");
        m.put("remove_test_plan_cases", "移出计划用例：用 planQuery 写计划名称、reqId 写项目，caseQueries 写用户点名的用例标题关键词数组；系统只在计划内匹配，不要自己扩充范围，也不要编造 caseId。");
        m.put("copy_test_plan", "复制测试计划：用 planQuery 写要复制的计划名称、reqId 写项目，title 写新计划名称（没给就留空，系统用「原名（副本）」），plannedStart/plannedEnd 只在用户明确给出新日期时填写，否则沿用原计划。");
        m.put("update_version_scope", "批量调整版本范围：reqId 写项目、versionQuery 写版本名称，versionAction 取 add|remove，taskQueries 写工作项标题关键词数组；只处理你明确点名的工作项，不要自己扩充范围。");
        m.put("save_release_plan", "新建或修改发布计划：reqId 写项目、versionQuery 写版本名称；修改时用 planQuery 定位已有计划并填写 planName/planStatus 等新值，未提到的字段沿用原计划。planStatus 只能 draft|ready|canceled，completed 由成功正式发布自动写入，绝不能手工设置。ready 需要 plannedAt、负责人和任务范围。若当前计划的上一步刚新建版本（create_version），这一步不要写 versionQuery，改为在 draft 写 versionIdFromStep=该版本步骤的序号（从 0 起），系统会用那一步新建的版本。");
        m.put("backfill_version_demands", "版本需求批量补齐：reqId 写项目、versionQuery 写版本名称；只补齐版本内未关联需求的工作项，taskQueries 可用关键词收窄范围，缺省为全部缺失项，单次最多 20 项。");
        m.put("attach_version_demands", "版本工作项的需求关联到版本：reqId 写项目、versionQuery 写版本名称；系统按版本内工作项已关联的需求逐条带入版本——待评审转候选、已通过转排期，已排到其他版本或已关闭的跳过并报告，不要改用 demand_action 逐条排期。");
        m.put("attach_demand_tasks", "版本需求的工作项补进范围：reqId 写项目、versionQuery 写版本名称；系统取已排到该版本的需求下的工作项补进版本范围，已在范围内自动跳过；只处理本版本需求的工作项，不要自己扩充范围。");
        m.put("attach_version_cases", "版本工作项用例带入测试计划：reqId 写项目、versionQuery 写版本名称；系统把版本工作项关联的用例带入该版本下已存在的测试计划，已在计划内自动跳过，没有测试计划的项报告但不自动新建；这与 add_test_plan_cases 的区别是无需指定具体计划。");
        m.put("attach_version_docs", "版本挂载交付文档：reqId 写项目、versionQuery 写版本名称；系统在版本覆盖项目内挑出技术方案、上线清单、验收说明等交付文档挂到版本上，已挂载或不可见的自动跳过；上线清单是文档项，不是发布阻塞检查。");
        m.put("run_test_case", "执行测试用例：reqId 写项目、caseQuery 写用例标题关键词，runStatus 取 passed|failed|blocked|skipped，可带 runEnvironment/runNote；结果由服务端按用例当前状态与权限重新校验。");
        m.put("batch_run_test_plan", "批量执行测试计划：reqId 写项目、planQuery 写计划名称，runStatus 缺省 passed；批量执行有幂等键，重试时沿用 batchRunKey。");
        m.put("file_case_defect", "失败用例转缺陷：reqId 写项目、caseQuery 写用例标题；只有最近一次执行为 failed 的用例才能转缺陷，可带缺陷标题/描述/严重度。");
        m.put("review_test_cases", "评审测试用例：reqId 写项目、caseQueries 写用例标题数组，reviewDecision 取 approve|reject；驳回必须给出 reviewNote 原因，只处理明确点名的用例。");
        m.put("save_milestone", "新建或修改里程碑：reqId 写项目；新建时给 name/kind（version|tasks|manual），版本型用 versionQuery、工作项型用 taskQueries、可选 targetDate/ownerUserId/note；修改时用 milestoneQuery 定位已有里程碑，只改明确提到的字段。");
        m.put("save_category", "新建或修改分类：reqId 写项目，name 写分类名称；修改时用 categoryQuery 定位已有分类，parentQuery 写上级分类名称（留空保持/置顶）。");
        m.put("grant_project_access", "调整成员项目权限：reqId 写项目、memberUserId 写成员姓名/登录名/账号ID、access 取 write|read|test|none；人员与项目都由系统按空间可见范围解析。");
        m.put("create_doc", "新建文档：reqId 写项目、title 写标题，可带 categoryQuery 分类、docType、visibility(team|members|personal)；先建空白文档，正文再由人补充。");
        m.put("save_risk", "登记或更新风险：reqId 写项目；新建时给 title/description/probability(low|medium|high)/impact(low|medium|high)/response/reviewDate；修改或关闭已有风险时用 riskQuery 写标题关键词定位，status 取 open|monitoring|closed，关闭必须给 closeNote。只改用户明确提到的字段，日期只在明确给出时填写。");
        m.put("set_reminder", "设定时提醒：objectType 取 demand|task|doc，objectQuery 写对象标题关键词由系统检索，不要编造 objectId；当前页面就是目标对象时可省略对象。fireAt 写用户给出的提醒时间，能确定时同时给 yyyy-MM-dd HH:mm。没点名提醒谁就留空（只提醒自己）；用户点名他人时把成员姓名、登录名或账号 ID 原样放进 recipientUserIds，人员由系统按对象可见范围解析，无权限的会被拒绝；reminderNote 只整理用户原话，不要替用户编。用户说的是「以后有动静就提醒我」「关注一下」「有更新告诉我」这类没有具体时间的长期关注时，改用 watch_object，不要自己编一个提醒时间。");
        m.put("watch_object", "关注或取消关注：objectType 取 demand|task|doc|version|release_plan，objectQuery 写对象标题关键词由系统检索，不要编造 objectId；当前页面就是目标对象时可省略对象。watchAction 取 follow|unfollow，用户说「关注」「盯着」「有动静提醒我」用 follow，说「取关」「别提醒了」用 unfollow。关注后对象有新评论、状态变化等动静才会通知；只有用户给了明确时间点时才用 set_reminder。");
        m.put("publication_judge", "人工补录/撤销工作项「已发布」标记：judgeAction 取 mark|revoke。按项目范围批量时给 reqId，系统只取符合范围的工作项（scopeCompletion 默认 done、scopePubState 默认 unpublished，可选 all）；用户点名具体工作项时给 taskQueries 标题关键词数组，不要自己扩大范围。单次最多 100 条，超过时要求用户收窄项目或范围。note 写用户给出的原因，用户没说就留空并由系统追问，不要替用户编原因。该操作只影响徽标与「发布态」筛选，不写正式发布记录、不改统计与交付阶段，不要承诺这些变化；有成功生产发布记录的工作项仍可标记，但展示以正式记录优先。");
        m.put("my_work", "我的工作项概况");
        m.put("project_health", "项目健康度，args: project(项目名或ID)");
        m.put("version_progress", "版本进度，args: project, version(版本名或ID)");
        m.put("demand_trace", "单条需求的全链路，args: demand(需求标题关键词)");
        m.put("release_readiness", "发布就绪体检，args: project, version");
        m.put("team_load", "成员负载，args: project(可选)");
        m.put("demand_gaps", "需求缺口（未排期/无工作项/无用例）；在版本页带 version（版本名或ID）时只看本版本需求的缺口，并给出项目内未排期候选，args: project(可选), version(可选)");
        m.put("change_log", "最近变更，args: project(可选)");
        m.put("test_plan_progress", "测试计划进度与通过率；在版本页带 version（版本名或ID）时只看本版本下的测试计划，args: project(项目名或ID，可选)、version(版本名或ID，可选)、plan(计划名关键词，可选)");
        m.put("test_coverage", "需求与用例覆盖率：未覆盖需求、用例执行覆盖、失败/阻塞；在版本页带 version（版本名或ID）时按该版本下的测试计划聚合，args: project(项目名或ID，可选)、version(版本名或ID，可选)、plan(计划名关键词，可选；有当前计划上下文时可省略)");
        m.put("branch_progress", "分支进展，args: project(项目名或ID，可选)");
        m.put("risk_register", "风险台账，args: project(项目名或ID，可选)");
        m.put("review_week", "周回顾数据，args: project(项目名或ID，可选)、week(相对本周偏移：0 本周、-1 上周，可选)");
        m.put("access_explain", "权限说明：解释自己或成员的角色、可见范围、配置与实际可写来源；args: project(项目名或ID，可选)、member(成员姓名/登录名/账号ID，可选，留空=自己)");
        m.put("project_digest", "项目周报摘要：项目健康 + 需求缺口 + 测试覆盖 + 风险合成一段，只读；args: project(项目名或ID，可选)");
        m.put("bug_triage", "缺陷分诊：未关闭缺陷按严重度/逾期/阻塞排序并给处理建议；args: project(项目名或ID，可选)");
        m.put("doc_search", "跨文档检索：在可见文档里按关键词找章节并带引用回答，只读；args: question(要检索的问题或关键词)");
        return m;
    }

    private static void appendParams(StringBuilder sb, List<AiToolSpec.Param> params) {
        if (params == null || params.isEmpty()) {
            return;
        }
        sb.append("；参数：");
        for (int i = 0; i < params.size(); i++) {
            if (i > 0) {
                sb.append("、");
            }
            AiToolSpec.Param p = params.get(i);
            sb.append(p.getName()).append(p.isRequired() ? "(必填)" : "");
        }
    }

    // ==================== 组装 ====================

    private static List<AiToolSpec> build() {
        List<AiToolSpec> list = new ArrayList<AiToolSpec>();

        // ---------- 写动作（存量 10 个，行为零变化） ----------
        list.add(write("create_task", "task", "建工作项",
                "提取标题/描述/类型/项目/优先级/起止日/严重度/负责人；从需求拆分时用 demandQuery 或 demandId",
                "task", AiToolSpec.Access.WRITE,
                p("title", true, "标题"),
                p("description", false, "描述"),
                p("itemType", false, "task|story|bug|epic"),
                p("reqId", false, "所属项目 ID"),
                p("priority", false, "P0|P1|P2|P3"),
                p("startDate", false, "开始日期 yyyy-MM-dd"),
                p("dueDate", false, "截止日期 yyyy-MM-dd"),
                p("severity", false, "blocker|critical|major|minor"),
                p("ownerUserId", false, "成员姓名/登录名/账号 ID"),
                p("demandQuery", false, "来源需求标题关键词"),
                p("demandId", false, "来源需求 ID"),
                p("versionQuery", false, "影响版本名称关键词"),
                p("versionChangeReason", false, "调整版本的原因")));

        list.add(write("create_demand", "demand", "提需求",
                "提取标题/描述/项目/类型/来源/优先级/期望日期/验收标准；可给当前工作项建需求并绑定",
                "demand", AiToolSpec.Access.WRITE,
                p("title", true, "标题"),
                p("description", false, "描述"),
                p("reqId", false, "所属项目 ID"),
                p("itemKind", false, "新功能|体验优化|缺陷|其他"),
                p("source", false, "来源"),
                p("priority", false, "P0|P1|P2|P3"),
                p("expectDate", false, "期望交付日期 yyyy-MM-dd"),
                p("acceptText", false, "验收标准"),
                p("bindTask", false, "是否绑定当前工作项"),
                p("bindTaskId", false, "要绑定的工作项 ID")));

        list.add(write("demand_action", "demand", "需求状态流转",
                "pass/rej/plan/replan/unpass/unplan/cancel/restore/reopen；排期类动作需 MANAGE，在执行器里再校验",
                "demand", AiToolSpec.Access.WRITE,
                p("demandAction", true, "流转动作"),
                p("demandQuery", false, "需求标题关键词"),
                p("note", false, "原因说明"),
                p("versionId", false, "排期版本"),
                p("plannedStart", false, "计划开始 yyyy-MM-dd"),
                p("plannedEnd", false, "计划结束 yyyy-MM-dd")));

        list.add(write("move_task", "task", "工作项列流转",
                "用 taskQuery 定位工作项，targetColumn 用列名；不强制越过流转规则",
                "task", AiToolSpec.Access.WRITE,
                p("taskQuery", true, "工作项标题关键词"),
                p("targetColumn", true, "目标列名"),
                p("reason", false, "原因")));

        list.add(write("update_task", "task", "更新工作项",
                "只改用户明确指定的字段；关联需求用 linkDemandQuery 由系统按同项目可见需求解析",
                "task", AiToolSpec.Access.WRITE,
                p("taskQuery", true, "工作项标题关键词"),
                p("title", false, "新标题"),
                p("itemType", false, "task|story|bug|epic"),
                p("severity", false, "blocker|critical|major|minor"),
                p("categoryQuery", false, "分类/模块名称"),
                p("categoryId", false, "分类ID"),
                p("ownerUserId", false, "负责人"),
                p("priority", false, "P0|P1|P2|P3"),
                p("startDate", false, "开始日期"),
                p("dueDate", false, "截止日期"),
                p("description", false, "描述"),
                p("linkDemandQuery", false, "关联需求标题或编号关键词"),
                p("versionQuery", false, "影响版本名称关键词"),
                p("versionAction", false, "add|remove"),
                p("versionChangeReason", false, "调整版本的原因")));

        list.add(write("update_demand", "demand", "更新需求",
                "只改用户明确指定的字段；非待评审状态仅开放内容字段与可在行内调整的优先级、期望日期、评审人",
                "demand", AiToolSpec.Access.WRITE,
                p("demandQuery", true, "需求标题关键词"),
                p("title", false, "标题"),
                p("description", false, "描述"),
                p("acceptText", false, "验收标准"),
                p("source", false, "来源"),
                p("itemKind", false, "类型"),
                p("categoryQuery", false, "分类/模块名称"),
                p("categoryId", false, "分类ID"),
                p("priority", false, "优先级"),
                p("expectDate", false, "期望日期"),
                p("proposedDate", false, "业务提出日期"),
                p("plannedStart", false, "计划开始"),
                p("plannedEnd", false, "计划结束"),
                p("wsjfBusiness", false, "业务价值 0-10"),
                p("wsjfUrgency", false, "时间紧迫度 0-10"),
                p("wsjfRisk", false, "风险降低/机会 0-10"),
                p("wsjfEffort", false, "工作量 1-10"),
                p("reviewerUserId", false, "评审人姓名/登录名/账号 ID")));

        list.add(writeGuarded("update_doc", "doc", "更新文档",
                "按标题定位文档；可改标题、调整分类或父文档，均限同一项目（空间级文档限空间级目录）",
                "requirement_doc",
                p("docQuery", true, "文档标题关键词"),
                p("docId", false, "文档 ID"),
                p("title", false, "新标题"),
                p("categoryQuery", false, "目标分类名称"),
                p("categoryId", false, "目标分类 ID"),
                p("parentDocQuery", false, "目标父文档标题关键词"),
                p("parentDocId", false, "目标父文档 ID"),
                p("visibility", false, "team|members|personal"),
                p("memberIds", false, "可见成员姓名/登录名/账号 ID 数组")));

        list.add(writeGuarded("update_case", "test", "更新测试用例",
                "按项目与标题定位用例；可改标题、前置条件、测试数据、优先级、类型、阶段、目录与执行步骤",
                "test_case",
                p("caseQuery", true, "用例标题关键词"),
                p("caseId", false, "用例 ID"),
                p("reqId", false, "所属项目"),
                p("title", false, "新标题"),
                p("precondition", false, "前置条件"),
                p("testData", false, "测试数据"),
                p("priority", false, "P0|P1|P2|P3"),
                p("caseType", false, "functional|api|perf|security|compat|usability"),
                p("stage", false, "smoke|regress|accept|system"),
                p("moduleQuery", false, "目录节点名称"),
                p("moduleId", false, "目录节点 ID"),
                p("steps", false, "执行步骤数组[{action,expected}]")));

        list.add(writeGuarded("create_test_case", "test", "新建测试用例",
                "在同项目内新建一条用例；标题必填，前置条件、测试数据、优先级、类型、阶段、目录与步骤可选",
                "test_case",
                p("title", true, "用例标题"),
                p("reqId", false, "所属项目（当前页有项目可留空）"),
                p("precondition", false, "前置条件"),
                p("testData", false, "测试数据"),
                p("priority", false, "P0|P1|P2|P3"),
                p("caseType", false, "functional|api|perf|security|compat|usability"),
                p("stage", false, "smoke|regress|accept|system"),
                p("moduleQuery", false, "目录节点名称"),
                p("moduleId", false, "目录节点 ID"),
                p("steps", false, "执行步骤数组[{action,expected}]")));

        list.add(writeGuarded("update_version", "release", "更新版本",
                "按项目与名称定位版本；可改名称、说明、开始与目标日期；已发布/已关闭/已正式交付的版本不可编辑",
                "version",
                p("versionQuery", true, "版本名称关键词"),
                p("versionId", false, "版本 ID"),
                p("reqId", false, "所属项目"),
                p("title", false, "新版本名称"),
                p("description", false, "版本说明"),
                p("startDate", false, "开始日期 yyyy-MM-dd"),
                p("targetDate", false, "目标日期 yyyy-MM-dd")));

        list.add(writeGuarded("version_action", "release", "版本状态流转",
                "按项目与名称定位版本后开始开发、关闭或取消；关闭与取消必须填写原因，已发布/已结束的版本不可再操作",
                "version",
                p("versionQuery", true, "版本名称关键词"),
                p("versionId", false, "版本 ID"),
                p("reqId", false, "所属项目"),
                p("action", true, "start|close|cancel"),
                p("reason", false, "关闭或取消原因（close/cancel 必填）")));

        list.add(writeGuarded("set_branch_status", "branch", "分支状态流转",
                "按名称定位分支后改为 开发中/待测试/待合并/已发布；可附一句状态说明写进时间线",
                "branch",
                p("branchQuery", true, "分支名称关键词"),
                p("branchId", false, "分支 ID"),
                p("reqId", false, "所属项目（用于缩小范围）"),
                p("status", true, "dev|testing|merging|released"),
                p("note", false, "状态说明（≤80 字）")));

        list.add(write("add_subtask", "task", "新增子任务",
                "taskQuery 写所属工作项，title 写子任务标题",
                "subtask", AiToolSpec.Access.WRITE,
                p("taskQuery", true, "所属工作项标题关键词"),
                p("title", true, "子任务标题")));

        list.add(write("add_dependency", "task", "新增依赖",
                "taskQuery 写后继，dependsOnTaskQuery 写前驱",
                "dependency", AiToolSpec.Access.WRITE,
                p("taskQuery", true, "后继工作项标题关键词"),
                p("dependsOnTaskQuery", true, "前驱工作项标题关键词"),
                p("dependencyType", false, "FS|SS|FF|SF"),
                p("lagDays", false, "滞后天数")));

        /* 批量调整：一句话把多条工作项的负责人/优先级/截止日改成同一组值；逐条按权限与状态复核 */
        list.add(writePlannable("batch_update_tasks", "task", "批量调整工作项",
                "按标题关键词批量修改多条工作项的负责人、优先级与截止日；只改用户点名的字段，逐条按权限复核",
                "task",
                p("taskQueries", true, "工作项标题关键词数组（1–20 条）"),
                p("ownerUserId", false, "负责人姓名/登录名/账号 ID"),
                p("priority", false, "P0|P1|P2|P3"),
                p("dueDate", false, "截止日期 yyyy-MM-dd")));

        list.add(write("add_comment", "task", "评论并@",
                "commentTargetType 取 demand|task，对应 demandQuery 或 taskQuery；mentionUserIds 只填明确要@的成员",
                "comment", AiToolSpec.Access.WRITE,
                p("commentTargetType", true, "demand|task"),
                p("content", true, "评论正文"),
                p("demandQuery", false, "目标需求关键词"),
                p("taskQuery", false, "目标工作项关键词"),
                p("mentionUserIds", false, "要@的成员")));

        list.add(write("log_time", "task", "补记工时",
                "timeDate 必须是明确给出的日期，分钟数 1–1440；没给日期就留空让系统追问",
                "time", AiToolSpec.Access.WRITE,
                p("taskQuery", true, "工作项标题关键词"),
                p("timeDate", true, "工作日期 yyyy-MM-dd"),
                p("minutes", true, "分钟数 1–1440"),
                p("forUserId", false, "为谁记工时"),
                p("timeNote", false, "说明")));

        list.add(write("create_version", "release", "新建版本",
                "提取版本名称/所属项目/目标发布日期；没有明确名称时留给系统追问",
                "version", AiToolSpec.Access.WRITE,
                p("title", false, "版本名称"),
                p("reqId", false, "所属项目 ID"),
                p("projectName", false, "所属项目名称"),
                p("targetDate", false, "目标发布日期 yyyy-MM-dd")));

        // ---------- 测试计划（B1：确认制写动作，不进多步计划白名单、不参与 auto） ----------
        list.add(writeGuarded("create_test_plan", "test", "新建测试计划",
                "在同项目内新建一个草稿测试计划；名称必填，版本/起止/执行人可选",
                "test_plan",
                p("title", true, "计划名称"),
                p("reqId", false, "所属项目"),
                p("versionId", false, "关联版本"),
                p("plannedStart", false, "计划开始 yyyy-MM-dd"),
                p("plannedEnd", false, "计划结束 yyyy-MM-dd"),
                p("note", false, "说明"),
                p("executorUserId", false, "执行人姓名/登录名/账号 ID")));

        list.add(writeGuarded("set_test_plan_status", "test", "测试计划状态流转",
                "在项目内按名称定位计划，流转到草稿/进行中/已完成；从已完成回退需要原因",
                "test_plan",
                p("reqId", true, "所属项目"),
                p("planQuery", true, "计划名称关键词"),
                p("planStatus", true, "draft|running|done"),
                p("note", false, "回退原因")));

        list.add(writeGuarded("add_test_plan_cases", "test", "按版本带入用例",
                "把计划关联版本的候选用例带入计划；已在计划内的自动跳过",
                "test_plan",
                p("reqId", true, "所属项目"),
                p("planQuery", true, "计划名称关键词")));

        list.add(writeGuarded("assign_test_plan_cases", "test", "分派计划内用例",
                "把计划内全部用例分派给同一执行人；人员只解析不自动指派",
                "test_plan",
                p("reqId", true, "所属项目"),
                p("planQuery", true, "计划名称关键词"),
                p("executorUserId", true, "执行人姓名/登录名/账号 ID")));

        list.add(writeGuarded("remove_test_plan_cases", "test", "移出计划用例",
                "按标题关键词把计划内的用例批量移出；只移用户点名的用例，已完成的计划不可改",
                "test_plan",
                p("reqId", true, "所属项目"),
                p("planQuery", true, "计划名称关键词"),
                p("caseQueries", true, "用例标题关键词数组（1–20 条）")));

        list.add(writeGuarded("copy_test_plan", "test", "复制测试计划",
                "复制计划本体、圈选用例、必测标记与分派；新计划从草稿开始，不带执行结果",
                "test_plan",
                p("reqId", true, "所属项目"),
                p("planQuery", true, "要复制的计划名称关键词"),
                p("title", false, "新计划名称（缺省为「原名（副本）」）"),
                p("plannedStart", false, "新计划开始 yyyy-MM-dd"),
                p("plannedEnd", false, "新计划结束 yyyy-MM-dd")));

        // ---------- 版本范围 / 发布计划 / 需求补齐 ----------
        list.add(writeGuarded("update_version_scope", "release", "批量调整版本范围",
                "把一个版本的工作项批量加入或移出；任务按标题关键词解析，确认前后均按权限与版本状态复核",
                "version",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词"),
                p("versionAction", true, "add|remove"),
                p("taskQueries", true, "工作项标题关键词数组"),
                p("taskChangeReason", false, "调整原因")));

        list.add(writePlannable("save_release_plan", "release", "新建或修改发布计划",
                "在版本下创建或修改发布计划；已完成状态由成功正式发布自动写入，不能手工设置",
                "release_plan",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词"),
                p("planQuery", false, "要修改的计划名称关键词（留空为新建）"),
                p("planName", false, "计划名称"),
                p("planStatus", false, "draft|ready|canceled"),
                p("environment", false, "production|staging|test"),
                p("targetKeys", false, "发布目标数组"),
                p("coverage", false, "full|partial|unknown"),
                p("plannedAt", false, "计划发布时间 yyyy-MM-dd HH:mm"),
                p("ownerUserId", false, "负责人姓名/登录名/账号 ID"),
                p("taskQueries", false, "计划任务标题关键词数组（缺省取版本全部工作项）"),
                p("notes", false, "计划说明"),
                p("risks", false, "风险提示"),
                p("reason", false, "变更原因（就绪计划调整或取消时必填）")));

        list.add(writeGuarded("backfill_version_demands", "demand", "版本需求批量补齐",
                "为版本内未关联需求的工作项逐一新建需求并绑定，单次最多 20 项",
                "demand",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词"),
                p("taskQueries", false, "工作项标题关键词数组（缺省取版本内全部未关联需求的工作项）")));

        list.add(writeGuarded("attach_version_demands", "version", "版本工作项的需求关联到版本",
                "把版本内工作项已关联的需求带入版本：待评审转候选、已通过转排期，已排到其他版本或已关闭的跳过并报告",
                "version",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词")));

        list.add(writeGuarded("attach_demand_tasks", "version", "版本需求的工作项补进范围",
                "把已排到该版本的需求下的工作项补进版本范围（已在范围内的自动跳过）",
                "version",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词")));

        list.add(writeGuarded("attach_version_cases", "test", "版本工作项用例带入测试计划",
                "把版本工作项关联的用例带入该版本下已存在的测试计划；已在计划内自动跳过，没有计划的项报告但不自动新建",
                "test_plan",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词")));

        list.add(writeGuarded("attach_version_docs", "version", "版本挂载交付文档",
                "把版本覆盖项目里可识别的技术方案、上线清单、验收说明等交付文档挂到版本上；已挂载的自动跳过",
                "version",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词")));

        // ---------- 测试执行与评审 ----------
        list.add(writeGuarded("run_test_case", "test", "执行测试用例",
                "按项目与标题定位用例并登记一次执行结果 passed|failed|blocked|skipped",
                "test_case",
                p("reqId", true, "所属项目"),
                p("caseQuery", true, "用例标题关键词"),
                p("runStatus", true, "passed|failed|blocked|skipped"),
                p("runEnvironment", false, "执行环境"),
                p("runNote", false, "执行说明")));

        list.add(writeGuarded("batch_run_test_plan", "test", "批量执行测试计划",
                "把测试计划内待执行的用例按同一结果批量登记；幂等键防止重复提交",
                "test_plan",
                p("reqId", true, "所属项目"),
                p("planQuery", true, "计划名称关键词"),
                p("runStatus", false, "passed|failed|blocked|skipped（缺省 passed）"),
                p("batchRunKey", false, "幂等键，同一次批量执行沿用同一个值")));

        list.add(writeGuarded("file_case_defect", "test", "失败用例转缺陷",
                "把最近一次执行失败的用例转为缺陷工作项，并回填到该次执行记录",
                "task",
                p("reqId", true, "所属项目"),
                p("caseQuery", true, "用例标题关键词"),
                p("title", false, "缺陷标题"),
                p("description", false, "缺陷描述"),
                p("severity", false, "blocker|critical|major|minor")));

        list.add(writeGuarded("review_test_cases", "test", "评审测试用例",
                "按标题批量通过或驳回待评审用例；驳回必须填写原因",
                "test_case",
                p("reqId", true, "所属项目"),
                p("caseQueries", true, "用例标题关键词数组"),
                p("reviewDecision", true, "approve|reject"),
                p("reviewNote", false, "评审说明（驳回必填）")));

        // ---------- 项目治理与文档 ----------
        list.add(writeGuarded("save_milestone", "project", "新建或修改里程碑",
                "按项目创建里程碑（版本型/工作项型/手动），或按名称修改已有里程碑",
                "milestone",
                p("reqId", true, "所属项目"),
                p("milestoneQuery", false, "要修改的里程碑名称关键词（留空为新建）"),
                p("name", false, "里程碑名称"),
                p("kind", false, "version|tasks|manual"),
                p("versionQuery", false, "版本型里程碑关联的版本名称"),
                p("taskQueries", false, "工作项型里程碑的工作项标题关键词数组"),
                p("targetDate", false, "目标日期 yyyy-MM-dd"),
                p("ownerUserId", false, "负责人"),
                p("note", false, "说明")));

        list.add(writeGuarded("save_category", "project", "新建或修改分类",
                "在同一项目内新建分类，或按名称修改已有分类的名称与上级分类",
                "category",
                p("reqId", true, "所属项目"),
                p("categoryQuery", false, "要修改的分类名称关键词（留空为新建）"),
                p("name", true, "分类名称"),
                p("parentQuery", false, "上级分类名称关键词")));

        list.add(writeGuarded("grant_project_access", "project", "调整成员项目权限",
                "把某位空间成员在指定项目上的可见/可写/可测试权限设为 write|read|test|none",
                "project_access",
                p("reqId", true, "所属项目"),
                p("memberUserId", true, "成员姓名/登录名/账号 ID"),
                p("access", true, "write|read|test|none")));

        list.add(writeGuarded("create_doc", "doc", "新建文档",
                "在项目下新建一篇空白文档，可指定分类、父文档与可见范围",
                "requirement_doc",
                p("reqId", true, "所属项目"),
                p("title", true, "文档标题"),
                p("categoryQuery", false, "分类名称"),
                p("docType", false, "文档类型"),
                p("visibility", false, "team|members|personal"),
                p("memberIds", false, "可见成员姓名/登录名/账号 ID 数组")));

        list.add(writeGuarded("save_risk", "risk", "登记或更新风险",
                "新建/更新/关闭项目风险；标题、概率、影响必填，关闭需说明；已有风险用标题关键词定位",
                "project_risk",
                p("reqId", true, "所属项目"),
                p("riskQuery", false, "已有风险标题关键词（留空为新建）"),
                p("title", true, "风险标题"),
                p("description", false, "风险描述"),
                p("probability", true, "low|medium|high"),
                p("impact", true, "low|medium|high"),
                p("response", false, "应对措施"),
                p("reviewDate", false, "复盘日期 yyyy-MM-dd"),
                p("status", false, "open|monitoring|closed"),
                p("closeNote", false, "关闭说明")));

        // ---------- 定时提醒 ----------
        list.add(writeGuarded("set_reminder", "reminder", "设置定时提醒",
                "在需求/工作项/文档上设置单次提醒；没写提醒谁就只提醒自己，提醒他人默认站内+邮件",
                "reminder",
                p("objectType", false, "demand|task|doc（当前页可直接省略）"),
                p("objectId", false, "对象 ID"),
                p("objectQuery", false, "对象标题关键词"),
                p("fireAt", true, "提醒时间：yyyy-MM-dd HH:mm 或「两小时后」「明天 10:00」"),
                p("recipientUserIds", false, "提醒对象（成员姓名/登录名/账号 ID 数组，留空=自己）"),
                p("reminderNote", false, "提醒备注（≤200 字）")));

        // ---------- 关注 / 取关 ----------
        list.add(writeGuarded("watch_object", "watch", "关注或取消关注",
                "关注后对象有新评论、状态变化等动静会通知；用于「以后有动静提醒我」这类无具体时间的长效关注",
                "watch",
                p("objectType", false, "demand|task|doc|version|release_plan（当前页可直接省略）"),
                p("objectId", false, "对象 ID"),
                p("objectQuery", false, "对象标题关键词"),
                p("watchAction", false, "follow|unfollow（默认 follow）")));

        // ---------- 人工发布标记（补录历史事实，不写正式发布记录） ----------
        list.add(writeGuarded("publication_judge", "release", "人工标记工作项已发布",
                "把工作项补记为「已发布（人工）」或撤销标记；可按项目批量筛选或点名工作项，单次最多 100 条，必须写原因",
                "publication",
                p("judgeAction", true, "mark|revoke"),
                p("reqId", false, "所属项目（按项目范围批量时必填）"),
                p("taskQueries", false, "工作项标题关键词数组（点名时使用）"),
                p("taskIds", false, "已解析的工作项 ID 数组（卡片勾选后回传）"),
                p("scopeCompletion", false, "done|all（按项目批量时默认 done）"),
                p("scopePubState", false, "unpublished|published|all（默认 unpublished）"),
                p("effectiveOn", false, "生效日期 yyyy-MM-dd（默认今天）"),
                p("note", true, "标记原因")));

        // ---------- 只读查询（存量 8 个，委托 AiAssistantInsightService） ----------
        list.add(read("my_work", "report", "我的工作项概况", "当前用户的在工作项、待办与压力概览"));
        list.add(read("project_health", "report", "项目健康度", "按进度/风险/阻塞给出项目健康判断",
                p("project", true, "项目名或 ID")));
        list.add(read("version_progress", "release", "版本进度", "版本内工作项进度与风险",
                p("project", true, "项目名或 ID"),
                p("version", true, "版本名或 ID")));
        list.add(read("demand_trace", "demand", "需求全链路", "单条需求从文档到用例的追溯",
                p("demand", true, "需求标题关键词")));
        list.add(read("release_readiness", "release", "发布就绪体检", "发布前缺口与风险清单",
                p("project", true, "项目名或 ID"),
                p("version", true, "版本名或 ID")));
        list.add(read("team_load", "report", "成员负载", "成员当前负载分布",
                p("project", false, "项目名或 ID")));
        list.add(read("demand_gaps", "report", "需求缺口", "未排期/无工作项/无用例的需求清单；在版本页可只看本版本",
                p("project", false, "项目名或 ID"),
                p("version", false, "版本名或 ID（可选，带上看本版本口径）")));
        list.add(read("change_log", "report", "最近变更", "近期需求/工作项变更流水",
                p("project", false, "项目名或 ID")));

        // ---------- 只读查询（测试 / 分支 / 风险 / 周回顾） ----------
        list.add(read("test_plan_progress", "test", "测试计划进度", "测试计划的执行进度、通过率与缺陷数",
                p("project", false, "项目名或 ID"),
                p("version", false, "版本名或 ID（可选，带上看本版本测试计划口径）"),
                p("plan", false, "计划名称关键词")));
        list.add(read("test_coverage", "test", "测试覆盖率", "需求覆盖率、未覆盖需求与用例执行覆盖",
                p("project", false, "项目名或 ID"),
                p("version", false, "版本名或 ID（可选，带上看本版本测试计划口径）"),
                p("plan", false, "计划名称关键词")));
        list.add(read("branch_progress", "release", "分支进展", "分支状态分布与关联工作项完成情况",
                p("project", false, "项目名或 ID")));
        list.add(read("risk_register", "risk", "风险台账", "未关闭风险、高风险、复盘逾期与即将到期",
                p("project", false, "项目名或 ID")));
        list.add(read("review_week", "report", "周回顾数据", "本周完成、按期率、进行中与工时",
                p("project", false, "项目名或 ID"),
                p("week", false, "相对本周偏移：0 本周、-1 上周")));

        // ---------- 治理 / 摘要 / 缺陷：只读说明与聚合 ----------
        list.add(read("access_explain", "governance", "权限说明",
                "解释自己或成员在空间与项目中的角色、可见范围、配置权限与实际权限来源",
                p("project", false, "项目名或 ID"),
                p("member", false, "成员姓名/登录名/账号 ID；留空表示自己")));
        list.add(read("project_digest", "report", "项目周报摘要",
                "把项目健康、需求缺口、测试覆盖与风险合成一份周报摘要，只读不生成文档",
                p("project", false, "项目名或 ID")));
        list.add(read("bug_triage", "task", "缺陷分诊",
                "汇总缺陷的严重度、逾期、阻塞与未关闭数量，按项目与严重度给出处理建议",
                p("project", false, "项目名或 ID")));
        list.add(read("doc_search", "doc", "跨文档检索",
                "按关键词在可见文档里检索并带章节引用回答，只读不改文档",
                p("question", true, "要检索的问题或关键词")));

        // ---------- 页面能力（桥接，不重复定义；assistant.chat 是助手自身，不作为工具） ----------
        for (AiCapability c : AiCapabilityRegistry.all()) {
            if (!"assistant.chat".equals(c.getId())) {
                list.add(capability(c));
            }
        }

        return list;
    }

    private static AiToolSpec write(String id, String module, String label, String summary,
                                    String auditKind, AiToolSpec.Access access, AiToolSpec.Param... params) {
        AiToolSpec s = new AiToolSpec();
        s.setId(id);
        s.setModule(module);
        s.setKind(AiToolSpec.Kind.WRITE);
        s.setLabel(label);
        s.setSummary(summary);
        s.setAuditKind(auditKind);
        s.setRequired(access);
        /* 写动作默认确认；AUTO_OPTIONAL 只表示「本人显式授权时可免确认」，不是默认自动执行 */
        s.setConfirm(AiToolSpec.ConfirmPolicy.AUTO_OPTIONAL);
        s.setSupportsPlan(true);
        s.setParams(new ArrayList<AiToolSpec.Param>(Arrays.asList(params)));
        return s;
    }

    /** 确认制写动作：必须人工确认，不参与计划拆分与 auto 授权（用于新接入的敏感模块） */
    private static AiToolSpec writeGuarded(String id, String module, String label, String summary,
                                           String auditKind, AiToolSpec.Param... params) {
        AiToolSpec s = write(id, module, label, summary, auditKind, AiToolSpec.Access.WRITE, params);
        s.setConfirm(AiToolSpec.ConfirmPolicy.CONFIRM_ONLY);
        s.setSupportsPlan(false);
        return s;
    }

    /**
     * 允许出现在多步计划里、但仍必须逐项人工确认的写动作：计划本身要用户确认，
     * 且不允许转后台（后台要求每步有 auto 授权）。用于需要跟随前一步结果的动作。
     */
    private static AiToolSpec writePlannable(String id, String module, String label, String summary,
                                             String auditKind, AiToolSpec.Param... params) {
        AiToolSpec s = write(id, module, label, summary, auditKind, AiToolSpec.Access.WRITE, params);
        s.setConfirm(AiToolSpec.ConfirmPolicy.CONFIRM_ONLY);
        s.setSupportsPlan(true);
        return s;
    }

    private static AiToolSpec read(String id, String module, String label, String summary,
                                   AiToolSpec.Param... params) {
        AiToolSpec s = new AiToolSpec();
        s.setId(id);
        s.setModule(module);
        s.setKind(AiToolSpec.Kind.READ);
        s.setLabel(label);
        s.setSummary(summary);
        s.setAuditKind("query");
        s.setRequired(AiToolSpec.Access.READ);
        s.setConfirm(AiToolSpec.ConfirmPolicy.CONFIRM_ONLY);
        s.setSupportsPlan(false);
        s.setParams(new ArrayList<AiToolSpec.Param>(Arrays.asList(params)));
        return s;
    }

    private static AiToolSpec capability(AiCapability c) {
        AiToolSpec s = new AiToolSpec();
        s.setId(c.getId());
        s.setModule(c.getGroup());
        s.setKind(AiToolSpec.Kind.CAPABILITY);
        s.setLabel(c.getName());
        s.setSummary(c.getSummary());
        s.setAuditKind(c.getResultKind());
        s.setRequired(c.isRequiresWrite() ? AiToolSpec.Access.WRITE : AiToolSpec.Access.READ);
        s.setConfirm(AiToolSpec.ConfirmPolicy.CONFIRM_ONLY);
        s.setSupportsPlan(false);
        s.setUsageIntent(c.getUsageIntent());
        List<AiToolSpec.Param> params = new ArrayList<AiToolSpec.Param>();
        if (c.getParams() != null) {
            for (AiCapabilityParam cp : c.getParams()) {
                params.add(AiToolSpec.Param.of(cp.getName(), cp.isRequired(), cp.getDesc()));
            }
        }
        s.setParams(params);
        return s;
    }

    private static AiToolSpec.Param p(String name, boolean required, String desc) {
        return AiToolSpec.Param.of(name, required, desc);
    }

    private static Map<String, AiToolSpec> index(List<AiToolSpec> specs) {
        Map<String, AiToolSpec> map = new LinkedHashMap<String, AiToolSpec>();
        for (AiToolSpec s : specs) {
            if (s.getId() == null || s.getId().trim().isEmpty()) {
                throw new IllegalStateException("AI 工具缺少 id");
            }
            if (map.put(s.getId(), s) != null) {
                throw new IllegalStateException("AI 工具 id 重复：" + s.getId());
            }
        }
        return map;
    }
}

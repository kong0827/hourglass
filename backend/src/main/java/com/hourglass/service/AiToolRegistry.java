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
        m.put("manage_dependency", "管理已有依赖：taskQuery 写后继、dependsOnTaskQuery 写前驱，由系统定位这两条工作项之间的依赖；dependencyAction 取 update|delete。update 可改 dependencyType(FS|SS|FF|SF) 与 lagDays(-365~365)，只填用户明确给出的值；delete 会删除这条依赖，必须确认用户明确要删。两条工作项之间没有依赖时不要用 update，改用 add_dependency。");
        m.put("manage_branch", "管理分支：branchAction 取 create|update|delete。create 用 name 写分支名、reqId 写项目（留空=空间级公共分支），可带 status/ownerUserId/targetBranch/note；update 先用 branchQuery 定位已有分支，再给 name(改名)/targetBranch/note/ownerUserId，不给表示保持；delete 用 branchQuery 定位，默认只删本地记录，只有用户明确要求同时删除 GitLab 远程分支时才把 deleteRemote 置 true。同步仓库分支不能改名与换项目。");
        m.put("milestone_action", "里程碑动作：reqId 写项目、milestoneQuery 写里程碑名称关键词定位，milestoneAction 取 reschedule|cancel|achieve|revoke。reschedule 必须给 targetDate 与 reason；cancel 必须给 reason；achieve 只对人工确认型里程碑有效，可带 note；revoke 只对已达成的人工型里程碑有效，可带 reason。不要编造 milestoneId。");
        m.put("delete_risk", "删除风险：reqId 写项目、riskQuery 写风险标题关键词定位，由系统检索，不要编造 riskId；删除不可恢复，必须确认用户明确要删。只删风险台账这条记录，不改工作项。");
        m.put("manage_category", "管理项目分类：reqId 写项目；categoryAction 取 delete|reorder。delete 先用 categoryQuery 定位分类，targetQuery 写迁移目标分类（留空由系统在同项目其他分类里选一个），分类下的工作项/需求/用例会迁过去；仍有子分类或被动态分组引用时会被拒绝。reorder 用 categoryQuery 定位分类，position 取 first|last|before|after，before/after 用 anchorQuery 写同级参照分类名称；只调整同级顺序，不改上级。");
        m.put("manage_project", "管理项目：projectAction 取 create|update|archive|restore|delete|move_set|reorder|first_release。create 用 name 写项目名，可带 description/objective/ownerUserId/setName/status/template/plannedStart/plannedEnd；update/archive/restore/delete/move_set/reorder 先用 projectQuery 定位已有项目（不要编造 ID）；update 只填用户点名要改的字段，留空保持原值；move_set 用 setName 写目标项目集，写「未分组」或「移出项目集」表示解除归组；reorder 用 position(first|last|before|after) 与 anchorQuery 写参照项目；first_release 可选 firstReleaseDate（缺省当天）。delete 属高危：必须把用户明确说出的完整项目名放进 confirmName，并提醒会连带删除该项目的需求文档、用例、版本与需求池条目。");
        m.put("manage_project_set", "管理项目集：setAction 取 create|update|delete|reorder。create 用 name 写名称，可带 description/ownerUserId/status/color/plannedStart/plannedEnd；update/delete/reorder 先用 setQuery 定位已有项目集；update 只改用户点名的字段，留空保持；reorder 用 position(first|last|before|after) 与 anchorQuery 写参照项目集。项目集只做归组，删除只解绑项目，不删任何项目数据。");
        m.put("manage_column", "管理看板列：columnAction 取 create|update|order|delete。create 用 name 写列名（≤12 字），可带 color(#RRGGBB) 与 processingRule(normal|waiting|ended)；update/order/delete 先用 columnQuery 定位看板列；update 只改用户点名的字段，留空保持；order 用 position(first|last|before|after) 与 anchorQuery 写同级参照列；delete 会把列下任务移到最靠前的其他列，系统列不可删除。");
        m.put("manage_transition", "管理状态流转矩阵：transitionAction 取 save|reset。save 用 fromColumn/toColumn 写来源与目标列名称、rule 取 allow(允许)|reason(需填原因)|deny(禁止)；reset 恢复全部默认规则。仅空间主或管理员可操作。");
        m.put("manage_member", "管理空间成员：memberAction 取 role|department|company|job_title|remove。用 memberQuery 写成员姓名/登录名/账号 ID 定位一人；批量调整角色或部门时用 memberQueries 写数组。role 配 role(owner|admin|member|viewer)；department/company/jobTitle 写新值，用户要求清除时给空字符串。remove 把该成员移出空间（自己=退出空间）；唯一空间主不能移除/降级。添加成员与账号密码属于管理后台，不在助手能力范围；邀请新成员用 manage_invite。");
        m.put("manage_invite", "管理邀请链接：inviteAction 取 create|revoke。create 可用 inviteEmail 生成定向邀请（留空=通用链接），用 inviteGrants 给项目预分配：[{projectQuery, access}]，access 取 write(可参与)|test(可测试)|read(只读)；链接 7 天有效，助手不会把邀请码回显到对话里。revoke 用 inviteQuery 写受邀邮箱或邀请码定位；只说“撤销邀请”且只有一个有效邀请时可直接执行。");
        m.put("manage_space", "管理共享空间：spaceAction 取 rename|delete。rename 用 spaceName 给新名称（最多 20 字）；delete 必须用 confirmName 原样输入当前空间名称，会清空空间内全部数据且不可恢复，仅空间主可执行。个人空间不能改名或删除；通知地址、推送令牌等安全配置不在助手能力范围。");
        m.put("manage_policy", "管理空间权限策略：policyAction 取 release_access|publication_access|bug_close_access|access_policy|member_labels。前三种用 scopes 给出完整的身份勾选数组（不是增量）：release/publication 取 owner(空间主)|admin(管理员)|project_owner(项目负责人)|project_write(项目可写成员)；bug_close 取 owner|admin|project_test(项目测试人员)；至少保留一项。access_policy 用 tier(write|test) 配 addCapabilities/removeCapabilities 增删能力，也可用 writeCapabilities/testCapabilities 直接给最终数组；能力取 edit_workitem|manage_project|manage_case|execute_case|manage_test_plan|file_defect|claim_test；可参与必须保留编辑工作项。member_labels 用 labelKind(role|company|department)、labelAction(add|remove|replace)、labelValues 维护标签字典。全部仅空间主或管理员可执行。");
        m.put("manage_profile", "修改个人资料：displayName 给新显示名（最多 32 字），email 给新邮箱、空字符串表示清除。只改显示名与邮箱；密码、头像、账号安全设置不在助手能力范围，不要声称能改。");
        m.put("manage_notification_prefs", "调整通知偏好：eventType 用事件键（如 task_assigned / task_comment / scheduled_reminder）或对应中文名称；inApp / email / wecom 给 true|false，只改用户点名的那一条事件。scheduled_reminder 的站内消息为调度直投，始终接收；企微只支持部分事件。");
        m.put("manage_work_hours", "修改计时设置：startHour 0-23、endHour 1-24（必须晚于上班）、maxHours 1-24；只影响之后的计时折算，不重算历史工时。");
        m.put("manage_automation", "管理自动化与报告订阅：automationAction 取 rules|report|report_send。rules 用 rules 对象（键 overdue_reminder|release_notify|status_sync，或别名 overdueReminder/releaseNotify/statusSync）开关规则，overdueDays 调逾期提醒天数 1-30；仅空间主或管理员可改。report 用 reportType(weekly|version)、enabled、channels(inapp|email|both)，weekly 另给 weekday 1-7 与 sendHour 0-23。report_send 立即发一份给自己：version 用 versionId 或 versionQuery 定位版本，weekly 不需要版本。");
        m.put("manager_nudge", "管理催办：nudgeQueries 给逾期工作项的标题或负责人关键词数组（留空表示催办全部逾期），一次最多 100 个；已完成、已取消、不可见或无负责人的会跳过，6 小时内同一工作项不重复。仅空间主或管理员可执行。");
        m.put("manage_notify", "管理空间推送开关：enabled / inAppEnabled 给 true|false，channel 取 webhook|serverchan|pushplus。推送地址、令牌与 Webhook 属安全配置，助手不读取也不修改，不要要求用户在这里提供令牌。仅空间主可执行。");
        m.put("manage_gantt_share", "管理甘特只读分享：shareAction 取 create（生成新链接，旧链接立即失效）或 revoke（停止分享）。链接无密码，拿到的人都能只读查看，仅空间主可执行。");
        m.put("manage_gantt_baseline", "管理甘特基线：baselineAction 取 capture|clear。capture 用当前计划起止重拍基线并覆盖旧基线（仅空间主/管理员）；clear 清除全空间基线（仅空间主）。基线是团队共用的对照口径，不改任何工作项日期。");
        m.put("branch_outcome", "分支人工判定：branchQueries 写分支名称关键词数组（单条也可用 branchQuery），outcome 取 done（已合并）|canceled（已取消）|ignored（忽略）|clear（撤销判定，按远程事实重算）；reason ≤32 字、note ≤200 字只在用户明确给出时填写。只处理用户点名的分支，不扩大范围。");
        m.put("manage_release_prep", "管理发布准备：prepAction 取 notify|receipt|check|uncheck。reqId / versionQuery / planQuery 定位发布计划（当前发布计划页可省略）；notify 提醒计划负责人确认，可用 prepScope(owners|all)、prepOnlyUnconfirmed、prepChannels(in_app|email|wecom) 与 note；check / uncheck 用 taskQuery 定位计划内我负责的工作项，check 配 prepState(ok|risk) 与说明；receipt 只登记我收到最近一次提醒。");
        m.put("risk_from_task", "工作项转风险：taskQuery 写工作项标题关键词，由系统检索，不要编造 taskId；kind 取 overdue|blocked|stagnant（默认 overdue）。同一工作项已有未关闭风险时系统直接复用原条目，不重复创建；只登记风险台账，不改工作项状态。");
        m.put("manage_priorities", "管理优先级字典：priorityAction 取 update|reset。update 用 priorityCode 指定 P0-P3 之一，priorityName 为新的显示名（≤12 字），priorityColor 为 #RRGGBB（没给就沿用原色）；reset 恢复四档内置默认名与颜色。档位 code、统计与导入口径固定，只有显示名与颜色可配；仅空间主/管理员可执行。");
        m.put("manage_catchup", "管理周五补记：catchupAction 取 start（开始计时）|submit（提交）|undo（撤销，仅提交后 5 分钟内）|skip（本周不补）|no_other_risk（确认本周无其他风险，配 noOtherRiskValue）|decision（逐条确认）|time（项目工时归属）。week 写目标周任意一天 yyyy-MM-dd，提「这周/本周」就留空。decision 用 taskQuery 写补记对象对应的工作项标题关键词，由系统在本周补记草稿里检索，不要编造 draftKey；decision 取 accept|skip|merge|answer|edit|confirm（风险：仍在阻塞）|record（风险：记录下来）|ignore（风险：忽略）|unblock（风险：已解除阻塞）|clear（撤销该条决定），answer=answer|edit 时配 完成|进行中|阻塞|不是工作项，edit 可用 title/note 修订。time 用 timeCells 数组写 [{projectName 或 reqId, day, minutes}]，只归到你能看到的项目。只处理本人的补记，不替他人操作。");
        m.put("batch_update_tasks", "批量调整工作项：taskQueries 写用户点名的工作项标题关键词数组（最多 20 条），可带 ownerUserId/priority/dueDate；只改用户明确说出的公共字段，逐条按权限复核，单条失败不影响其它。");
        m.put("create_demand_tasks", "为缺工作项的需求批量新建工作项：用 demandQueries（需求标题关键词数组）或 demandIds 定位需求，系统逐条复核可见、项目可写、需求未关闭/未完成且仍无工作项后，每条需求新建一个工作项（默认标题「实现：<需求标题>」，单次最多 20 条），可带 ownerUserId 统一负责人。只处理用户本次明确点名或上一轮缺口候选里的需求，不要自行扩大范围；如果用户只说「补齐」且系统没有给候选，就让用户先问「哪些需求还缺少工作项」。");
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
        m.put("create_doc", "新建文档：reqId 写项目、title 写标题，可带 categoryQuery 分类、docType、visibility(team|members|personal)、templateQuery(按名称套用模板)；没有上传文件时先建空白文档，正文再由人补充。用户上传文件并要求生成文档时仍走本工具：正文与来源文件由服务端从附件直接生成并记录，不要把文件全文抄进 title。");
        m.put("update_doc_body", "更新文档正文：docQuery 写文档标题关键词；mode 取 replace|append|prepend（默认 replace），content 写用户要写入的正文，只能整理用户原话，不要替用户扩写；用户上传文件并要求写入/追加到文档时，正文与来源文件由服务端从附件直接生成，不需要在 content 里抄录文件内容。只能改 Markdown 或富文本文档，表格/多维表请拒绝并让用户在文档页编辑。正文里的 @、链接与格式尽量保留用户原样。");
        m.put("manage_doc", "管理文档状态与归属：docQuery 写标题关键词，docAction 取 publish|unpublish|status|favorite|unfavorite|duplicate|trash|restore|purge|move_project|restore_version|reorder。status 配 draft|active|done；duplicate 可带 copyTitle；move_project 配 targetReqId(目标项目)；restore_version 配 historyId（没给就由系统列出候选）；reorder 配 position(first|last|before|after) 与 anchorQuery(同级参照文档)；trash 是移入回收站，purge 不可恢复，不要用 purge 代替 trash。删除/恢复与换项目都按文档可见范围与写权限复核。");
        m.put("manage_doc_share", "管理文档分享与通知：docQuery 写标题，shareAction 取 create|revoke|notify。create 可带 days(1-365)/allowCopy/watermark/maxVisits；只有已发布且团队共享的文档能生成公开链接，访问密码不由助手设置，需要密码请让用户到文档页手工设置。notify 可带 notifyScope(project|workspace|members|users)、userIds 与 note；文档未发布时提醒无效，不要承诺已通知。");
        m.put("manage_doc_comments", "管理文档评论：docQuery 写文档标题，commentAction 取 create|edit|delete|resolve|unresolve|react|to_task。create 用 content 写评论正文、mentionUserIds 写要 @ 的成员（没有要求就不要填）；edit/delete/resolve/unresolve/react/to_task 先用 commentQuery 写评论内容关键词定位，由系统在文档内检索，不要编造 commentId；to_task 会按评论首句新建工作项。");
        m.put("manage_doc_category", "管理文档分类：reqId 写项目（留空=空间级分类），categoryAction 取 create|rename|visibility|delete；create 用 name 写名称、parentQuery 写上级分类；rename 先用 categoryQuery 定位已有分类；visibility 配 visibility(team|members|personal) 与 memberIds；delete 会连同该分类下文档的归类调整，删除前确认用户明确要删。空间级分类仅管理员可维护。");
        m.put("manage_doc_template", "管理文档模板：templateAction 取 save|delete；新建用 name/docType/format/content；更新与删除先用 templateQuery 写已有自定义模板名称定位；内置模板只读，不能改也不能删；模板名称不超过 20 字，正文骨架只能整理用户给出的内容。");
        m.put("manage_test_case", "管理测试用例：reqId 写项目；单条用 caseQuery 写标题关键词；批量用 caseQueries 写用例标题关键词数组，或用 moduleQuery + caseModuleAll=true 表示该目录全部用例；caseAction 取 copy|delete|batch_delete|batch_update|move|reorder。batch_update 配 priority(P0-P3) 和/或 moduleQuery(目标目录)；move 配 moduleQuery；reorder 配 position(first|last)；copy 只复制单条。删除会连带清理执行流水与计划圈选，必须确认用户明确要删。");
        m.put("manage_test_plan", "管理测试计划：reqId 写项目；单条用 planQuery，批量用 planQueries；planAction 取 update|delete|batch_status|batch_version|batch_delete|set_required|add_cases|add_regression。update 可带 title/plannedStart/plannedEnd/note/ownerUserId；batch_status 配 planStatus；batch_version 配 versionQuery；set_required 配 caseQueries 与 required；add_cases 配 caseQueries（在版本候选用例里匹配）；add_regression 配 caseQueries（在版本回归候选里匹配）。");
        m.put("manage_case_set", "管理用例集：reqId 写项目，caseSetAction 取 create|update|delete|delete_pack|order|add_members|remove_members。create 用 name/kind(manual|dynamic)/visibility/memberIds/parentQuery；update 先用 caseSetQuery 定位再改 name/kind/visibility/memberIds；delete 只删集，delete_pack 连集内用例一起删；add_members/remove_members 用 caseQueries 点名用例。");
        m.put("manage_test_module", "管理用例目录：reqId 写项目，caseModuleAction 取 create|rename|move|delete|order。create/rename 用 name、parentQuery；move 用 moduleQuery 定位目录并给 parentQuery 目标上级；delete 用 moduleQuery，targetQuery 指定用例/子目录迁移目标（不给则由服务端按规则处理）；order 配 position(first|last)。");
        m.put("manage_case_comment", "管理用例评论：reqId 写项目、caseQuery 写用例标题关键词；caseCommentAction 取 create|delete。create 用 content 写评论正文、mentionUserIds 写要 @ 的成员；delete 用 commentQuery 写评论内容关键词定位，只删自己的评论。");
        m.put("manage_version_member", "管理版本相关人员：reqId 写项目、versionQuery 写版本名称关键词；memberAction 取 add|remove|remind。add 用 memberIds 写成员姓名/登录名/账号 ID 数组；remove 用 memberQuery 写手动名单里的成员姓名关键词；remind 是手动提醒当前相关人员。负责人与测试收件人是自动派生的，不在手动名单内，不要尝试移除。");
        m.put("manage_version_comment", "管理版本评论：reqId 写项目、versionQuery 写版本名称关键词；commentAction 取 create|edit|delete|resolve|unresolve。create 用 content 写评论正文、mentionUserIds 写要 @ 的成员；edit 先用 commentQuery 写评论内容关键词定位再给 content；delete/resolve/unresolve 用 commentQuery 定位，只删自己的评论或按写权限删除。");
        m.put("manage_version_docs", "管理版本挂载文档：reqId 写项目、versionQuery 写版本名称关键词；docAction 取 link|unlink，docQuery 写文档标题关键词。link 只能挂版本覆盖项目内可见的交付文档；unlink 只解除显式挂载。");
        m.put("receive_test_submission", "接收版本提测：reqId 写项目、versionQuery 写版本名称关键词；不给 submissionRound 就接收最近一轮未接收的提测单，只有提测单收件人才能接收。");
        m.put("manage_delivery_note", "管理交付说明：reqId 写项目、versionQuery 写版本名称关键词；noteAction 取 save|snapshot|share|revoke。save 用 audience/supportContact/acceptanceNote/summary/note/tone(customer|management|internal) 更新人工层；snapshot 冻结不可变快照；share 生成只读链接（没给 snapshotDocNo 就先冻结最新一份），访问密码与域名白名单不由助手设置；revoke 用 snapshotDocNo 指定要停止分享的快照。");
        m.put("manage_release_plan_share", "管理发布计划只读分享：reqId 写项目、versionQuery 写版本名称关键词、planQuery 写发布计划名称关键词；shareAction 取 create|revoke。create 生成或换新链接，revoke 停止分享使旧链接失效。");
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
        m.put("demand_assign_suggest", "需求适配推荐：分析需求池里未完成需求适合由哪些成员承接，结合需求评审人/创建人、同模块与同项目历史工作项、相似需求与成员负载给出候选与依据，只读不自动指派；args: project(项目名或ID，可选)、demand(需求标题关键词或ID，可选)");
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
                "pass/rej/plan/replan/unpass/unplan/cancel/restore/reopen/claim_review/candidate/uncandidate/hold/unhold/defer；"
                        + "排期、候选、冻结与暂缓需 MANAGE，在执行器里再校验",
                "demand", AiToolSpec.Access.WRITE,
                p("demandAction", true, "流转动作"),
                p("demandQuery", false, "需求标题关键词"),
                p("note", false, "原因说明（拒绝/调期/撤排/取消/恢复/冻结/暂缓必填）"),
                p("versionId", false, "排期或候选的目标版本"),
                p("plannedStart", false, "计划开始 yyyy-MM-dd"),
                p("plannedEnd", false, "计划结束 yyyy-MM-dd"),
                p("holdUntil", false, "冻结预计恢复日期 yyyy-MM-dd"),
                p("decisionDueDate", false, "暂缓复核日期 yyyy-MM-dd")));

        list.add(write("move_task", "task", "工作项列流转",
                "用 taskQuery 定位工作项，targetColumn 用列名；不强制越过流转规则",
                "task", AiToolSpec.Access.WRITE,
                p("taskQuery", true, "工作项标题关键词"),
                p("targetColumn", true, "目标列名"),
                p("reason", false, "原因")));

        list.add(write("update_task", "task", "更新工作项",
                "只改用户明确指定的字段；关联需求用 linkDemandQuery 由系统按同项目可见需求解析；预估工时用小时",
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
                p("estimateHours", false, "预估耗时（小时，0=清空）"),
                p("testEstimateHours", false, "测试预估（小时，0=清空）"),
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
                "按项目与名称定位版本后开始开发、关闭、取消或删除；关闭与取消必须填写原因，删除需版本已无引用，已发布/已结束的版本不可再流转",
                "version",
                p("versionQuery", true, "版本名称关键词"),
                p("versionId", false, "版本 ID"),
                p("reqId", false, "所属项目"),
                p("action", true, "start|close|cancel|delete"),
                p("reason", false, "关闭或取消原因（close/cancel 必填）")));

        list.add(writeGuarded("set_branch_status", "branch", "分支状态流转",
                "按名称定位分支后改为 开发中/待测试/待合并/已发布；可附一句状态说明写进时间线",
                "branch",
                p("branchQuery", true, "分支名称关键词"),
                p("branchId", false, "分支 ID"),
                p("reqId", false, "所属项目（用于缩小范围）"),
                p("status", true, "dev|testing|merging|released"),
                p("note", false, "状态说明（≤80 字）")));

        list.add(writeGuarded("manage_branch", "branch", "管理分支",
                "按名称定位分支：新建、编辑名称/目标分支/备注/负责人，或删除；同步仓库分支不能改名与换项目",
                "branch",
                p("reqId", false, "所属项目（留空=空间级公共分支）"),
                p("branchAction", true, "create|update|delete"),
                p("branchQuery", false, "update/delete：要操作的分支名称关键词"),
                p("branchId", false, "分支 ID"),
                p("name", false, "create：分支名；update：新分支名（留空保持）"),
                p("status", false, "create：初始状态 dev|testing|merging|released"),
                p("targetBranch", false, "目标分支名"),
                p("ownerUserId", false, "负责人姓名/登录名/账号 ID"),
                p("note", false, "备注（≤200 字）"),
                p("deleteRemote", false, "是否同时删除 GitLab 远程分支（默认否）")));

        list.add(writeGuarded("branch_outcome", "branch", "分支人工判定",
                "把分支标记为已合并 / 已取消 / 已忽略，或撤销判定按远程事实重算",
                "branch",
                p("branchQueries", false, "分支名称关键词数组（批量）"),
                p("branchQuery", false, "单条分支名称关键词"),
                p("branchId", false, "分支 ID"),
                p("outcome", true, "done|canceled|ignored|clear"),
                p("reason", false, "判定理由（≤32 字）"),
                p("note", false, "备注（≤200 字）")));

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

        list.add(writeGuarded("manage_dependency", "task", "管理已有依赖",
                "按前驱与后继工作项定位已有依赖，修改类型/滞后天数或删除",
                "dependency",
                p("dependencyAction", true, "update|delete"),
                p("taskQuery", true, "后继工作项标题关键词"),
                p("dependsOnTaskQuery", true, "前驱工作项标题关键词"),
                p("dependencyType", false, "update：FS|SS|FF|SF"),
                p("lagDays", false, "update：滞后天数 -365~365")));

        list.add(writeGuarded("manage_project", "project", "管理项目",
                "新建、编辑、归档/恢复、删除、换项目集、排序或标记首版上线；删除需二次确认项目名",
                "project",
                p("projectAction", true,
                        "create|update|archive|restore|delete|move_set|reorder|first_release"),
                p("projectQuery", false, "update/archive/restore/delete/move_set/reorder：项目名称关键词"),
                p("projectId", false, "项目 ID"),
                p("name", false, "create：项目名称；update：新名称（留空保持）"),
                p("description", false, "项目描述（update 留空保持）"),
                p("objective", false, "项目目标（update 留空保持）"),
                p("ownerUserId", false, "项目负责人姓名/登录名/账号 ID"),
                p("setName", false, "所属项目集名称；写「未分组」或「移出项目集」表示解除归组"),
                p("status", false, "active|done|hold"),
                p("template", false, "create：blank|standard|test"),
                p("plannedStart", false, "计划开始 yyyy-MM-dd"),
                p("plannedEnd", false, "计划结束 yyyy-MM-dd"),
                p("position", false, "reorder：first|last|before|after"),
                p("anchorQuery", false, "reorder：同级参照项目名称"),
                p("confirmName", false, "delete：需要用户输入完整项目名确认"),
                p("firstReleaseDate", false, "first_release：首版上线日期 yyyy-MM-dd，缺省当天")));

        list.add(writeGuarded("manage_project_set", "project", "管理项目集",
                "新建、编辑、删除项目集或调整项目集顺序；项目集只做归组，不改项目权限",
                "project",
                p("setAction", true, "create|update|delete|reorder"),
                p("setQuery", false, "update/delete/reorder：项目集名称关键词"),
                p("setId", false, "项目集 ID"),
                p("name", false, "create：项目集名称；update：新名称（留空保持）"),
                p("description", false, "说明（update 留空保持）"),
                p("ownerUserId", false, "负责人姓名/登录名/账号 ID"),
                p("status", false, "active|done|hold"),
                p("color", false, "标识色 #RRGGBB"),
                p("plannedStart", false, "计划开始 yyyy-MM-dd"),
                p("plannedEnd", false, "计划结束 yyyy-MM-dd"),
                p("position", false, "reorder：first|last|before|after"),
                p("anchorQuery", false, "reorder：同级参照项目集名称")));

        list.add(writeGuarded("manage_column", "project", "管理看板列",
                "新建、编辑（名称/颜色/计时规则）、调整顺序或删除看板列；系统列只可改名改色",
                "project",
                p("columnAction", true, "create|update|order|delete"),
                p("columnQuery", false, "update/order/delete：看板列名称"),
                p("columnId", false, "看板列 ID"),
                p("name", false, "create：列名；update：新列名（留空保持）"),
                p("color", false, "颜色 #RRGGBB"),
                p("processingRule", false, "normal|waiting|ended（计时规则）"),
                p("position", false, "order：first|last|before|after"),
                p("anchorQuery", false, "order：同级参照看板列名称")));

        list.add(writeGuarded("manage_transition", "project", "管理状态流转矩阵",
                "修改两列之间的流转规则（允许/需原因/禁止），或恢复默认矩阵；仅空间主或管理员",
                "project",
                p("transitionAction", true, "save|reset"),
                p("fromColumn", false, "save：来源列名称"),
                p("toColumn", false, "save：目标列名称"),
                p("rule", false, "save：allow|reason|deny")));

        list.add(writeGuarded("manage_member", "workspace", "管理空间成员",
                "调整成员空间角色（可批量）、公司、岗位、部门，或将成员移出空间；不含添加成员与账号管理",
                "member",
                p("memberAction", true, "role|department|company|job_title|remove"),
                p("memberQuery", false, "成员姓名/登录名/账号 ID"),
                p("memberUserId", false, "成员账号 ID"),
                p("memberQueries", false, "批量（role/department）：成员姓名/登录名/账号 ID 数组"),
                p("role", false, "role：owner|admin|member|viewer"),
                p("company", false, "company：公司名称，留空清除"),
                p("jobTitle", false, "job_title：岗位，留空清除"),
                p("department", false, "department：部门，留空清除")));

        list.add(writeGuarded("manage_invite", "workspace", "管理邀请链接",
                "生成或撤销空间邀请链接；创建可指定受邀邮箱与项目预分配，撤销可按邮箱或邀请码定位",
                "invite",
                p("inviteAction", true, "create|revoke"),
                p("inviteEmail", false, "create：定向邀请邮箱，留空生成通用链接"),
                p("inviteGrants", false, "create：项目预分配数组 [{projectQuery, access}]，access 取 write|test|read"),
                p("inviteQuery", false, "revoke：受邀邮箱或邀请码"),
                p("inviteId", false, "revoke：邀请码")));

        list.add(writeGuarded("manage_space", "workspace", "管理共享空间",
                "修改共享空间名称，或删除当前共享空间；删除不可恢复且仅空间主可执行",
                "space",
                p("spaceAction", true, "rename|delete"),
                p("spaceName", false, "rename：新名称（最多 20 字）"),
                p("confirmName", false, "delete：输入当前空间名称确认")));

        list.add(writeGuarded("manage_policy", "workspace", "管理空间权限策略",
                "调整发布维护 / 人工标记发布 / 缺陷关闭三种身份权限，配置可参与与可测试档位能力，"
                        + "或维护职能 / 公司 / 部门标签字典；仅空间主或管理员可执行",
                "settings",
                p("policyAction", true, "release_access|publication_access|bug_close_access|access_policy|member_labels"),
                p("scopes", false, "前三种：完整的身份勾选数组。release/publication 取 owner|admin|project_owner|project_write；bug_close 取 owner|admin|project_test"),
                p("tier", false, "access_policy：write|test，配合 addCapabilities/removeCapabilities"),
                p("addCapabilities", false, "access_policy：要新增的能力数组"),
                p("removeCapabilities", false, "access_policy：要去掉的能力数组"),
                p("writeCapabilities", false, "access_policy：直接给出「可参与」最终能力数组"),
                p("testCapabilities", false, "access_policy：直接给出「可测试」最终能力数组"),
                p("labelKind", false, "member_labels：role|company|department"),
                p("labelAction", false, "member_labels：add|remove|replace，默认 add"),
                p("labelValues", false, "member_labels：要新增 / 移除 / 替换的标签数组")));

        list.add(writeGuarded("manage_profile", "profile", "修改个人资料",
                "修改自己的显示名与邮箱；密码、头像等账号与安全设置不在助手能力范围",
                "profile",
                p("displayName", false, "新显示名（最多 32 字）"),
                p("email", false, "新邮箱；空字符串表示清除")));

        list.add(writeGuarded("manage_notification_prefs", "profile", "调整通知偏好",
                "按通知事件调整自己的站内 / 邮件 / 企业微信接收开关；只改这一条事件",
                "notification",
                p("eventType", true, "事件类型键或中文名称，如 task_assigned / 工作项指派"),
                p("inApp", false, "站内：true|false"),
                p("email", false, "邮件：true|false"),
                p("wecom", false, "企业微信：true|false，仅部分事件支持")));

        list.add(writeGuarded("manage_work_hours", "profile", "修改计时设置",
                "调整自己的工作时段与每天计入上限；只影响之后的计时折算，不重算历史工时",
                "time",
                p("startHour", false, "上班时间 0-23"),
                p("endHour", false, "下班时间 1-24，需晚于上班"),
                p("maxHours", false, "每天最多计入小时 1-24")));

        list.add(writeGuarded("manage_automation", "workspace", "管理自动化与报告订阅",
                "开关逾期提醒 / 发布通知 / 状态同步等自动化规则并调整逾期天数，"
                        + "调整自己的周报 / 版本报告订阅，或立即发送一份报告给自己；规则仅空间主或管理员可改",
                "automation",
                p("automationAction", true, "rules|report|report_send"),
                p("rules", false, "rules：规则开关对象，如 {\"overdue_reminder\":true}"),
                p("overdueReminder", false, "rules：逾期提醒开关（别名）"),
                p("releaseNotify", false, "rules：发布通知开关（别名）"),
                p("statusSync", false, "rules：状态同步开关（别名）"),
                p("overdueDays", false, "rules：逾期提醒天数 1-30"),
                p("reportType", false, "weekly|version"),
                p("enabled", false, "report：订阅开关 true|false"),
                p("channels", false, "report：inapp|email|both"),
                p("weekday", false, "report weekly：发送星期 1-7"),
                p("sendHour", false, "report weekly：发送小时 0-23"),
                p("versionId", false, "report_send version：版本 ID"),
                p("versionQuery", false, "report_send version：版本或项目名称关键词")));

        list.add(writeGuarded("manager_nudge", "workspace", "管理催办",
                "对逾期工作项的负责人发起催办，一次最多 100 个；同一工作项 6 小时内不重复；仅空间主或管理员可执行",
                "nudge",
                p("nudgeQueries", false, "工作项标题 / 负责人关键词数组；留空表示催办全部逾期"),
                p("nudgeQuery", false, "单个工作项标题 / 负责人关键词")));

        list.add(writeGuarded("manage_notify", "workspace", "管理空间推送开关",
                "调整空间外部推送 / 站内推送开关与推送渠道；推送地址、令牌与 Webhook 属安全配置，助手不读取也不修改",
                "notify",
                p("enabled", false, "外部推送：true|false"),
                p("inAppEnabled", false, "站内推送：true|false"),
                p("channel", false, "webhook|serverchan|pushplus")));

        list.add(writeGuarded("manage_gantt_share", "workspace", "管理甘特只读分享",
                "生成新的甘特只读分享链接（旧链接立即失效）或停止分享；链接无密码，仅空间主可执行",
                "share",
                p("shareAction", true, "create|revoke")));

        list.add(writeGuarded("manage_gantt_baseline", "workspace", "管理甘特基线",
                "重拍或清除全空间甘特基线：重拍用当前计划起止覆盖旧基线，清除仅空间主可执行",
                "gantt_baseline",
                p("baselineAction", true, "capture|clear")));

        list.add(writeGuarded("manage_priorities", "workspace", "管理优先级字典",
                "调整空间四级优先级（P0-P3）的显示名与颜色，或恢复内置默认；档位本身固定，仅空间主或管理员可执行",
                "priority",
                p("priorityAction", true, "update|reset"),
                p("priorityCode", false, "update：P0|P1|P2|P3"),
                p("priorityName", false, "update：新的显示名，最多 12 字"),
                p("priorityColor", false, "update：颜色 #RRGGBB，留空保留原色")));

        list.add(writeGuarded("manage_catchup", "profile", "管理周五补记",
                "开始 / 提交 / 撤销（提交后 5 分钟内）/ 跳过本周补记，逐条确认工作项或风险，或登记项目工时归属；只处理本人补记",
                "catchup",
                p("catchupAction", true, "start|submit|undo|skip|no_other_risk|decision|time"),
                p("week", false, "目标周任意一天 yyyy-MM-dd，空=本周"),
                p("taskQuery", false, "decision：补记对象对应的工作项标题关键词"),
                p("draftKey", false, "decision：系统给出的补记对象键（task:<id> 或 risk:<类型>:<id>）"),
                p("kind", false, "decision：work|risk，默认按对象推断"),
                p("decision", false, "decision：accept|skip|merge|answer|edit|confirm|record|ignore|unblock|clear"),
                p("answer", false, "decision=answer|edit：完成|进行中|阻塞|不是工作项"),
                p("title", false, "decision=edit：修订后的标题"),
                p("note", false, "decision=edit：备注，最多 500 字"),
                p("noOtherRiskValue", false, "no_other_risk：true|false"),
                p("timeCells", false, "time：数组 [{projectName 或 reqId, day(yyyy-MM-dd), minutes}]")));

        /* 批量调整：一句话把多条工作项的负责人/优先级/截止日改成同一组值；逐条按权限与状态复核 */
        list.add(writePlannable("batch_update_tasks", "task", "批量调整工作项",
                "按标题关键词批量修改多条工作项的负责人、优先级与截止日；只改用户点名的字段，逐条按权限复核",
                "task",
                p("taskQueries", true, "工作项标题关键词数组（1–20 条）"),
                p("ownerUserId", false, "负责人姓名/登录名/账号 ID"),
                p("priority", false, "P0|P1|P2|P3"),
                p("dueDate", false, "截止日期 yyyy-MM-dd")));

        /* 需求缺口补齐：每条缺工作项的需求新建一个工作项；需用户确认，逐条复核权限与状态 */
        list.add(writeGuarded("create_demand_tasks", "demand", "为缺口需求新建工作项",
                "为缺少工作项的需求逐条新建一个工作项（默认标题「实现：<需求标题>」，单次最多 20 条）；"
                        + "确认时复核需求可见、项目可写、未关闭/完成且仍无工作项，失败逐条说明",
                "task",
                p("demandQueries", false, "需求标题关键词数组（由系统检索，不要编造 ID）"),
                p("demandQuery", false, "单个需求标题关键词"),
                p("demandIds", false, "需求 ID 数组（仅上一轮候选或用户明确给出时使用）"),
                p("ownerUserId", false, "统一负责人：姓名/登录名/账号 ID")));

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

        list.add(writeGuarded("milestone_action", "project", "里程碑动作",
                "按名称定位里程碑：改期、取消、人工确认达成或撤销达成；改期与取消必须给原因",
                "milestone",
                p("reqId", true, "所属项目"),
                p("milestoneQuery", true, "里程碑名称关键词"),
                p("milestoneId", false, "里程碑 ID"),
                p("milestoneAction", true, "reschedule|cancel|achieve|revoke"),
                p("targetDate", false, "reschedule：新的目标日期 yyyy-MM-dd"),
                p("reason", false, "reschedule/cancel/revoke：原因"),
                p("note", false, "achieve：备注")));

        list.add(writeGuarded("save_category", "project", "新建或修改分类",
                "在同一项目内新建分类，或按名称修改已有分类的名称与上级分类",
                "category",
                p("reqId", true, "所属项目"),
                p("categoryQuery", false, "要修改的分类名称关键词（留空为新建）"),
                p("name", true, "分类名称"),
                p("parentQuery", false, "上级分类名称关键词")));

        list.add(writeGuarded("manage_category", "project", "管理分类",
                "按名称定位分类：删除并把工作项/需求/用例迁到目标分类，或调整同级顺序",
                "category",
                p("reqId", true, "所属项目"),
                p("categoryAction", true, "delete|reorder"),
                p("categoryQuery", true, "要操作的分类名称关键词"),
                p("categoryId", false, "分类 ID"),
                p("targetQuery", false, "delete：迁移目标分类名称（留空由系统选）"),
                p("position", false, "reorder：first|last|before|after"),
                p("anchorQuery", false, "reorder 且 before/after：同级参照分类名称")));

        list.add(writeGuarded("grant_project_access", "project", "调整成员项目权限",
                "把某位空间成员在指定项目上的可见/可写/可测试权限设为 write|read|test|none",
                "project_access",
                p("reqId", true, "所属项目"),
                p("memberUserId", true, "成员姓名/登录名/账号 ID"),
                p("access", true, "write|read|test|none")));

        list.add(writeGuarded("create_doc", "doc", "新建文档",
                "在项目下新建一篇空白文档，可指定分类、父文档、可见范围，或按名称套用文档模板",
                "requirement_doc",
                p("reqId", true, "所属项目"),
                p("title", true, "文档标题"),
                p("categoryQuery", false, "分类名称"),
                p("docType", false, "文档类型"),
                p("visibility", false, "team|members|personal"),
                p("memberIds", false, "可见成员姓名/登录名/账号 ID 数组"),
                p("templateQuery", false, "要套用的文档模板名称")));

        list.add(writeGuarded("update_doc_body", "doc", "更新文档正文",
                "按标题定位文档，替换/追加/前置正文；只支持 Markdown 与富文本，表格或多维表请人工编辑",
                "requirement_doc",
                p("docQuery", true, "文档标题关键词"),
                p("docId", false, "文档 ID"),
                p("mode", false, "replace|append|prepend（默认 replace）"),
                p("content", true, "新的正文内容")));

        list.add(writeGuarded("manage_doc", "doc", "管理文档状态与归属",
                "按标题定位文档：发布/撤回发布、改状态、收藏、复制、移入回收站与恢复、换项目、恢复历史版本、调整同级顺序",
                "requirement_doc",
                p("docQuery", true, "文档标题关键词"),
                p("docId", false, "文档 ID"),
                p("docAction", true,
                        "publish|unpublish|status|favorite|unfavorite|duplicate|trash|restore|purge"
                                + "|move_project|restore_version|reorder"),
                p("status", false, "draft|active|done（docAction=status）"),
                p("copyTitle", false, "复制后的新标题（docAction=duplicate）"),
                p("targetReqId", false, "目标项目（docAction=move_project）"),
                p("historyId", false, "历史版本 ID（docAction=restore_version）"),
                p("position", false, "first|last|before|after（docAction=reorder）"),
                p("anchorQuery", false, "同级参照文档标题关键词（docAction=reorder 且 before/after）")));

        list.add(writeGuarded("manage_doc_share", "doc", "管理文档分享与通知",
                "生成/重置只读分享链接、撤销链接、通知成员；仅已发布且团队共享的文档可分享，访问密码仍需人工设置",
                "requirement_doc",
                p("docQuery", true, "文档标题关键词"),
                p("docId", false, "文档 ID"),
                p("shareAction", true, "create|revoke|notify"),
                p("days", false, "有效期天数 1-365"),
                p("allowCopy", false, "是否允许复制与打印（默认是）"),
                p("watermark", false, "水印文字（≤100 字）"),
                p("maxVisits", false, "最大访问次数（留空不限）"),
                p("notifyScope", false, "notify：project|workspace|members|users"),
                p("userIds", false, "notify：指定成员姓名/登录名/账号 ID 数组"),
                p("note", false, "notify 附言（≤100 字）")));

        list.add(writeGuarded("manage_doc_comments", "doc", "管理文档评论",
                "按标题定位文档：发表、编辑、删除、解决/重新打开、表情回应或把评论转为工作项",
                "requirement_doc",
                p("docQuery", true, "文档标题关键词"),
                p("docId", false, "文档 ID"),
                p("commentAction", true, "create|edit|delete|resolve|unresolve|react|to_task"),
                p("commentQuery", false, "评论内容关键词（用于定位已有评论）"),
                p("commentId", false, "评论 ID"),
                p("content", false, "create/edit：评论正文（≤1000 字）"),
                p("emoji", false, "react：表情"),
                p("mentionUserIds", false, "create：要 @ 的成员姓名/登录名/账号 ID 数组")));

        list.add(writeGuarded("manage_doc_category", "doc", "管理文档分类",
                "新建/重命名/调整可见范围/删除文档分类；项目级分类需写权限，空间级分类需管理员",
                "requirement_doc",
                p("reqId", false, "所属项目（留空=空间级分类）"),
                p("categoryAction", true, "create|rename|visibility|delete"),
                p("categoryQuery", false, "目标分类名称（rename/visibility/delete）"),
                p("categoryId", false, "目标分类 ID"),
                p("name", false, "分类名称（create/rename，≤50 字）"),
                p("parentQuery", false, "上级分类名称（create/rename，留空=根级）"),
                p("visibility", false, "team|members|personal"),
                p("memberIds", false, "指定成员姓名/登录名/账号 ID 数组")));

        list.add(writeGuarded("manage_doc_template", "doc", "管理文档模板",
                "新建/更新/删除自定义文档模板；内置模板只读",
                "doc_template",
                p("templateAction", true, "save|delete"),
                p("templateQuery", false, "已有模板名称关键词（更新/删除）"),
                p("name", false, "模板名称（≤20 字）"),
                p("docType", false, "requirement|technical|acceptance|other"),
                p("format", false, "markdown|html"),
                p("content", false, "模板正文骨架")));

        list.add(writeGuarded("manage_test_case", "test", "管理测试用例",
                "复制、删除、批量删除、批量改优先级/目录、移动目录、调整目录内顺序",
                "test_case",
                p("reqId", true, "所属项目"),
                p("caseAction", true, "copy|delete|batch_delete|batch_update|move|reorder"),
                p("caseQuery", false, "单条用例标题关键词"),
                p("caseQueries", false, "用例标题关键词数组（批量）"),
                p("caseModuleAll", false, "true=处理目录下全部用例"),
                p("moduleQuery", false, "目录名称（批量范围/目标目录）"),
                p("priority", false, "P0|P1|P2|P3（batch_update）"),
                p("position", false, "first|last（reorder）")));

        list.add(writeGuarded("manage_test_plan", "test", "管理测试计划",
                "更新、删除、批量改状态/版本/删除、设置必测、按筛选加用例、加回归用例",
                "test_plan",
                p("reqId", true, "所属项目"),
                p("planAction", true, "update|delete|batch_status|batch_version|batch_delete"
                        + "|set_required|add_cases|add_regression"),
                p("planQuery", false, "单条计划名称关键词"),
                p("planQueries", false, "计划名称关键词数组（批量）"),
                p("title", false, "新计划名称（update）"),
                p("plannedStart", false, "计划开始 yyyy-MM-dd（update）"),
                p("plannedEnd", false, "计划结束 yyyy-MM-dd（update）"),
                p("note", false, "说明（update / batch_status 回退原因）"),
                p("ownerUserId", false, "执行人（update）"),
                p("planStatus", false, "draft|running|done（batch_status）"),
                p("versionQuery", false, "版本名称（batch_version）"),
                p("required", false, "true|false（set_required）"),
                p("caseQueries", false, "用例标题关键词数组（set_required/add_cases/add_regression）")));

        list.add(writeGuarded("manage_case_set", "test", "管理用例集",
                "新建/编辑/删除用例集（可连用例一起删）、调整顺序、增删成员用例",
                "case_set",
                p("reqId", true, "所属项目"),
                p("caseSetAction", true, "create|update|delete|delete_pack|order|add_members|remove_members"),
                p("caseSetQuery", false, "已有用例集名称关键词（update/delete 等）"),
                p("name", false, "用例集名称（≤50 字）"),
                p("kind", false, "manual|dynamic"),
                p("visibility", false, "team|members|personal"),
                p("memberIds", false, "指定成员姓名/登录名/账号 ID 数组"),
                p("note", false, "说明（≤500 字）"),
                p("parentQuery", false, "父用例集名称关键词"),
                p("caseQueries", false, "用例标题关键词数组（add_members/remove_members）"),
                p("position", false, "first|last（order）")));

        list.add(writeGuarded("manage_test_module", "test", "管理用例目录",
                "新建/重命名/移动/删除用例目录，调整同级顺序",
                "test_module",
                p("reqId", true, "所属项目"),
                p("caseModuleAction", true, "create|rename|move|delete|order"),
                p("moduleQuery", false, "目标目录名称关键词"),
                p("name", false, "目录名称（≤50 字）"),
                p("parentQuery", false, "上级目录名称关键词（留空=根级）"),
                p("targetQuery", false, "删除时用例/子目录的迁移目标目录"),
                p("position", false, "first|last（order）")));

        list.add(writeGuarded("manage_case_comment", "test", "管理用例评论",
                "在用例下发表评论并 @ 成员，或删除自己的评论",
                "case_comment",
                p("reqId", true, "所属项目"),
                p("caseQuery", true, "用例标题关键词"),
                p("caseCommentAction", true, "create|delete"),
                p("content", false, "create：评论正文（≤2000 字）"),
                p("mentionUserIds", false, "create：要 @ 的成员姓名/登录名/账号 ID 数组"),
                p("commentQuery", false, "delete：评论内容关键词")));

        // ---------- 批次6：版本相关人与评论、文档挂载、提测接收、交付说明、发布计划分享 ----------
        list.add(writeGuarded("manage_version_member", "release", "管理版本相关人员",
                "按项目与版本定位：添加/移出手动相关人员，或手动提醒当前相关人；负责人与测试收件人只读不可移除",
                "version_member",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词"),
                p("versionId", false, "版本 ID"),
                p("memberAction", true, "add|remove|remind"),
                p("memberIds", false, "add：成员姓名/登录名/账号 ID 数组"),
                p("memberQuery", false, "remove：手动名单成员姓名关键词")));

        list.add(writeGuarded("manage_version_comment", "release", "管理版本评论",
                "按项目与版本定位：发表/编辑/删除评论，或标记解决/重新打开；@ 成员写进正文即可",
                "version_comment",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词"),
                p("versionId", false, "版本 ID"),
                p("commentAction", true, "create|edit|delete|resolve|unresolve"),
                p("commentQuery", false, "已有评论内容关键词"),
                p("commentId", false, "评论 ID"),
                p("content", false, "create/edit：评论正文（≤1000 字）"),
                p("mentionUserIds", false, "create/edit：要 @ 的成员姓名/登录名/账号 ID 数组")));

        list.add(writeGuarded("manage_version_docs", "release", "管理版本挂载文档",
                "按项目与版本定位：把交付文档显式挂到版本上或解除挂载；只能挂版本覆盖项目内可见的文档",
                "version_doc",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词"),
                p("versionId", false, "版本 ID"),
                p("docAction", true, "link|unlink"),
                p("docQuery", true, "文档标题关键词"),
                p("docId", false, "文档 ID")));

        list.add(writeGuarded("receive_test_submission", "release", "接收版本提测",
                "按项目与版本定位最近一轮提测单并点接收；可指定轮次",
                "test_submission",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词"),
                p("versionId", false, "版本 ID"),
                p("submissionRound", false, "提测轮次（留空取最近待接收一轮）")));

        list.add(writeGuarded("manage_delivery_note", "release", "管理交付说明",
                "按项目与版本编辑一页式交付说明人工层、冻结不可变快照、生成或撤销只读分享；访问密码需人工设置",
                "delivery_note",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词"),
                p("versionId", false, "版本 ID"),
                p("noteAction", true, "save|snapshot|share|revoke"),
                p("audience", false, "面向对象（≤120 字）"),
                p("supportContact", false, "支持联系方式（≤200 字）"),
                p("acceptanceNote", false, "验收说明（≤1000 字）"),
                p("summary", false, "交付摘要叙述（≤2000 字）"),
                p("note", false, "补充说明叙述（≤2000 字）"),
                p("tone", false, "customer|management|internal"),
                p("snapshotDocNo", false, "revoke/share 指定的快照编号（留空取最新/自动冻结）"),
                p("shareDays", false, "分享有效期天数 1-365"),
                p("shareAllowDownload", false, "是否允许下载（默认是）"),
                p("shareWatermark", false, "水印文字（≤60 字）")));

        list.add(writeGuarded("manage_release_plan_share", "release", "管理发布计划分享",
                "按项目、版本与计划名定位发布计划：生成或撤销只读分享链接",
                "release_plan_share",
                p("reqId", true, "所属项目"),
                p("versionQuery", true, "版本名称关键词"),
                p("versionId", false, "版本 ID"),
                p("planQuery", true, "发布计划名称关键词"),
                p("planId", false, "发布计划 ID"),
                p("shareAction", true, "create|revoke")));

        list.add(writeGuarded("manage_release_prep", "release", "管理发布准备",
                "提醒负责人确认发布准备、登记我的回执，或确认 / 撤销我负责的工作项",
                "release_prep",
                p("reqId", false, "所属项目"),
                p("versionQuery", false, "版本名称关键词"),
                p("versionId", false, "版本 ID"),
                p("planQuery", false, "发布计划名称关键词"),
                p("planId", false, "发布计划 ID"),
                p("prepAction", true, "notify|receipt|check|uncheck"),
                p("prepScope", false, "notify：owners|all"),
                p("prepOnlyUnconfirmed", false, "只提醒未确认的负责人"),
                p("prepChannels", false, "in_app|email|wecom 数组"),
                p("prepState", false, "check：ok|risk"),
                p("taskQuery", false, "check/uncheck：计划内工作项标题关键词"),
                p("taskId", false, "工作项 ID"),
                p("note", false, "说明 / 风险说明（≤500 字）")));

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

        list.add(writeGuarded("risk_from_task", "risk", "工作项转风险",
                "把逾期 / 阻塞 / 停滞的工作项登记为项目风险；同一工作项已有未关闭风险时直接复用",
                "project_risk",
                p("taskQuery", true, "工作项标题关键词"),
                p("taskId", false, "工作项 ID"),
                p("kind", false, "overdue|blocked|stagnant（默认 overdue）")));

        list.add(writeGuarded("delete_risk", "risk", "删除风险",
                "按项目与标题关键词定位风险并删除；删除不可恢复",
                "project_risk",
                p("reqId", true, "所属项目"),
                p("riskQuery", true, "风险标题关键词"),
                p("riskId", false, "风险 ID")));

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
        list.add(writeGuarded("record_release", "release", "记录正式发布",
                "记录一次正式发布事实（成功/失败）；默认当前用户执行、生产环境、覆盖全部候选工作项，可指定实际工作项与偏差原因",
                "release",
                p("versionId", false, "版本 ID"),
                p("versionQuery", false, "版本名关键词"),
                p("reqId", false, "所属项目（版本重名时必须）"),
                p("planQuery", false, "发布计划名关键词（可选）"),
                p("planId", false, "发布计划 ID（可选）"),
                p("result", true, "success|failed"),
                p("environment", false, "production|staging|test（默认 production）"),
                p("operation", false, "deploy|redeploy|rollback（默认 deploy）"),
                p("occurredAt", false, "发布时间 yyyy-MM-dd HH:mm（默认现在）"),
                p("actualTaskIds", false, "实际发布工作项 ID 数组（默认全部候选）"),
                p("notes", false, "发布说明"),
                p("failureReason", false, "失败原因（failed 必填）"),
                p("deviationReason", false, "未按计划发布的原因（有警告或范围偏差时必填）")));
        list.add(writeGuarded("release_plan_action", "release", "发布计划动作",
                "对发布计划执行按事实收口/重开/删除；complete|reopen|delete，必须说明原因",
                "release",
                p("versionId", false, "所属版本 ID"),
                p("versionQuery", false, "版本名关键词"),
                p("reqId", false, "所属项目"),
                p("planId", false, "发布计划 ID"),
                p("planQuery", false, "发布计划名关键词"),
                p("action", true, "complete|reopen|delete"),
                p("note", true, "操作原因")));
        list.add(writeGuarded("demand_delivery_judge", "demand", "人工交付判定",
                "对已通过或已完成需求补录或撤销人工交付判定；judge 时 stage 取 donePending|delivered（已通过未排期只能 delivered），必须给生效日期与原因",
                "demand",
                p("demandId", false, "需求 ID（卡片选择后回传）"),
                p("demandQuery", false, "需求标题关键词"),
                p("action", false, "judge|revoke（默认 judge）"),
                p("stage", false, "donePending|delivered（judge 时必填）"),
                p("effectiveOn", false, "生效日期 yyyy-MM-dd（默认今天）"),
                p("note", true, "判定原因")));

        // ---------- 工作项生命周期 / 复制 / 换项目 / 检查项 ----------
        list.add(writeGuarded("task_lifecycle", "task", "工作项生命周期",
                "取消/恢复已取消/取消完成/移入回收站/从回收站恢复/彻底删除；取消需原因码与说明，恢复需说明，删除可写原因",
                "task",
                p("taskQuery", true, "工作项标题关键词"),
                p("taskId", false, "工作项 ID（卡片选择后回传）"),
                p("action", true, "cancel|uncancel|reopen|delete|restore|purge"),
                p("reason", false, "取消原因 not_do|dup|deferred|design（cancel 必填）"),
                p("note", false, "原因说明（cancel/uncancel 必填）"),
                p("force", false, "空间主/管理员强制越过流转规则（reopen 可选）")));
        list.add(writeGuarded("copy_task", "task", "复制工作项",
                "复制字段与关联，流转状态/进度/子记录不复制，新项从待处理开始；可选传入新标题",
                "task",
                p("taskQuery", true, "被复制的工作项标题关键词"),
                p("taskId", false, "工作项 ID（卡片选择后回传）"),
                p("title", false, "复制后的新标题（默认原标题（副本））")));
        list.add(writeGuarded("move_task_project", "task", "工作项换项目",
                "把工作项移到同空间另一个项目；已有正式发布记录或史诗仍有子任务时不可移动，关联需求/版本/分类会按规则解除",
                "task",
                p("taskQuery", true, "工作项标题关键词"),
                p("taskId", false, "工作项 ID（卡片选择后回传）"),
                p("targetProjectQuery", true, "目标项目名称或 ID"),
                p("targetProjectId", false, "目标项目 ID（卡片选择后回传）")));
        list.add(writeGuarded("subtask_action", "task", "检查项动作",
                "勾选/取消勾选、重命名或删除工作项检查项；用 subtaskQuery 定位检查项",
                "subtask",
                p("taskQuery", true, "工作项标题关键词"),
                p("taskId", false, "工作项 ID（卡片选择后回传）"),
                p("subtaskQuery", true, "检查项内容关键词"),
                p("subtaskId", false, "检查项 ID（卡片选择后回传）"),
                p("action", true, "done|undone|rename|delete"),
                p("title", false, "新检查项内容（rename 必填）")));

        // ---------- 测试负责人认领 / 计时 / 关注者名单 ----------
        list.add(writeGuarded("claim_test", "task", "认领测试",
                "认领「测试中」工作项的测试负责人（设为本人），或改派/清空测试负责人",
                "task",
                p("taskQuery", true, "工作项标题关键词"),
                p("taskId", false, "工作项 ID（卡片选择后回传）"),
                p("action", false, "claim|assign|clear（默认 claim）"),
                p("testerQuery", false, "测试负责人姓名/登录名（assign 必填）")));
        list.add(writeGuarded("timer_control", "task", "开始或停止计时",
                "对可计时工作项开始/停止本人的计时器；补记历史工时请用 log_time",
                "time",
                p("taskQuery", true, "工作项标题关键词"),
                p("taskId", false, "工作项 ID（卡片选择后回传）"),
                p("action", true, "start|stop")));
        list.add(writeGuarded("manage_watchers", "watch", "管理关注者名单",
                "代他人添加或移除关注者；支持工作项、需求、发布计划三类对象",
                "watch",
                p("targetType", true, "task|demand|release_plan"),
                p("targetQuery", true, "对象标题关键词"),
                p("targetId", false, "对象 ID（卡片选择后回传）"),
                p("action", true, "add|remove"),
                p("memberQuery", true, "成员姓名/登录名")));

        // ---------- 需求删除 / 文档关联 / 列内排序 / 评论管理 ----------
        list.add(writeGuarded("demand_trash", "demand", "删除或恢复需求",
                "把需求移入回收站、从回收站恢复或彻底删除；彻底删除仅空间主/管理员且不可恢复",
                "demand",
                p("demandQuery", true, "需求标题关键词（回收站按删除前标题匹配）"),
                p("demandId", false, "需求 ID（卡片选择后回传）"),
                p("action", true, "delete|undelete|purge"),
                p("note", false, "删除原因（delete 选填）")));
        list.add(writeGuarded("manage_demand_docs", "demand", "关联需求文档",
                "把同一项目下的文档关联到需求，或解除已有关联",
                "demand",
                p("demandQuery", true, "需求标题关键词"),
                p("demandId", false, "需求 ID（卡片选择后回传）"),
                p("action", true, "attach|detach"),
                p("docQuery", true, "文档标题关键词"),
                p("docId", false, "文档 ID（卡片选择后回传）")));
        list.add(writeGuarded("reorder_demand", "demand", "调整需求顺序",
                "在同一主状态列内把需求移到最前/最后，或某条需求之前/之后",
                "demand",
                p("demandQuery", true, "要移动的需求标题关键词"),
                p("demandId", false, "需求 ID（卡片选择后回传）"),
                p("position", true, "first|last|before|after"),
                p("anchorQuery", false, "参照需求标题关键词（before/after 必填）"),
                p("anchorId", false, "参照需求 ID（卡片选择后回传）")));
        list.add(writeGuarded("manage_comment", "comment", "管理评论",
                "编辑或删除工作项评论；解决/重新打开/删除需求评论，或把需求评论转为工作项",
                "comment",
                p("targetType", true, "task|demand"),
                p("targetQuery", true, "工作项/需求标题关键词"),
                p("targetId", false, "对象 ID（卡片选择后回传）"),
                p("action", true, "edit|delete|resolve|unresolve|to_task"),
                p("commentQuery", true, "评论内容关键词"),
                p("commentId", false, "评论 ID（卡片选择后回传）"),
                p("content", false, "编辑后的新内容（edit 必填）")));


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
        list.add(read("demand_assign_suggest", "demand", "需求适配推荐",
                "按评审人/创建人、同模块与同项目历史工作项、相似需求与成员负载推荐承接成员，只读",
                p("project", false, "项目名或 ID"),
                p("demand", false, "需求标题关键词或 ID（可选）")));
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

package com.hourglass.service;

import com.hourglass.common.Consts;
import com.hourglass.common.Texts;
import com.hourglass.dto.ActivityFeed;
import com.hourglass.dto.ActivityFeedItem;
import com.hourglass.dto.ActivityQuery;
import com.hourglass.dto.AiAssistantContext;
import com.hourglass.dto.AiAssistantDemandAssignCandidate;
import com.hourglass.dto.AiAssistantDemandAssignSuggestion;
import com.hourglass.dto.AiAssistantDemandGap;
import com.hourglass.dto.AiAssistantFact;
import com.hourglass.dto.AiAssistantLink;
import com.hourglass.dto.AiAssistantResponse;
import com.hourglass.dto.AiAssistantTaskItem;
import com.hourglass.dto.BoardQuery;
import com.hourglass.dto.DeliveryNoteResponse;
import com.hourglass.dto.DemandPage;
import com.hourglass.dto.DemandQuery;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ProjectRiskView;
import com.hourglass.dto.ReleaseCheckResponse;
import com.hourglass.dto.ReqProgress;
import com.hourglass.dto.ReviewResponse;
import com.hourglass.dto.SearchHit;
import com.hourglass.dto.TaskListResponse;
import com.hourglass.dto.CaseCoverageRow;
import com.hourglass.dto.TestPlanCaseView;
import com.hourglass.dto.TestPlanView;
import com.hourglass.dto.VersionOverviewResponse;
import com.hourglass.dto.VersionStatsResponse;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.BoardColumn;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.Task;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 助手的只读查询工具层：回答「我的工作、项目健康、版本进度、需求追踪、发布就绪、成员负载、
 * 需求缺口、最近变更」这类需要取数的问题。
 *
 * <p>约束：
 * <ol>
 *   <li>所有项目先按当前用户可见范围过滤；显式传入的项目名/ID 命中不了可见集合就当作没指定。</li>
 *   <li>需求、版本、任务都在服务层重新校验可见性；不接受前端或模型自报的权限。</li>
 *   <li>工具结果只下发前端渲染，不进入对话历史与提示词；模型只负责选工具，不负责编数字。</li>
 * </ol>
 */
@Service
public class AiAssistantInsightService {

    private static final int SHOW_TASKS = 8;
    private static final int SHOW_FACTS = 8;
    private static final int MAX_DEMANDS = 100;
    private static final int SHOW_ASSIGN = 8;
    private static final int MAX_ASSIGN_CANDIDATES = 3;
    private static final double ASSIGN_LOW_CONFIDENCE = 0.5;
    private static final java.time.format.DateTimeFormatter STATS_TS =
            java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final Pattern QUOTED = Pattern.compile("[「“\"]([^」”\"]{2,40})[」”\"]");

    private static final Set<String> TOOLS = new LinkedHashSet<String>(Arrays.asList(
            "my_work", "project_health", "version_progress", "demand_trace",
            "release_readiness", "team_load", "demand_gaps", "change_log",
            "test_plan_progress", "test_coverage", "case_demands",
            "branch_progress", "risk_register", "review_week",
            "access_explain", "project_digest", "bug_triage", "doc_search",
            "demand_assign_suggest"));

    private static final Map<String, String> WORK_STATUS = new HashMap<String, String>();
    private static final Map<String, String> VERSION_STATUS = new HashMap<String, String>();
    private static final Map<String, String> HEALTH = new HashMap<String, String>();

    static {
        WORK_STATUS.put("review", "待评审");
        WORK_STATUS.put("pass", "已通过");
        WORK_STATUS.put("plan", "已排期");
        WORK_STATUS.put("done", "已完成");
        WORK_STATUS.put("closed", "已关闭");

        VERSION_STATUS.put("planned", "计划中");
        VERSION_STATUS.put("active", "进行中");
        VERSION_STATUS.put("released", "已发布");
        VERSION_STATUS.put("closed", "已关闭");
        VERSION_STATUS.put("canceled", "已取消");

        HEALTH.put("red", "风险高");
        HEALTH.put("orange", "需关注");
        HEALTH.put("green", "正常");
    }

    private final RequirementService requirementService;
    private final ProjectAccessService projectAccess;
    private final TaskQueryService taskQuery;
    private final ManagerService managerService;
    private final VersionPhaseService versionPhaseService;
    private final DeliveryNoteService deliveryNoteService;
    private final VersionReleaseService versionReleaseService;
    private final DemandService demandService;
    private final ActivityService activityService;
    private final WorkspaceMetaCache metaCache;
    private final UserMapper userMapper;
    private final TestPlanService testPlanService;
    private final TestCaseService testCaseService;
    private final BranchService branchService;
    private final ProjectRiskService projectRiskService;
    private final ReviewService reviewService;
    private final WorkspaceMemberMapper memberMapper;
    private final SearchService searchService;
    private final DemandMapper demandMapper;
    private final TaskMapper taskMapper;

    /** 最近一次需求缺口候选：供下一句「给第 1、3 条建工作项 / 全部建一个」按序号或全量出草稿 */
    private final Map<String, GapSnapshot> lastGaps = new ConcurrentHashMap<String, GapSnapshot>();
    private static final long GAP_CACHE_MS = 30L * 60L * 1000L;

    private static final class GapSnapshot {
        final List<AiAssistantDemandGap> rows;
        final long at;

        GapSnapshot(List<AiAssistantDemandGap> rows) {
            this.rows = rows;
            this.at = System.currentTimeMillis();
        }
    }

    public AiAssistantInsightService(RequirementService requirementService, ProjectAccessService projectAccess,
                                     TaskQueryService taskQuery, ManagerService managerService,
                                     VersionPhaseService versionPhaseService, DeliveryNoteService deliveryNoteService,
                                     VersionReleaseService versionReleaseService,
                                     DemandService demandService, ActivityService activityService,
                                     WorkspaceMetaCache metaCache, UserMapper userMapper,
                                     TestPlanService testPlanService, TestCaseService testCaseService,
                                     BranchService branchService,
                                     ProjectRiskService projectRiskService, ReviewService reviewService,
                                     WorkspaceMemberMapper memberMapper, SearchService searchService,
                                     DemandMapper demandMapper, TaskMapper taskMapper) {
        this.requirementService = requirementService;
        this.projectAccess = projectAccess;
        this.taskQuery = taskQuery;
        this.managerService = managerService;
        this.versionPhaseService = versionPhaseService;
        this.deliveryNoteService = deliveryNoteService;
        this.versionReleaseService = versionReleaseService;
        this.demandService = demandService;
        this.activityService = activityService;
        this.metaCache = metaCache;
        this.userMapper = userMapper;
        this.testPlanService = testPlanService;
        this.testCaseService = testCaseService;
        this.branchService = branchService;
        this.projectRiskService = projectRiskService;
        this.reviewService = reviewService;
        this.memberMapper = memberMapper;
        this.searchService = searchService;
        this.demandMapper = demandMapper;
        this.taskMapper = taskMapper;
    }

    public boolean supports(String tool) {
        return tool != null && TOOLS.contains(tool);
    }

    public static Set<String> tools() {
        return TOOLS;
    }

    // ==================== 确定性路由 ====================

    /**
     * 只处理「明显在问数据」的短句；其他一律交给模型或 FAQ。
     * 宁可漏判多走一次模型，也不要把「怎么创建任务」误答成数据清单。
     */
    public String detect(String question, AiAssistantContext ctx) {
        String s = question == null ? "" : question.replaceAll("\\s+", "");
        if (s.isEmpty() || s.length() > 60) {
            return null;
        }
        /* 「生成 / 整理本周项目周报摘要」是只读聚合，「生成」不能把它当写操作挡掉 */
        if (!s.matches(".*(创建|新建|建一个|登记|提交).*")
                && (s.matches(".*(项目).{0,8}(周报|简报|进展摘要).*")
                || s.matches(".*(周报|简报|进展摘要).{0,6}(项目|本周|这周).*"))) {
            return "project_digest";
        }
        /* 「进度怎么样」「情况如何」是在问数据，不能因为带「怎么」就当成操作咨询；
           只有「怎么创建 / 怎么设置」这类才是 how-to。权限问法带「为什么」也要放行：
           「我为什么看不到这个项目」问的是实际权限，不是教程 */
        boolean permissionAsk = s.matches(".*(权限|角色|看不到|看不见|可见范围|访问范围|能看|能写|可写).*");
        if (s.matches(".*(如何|怎样|在哪|设置|配置|入口|手册|教程).*")
                || (!permissionAsk && s.contains("为什么"))
                || (!permissionAsk && s.matches(".*怎么(?!样).*"))) {
            return null;
        }
        if (s.matches(".*(帮我|给我|替我|把|将).{0,8}(创建|新建|建|加|提|移|挪|改|排期|通过|拒绝|驳回|取消|恢复|拆).*")) {
            return null;
        }
        /* 漏建工作项清单：「哪些需求还缺少工作项 / 列一下缺少工作项的需求」是只读问法，
           不能被下面的通用「创建/新建」写操作挡掉；带「帮我/把/补齐/为…建」的仍按写操作处理 */
        boolean gapPhrase = s.matches(".*需求.{0,14}(缺少工作项|缺工作项|没建工作项|没建任务|未建工作项|没创建工作项|缺少任务|缺任务).*")
                || s.matches(".*需求.{0,14}(没|未|没有|还没).{0,4}(建|创建|新建).{0,4}(工作项|任务).*")
                || s.matches(".*(缺少工作项|缺工作项|没建工作项|没建任务|未建工作项|没创建工作项).{0,6}的需求.*");
        boolean gapWriteCommand = s.matches(".*(帮我|给我|替我|把|将|补齐|补上|补建|建一个|加一个|新建一个|创建一个).*")
                || s.matches(".*(给|为|对|帮|替).{0,12}(建|创建|新建|补).{0,4}(工作项|任务).*");
        if (gapPhrase && !gapWriteCommand) {
            return "demand_gaps";
        }
        /* 需求适配推荐也是只读问法：「需求适合谁 / 分配建议」不能被下面的「分配/指派」写操作挡掉；
           带「把/帮我指派/指定给」的仍按写操作处理 */
        boolean assignPhrase = s.matches(".*需求.{0,14}(适合|适配|匹配).{0,8}(谁|哪位|哪个成员|哪些成员|哪个同学|哪个同事|谁来做|谁来负责|谁负责|谁接手).*")
                || s.matches(".*(哪些|哪个|哪位|什么).{0,4}(成员|同学|同事|人).{0,10}(适合|适配|负责|承接|来做).{0,10}需求.*")
                || s.matches(".*需求.{0,12}(适配推荐|分配建议|指派建议|负责人推荐|推荐负责人|该给谁|给谁|给谁做|谁来做|谁来负责|由谁).*")
                || s.matches(".*(分析|看看|盘点|推荐).{0,14}需求.{0,16}(适合|适配|成员|谁来|谁做|给谁|推荐人).*")
                || s.matches(".*(推荐|适合|适配).{0,8}需求.{0,10}(负责人|成员|人选|同学|同事).*")
                || (ctx != null && Texts.trimToNull(ctx.getDemandId()) != null
                && s.matches(".*(适合谁|适配谁|谁来|给谁|推荐谁|推荐负责人|哪个成员).*"));
        boolean assignWriteCommand = s.matches(".*(帮我|给我|替我|把|将).{0,14}(指派|分配|指定|设为|设成|改为|安排给).*")
                || s.matches(".*(指派|分配|指定)给(?!谁|哪位|哪个|哪些|什么).*")
                || s.matches(".*(帮我|给我|替|把|将).{0,14}(创建|新建|建).{0,4}(工作项|任务).*");
        if (assignPhrase && !assignWriteCommand) {
            return "demand_assign_suggest";
        }
        /* 一句话里带写动作的（「再建一个」「然后移到进行中」）是多步计划或写操作，
           不能被前半句的只读问法抢走；只有纯数据问题才走确定性查询 */
        if (s.matches(".*(创建|新建|建一个|加一个|登记|上报|提交|改成|改为|修改|更新|移到|挪到|移动到|删除|删掉|指派|分配|补记|评论|拆成|拆解|生成).*")) {
            return null;
        }
        /* 版本聚合带入的「把…关联/补进/带入…」也是写操作：不能被「测试计划」等只读问法抢走 */
        if (s.matches(".*(把|将).{0,40}(关联|补进|补到|补上|带入|带进|带到|加入|加进|放进|放到|纳入|归入|挂到|挂上)"
                + ".{0,20}(版本|范围|测试计划|计划).*")) {
            return null;
        }
        /* 「需求还缺什么」问的是需求缺口，先于发布体检的「还缺什么」接走 */
        if (s.matches(".*需求.{0,12}(还缺什么|缺什么|缺哪些|缺口).*")) {
            return "demand_gaps";
        }
        if (s.matches(".*(能发|可以发|发布就绪|还缺什么|缺什么证据|证据缺口|发布体检).*")) {
            return "release_readiness";
        }
        if (s.matches(".*(谁最忙|谁比较忙|负载|工作量|忙不忙|超载).*")) {
            return "team_load";
        }
        /* 「这条用例覆盖了哪些需求」问的是当前用例的关联需求，不能落成项目/版本覆盖率统计；
           带「把/将」的是写操作，不含问法的也不抢 */
        if (ctx != null && Texts.trimToNull(ctx.getCaseId()) != null
                && s.matches(".*用例.{0,12}(覆盖|关联|挂|对应|包含).{0,6}需求.*")
                && s.matches(".*(哪些|哪个|什么|是否|有没有|吗|\\?|？).*")
                && !s.matches(".*(把|将).*")
                && !s.matches(".*(项目|版本|计划|覆盖率|整体|全部).*")) {
            return "case_demands";
        }
        /* 覆盖率是另一套口径（需求/用例是否有覆盖），先于需求缺口与计划执行进度接走 */
        if (s.matches(".*(覆盖率|覆盖情况|覆盖到|覆盖了哪些|覆盖哪些|没覆盖|未覆盖|覆盖缺口|需求覆盖|用例覆盖|测试覆盖|覆盖怎么样|覆盖得怎么样|缺少用例|缺用例|无用例).*")) {
            return "test_coverage";
        }
        if (s.matches(".*(哪些|什么|多少|几条|几个|有没有).{0,10}需求.{0,10}(没排期|未排期|没工作项|没有工作项|无用例|没有用例|缺口|漏了|缺少工作项|缺工作项|没建工作项|没建任务|没创建工作项).*")
                || s.matches(".*需求缺口.*")) {
            return "demand_gaps";
        }
        if (s.matches(".*(最近|本周|这几天).{0,6}(变更|改了什么|调整|调期|动了什么).*")
                || s.matches(".*(变更记录|变更台账|活动记录).*")) {
            return "change_log";
        }
        if (ctx != null && Texts.trimToNull(ctx.getDemandId()) != null
                && s.matches(".*(这个需求|该需求|这条需求|需求).{0,8}(到哪|进度|状态|情况|任务|用例|测试|追踪).*")) {
            return "demand_trace";
        }
        if (s.matches(".*(需求).{0,12}(到哪了|到哪|进度如何|什么进度|追踪|拆了哪些|关联了哪些).*")) {
            return "demand_trace";
        }
        /* 测试计划 / 用例问题先于版本进度接走：「这个版本测试用例怎么样」问的是测试，不是版本概览 */
        if (s.matches(".*(测试计划|测试用例|用例执行|用例情况|用例数量|用例进度|用例怎么样|执行结果|通过率|测试结论|测试情况|测试进度|回归结果|回归情况).*")) {
            return "test_plan_progress";
        }
        if (s.matches(".*(版本).{0,10}(进度|到哪|情况|怎么样|健康|什么时候发|目标日期).*")
                || (ctx != null && Texts.trimToNull(ctx.getVersionId()) != null && s.matches(".*(进度|到哪|什么时候发|情况).*"))) {
            return "version_progress";
        }
        /* 分支问题必带「分支」，优先于项目健康，避免「这个项目的分支进展」被项目健康抢走 */
        if (s.matches(".*(分支).{0,10}(进展|进度|状态|情况|怎么样|多少|几个|哪些|未完成|没完成).*")
                || s.matches(".*(哪些|多少|几个|几条).{0,6}分支.*")) {
            return "branch_progress";
        }
        /* 权限说明：问「我/某人为什么看不到、能不能写」时解释角色与可见范围；设置类咨询不接 */
        if (s.matches(".*(权限|角色|看不到|看不见|能看|能写|可写|访问范围|可见范围).*")
                && s.matches(".*(我|我的|成员|谁能|谁可以|谁有|为什么|哪些项目|这个项目|该项目|这个人|账号).*")
                && !s.matches(".*(怎么|如何|设置|配置|入口|手册|教程|申请).*")) {
            return "access_explain";
        }
        /* 项目周报摘要：明确要「周报 / 简报 / 摘要」且对象是项目，先于项目健康接走 */
        if (s.matches(".*(项目).{0,8}(周报|摘要|简报|周报摘要|进展摘要).*")
                || s.matches(".*(周报|简报|摘要).{0,6}(项目|项目里).*")) {
            return "project_digest";
        }
        /* 缺陷分诊：缺陷的数量、严重度、处理顺序与未关闭情况；创建/修复类写操作已被上面挡掉 */
        if (s.matches(".*缺陷.{0,16}(分诊|处理建议|先处理|优先级|严重度|哪些|多少|几个|未关闭|没关闭|逾期|阻塞|情况|怎么样).*")
                || s.matches(".*(分诊|处理建议).{0,6}缺陷.*")) {
            return "bug_triage";
        }
        /* 跨文档检索：显式说跨文档 / 所有文档 / 在文档里找，或问哪些文档提到 */
        if (s.matches(".*(跨文档|所有文档|全部文档|别的文档|其他文档|另一篇文档|文档里找|文档中找|搜文档|检索文档|哪个文档|哪些文档).*")) {
            return "doc_search";
        }
        if (s.matches(".*(项目|这个项目|项目里).{0,10}(健康|健康度|情况|怎么样|风险|进展|进度|状态).*")
                || s.matches(".*(哪个项目|哪些项目).{0,8}(风险|健康|问题|延期).*")) {
            return "project_health";
        }
        /* 风险台账：带风险且问清单/数量/未关闭；「哪个项目风险最高」已被上面的项目健康先接走 */
        if (s.matches(".*(风险).{0,10}(台账|清单|还有|哪些|几个|多少|未关闭|没关闭|高风险|复盘|到期).*")
                || s.matches(".*(还有|哪些|几个|多少).{0,6}(高风险|风险).*")) {
            return "risk_register";
        }
        /* 明确带逾期 / 到期 / 阻塞筛选的，交给旧模板精确筛选，my_work 只兜底总体概况 */
        if (s.matches(".*(我的工作|我手头|我手上|我负责|我这周|我本周|我的任务概况).*")
                && !s.matches(".*(逾期|超期|过期|拖期|延误|今天|今日|到期|截止|阻塞|被卡|卡住|卡点).*")) {
            return "my_work";
        }
        /* 周回顾：带「团队/大家/整体」或明确的完成/产出问法；个人「我这周」已由 my_work 先接 */
        if (s.matches(".*(这周|本周|上周|这个星期|最近一周).{0,10}(团队|大家|整体|完成|产出|做了|结论|回顾).*")) {
            return "review_week";
        }
        return null;
    }

    // ==================== 执行 ====================

    public AiAssistantResponse run(String tool, String userId, String workspaceId, AiAssistantContext ctx,
                                   String question, Map<String, String> args) {
        if (!supports(tool)) {
            return null;
        }
        Map<String, String> a = args == null ? new HashMap<String, String>() : args;
        try {
            List<Project> projects = loadProjects(workspaceId, userId);
            String projectId = resolveProject(a.get("project"), ctx, projects, question);
            if ("my_work".equals(tool)) {
                return myWork(userId, workspaceId, projects);
            }
            if ("project_health".equals(tool)) {
                return projectHealth(userId, workspaceId, projects, projectId);
            }
            if ("version_progress".equals(tool)) {
                return versionProgress(userId, workspaceId, projects, projectId, a.get("version"), ctx, question);
            }
            if ("demand_trace".equals(tool)) {
                return demandTrace(userId, workspaceId, projects, projectId, a.get("demand"), ctx, question);
            }
            if ("release_readiness".equals(tool)) {
                return releaseReadiness(userId, workspaceId, projects, projectId, a.get("version"), ctx, question);
            }
            if ("team_load".equals(tool)) {
                return teamLoad(userId, workspaceId, projects, projectId);
            }
            if ("demand_gaps".equals(tool)) {
                return demandGaps(userId, workspaceId, projectId, projects, a.get("version"), ctx, question);
            }
            if ("change_log".equals(tool)) {
                return changeLog(userId, workspaceId, projectId, projects);
            }
            if ("test_plan_progress".equals(tool)) {
                return testPlanProgress(userId, workspaceId, projects, projectId, a.get("plan"),
                        a.get("version"), ctx, question);
            }
            if ("test_coverage".equals(tool)) {
                return testCoverage(userId, workspaceId, projects, projectId, a.get("plan"), a.get("version"), ctx, question);
            }
            if ("case_demands".equals(tool)) {
                return caseDemands(userId, workspaceId, ctx);
            }
            if ("branch_progress".equals(tool)) {
                return branchProgress(userId, workspaceId, projects, projectId);
            }
            if ("risk_register".equals(tool)) {
                return riskRegister(userId, workspaceId, projects, projectId);
            }
            if ("review_week".equals(tool)) {
                return reviewWeek(userId, workspaceId, projects, projectId, a.get("week"));
            }
            if ("access_explain".equals(tool)) {
                return accessExplain(userId, workspaceId, projectId, projects, a.get("member"));
            }
            if ("project_digest".equals(tool)) {
                return projectDigest(userId, workspaceId, projects, projectId, ctx, question);
            }
            if ("bug_triage".equals(tool)) {
                return bugTriage(userId, workspaceId, projects, projectId);
            }
            if ("doc_search".equals(tool)) {
                return docSearch(userId, workspaceId, a.get("question"), question);
            }
            if ("demand_assign_suggest".equals(tool)) {
                return demandAssignSuggest(userId, workspaceId, projectId, projects, ctx, question, a.get("demand"));
            }
        } catch (RuntimeException e) {
            /* 越权/不存在不向外抛：助手只给可读提示，不暴露目标是否存在 */
            AiAssistantResponse res = base(tool);
            res.setAnswer("这次没有取到数据。可以打开对应页面查看，或换个更具体的问法。");
            res.getLinks().add(link("#/projects", "项目"));
            return res;
        }
        return null;
    }

    // ==================== 我的工作 ====================

    private AiAssistantResponse myWork(String userId, String workspaceId, List<Project> projects) {
        AiAssistantResponse res = base("my_work");
        res.setContextLabel("我的工作");
        AppUser me = userMapper.selectById(userId);
        String name = me == null ? null : Texts.trimToNull(me.getDisplayName());
        if (name == null) {
            res.setAnswer("当前账号没有显示名，无法按负责人汇总工作项。可以在个人设置里补充显示名后再试。");
            res.getLinks().add(link("#/profile", "个人设置"));
            return res;
        }
        BoardQuery bq = new BoardQuery();
        bq.getOwners().add(name);
        TaskListResponse page = taskQuery.list(workspaceId, userId, bq, "due", 0, 200, false);
        Set<String> ended = endedColumns(workspaceId);
        Map<String, Boolean> visible = new HashMap<String, Boolean>();
        List<Task> open = new ArrayList<Task>();
        for (Task t : page.getItems()) {
            if (t.getOwnerUserId() != null && !userId.equals(t.getOwnerUserId())) {
                continue;
            }
            if (!workspaceId.equals(t.getWorkspaceId()) || ended.contains(t.getBoardColumn())) {
                continue;
            }
            String reqId = t.getReqId();
            if (reqId != null) {
                Boolean ok = visible.get(reqId);
                if (ok == null) {
                    ok = projectAccess.canView(workspaceId, userId, reqId);
                    visible.put(reqId, ok);
                }
                if (!ok) {
                    continue;
                }
            }
            open.add(t);
        }
        LocalDate today = LocalDate.now();
        int overdue = 0, dueToday = 0, soon = 0, blocked = 0;
        for (Task t : open) {
            LocalDate due = t.getDueDate();
            if (due != null) {
                if (due.isBefore(today)) {
                    overdue++;
                } else if (due.isEqual(today)) {
                    dueToday++;
                } else if (!due.isAfter(today.plusDays(3))) {
                    soon++;
                }
            }
            if (Boolean.TRUE.equals(t.getBlocked())) {
                blocked++;
            }
        }
        res.getFacts().add(fact("未完成", open.size() + " 项", "normal", "#/mine"));
        res.getFacts().add(fact("已逾期", overdue + " 项", overdue > 0 ? "danger" : "good", "#/risks"));
        res.getFacts().add(fact("今天到期", dueToday + " 项", dueToday > 0 ? "warn" : "normal", "#/mine"));
        res.getFacts().add(fact("3 天内到期", soon + " 项", soon > 0 ? "warn" : "normal", "#/mine"));
        res.getFacts().add(fact("被阻塞", blocked + " 项", blocked > 0 ? "danger" : "good", "#/risks"));

        List<Task> sorted = new ArrayList<Task>(open);
        sorted.sort(new Comparator<Task>() {
            @Override
            public int compare(Task a, Task b) {
                int ba = Boolean.TRUE.equals(a.getBlocked()) ? 0 : 1;
                int bb = Boolean.TRUE.equals(b.getBlocked()) ? 0 : 1;
                if (ba != bb) {
                    return ba - bb;
                }
                if (a.getDueDate() == null && b.getDueDate() == null) {
                    return 0;
                }
                if (a.getDueDate() == null) {
                    return 1;
                }
                if (b.getDueDate() == null) {
                    return -1;
                }
                return a.getDueDate().compareTo(b.getDueDate());
            }
        });
        res.setTotal(sorted.size());
        res.setHasMore(sorted.size() > SHOW_TASKS);
        for (Task t : sorted.subList(0, Math.min(SHOW_TASKS, sorted.size()))) {
            res.getTasks().add(item(t, projectName(t, projects), columnName(workspaceId, t.getBoardColumn())));
        }
        if (open.isEmpty()) {
            res.setAnswer("你当前没有未完成的工作项。");
        } else {
            res.setAnswer("你当前有 " + open.size() + " 个未完成工作项：逾期 " + overdue
                    + " 个、今天到期 " + dueToday + " 个、3 天内到期 " + soon + " 个、被阻塞 " + blocked
                    + " 个。下面列出最需要先看的 " + res.getTasks().size() + " 项。");
        }
        res.getLinks().add(link("#/mine", "我的工作"));
        if (overdue > 0 || blocked > 0) {
            res.getLinks().add(link("#/risks", "逾期与阻塞"));
        }
        return res;
    }

    // ==================== 项目健康 ====================

    @SuppressWarnings("unchecked")
    private AiAssistantResponse projectHealth(String userId, String workspaceId, List<Project> projects, String projectId) {
        AiAssistantResponse res = base("project_health");
        Map<String, Object> data = managerService.portfolio(workspaceId, userId);
        List<Map<String, Object>> cards = (List<Map<String, Object>>) data.get("projects");
        List<Map<String, Object>> tasks = (List<Map<String, Object>>) data.get("tasks");
        if (projectId == null) {
            List<Map<String, Object>> sorted = new ArrayList<Map<String, Object>>();
            if (cards != null) {
                sorted.addAll(cards);
            }
            sorted.sort(new Comparator<Map<String, Object>>() {
                @Override
                public int compare(Map<String, Object> a, Map<String, Object> b) {
                    int ha = healthRank(str(a.get("health")));
                    int hb = healthRank(str(b.get("health")));
                    if (ha != hb) {
                        return ha - hb;
                    }
                    return intOf(b.get("overdue")) - intOf(a.get("overdue"));
                }
            });
            int red = 0, orange = 0;
            for (Map<String, Object> card : sorted) {
                String health = str(card.get("health"));
                if ("red".equals(health)) {
                    red++;
                } else if ("orange".equals(health)) {
                    orange++;
                }
            }
            res.setContextLabel("全部项目");
            res.getFacts().add(fact("可见项目", sorted.size() + " 个", "normal", "#/projects"));
            res.getFacts().add(fact("风险高", red + " 个", red > 0 ? "danger" : "good", "#/projects"));
            res.getFacts().add(fact("需关注", orange + " 个", orange > 0 ? "warn" : "normal", "#/projects"));
            for (Map<String, Object> card : sorted.subList(0, Math.min(5, sorted.size()))) {
                String name = str(card.get("name"));
                String health = str(card.get("health"));
                String value = HEALTH.containsKey(health) ? HEALTH.get(health) : health
                        + " · 逾期 " + intOf(card.get("overdue")) + " / 被阻塞 " + intOf(card.get("blocked"))
                        + " · 完成率 " + intOf(card.get("progressPct")) + "%";
                res.getFacts().add(fact(name, value, toneOfHealth(health), "#/projects"));
            }
            if (sorted.isEmpty()) {
                res.setAnswer("当前空间没有你能看到的项目。");
            } else {
                res.setAnswer("当前可见 " + sorted.size() + " 个项目：风险高 " + red + " 个、需关注 " + orange
                        + " 个。下面按风险排序列出最需要看的 " + Math.min(5, sorted.size()) + " 个。");
            }
            res.getLinks().add(link("#/projects", "项目"));
            res.getLinks().add(link("#/risks", "逾期与阻塞"));
            return res;
        }
        Map<String, Object> card = findCard(cards, projectId);
        if (card == null) {
            res.setAnswer("没有找到这个项目，或你对它没有查看权限。");
            res.getLinks().add(link("#/projects", "项目"));
            return res;
        }
        String name = str(card.get("name"));
        res.setContextLabel(name);
        String health = str(card.get("health"));
        int total = intOf(card.get("total"));
        int done = intOf(card.get("done"));
        int pct = intOf(card.get("progressPct"));
        res.getFacts().add(fact("健康度", HEALTH.containsKey(health) ? HEALTH.get(health) : health, toneOfHealth(health), null));
        res.getFacts().add(fact("工作项", total + " 项", "normal", null));
        res.getFacts().add(fact("完成率", pct + "%", pct >= 80 ? "good" : pct >= 50 ? "normal" : "warn", null));
        res.getFacts().add(fact("已逾期", intOf(card.get("overdue")) + " 项", intOf(card.get("overdue")) > 0 ? "danger" : "good", null));
        res.getFacts().add(fact("被阻塞", intOf(card.get("blocked")) + " 项", intOf(card.get("blocked")) > 0 ? "danger" : "good", null));
        res.getFacts().add(fact("进行中", intOf(card.get("doing")) + " 项", "normal", null));
        res.getFacts().add(fact("待处理", intOf(card.get("backlog")) + " 项", "normal", null));
        int stagnant = intOf(card.get("stagnantDays"));
        if (stagnant >= 3) {
            res.getFacts().add(fact("停滞", stagnant + " 天无完成", "warn", null));
        }
        int overloaded = intOf(card.get("overloadedMembers"));
        if (overloaded > 0) {
            res.getFacts().add(fact("超载成员", overloaded + " 人", "warn", "#/workload"));
        }

        List<Map<String, Object>> risks = new ArrayList<Map<String, Object>>();
        if (tasks != null) {
            for (Map<String, Object> t : tasks) {
                if (!projectId.equals(str(t.get("reqId")))) {
                    continue;
                }
                if (CANCELED.equals(str(t.get("boardColumn"))) || DONE.equals(str(t.get("boardColumn")))) {
                    continue;
                }
                boolean blocked = Boolean.TRUE.equals(t.get("blocked"));
                boolean overdue = overdue(t.get("dueDate"));
                if (blocked || overdue) {
                    risks.add(t);
                }
            }
        }
        risks.sort(new Comparator<Map<String, Object>>() {
            @Override
            public int compare(Map<String, Object> a, Map<String, Object> b) {
                int ba = Boolean.TRUE.equals(a.get("blocked")) ? 0 : 1;
                int bb = Boolean.TRUE.equals(b.get("blocked")) ? 0 : 1;
                if (ba != bb) {
                    return ba - bb;
                }
                String da = str(a.get("dueDate"));
                String db = str(b.get("dueDate"));
                if (da.isEmpty() && db.isEmpty()) {
                    return 0;
                }
                if (da.isEmpty()) {
                    return 1;
                }
                if (db.isEmpty()) {
                    return -1;
                }
                return da.compareTo(db);
            }
        });
        for (Map<String, Object> t : risks.subList(0, Math.min(6, risks.size()))) {
            AiAssistantTaskItem row = new AiAssistantTaskItem();
            row.setId(str(t.get("id")));
            row.setTitle(cut(str(t.get("title")), 60));
            row.setProjectName(name);
            row.setColumnName(columnName(workspaceId, str(t.get("boardColumn"))));
            row.setDueDate(str(t.get("dueDate")));
            row.setBlocked(Boolean.TRUE.equals(t.get("blocked")));
            row.setHref("#/board?task=" + str(t.get("id")));
            res.getTasks().add(row);
        }
        res.setTotal(risks.size());
        res.setHasMore(risks.size() > 6);
        StringBuilder answer = new StringBuilder();
        answer.append("项目「").append(name).append("」当前健康度：")
                .append(HEALTH.containsKey(health) ? HEALTH.get(health) : health).append("。共 ").append(total)
                .append(" 个工作项，完成 ").append(done).append(" 个（").append(pct).append("%），逾期 ")
                .append(intOf(card.get("overdue"))).append(" 个，被阻塞 ").append(intOf(card.get("blocked"))).append(" 个");
        if (stagnant >= 3) {
            answer.append("，已连续 ").append(stagnant).append(" 天没有完成记录");
        }
        answer.append("。");
        if (!risks.isEmpty()) {
            answer.append("下面列出 ").append(res.getTasks().size()).append(" 个需要先处理的逾期或被阻塞项。");
        }
        res.setAnswer(answer.toString());
        res.getLinks().add(link("#/project", "项目驾驶舱"));
        res.getLinks().add(link("#/risks", "逾期与阻塞"));
        return res;
    }

    // ==================== 版本进度 ====================

    private AiAssistantResponse versionProgress(String userId, String workspaceId, List<Project> projects,
                                                String projectId, String requestedVersion,
                                                AiAssistantContext ctx, String question) {
        AiAssistantResponse res = base("version_progress");
        if (projectId == null) {
            VersionOverviewResponse overview = versionPhaseService.overview(workspaceId, userId);
            VersionOverviewResponse.Totals totals = overview.getTotals();
            res.setContextLabel("全部项目");
            res.getFacts().add(fact("版本总数", nz(totals.getVersionCount()) + " 个", "normal", "#/phase"));
            res.getFacts().add(fact("进行中", nz(totals.getActiveCount()) + " 个", nz(totals.getActiveCount()) > 0 ? "warn" : "normal", "#/phase"));
            res.getFacts().add(fact("计划中", nz(totals.getPlannedCount()) + " 个", "normal", "#/phase"));
            res.getFacts().add(fact("已发布", nz(totals.getReleasedCount()) + " 个", "good", "#/phase"));
            for (VersionOverviewResponse.ProjectOverview p : overview.getProjects()) {
                if (res.getFacts().size() >= SHOW_FACTS) {
                    break;
                }
                String value = "最新版本 " + nz(p.getLatestVersionName())
                        + " · " + (VERSION_STATUS.containsKey(p.getLatestVersionStatus())
                        ? VERSION_STATUS.get(p.getLatestVersionStatus()) : nz(p.getLatestVersionStatus()));
                res.getFacts().add(fact(p.getReqName(), value, "normal", "#/phase"));
            }
            res.setAnswer("当前可见范围共有 " + nz(totals.getVersionCount()) + " 个版本：进行中 "
                    + nz(totals.getActiveCount()) + " 个、计划中 " + nz(totals.getPlannedCount())
                    + " 个、已发布 " + nz(totals.getReleasedCount()) + " 个。需要看具体项目的版本范围时，打开项目或告诉我项目名。");
            res.getLinks().add(link("#/phase", "版本与发布"));
            return res;
        }
        VersionStatsResponse stats = versionPhaseService.versionStats(workspaceId, projectId, userId);
        String projectName = projectName(projectId, projects);
        res.setContextLabel(projectName);
        List<VersionStatsResponse.VersionStat> versions = stats.getVersions();
        VersionStatsResponse.VersionStat selected = pickVersion(versions, requestedVersion, ctx, question);
        if (selected == null) {
            List<VersionStatsResponse.VersionStat> open = new ArrayList<VersionStatsResponse.VersionStat>();
            for (VersionStatsResponse.VersionStat v : versions) {
                if (!"closed".equals(v.getStatus()) && !"canceled".equals(v.getStatus())) {
                    open.add(v);
                }
            }
            res.setFacts(new ArrayList<AiAssistantFact>());
            if (open.isEmpty()) {
                res.setAnswer("项目「" + projectName + "」还没有进行中或计划中的版本。");
            } else {
                int active = 0;
                int planned = 0;
                for (VersionStatsResponse.VersionStat v : open) {
                    if ("active".equals(v.getStatus())) {
                        active++;
                    } else if ("planned".equals(v.getStatus())) {
                        planned++;
                    }
                }
                res.getFacts().add(fact("进行中", active + " 个", active > 0 ? "warn" : "normal", null));
                res.getFacts().add(fact("计划中", planned + " 个", "normal", null));
                for (VersionStatsResponse.VersionStat v : open.subList(0, Math.min(5, open.size()))) {
                    res.getFacts().add(fact(v.getName(), versionSummary(v), toneOfVersion(v.getStatus()),
                            versionHref(v.getId(), projectId)));
                }
                res.setAnswer("项目「" + projectName + "」有 " + open.size() + " 个未结束版本（进行中 " + active
                        + " 个、计划中 " + planned + " 个）。下面按目标日期列出前 " + Math.min(5, open.size())
                        + " 个；要只看某个版本，告诉我版本名。");
            }
            res.getLinks().add(link("#/phase", "版本与发布"));
            return res;
        }
        int taskCount = nz(selected.getTaskCount());
        int done = nz(selected.getDoneCount());
        int doing = nz(selected.getDoingCount());
        int remaining = Math.max(0, taskCount - done);
        int pct = taskCount > 0 ? (int) Math.round(done * 100.0 / taskCount) : 0;
        res.getFacts().add(fact("版本状态", VERSION_STATUS.containsKey(selected.getStatus())
                ? VERSION_STATUS.get(selected.getStatus()) : nz(selected.getStatus()), toneOfVersion(selected.getStatus()), null));
        if (selected.getTargetDate() != null) {
            res.getFacts().add(fact("目标日期", selected.getTargetDate().toString(), "normal", null));
        }
        res.getFacts().add(fact("完成进度", done + " / " + taskCount + "（" + pct + "%）", pct >= 80 ? "good" : "normal", null));
        res.getFacts().add(fact("未完成", remaining + " 项", remaining > 0 ? "warn" : "good", null));
        res.getFacts().add(fact("进行中", doing + " 项", "normal", null));
        res.getFacts().add(fact("关联需求", nz(selected.getDemandCount()) + " 条", "normal", null));
        res.getFacts().add(fact("已排期需求", nz(selected.getScheduledDemandCount()) + " 条", "normal", null));
        if (selected.getBranches() != null && !selected.getBranches().isEmpty()) {
            int dev = 0, testing = 0, merging = 0, released = 0;
            for (VersionStatsResponse.BranchStat b : selected.getBranches()) {
                if ("dev".equals(b.getStatus())) {
                    dev++;
                } else if ("testing".equals(b.getStatus())) {
                    testing++;
                } else if ("merging".equals(b.getStatus())) {
                    merging++;
                } else if ("released".equals(b.getStatus())) {
                    released++;
                }
            }
            res.getFacts().add(fact("分支", "开发 " + dev + " / 测试 " + testing + " / 合并 " + merging + " / 已发布 " + released,
                    "normal", "#/branches"));
        }
        if (selected.getOnTimePct() != null) {
            res.getFacts().add(fact("准时完成率", selected.getOnTimePct() + "%",
                    selected.getOnTimePct() >= 80 ? "good" : "warn", null));
        }
        if (selected.getDeviationPct() != null) {
            res.getFacts().add(fact("工时偏差", selected.getDeviationPct() + "%",
                    Math.abs(selected.getDeviationPct()) > 30 ? "warn" : "normal", null));
        }
        String target = selected.getTargetDate() == null ? "未设目标日期" : ("目标 " + selected.getTargetDate());
        res.setAnswer("版本「" + selected.getName() + "」" + (VERSION_STATUS.containsKey(selected.getStatus())
                ? VERSION_STATUS.get(selected.getStatus()) : nz(selected.getStatus())) + "，" + target + "；"
                + "共 " + taskCount + " 个工作项，已完成 " + done + " 个（" + pct + "%），进行中 " + doing
                + " 个，未完成 " + remaining + " 个；关联需求 " + nz(selected.getDemandCount()) + " 条。");
        res.getLinks().add(link(versionHref(selected.getId(), projectId), "版本详情"));
        res.getLinks().add(link("#/delivery?versionId=" + selected.getId(), "交付说明"));
        return res;
    }

    // ==================== 需求追踪 ====================

    private AiAssistantResponse demandTrace(String userId, String workspaceId, List<Project> projects,
                                            String projectId, String requested,
                                            AiAssistantContext ctx, String question) {
        AiAssistantResponse res = base("demand_trace");
        DemandMatch match = matchDemand(userId, workspaceId, projectId, requested, ctx, question);
        if (match.candidates != null && !match.candidates.isEmpty()) {
            res.setAnswer("找到 " + match.candidates.size() + " 条匹配需求，请点开一条，或告诉我更完整的标题。");
            for (Demand d : match.candidates.subList(0, Math.min(5, match.candidates.size()))) {
                res.getFacts().add(fact(d.getTitle(), (WORK_STATUS.containsKey(d.getStatus())
                        ? WORK_STATUS.get(d.getStatus()) : nz(d.getStatus())) + " · " + projectName(d.getReqId(), projects),
                        "normal", "#/demands?demand=" + d.getId()));
            }
            res.getLinks().add(link("#/demands", "需求池"));
            return res;
        }
        Demand d = match.demand;
        if (d == null) {
            res.setAnswer("没有找到对应的需求。可以在需求池打开需求后再问「这个需求到哪了」，或直接告诉我需求标题。");
            res.getLinks().add(link("#/demands", "需求池"));
            return res;
        }
        res.setContextLabel(d.getTitle());
        int taskCount = nz(d.getTaskCount());
        int taskDone = nz(d.getTaskDone());
        int caseCount = nz(d.getCaseCount());
        int casePassed = nz(d.getCasePassed());
        res.getFacts().add(fact("状态", WORK_STATUS.containsKey(d.getStatus()) ? WORK_STATUS.get(d.getStatus()) : nz(d.getStatus()),
                "plan".equals(d.getStatus()) || "done".equals(d.getStatus()) ? "good" : "normal", null));
        res.getFacts().add(fact("优先级", nz(d.getPriority()), "P0".equals(d.getPriority()) ? "danger" : "normal", null));
        if (d.getVersionName() != null) {
            res.getFacts().add(fact("目标版本", d.getVersionName(), "normal",
                    d.getVersionId() == null ? null : versionHref(d.getVersionId(), d.getReqId())));
        } else {
            res.getFacts().add(fact("目标版本", "未排期", "warn", null));
        }
        res.getFacts().add(fact("工作项", taskDone + " / " + taskCount + " 完成",
                taskCount == 0 ? "warn" : taskDone >= taskCount ? "good" : "normal", null));
        res.getFacts().add(fact("测试用例", caseCount == 0 ? "未关联" : (casePassed + " / " + caseCount + " 通过"),
                caseCount == 0 ? "warn" : "normal", "#/testcases"));
        if (d.getExpectDate() != null) {
            res.getFacts().add(fact("期望交付", d.getExpectDate().toString(),
                    d.getExpectDate().isBefore(LocalDate.now()) && !"done".equals(d.getStatus()) ? "warn" : "normal", null));
        }
        if (d.getDeliveryStage() != null) {
            res.getFacts().add(fact("交付阶段", deliveryStage(d.getDeliveryStage()), "normal", null));
        }
        PageResult<Task> page = demandService.tasks(workspaceId, userId, d.getId(), 0, 30);
        if (page != null && page.getItems() != null) {
            List<Task> tasks = new ArrayList<Task>(page.getItems());
            tasks.sort(new Comparator<Task>() {
                @Override
                public int compare(Task a, Task b) {
                    int da = DONE.equals(a.getBoardColumn()) ? 1 : 0;
                    int db = DONE.equals(b.getBoardColumn()) ? 1 : 0;
                    if (da != db) {
                        return da - db;
                    }
                    return String.valueOf(a.getDueDate()).compareTo(String.valueOf(b.getDueDate()));
                }
            });
            for (Task t : tasks.subList(0, Math.min(SHOW_TASKS, tasks.size()))) {
                res.getTasks().add(item(t, projectName(d.getReqId(), projects), columnName(workspaceId, t.getBoardColumn())));
            }
            res.setTotal(tasks.size());
            res.setHasMore(tasks.size() > SHOW_TASKS);
        }
        StringBuilder answer = new StringBuilder();
        answer.append("需求「").append(d.getTitle()).append("」当前是")
                .append(WORK_STATUS.containsKey(d.getStatus()) ? WORK_STATUS.get(d.getStatus()) : nz(d.getStatus())).append("；");
        if (d.getVersionName() == null) {
            answer.append("尚未排期；");
        } else {
            answer.append("目标版本 ").append(d.getVersionName()).append("；");
        }
        answer.append("关联 ").append(taskCount).append(" 个工作项（完成 ").append(taskDone).append(" 个），");
        answer.append(caseCount == 0 ? "还没有关联测试用例。" : ("测试用例 " + caseCount + " 条，已通过 " + casePassed + " 条。"));
        res.setAnswer(answer.toString());
        res.getLinks().add(link("#/demands?demand=" + d.getId(), "打开需求"));
        if (d.getVersionId() != null) {
            res.getLinks().add(link(versionHref(d.getVersionId(), d.getReqId()), "目标版本"));
        }
        return res;
    }

    private static class DemandMatch {
        Demand demand;
        List<Demand> candidates;
    }

    private DemandMatch matchDemand(String userId, String workspaceId, String projectId, String requested,
                                    AiAssistantContext ctx, String question) {
        DemandMatch match = new DemandMatch();
        String id = Texts.trimToNull(requested);
        String title = null;
        if (id != null && (id.equals(Texts.trimToNull(ctx == null ? null : ctx.getDemandId()))
                || id.matches("[A-Za-z0-9_-]{6,}"))) {
            Demand d = demandService.getVisible(workspaceId, userId, id);
            if (projectId == null || projectId.equals(d.getReqId())) {
                match.demand = d;
                return match;
            }
        } else {
            title = id;
        }
        String ctxId = Texts.trimToNull(ctx == null ? null : ctx.getDemandId());
        if (match.demand == null && ctxId != null) {
            try {
                Demand d = demandService.getVisible(workspaceId, userId, ctxId);
                if (projectId == null || projectId.equals(d.getReqId())) {
                    match.demand = d;
                    return match;
                }
            } catch (RuntimeException ignored) {
                /* 上下文里的需求不可见：当作没有，不回显、不报错 */
            }
        }
        if (title == null && question != null) {
            Matcher m = QUOTED.matcher(question);
            if (m.find()) {
                title = m.group(1);
            }
        }
        if (title == null) {
            return match;
        }
        DemandQuery q = new DemandQuery();
        q.setWorkspaceId(workspaceId);
        q.setViewerId(userId);
        q.setQ(title);
        q.setLimit(10);
        if (projectId != null) {
            q.setReqId(projectId);
        }
        DemandPage page = demandService.page(workspaceId, userId, q);
        List<Demand> items = page == null ? null : page.getItems();
        if (items == null || items.isEmpty()) {
            return match;
        }
        Demand exact = null;
        for (Demand d : items) {
            if (d.getTitle() != null && d.getTitle().equals(title)) {
                exact = d;
                break;
            }
        }
        if (exact != null) {
            match.demand = exact;
        } else if (items.size() == 1) {
            match.demand = items.get(0);
        } else {
            match.candidates = items;
        }
        return match;
    }

    // ==================== 发布就绪 ====================

    private AiAssistantResponse releaseReadiness(String userId, String workspaceId, List<Project> projects,
                                                 String projectId, String requestedVersion,
                                                 AiAssistantContext ctx, String question) {
        AiAssistantResponse res = base("release_readiness");
        if (projectId == null) {
            res.setAnswer("要检查发布就绪，需要先指定项目。可以在项目或版本页面再问一次，或告诉我项目名。");
            res.getLinks().add(link("#/phase", "版本与发布"));
            return res;
        }
        VersionStatsResponse stats = versionPhaseService.versionStats(workspaceId, projectId, userId);
        VersionStatsResponse.VersionStat version = pickVersion(stats.getVersions(), requestedVersion, ctx, question);
        if (version == null) {
            for (VersionStatsResponse.VersionStat v : stats.getVersions()) {
                if ("active".equals(v.getStatus()) || "planned".equals(v.getStatus())) {
                    version = v;
                    break;
                }
            }
        }
        if (version == null) {
            res.setAnswer("项目「" + projectName(projectId, projects) + "」还没有进行中或计划中的版本，无法检查发布就绪。");
            res.getLinks().add(link("#/phase", "版本与发布"));
            return res;
        }
        DeliveryNoteResponse note = deliveryNoteService.aggregate(workspaceId, userId, version.getId(), null);
        res.setContextLabel(version.getName());
        DeliveryNoteResponse.Counts counts = note.getCounts();
        DeliveryNoteResponse.Quality quality = note.getQuality();
        DeliveryNoteResponse.Defects defects = note.getDefects();
        int missing = note.getMissing() == null ? 0 : note.getMissing().size();
        int evidence = note.getEvidence() == null ? 0 : note.getEvidence().size();
        res.getFacts().add(fact("版本状态", VERSION_STATUS.containsKey(note.getVersionStatus())
                ? VERSION_STATUS.get(note.getVersionStatus()) : nz(note.getVersionStatus()), toneOfVersion(note.getVersionStatus()), null));
        if (note.getTargetDate() != null) {
            res.getFacts().add(fact("目标日期", note.getTargetDate().toString(), "normal", null));
        }
        if (counts != null) {
            res.getFacts().add(fact("范围工作项", nz(counts.getPlanned()) + " 项", "normal", null));
            res.getFacts().add(fact("已发布", nz(counts.getReleased()) + " 项",
                    nz(counts.getReleased()) > 0 ? "good" : "normal", null));
            res.getFacts().add(fact("已延期", nz(counts.getDeferred()) + " 项",
                    nz(counts.getDeferred()) > 0 ? "warn" : "normal", null));
        }
        if (quality != null) {
            if (quality.getPassRatePct() != null) {
                res.getFacts().add(fact("用例通过率", Math.round(quality.getPassRatePct()) + "%",
                        quality.getPassRatePct() >= 90 ? "good" : "warn", null));
            }
            if (Boolean.TRUE.equals(quality.getMissing())) {
                res.getFacts().add(fact("测试证据", "缺失", "warn", "#/testcases"));
            }
        }
        if (defects != null) {
            res.getFacts().add(fact("未关闭缺陷", nz(defects.getOpenCount()) + " 个",
                    nz(defects.getOpenCount()) > 0 ? "warn" : "good", null));
            if (nz(defects.getBlockerOpenCount()) > 0) {
                res.getFacts().add(fact("致命缺陷", defects.getBlockerOpenCount() + " 个", "danger", null));
            }
        }
        res.getFacts().add(fact("发布证据", evidence + " 条", evidence > 0 ? "good" : "warn", null));
        res.getFacts().add(fact("缺口", missing + " 项", missing > 0 ? "warn" : "good", null));

        /* 停在发布工作台时带上计划级检查：同一版本的不同计划范围不同，不能用版本级数字代替 */
        ReleaseCheckResponse check = null;
        String planId = ctx == null ? null : Texts.trimToNull(ctx.getReleasePlanId());
        if (planId != null) {
            try {
                check = versionReleaseService.releaseCheck(userId, workspaceId, version.getId(), planId);
            } catch (RuntimeException ignored) {
                /* 计划被删除或已不在当前版本：退回版本级体检，不因旧页面上下文报错 */
            }
        }
        if (check != null) {
            String verdict = "pass".equals(check.getVerdict()) ? "通过"
                    : "block".equals(check.getVerdict()) ? "有阻断" : "有提醒";
            res.getFacts().add(fact("计划检查", verdict,
                    "pass".equals(check.getVerdict()) ? "good" : "block".equals(check.getVerdict()) ? "danger" : "warn", null));
            int blockers = check.getBlockers() == null ? 0 : check.getBlockers().size();
            int reminders = check.getReminders() == null ? 0 : check.getReminders().size();
            res.getFacts().add(fact("阻断项", blockers + " 项", blockers > 0 ? "danger" : "good", null));
            res.getFacts().add(fact("提醒项", reminders + " 项", reminders > 0 ? "warn" : "good", null));
            if (check.getRequiredTotal() != null && check.getRequiredTotal() > 0) {
                res.getFacts().add(fact("必测用例", nz(check.getRequiredPassed()) + "/" + check.getRequiredTotal() + " 通过",
                        nz(check.getRequiredFailed()) > 0 ? "danger"
                                : nz(check.getRequiredUntested()) > 0 ? "warn" : "good", null));
            }
            if (check.getDemandsTotal() != null && check.getDemandsTotal() > 0) {
                res.getFacts().add(fact("需求覆盖", nz(check.getDemandsCovered()) + "/" + check.getDemandsTotal(),
                        nz(check.getDemandsCovered()) >= check.getDemandsTotal() ? "good" : "warn", null));
            }
        }

        StringBuilder answer = new StringBuilder();
        answer.append("版本「").append(note.getVersionName()).append("」发布就绪检查：");
        if (missing == 0) {
            answer.append("交付说明没有记录到明显缺口，仍建议在发布前人工核对范围与回滚方案。");
        } else {
            answer.append("有 ").append(missing).append(" 项缺口。");
            int n = 0;
            for (String m : note.getMissing()) {
                if (n++ >= 5) {
                    break;
                }
                answer.append(n == 1 ? "主要包括：" : "；").append(cut(m, 60));
            }
            answer.append("。");
        }
        if (note.getRisks() != null && !note.getRisks().isEmpty()) {
            answer.append("另列出 ").append(Math.min(3, note.getRisks().size())).append(" 条风险。");
        }
        if (check != null) {
            answer.append("按当前发布计划的检查：");
            if ("pass".equals(check.getVerdict())) {
                answer.append("没有阻断项。");
            } else {
                int blockers = check.getBlockers() == null ? 0 : check.getBlockers().size();
                answer.append("有 ").append(blockers).append(" 项阻断");
                if (check.getBlockers() != null && !check.getBlockers().isEmpty()) {
                    answer.append("，例如「").append(cut(check.getBlockers().get(0), 40)).append("」");
                }
                answer.append("。");
            }
        }
        res.setAnswer(answer.toString());
        for (int i = 0; i < Math.min(3, note.getRisks() == null ? 0 : note.getRisks().size()); i++) {
            DeliveryNoteResponse.RiskRow risk = note.getRisks().get(i);
            res.getFacts().add(fact(cut(risk.getTitle(), 30), cut(risk.getImpact(), 60),
                    "danger".equals(risk.getTone()) ? "danger" : "warn", null));
        }
        res.getLinks().add(link(versionHref(note.getVersionId(), note.getProjectId()), "版本详情"));
        res.getLinks().add(link("#/delivery?versionId=" + note.getVersionId(), "交付说明"));
        res.getLinks().add(link("#/release?id=" + note.getVersionId()
                + (note.getProjectId() == null ? "" : "&reqId=" + note.getProjectId()), "发布工作台"));
        res.getLinks().add(link("#/record?versionId=" + note.getVersionId()
                + (note.getProjectId() == null ? "" : "&reqId=" + note.getProjectId())
                + (planId == null ? "" : "&planId=" + planId), "记录发布"));
        return res;
    }

    // ==================== 成员负载 ====================

    @SuppressWarnings("unchecked")
    private AiAssistantResponse teamLoad(String userId, String workspaceId, List<Project> projects, String projectId) {
        AiAssistantResponse res = base("team_load");
        Map<String, Object> data = projectId == null
                ? managerService.workload(workspaceId, userId)
                : managerService.workload(workspaceId, userId, projectId, null, null);
        List<Map<String, Object>> members = (List<Map<String, Object>>) data.get("members");
        if (members == null) {
            members = new ArrayList<Map<String, Object>>();
        }
        List<Map<String, Object>> rows = new ArrayList<Map<String, Object>>();
        for (Map<String, Object> m : members) {
            String name = str(m.get("name"));
            if (name == null || name.isEmpty()) {
                continue;
            }
            rows.add(m);
        }
        rows.sort(new Comparator<Map<String, Object>>() {
            @Override
            public int compare(Map<String, Object> a, Map<String, Object> b) {
                return intOf(b.get("loadPct")) - intOf(a.get("loadPct"));
            }
        });
        int overloaded = 0;
        int weekMinutes = 0;
        for (Map<String, Object> m : rows) {
            if (Boolean.TRUE.equals(m.get("overloaded"))) {
                overloaded++;
            }
            weekMinutes += intOf(m.get("weekMinutes"));
        }
        String scope = projectId == null ? "当前空间" : ("项目「" + projectName(projectId, projects) + "」");
        res.setContextLabel(scope);
        res.getFacts().add(fact("成员", rows.size() + " 人", "normal", "#/workload"));
        res.getFacts().add(fact("超载", overloaded + " 人", overloaded > 0 ? "warn" : "good", "#/workload"));
        res.getFacts().add(fact("本周已计", hours(weekMinutes), "normal", "#/workload"));
        for (Map<String, Object> m : rows.subList(0, Math.min(5, rows.size()))) {
            int pct = intOf(m.get("loadPct"));
            String value = "负载 " + pct + "% · 本周 " + hours(intOf(m.get("weekMinutes")))
                    + " · 剩余预估 " + hours(intOf(m.get("loadRemainingMinutes")));
            res.getFacts().add(fact(str(m.get("name")), value,
                    Boolean.TRUE.equals(m.get("overloaded")) ? "danger" : pct >= 80 ? "warn" : "normal", null));
        }
        if (rows.isEmpty()) {
            res.setAnswer(scope + "没有可统计的成员负载。");
        } else {
            Map<String, Object> top = rows.get(0);
            res.setAnswer(scope + "共 " + rows.size() + " 人，超载 " + overloaded + " 人；当前负载最高的是「"
                    + str(top.get("name")) + "」(" + intOf(top.get("loadPct")) + "%)。下面列出负载最高的 "
                    + Math.min(5, rows.size()) + " 人。");
        }
        res.getLinks().add(link("#/workload", "成员负载"));
        return res;
    }

    // ==================== 需求缺口 ====================

    private AiAssistantResponse demandGaps(String userId, String workspaceId, String projectId,
                                           List<Project> projects, String requestedVersion,
                                           AiAssistantContext ctx, String question) {
        AiAssistantResponse res = base("demand_gaps");
        /* 版本页问「需求还缺什么」：只看本版本需求，不把别的版本或未排期需求混进来 */
        VersionStatsResponse.VersionStat version = null;
        String versionValue = Texts.trimToNull(requestedVersion);
        if (versionValue == null && ctx != null) {
            versionValue = Texts.trimToNull(ctx.getVersionId());
        }
        if (projectId != null && versionValue != null) {
            VersionStatsResponse stats = versionPhaseService.versionStats(workspaceId, projectId, userId);
            version = pickVersion(stats.getVersions(), versionValue, ctx, question);
        }
        if (version != null) {
            return demandGapsOfVersion(userId, workspaceId, projectId, projects, version);
        }
        DemandQuery q = new DemandQuery();
        q.setWorkspaceId(workspaceId);
        q.setViewerId(userId);
        q.setLimit(MAX_DEMANDS);
        q.setSort("priority");
        if (projectId != null) {
            q.setReqId(projectId);
        }
        DemandPage page = demandService.page(workspaceId, userId, q);
        List<Demand> items = page == null ? null : page.getItems();
        if (items == null) {
            items = new ArrayList<Demand>();
        }
        List<Demand> gaps = new ArrayList<Demand>();
        int noVersion = 0, noTask = 0, noCase = 0, noExpect = 0;
        for (Demand d : items) {
            if ("closed".equals(d.getStatus())) {
                continue;
            }
            List<String> labels = new ArrayList<String>();
            if (d.getVersionId() == null) {
                noVersion++;
                labels.add("未排期");
            }
            if (nz(d.getTaskCount()) == 0) {
                noTask++;
                labels.add("无工作项");
            }
            if (nz(d.getCaseCount()) == 0) {
                noCase++;
                labels.add("无用例");
            }
            if (("P0".equals(d.getPriority()) || "P1".equals(d.getPriority())) && d.getExpectDate() == null) {
                noExpect++;
                labels.add("缺少期望日期");
            }
            if (!labels.isEmpty()) {
                d.setDeliveryStage(String.join("、", labels));
                gaps.add(d);
            }
        }
        String scope = projectId == null ? "当前可见范围" : ("项目「" + projectName(projectId, projects) + "」");
        res.setContextLabel(scope);
        res.getFacts().add(fact("未关闭需求", (page == null ? items.size() : page.getTotal()) + " 条", "normal", "#/demands"));
        res.getFacts().add(fact("未排期", noVersion + " 条", noVersion > 0 ? "warn" : "good", null));
        res.getFacts().add(fact("无工作项", noTask + " 条", noTask > 0 ? "danger" : "good", null));
        res.getFacts().add(fact("无测试用例", noCase + " 条", noCase > 0 ? "warn" : "good", null));
        res.getFacts().add(fact("P0/P1 缺期望日期", noExpect + " 条", noExpect > 0 ? "warn" : "good", null));
        for (Demand d : gaps.subList(0, Math.min(SHOW_FACTS, gaps.size()))) {
            res.getFacts().add(fact(cut(d.getTitle(), 30), nz(d.getPriority()) + " · " + d.getDeliveryStage(),
                    "normal", "#/demands?demand=" + d.getId()));
        }
        List<AiAssistantDemandGap> candidates = gapCandidates(userId, workspaceId, projects, gaps);
        res.setDemandGaps(candidates);
        rememberGaps(userId, workspaceId, candidates);
        int creatable = creatableCount(candidates);
        if (gaps.isEmpty()) {
            res.setAnswer(scope + "的未关闭需求没有发现未排期、无工作项或无用例的缺口。");
        } else {
            res.setAnswer(scope + "有 " + gaps.size() + " 条需求存在缺口：未排期 " + noVersion + " 条、无工作项 "
                    + noTask + " 条、无测试用例 " + noCase + " 条、P0/P1 缺期望日期 " + noExpect
                    + " 条。下面列出最靠前的 " + Math.min(SHOW_FACTS, gaps.size()) + " 条。"
                    + (creatable > 0 ? "其中 " + creatable + " 条缺少工作项且你可新建，可在下方勾选后让我生成确认草稿。" : ""));
        }
        res.getLinks().add(link("#/demands", "需求池"));
        return res;
    }

    /** 版本口径的需求缺口：只统计已排到该版本的需求；未排期需求单独作为候选提示。 */
    private AiAssistantResponse demandGapsOfVersion(String userId, String workspaceId, String projectId,
                                                    List<Project> projects,
                                                    VersionStatsResponse.VersionStat version) {
        AiAssistantResponse res = base("demand_gaps");
        DemandQuery q = new DemandQuery();
        q.setWorkspaceId(workspaceId);
        q.setViewerId(userId);
        q.setLimit(MAX_DEMANDS);
        q.setSort("priority");
        q.setReqId(projectId);
        q.setVersionId(version.getId());
        DemandPage page = demandService.page(workspaceId, userId, q);
        List<Demand> items = page == null || page.getItems() == null ? new ArrayList<Demand>() : page.getItems();
        List<Demand> gaps = new ArrayList<Demand>();
        int noTask = 0, noCase = 0, noExpect = 0;
        for (Demand d : items) {
            if ("closed".equals(d.getStatus())) {
                continue;
            }
            List<String> labels = new ArrayList<String>();
            if (nz(d.getTaskCount()) == 0) {
                noTask++;
                labels.add("无工作项");
            }
            if (nz(d.getCaseCount()) == 0) {
                noCase++;
                labels.add("无用例");
            }
            if (("P0".equals(d.getPriority()) || "P1".equals(d.getPriority())) && d.getExpectDate() == null) {
                noExpect++;
                labels.add("缺少期望日期");
            }
            if (!labels.isEmpty()) {
                d.setDeliveryStage(String.join("、", labels));
                gaps.add(d);
            }
        }
        DemandQuery unplannedQuery = new DemandQuery();
        unplannedQuery.setWorkspaceId(workspaceId);
        unplannedQuery.setViewerId(userId);
        unplannedQuery.setLimit(1);
        unplannedQuery.setSort("priority");
        unplannedQuery.setReqId(projectId);
        unplannedQuery.setVersionId(Consts.REQ_NONE);
        DemandPage unplannedPage = demandService.page(workspaceId, userId, unplannedQuery);
        int unplanned = unplannedPage == null ? 0 : unplannedPage.getTotal();
        int total = page == null ? items.size() : page.getTotal();
        String scope = "版本「" + version.getName() + "」";
        res.setContextLabel(version.getName());
        res.getFacts().add(fact("本版本需求", total + " 条", "normal", versionHref(version.getId(), projectId)));
        res.getFacts().add(fact("无工作项", noTask + " 条", noTask > 0 ? "danger" : "good", null));
        res.getFacts().add(fact("无测试用例", noCase + " 条", noCase > 0 ? "warn" : "good", null));
        res.getFacts().add(fact("P0/P1 缺期望日期", noExpect + " 条", noExpect > 0 ? "warn" : "good", null));
        res.getFacts().add(fact("项目内未排期候选", unplanned + " 条", unplanned > 0 ? "warn" : "good", "#/demands"));
        for (Demand d : gaps.subList(0, Math.min(SHOW_FACTS, gaps.size()))) {
            res.getFacts().add(fact(cut(d.getTitle(), 30), nz(d.getPriority()) + " · " + d.getDeliveryStage(),
                    "normal", "#/demands?demand=" + d.getId()));
        }
        List<AiAssistantDemandGap> candidates = gapCandidates(userId, workspaceId, projects, gaps);
        res.setDemandGaps(candidates);
        rememberGaps(userId, workspaceId, candidates);
        int creatable = creatableCount(candidates);
        if (gaps.isEmpty()) {
            res.setAnswer(scope + "的 " + total + " 条需求没有发现无工作项、无用例或 P0/P1 缺期望日期的问题。"
                    + (unplanned > 0 ? "项目内还有 " + unplanned + " 条未排期需求可作为候选。" : ""));
        } else {
            res.setAnswer(scope + "有 " + gaps.size() + " 条需求存在缺口：无工作项 " + noTask + " 条、无测试用例 "
                    + noCase + " 条、P0/P1 缺期望日期 " + noExpect + " 条。"
                    + (unplanned > 0 ? "项目内还有 " + unplanned + " 条未排期需求可作为候选。" : "")
                    + (creatable > 0 ? "其中 " + creatable + " 条缺少工作项且你可新建，可在下方勾选后让我生成确认草稿。" : ""));
        }
        res.getLinks().add(link(versionHref(version.getId(), projectId), "本版本需求"));
        res.getLinks().add(link("#/demands", "需求池"));
        return res;
    }

    private List<AiAssistantDemandGap> gapCandidates(String userId, String workspaceId, List<Project> projects,
                                                     List<Demand> gaps) {
        List<AiAssistantDemandGap> rows = new ArrayList<AiAssistantDemandGap>();
        for (Demand d : gaps) {
            AiAssistantDemandGap row = new AiAssistantDemandGap();
            row.setDemandId(d.getId());
            row.setTitle(Texts.cut(nz(d.getTitle()), 60));
            row.setReqId(d.getReqId());
            row.setProjectName(projectName(d.getReqId(), projects));
            row.setPriority(d.getPriority());
            row.setStatus(d.getStatus());
            row.setStatusName(demandStatusLabel(d.getStatus()));
            if (Texts.trimToNull(d.getDeliveryStage()) != null) {
                row.setGaps(new ArrayList<String>(Arrays.asList(d.getDeliveryStage().split("、"))));
            }
            row.setTaskCount(nz(d.getTaskCount()));
            row.setCaseCount(nz(d.getCaseCount()));
            row.setPlannedStart(d.getPlannedStart() == null ? null : d.getPlannedStart().toString());
            row.setPlannedEnd(d.getPlannedEnd() == null ? null : d.getPlannedEnd().toString());
            row.setExpectDate(d.getExpectDate() == null ? null : d.getExpectDate().toString());
            row.setHref("#/demands?demand=" + d.getId());
            String reason = null;
            if (nz(d.getTaskCount()) > 0) {
                reason = "已有工作项";
            } else if (!"review".equals(d.getStatus()) && !"pass".equals(d.getStatus())
                    && !"plan".equals(d.getStatus())) {
                reason = "需求" + demandStatusLabel(d.getStatus()) + "，不能新建工作项";
            } else if (d.getReqId() == null || !projectAccess.canWrite(workspaceId, userId, d.getReqId())) {
                reason = "所在项目只读或不可写";
            }
            row.setCanCreateTask(reason == null);
            row.setDisabledReason(reason);
            rows.add(row);
        }
        return rows;
    }

    private static int creatableCount(List<AiAssistantDemandGap> rows) {
        int n = 0;
        for (AiAssistantDemandGap row : rows) {
            if (row.isCanCreateTask()) {
                n++;
            }
        }
        return n;
    }

    private static String demandStatusLabel(String status) {
        if (status == null) {
            return "";
        }
        switch (status) {
            case "review": return "待评审";
            case "pass": return "已通过";
            case "plan": return "已排期";
            case "done": return "已完成";
            case "closed": return "已关闭";
            case "rej": return "已拒绝";
            case "canceled": return "已取消";
            default: return status;
        }
    }

    private void rememberGaps(String userId, String workspaceId, List<AiAssistantDemandGap> rows) {
        String key = userId + "|" + workspaceId;
        if (lastGaps.size() >= 500 && !lastGaps.containsKey(key)) {
            lastGaps.clear();
        }
        lastGaps.put(key, new GapSnapshot(new ArrayList<AiAssistantDemandGap>(rows)));
    }

    /** 最近一次需求缺口候选（按展示顺序）；超过 30 分钟或没查过返回 null */
    public List<AiAssistantDemandGap> lastDemandGaps(String userId, String workspaceId) {
        GapSnapshot snap = lastGaps.get(userId + "|" + workspaceId);
        if (snap == null || System.currentTimeMillis() - snap.at > GAP_CACHE_MS) {
            return null;
        }
        return new ArrayList<AiAssistantDemandGap>(snap.rows);
    }

    // ==================== 需求适配推荐 ====================

    private AiAssistantResponse demandAssignSuggest(String userId, String workspaceId, String projectId,
                                                    List<Project> projects, AiAssistantContext ctx,
                                                    String question, String demandArg) {
        AiAssistantResponse res = base("demand_assign_suggest");
        DemandQuery q = new DemandQuery();
        q.setWorkspaceId(workspaceId);
        q.setViewerId(userId);
        q.setLimit(MAX_DEMANDS);
        q.setSort("priority");
        if (projectId != null) {
            q.setReqId(projectId);
        }
        DemandPage page = demandService.page(workspaceId, userId, q);
        List<Demand> items = page == null || page.getItems() == null
                ? new ArrayList<Demand>() : page.getItems();
        List<Demand> active = new ArrayList<Demand>();
        for (Demand d : items) {
            if (d != null && isAssignableStatus(d.getStatus())) {
                active.add(d);
            }
        }
        List<Demand> targets = new ArrayList<Demand>();
        String s = question == null ? "" : question.replaceAll("\\s+", "");
        String ctxDemandId = ctx == null ? null : Texts.trimToNull(ctx.getDemandId());
        if (ctxDemandId != null && s.matches(".*(这个需求|这条需求|该需求|当前需求|它).*")) {
            try {
                Demand focused = demandService.getVisible(workspaceId, userId, ctxDemandId);
                if (focused != null && isAssignableStatus(focused.getStatus())) {
                    targets.add(focused);
                }
            } catch (RuntimeException ignored) {
                /* 上下文需求不可见：当作没有指代 */
            }
        }
        String wanted = Texts.trimToNull(demandArg);
        if (targets.isEmpty() && wanted != null) {
            String n = normalize(wanted);
            for (Demand d : active) {
                if (wanted.equals(d.getId()) || normalize(nz(d.getTitle())).contains(n)) {
                    targets.add(d);
                    break;
                }
            }
        }
        if (targets.isEmpty()) {
            targets.addAll(active);
        }
        String scope = projectId == null ? "当前可见范围" : ("项目「" + projectName(projectId, projects) + "」");
        res.setContextLabel(scope);
        res.setTotal(active.size());

        Recommender rec = new Recommender(workspaceId, userId, projects);
        int shown = Math.min(SHOW_ASSIGN, targets.size());
        int withStrong = 0;
        List<AiAssistantDemandAssignSuggestion> rows = new ArrayList<AiAssistantDemandAssignSuggestion>();
        for (int i = 0; i < shown; i++) {
            Demand d = targets.get(i);
            AiAssistantDemandAssignSuggestion row = new AiAssistantDemandAssignSuggestion();
            row.setDemandId(d.getId());
            row.setTitle(Texts.cut(nz(d.getTitle()), 60));
            row.setReqId(d.getReqId());
            row.setProjectName(projectName(d.getReqId(), projects));
            row.setPriority(d.getPriority());
            row.setStatus(d.getStatus());
            row.setStatusName(demandStatusLabel(d.getStatus()));
            row.setPlannedStart(d.getPlannedStart() == null ? null : d.getPlannedStart().toString());
            row.setPlannedEnd(d.getPlannedEnd() == null ? null : d.getPlannedEnd().toString());
            row.setExpectDate(d.getExpectDate() == null ? null : d.getExpectDate().toString());
            row.setTaskCount(nz(d.getTaskCount()));
            row.setHref("#/demands?demand=" + d.getId());
            List<AiAssistantDemandAssignCandidate> candidates = rec.candidates(d);
            row.setCandidates(candidates);
            if (!candidates.isEmpty() && !candidates.get(0).isLowConfidence()
                    && !"workload".equals(candidates.get(0).getSource())) {
                withStrong++;
            }
            rows.add(row);
        }
        res.setDemandAssignSuggestions(rows);
        res.getFacts().add(fact("待适配需求", targets.size() + " 条", "normal", "#/demands"));
        res.getFacts().add(fact("候选成员", rec.members.size() + " 人", "normal", "#/workload"));
        res.getFacts().add(fact("有历史依据推荐", withStrong + " / " + shown + " 条",
                withStrong > 0 ? "good" : "warn", null));
        if (targets.isEmpty()) {
            res.setAnswer(scope + "没有待适配的未完成需求（需求池可能为空或都已关闭/完成）。");
        } else if (rec.members.isEmpty()) {
            res.setAnswer(scope + "有 " + targets.size() + " 条待适配需求，但当前空间没有启用且可访问对应项目的成员，无法给出推荐。");
        } else {
            res.setAnswer(scope + "有 " + targets.size() + " 条待适配需求。结合需求评审人/创建人、同模块与同项目历史工作项、"
                    + "相似需求以及成员当前负载，为前 " + rows.size() + " 条给出候选（其中 " + withStrong
                    + " 条有明确历史依据）。推荐仅供参考，不会自动指派或写入；如需新建工作项可在确认卡里改选负责人。");
        }
        res.getLinks().add(link("#/demands", "需求池"));
        res.getLinks().add(link("#/workload", "成员负载"));
        return res;
    }

    /**
     * 供 create_demand_tasks 草稿预填：只返回有明确历史依据且置信度不低的头号候选；
     * 规则失败、无候选或只有负载兜底时返回空，不影响草稿创建。
     */
    public Map<String, AiAssistantDemandAssignCandidate> recommendDemandOwners(String workspaceId, String userId,
                                                                               List<Demand> demands) {
        Map<String, AiAssistantDemandAssignCandidate> out = new HashMap<String, AiAssistantDemandAssignCandidate>();
        if (demands == null || demands.isEmpty()) {
            return out;
        }
        try {
            List<Project> projects = loadProjects(workspaceId, userId);
            Recommender rec = new Recommender(workspaceId, userId, projects);
            for (Demand d : demands) {
                if (d == null || d.getId() == null) {
                    continue;
                }
                List<AiAssistantDemandAssignCandidate> candidates = rec.candidates(d);
                if (candidates.isEmpty()) {
                    continue;
                }
                AiAssistantDemandAssignCandidate top = candidates.get(0);
                if (!top.isLowConfidence() && !"workload".equals(top.getSource())) {
                    out.put(d.getId(), top);
                }
            }
        } catch (RuntimeException ignored) {
            /* 推荐只是草稿预填的加分项：任何取数失败都不阻塞新建工作项草稿 */
        }
        return out;
    }

    /**
     * 选择器推荐：按待填标题/项目/分类推荐成员，只提示不自动指派。
     * role：owner（默认，要求可写）/ reviewer（要求可写且排除当前操作者）/
     * executor、tester（要求可测）/ watcher（可见即可）。
     * 复用需求候选的同一套打分（历史工作项、相似需求、负载）。
     */
    public List<AiAssistantDemandAssignCandidate> suggestPeople(String workspaceId, String userId, String role,
                                                                String title, String projectId, String categoryId,
                                                                String excludeId) {
        List<AiAssistantDemandAssignCandidate> out = new ArrayList<AiAssistantDemandAssignCandidate>();
        String reqId = Texts.trimToNull(projectId);
        if (reqId != null) {
            projectAccess.assertView(workspaceId, userId, reqId);
        }
        try {
            String roleNorm = Texts.trimToNull(role);
            boolean reviewer = "reviewer".equalsIgnoreCase(roleNorm);
            boolean watcher = "watcher".equalsIgnoreCase(roleNorm);
            boolean executor = "executor".equalsIgnoreCase(roleNorm) || "tester".equalsIgnoreCase(roleNorm);
            String accessMode = watcher ? "view" : (executor ? "test" : "write");
            String excluded = Texts.trimToNull(excludeId);
            if (reviewer) {
                excluded = userId;
            }
            List<Project> projects = loadProjects(workspaceId, userId);
            Recommender rec = new Recommender(workspaceId, userId, projects);
            RecTarget target = new RecTarget(null, Texts.trimToNull(title), reqId,
                    Texts.trimToNull(categoryId), null, null, excluded);
            List<AiAssistantDemandAssignCandidate> list = rec.candidatesFor(target, accessMode);
            if (list != null) {
                out.addAll(list);
            }
        } catch (RuntimeException ignored) {
            /* 推荐失败不阻塞选择器：前端退回完整成员列表 */
        }
        return out;
    }

    private static boolean isAssignableStatus(String status) {
        return "review".equals(status) || "pass".equals(status) || "plan".equals(status);
    }

    private static final class TaskStat {
        int total;
        int done;
    }

    private static final class SimilarHit {
        final Demand demand;
        final int overlap;

        SimilarHit(Demand demand, int overlap) {
            this.demand = demand;
            this.overlap = overlap;
        }
    }

    /** 推荐目标：可以来自已有需求，也可以是选择器里的待填标题/项目/分类 */
    private static final class RecTarget {
        final String id;
        final String title;
        final String reqId;
        final String categoryId;
        final String reviewerUserId;
        final String createdBy;
        final String excludeUserId;

        RecTarget(String id, String title, String reqId, String categoryId,
                  String reviewerUserId, String createdBy, String excludeUserId) {
            this.id = id;
            this.title = title;
            this.reqId = reqId;
            this.categoryId = categoryId;
            this.reviewerUserId = reviewerUserId;
            this.createdBy = createdBy;
            this.excludeUserId = excludeUserId;
        }

        static RecTarget of(Demand d) {
            return new RecTarget(d.getId(), d.getTitle(), Texts.trimToNull(d.getReqId()),
                    Texts.trimToNull(d.getCategoryId()), Texts.trimToNull(d.getReviewerUserId()),
                    Texts.trimToNull(d.getCreatedBy()), null);
        }
    }

    /** 推荐上下文：一次加载成员、负载、历史工作项与可见需求，逐条需求复用。 */
    private final class Recommender {
        final String workspaceId;
        final String userId;
        final List<AppUser> members = new ArrayList<AppUser>();
        final Map<String, WorkspaceMember> memberMeta = new HashMap<String, WorkspaceMember>();
        final Map<String, String> workloadJobTitle = new HashMap<String, String>();
        final Map<String, String> workloadDepartment = new HashMap<String, String>();
        final Map<String, Integer> loadPct = new HashMap<String, Integer>();
        final Set<String> overloaded = new HashSet<String>();
        final Map<String, Map<String, TaskStat>> categoryStats = new HashMap<String, Map<String, TaskStat>>();
        final Map<String, Map<String, TaskStat>> projectStats = new HashMap<String, Map<String, TaskStat>>();
        final List<Demand> historyDemands = new ArrayList<Demand>();
        final Set<String> visibleProjects = new HashSet<String>();
        final Map<String, Boolean> viewCache = new HashMap<String, Boolean>();
        final Map<String, Boolean> writeCache = new HashMap<String, Boolean>();
        final Map<String, Boolean> testCache = new HashMap<String, Boolean>();

        Recommender(String workspaceId, String userId, List<Project> projects) {
            this.workspaceId = workspaceId;
            this.userId = userId;
            if (projects != null) {
                for (Project p : projects) {
                    if (p != null && p.id != null) {
                        visibleProjects.add(p.id);
                    }
                }
            }
            try {
                List<AppUser> list = userMapper.selectWorkspaceAssignable(workspaceId);
                if (list != null) {
                    for (AppUser u : list) {
                        if (u != null && Texts.trimToNull(u.getId()) != null) {
                            members.add(u);
                        }
                    }
                }
            } catch (RuntimeException ignored) {
                /* 成员列表取不到时返回空推荐 */
            }
            try {
                List<WorkspaceMember> wm = memberMapper.selectByWorkspace(workspaceId);
                if (wm != null) {
                    for (WorkspaceMember m : wm) {
                        if (m != null && Texts.trimToNull(m.getUserId()) != null) {
                            memberMeta.put(m.getUserId(), m);
                        }
                    }
                }
            } catch (RuntimeException ignored) {
                /* 岗位/部门只是展示补充 */
            }
            try {
                Map<String, Object> data = managerService.workload(workspaceId, userId);
                Object raw = data == null ? null : data.get("members");
                if (raw instanceof List) {
                    for (Object o : (List<?>) raw) {
                        if (!(o instanceof Map)) {
                            continue;
                        }
                        Map<?, ?> m = (Map<?, ?>) o;
                        String uid = Texts.trimToNull(str(m.get("userId")));
                        if (uid == null) {
                            continue;
                        }
                        loadPct.put(uid, intOf(m.get("loadPct")));
                        if (Boolean.TRUE.equals(m.get("overloaded"))) {
                            overloaded.add(uid);
                        }
                        String title = Texts.trimToNull(str(m.get("jobTitle")));
                        if (title != null) {
                            workloadJobTitle.put(uid, title);
                        }
                        String dept = Texts.trimToNull(str(m.get("department")));
                        if (dept != null) {
                            workloadDepartment.put(uid, dept);
                        }
                    }
                }
            } catch (RuntimeException ignored) {
                /* 负载取不到时不参与打分 */
            }
            Set<String> ended = endedColumns(workspaceId);
            try {
                List<Task> tasks = taskMapper.selectAllVisible(workspaceId, userId);
                if (tasks != null) {
                    for (Task t : tasks) {
                        if (t == null) {
                            continue;
                        }
                        String owner = Texts.trimToNull(t.getOwnerUserId());
                        if (owner == null) {
                            continue;
                        }
                        String reqId = Texts.trimToNull(t.getReqId());
                        if (reqId != null && !visibleProjects.contains(reqId)) {
                            continue;
                        }
                        boolean done = ended.contains(t.getBoardColumn()) || DONE.equals(t.getBoardColumn())
                                || "done".equals(t.getProcessingRule());
                        if (reqId != null) {
                            addStat(projectStats, reqId, owner, done);
                            String catId = Texts.trimToNull(t.getCategoryId());
                            if (catId != null) {
                                addStat(categoryStats, reqId + "|" + catId, owner, done);
                            }
                        }
                    }
                }
            } catch (RuntimeException ignored) {
                /* 历史工作项取不到时退化为无历史信号 */
            }
            try {
                List<Demand> ds = demandMapper.selectByWorkspace(workspaceId);
                if (ds != null) {
                    for (Demand d : ds) {
                        if (d == null) {
                            continue;
                        }
                        String reqId = Texts.trimToNull(d.getReqId());
                        if (reqId == null || !visibleProjects.contains(reqId)) {
                            continue;
                        }
                        historyDemands.add(d);
                    }
                }
            } catch (RuntimeException ignored) {
                /* 历史需求取不到时退化为无相似需求信号 */
            }
        }

        private void addStat(Map<String, Map<String, TaskStat>> root, String key, String owner, boolean done) {
            Map<String, TaskStat> byOwner = root.get(key);
            if (byOwner == null) {
                byOwner = new HashMap<String, TaskStat>();
                root.put(key, byOwner);
            }
            TaskStat stat = byOwner.get(owner);
            if (stat == null) {
                stat = new TaskStat();
                byOwner.put(owner, stat);
            }
            stat.total++;
            if (done) {
                stat.done++;
            }
        }

        private boolean canView(String memberId, String projectId) {
            if (projectId == null) {
                return true;
            }
            String key = memberId + "|" + projectId;
            Boolean cached = viewCache.get(key);
            if (cached == null) {
                try {
                    cached = projectAccess.canView(workspaceId, memberId, projectId);
                } catch (RuntimeException e) {
                    cached = Boolean.FALSE;
                }
                viewCache.put(key, cached);
            }
            return Boolean.TRUE.equals(cached);
        }

        private boolean canWrite(String memberId, String projectId) {
            if (projectId == null) {
                return true;
            }
            String key = memberId + "|" + projectId;
            Boolean cached = writeCache.get(key);
            if (cached == null) {
                try {
                    cached = projectAccess.canWrite(workspaceId, memberId, projectId);
                } catch (RuntimeException e) {
                    cached = Boolean.FALSE;
                }
                writeCache.put(key, cached);
            }
            return Boolean.TRUE.equals(cached);
        }

        private boolean canTest(String memberId, String projectId) {
            if (projectId == null) {
                return true;
            }
            String key = memberId + "|" + projectId;
            Boolean cached = testCache.get(key);
            if (cached == null) {
                try {
                    cached = projectAccess.canTest(workspaceId, memberId, projectId);
                } catch (RuntimeException e) {
                    cached = Boolean.FALSE;
                }
                testCache.put(key, cached);
            }
            return Boolean.TRUE.equals(cached);
        }

        private boolean allowedFor(String memberId, String projectId, String accessMode) {
            if (projectId == null) {
                return true;
            }
            if ("test".equals(accessMode)) {
                return canTest(memberId, projectId);
            }
            if ("view".equals(accessMode)) {
                return canView(memberId, projectId);
            }
            return canWrite(memberId, projectId);
        }

        private String memberName(AppUser u) {
            String display = Texts.trimToNull(u.getDisplayName());
            if (display != null) {
                return display;
            }
            String username = Texts.trimToNull(u.getUsername());
            return username == null ? u.getId() : username;
        }

        private List<AiAssistantDemandAssignCandidate> candidates(Demand d) {
            return d == null ? new ArrayList<AiAssistantDemandAssignCandidate>()
                    : candidatesFor(RecTarget.of(d), false);
        }

        private List<AiAssistantDemandAssignCandidate> candidatesFor(RecTarget target, boolean requireWrite) {
            return candidatesFor(target, requireWrite ? "write" : "view");
        }

        private List<AiAssistantDemandAssignCandidate> candidatesFor(RecTarget target, String accessMode) {
            List<AiAssistantDemandAssignCandidate> out = new ArrayList<AiAssistantDemandAssignCandidate>();
            if (target == null) {
                return out;
            }
            String reqId = target.reqId;
            String excludeUserId = target.excludeUserId;
            List<AppUser> eligible = new ArrayList<AppUser>();
            for (AppUser m : members) {
                if (m == null || m.getId() == null) {
                    continue;
                }
                if (excludeUserId != null && excludeUserId.equals(m.getId())) {
                    continue;
                }
                if (reqId != null && !allowedFor(m.getId(), reqId, accessMode)) {
                    continue;
                }
                eligible.add(m);
            }
            if (eligible.isEmpty()) {
                return out;
            }
            List<SimilarHit> similar = similarDemands(target.title, target.id, reqId);
            boolean anySignal = false;
            for (AppUser m : eligible) {
                String uid = m.getId();
                double score = 0;
                double bestWeight = 0;
                String source = null;
                List<String> reasons = new ArrayList<String>();
                String reviewerId = target.reviewerUserId;
                if (uid.equals(reviewerId)) {
                    score += 0.8;
                    bestWeight = 0.8;
                    source = "demand_reviewer";
                    reasons.add("当前需求的评审人");
                    anySignal = true;
                }
                String creatorId = target.createdBy;
                if (uid.equals(creatorId)) {
                    score += 0.65;
                    if (0.65 > bestWeight) {
                        bestWeight = 0.65;
                        source = "demand_creator";
                    }
                    reasons.add("当前需求的创建人");
                    anySignal = true;
                }
                String catId = target.categoryId;
                TaskStat cs = null;
                if (reqId != null && catId != null) {
                    Map<String, TaskStat> byOwner = categoryStats.get(reqId + "|" + catId);
                    cs = byOwner == null ? null : byOwner.get(uid);
                }
                if (cs != null && cs.total > 0) {
                    double ratio = (double) cs.done / cs.total;
                    double weight = Math.min(0.6, 0.25 + 0.07 * Math.min(cs.total, 3) + 0.12 * ratio);
                    score += weight;
                    if (weight > bestWeight) {
                        bestWeight = weight;
                        source = "category_history";
                    }
                    reasons.add("同模块历史工作项 " + cs.total + " 个（已完成 " + cs.done + " 个）");
                    anySignal = true;
                }
                TaskStat ps = null;
                if (reqId != null) {
                    Map<String, TaskStat> byOwner = projectStats.get(reqId);
                    ps = byOwner == null ? null : byOwner.get(uid);
                }
                if (ps != null && ps.total > 0) {
                    double weight = Math.min(0.35, 0.08 + 0.03 * Math.min(ps.total, 9));
                    score += weight;
                    if (weight > bestWeight) {
                        bestWeight = weight;
                        source = "project_history";
                    }
                    reasons.add("同项目历史工作项 " + ps.total + " 个（已完成 " + ps.done + " 个）");
                    anySignal = true;
                }
                for (int i = 0; i < similar.size(); i++) {
                    Demand h = similar.get(i).demand;
                    double factor = i == 0 ? 1.0 : (i == 1 ? 0.8 : 0.6);
                    String hTitle = cut(nz(h.getTitle()), 18);
                    if (uid.equals(Texts.trimToNull(h.getReviewerUserId()))) {
                        double weight = 0.35 * factor;
                        score += weight;
                        if (weight > bestWeight) {
                            bestWeight = weight;
                            source = "similar_demand";
                        }
                        reasons.add("相似需求「" + hTitle + "」的评审人");
                        anySignal = true;
                    }
                    if (uid.equals(Texts.trimToNull(h.getCreatedBy()))) {
                        double weight = 0.25 * factor;
                        score += weight;
                        if (weight > bestWeight) {
                            bestWeight = weight;
                            source = "similar_demand";
                        }
                        reasons.add("相似需求「" + hTitle + "」的创建人");
                        anySignal = true;
                    }
                }
                if (source == null) {
                    continue;
                }
                Integer pctVal = loadPct.get(uid);
                int pct = pctVal == null ? -1 : pctVal;
                boolean isOverloaded = overloaded.contains(uid);
                if (pct >= 0) {
                    if (isOverloaded || pct >= 100) {
                        score -= 0.25;
                        reasons.add("当前负载 " + pct + "% 偏高");
                    } else if (pct >= 80) {
                        score -= 0.1;
                        reasons.add("当前负载 " + pct + "% 较高");
                    } else if (pct <= 40) {
                        score += 0.05;
                        reasons.add("当前负载 " + pct + "% 较轻");
                    }
                } else if (isOverloaded) {
                    score -= 0.25;
                    reasons.add("当前负载偏高");
                }
                double confidence = Math.round(Math.max(0.05, Math.min(0.98, score)) * 100.0) / 100.0;
                if (score <= 0) {
                    continue;
                }
                out.add(candidateOf(m, source, confidence, joinReasons(reasons), pct, isOverloaded));
            }
            if (out.isEmpty()) {
                if (!anySignal) {
                    AiAssistantDemandAssignCandidate fallback = fallbackCandidate(eligible);
                    if (fallback != null) {
                        out.add(fallback);
                    }
                }
                return out;
            }
            out.sort(new Comparator<AiAssistantDemandAssignCandidate>() {
                @Override
                public int compare(AiAssistantDemandAssignCandidate a, AiAssistantDemandAssignCandidate b) {
                    int c = Double.compare(b.getConfidence(), a.getConfidence());
                    return c != 0 ? c : nz(a.getName()).compareTo(nz(b.getName()));
                }
            });
            if (out.size() > MAX_ASSIGN_CANDIDATES) {
                return new ArrayList<AiAssistantDemandAssignCandidate>(out.subList(0, MAX_ASSIGN_CANDIDATES));
            }
            return out;
        }

        private List<SimilarHit> similarDemands(String rawTitle, String excludeId, String reqId) {
            List<SimilarHit> hits = new ArrayList<SimilarHit>();
            Set<String> target = bigrams(rawTitle);
            if (target.size() < 2) {
                return hits;
            }
            for (Demand h : historyDemands) {
                if (h == null || h.getId() == null || h.getId().equals(excludeId)) {
                    continue;
                }
                if (reqId != null && !reqId.equals(h.getReqId())) {
                    continue;
                }
                if (!isAssignableStatus(h.getStatus())) {
                    continue;
                }
                int overlap = overlap(target, bigrams(h.getTitle()));
                if (overlap >= 2) {
                    hits.add(new SimilarHit(h, overlap));
                }
            }
            hits.sort(new Comparator<SimilarHit>() {
                @Override
                public int compare(SimilarHit a, SimilarHit b) {
                    return b.overlap - a.overlap;
                }
            });
            if (hits.size() > 3) {
                return new ArrayList<SimilarHit>(hits.subList(0, 3));
            }
            return hits;
        }

        private AiAssistantDemandAssignCandidate fallbackCandidate(List<AppUser> eligible) {
            AppUser best = null;
            int bestPct = Integer.MAX_VALUE;
            for (AppUser m : eligible) {
                Integer pct = loadPct.get(m.getId());
                int value = pct == null ? 50 : pct;
                if (best == null || value < bestPct || (value == bestPct
                        && memberName(m).compareTo(memberName(best)) < 0)) {
                    best = m;
                    bestPct = value;
                }
            }
            if (best == null) {
                return null;
            }
            String pctText = loadPct.containsKey(best.getId())
                    ? "当前负载 " + loadPct.get(best.getId()) + "%，成员中最低"
                    : "暂无历史匹配，按成员负载兜底";
            Integer bestLoad = loadPct.get(best.getId());
            return candidateOf(best, "workload", 0.3, "暂无历史匹配；" + pctText,
                    bestLoad == null ? -1 : bestLoad, overloaded.contains(best.getId()));
        }

        private AiAssistantDemandAssignCandidate candidateOf(AppUser m, String source, double confidence,
                                                            String reason, int pct, boolean isOverloaded) {
            AiAssistantDemandAssignCandidate c = new AiAssistantDemandAssignCandidate();
            c.setUserId(m.getId());
            c.setName(memberName(m));
            c.setSource(source);
            c.setConfidence(confidence);
            c.setReason(reason);
            c.setLowConfidence(confidence < ASSIGN_LOW_CONFIDENCE);
            c.setLoadPct(pct < 0 ? null : pct);
            c.setOverloaded(isOverloaded);
            WorkspaceMember meta = memberMeta.get(m.getId());
            String jobTitle = workloadJobTitle.get(m.getId());
            if (jobTitle == null && meta != null) {
                jobTitle = Texts.trimToNull(meta.getJobTitle());
            }
            String dept = workloadDepartment.get(m.getId());
            if (dept == null && meta != null) {
                dept = Texts.trimToNull(meta.getDepartment());
            }
            c.setJobTitle(jobTitle);
            c.setDepartment(dept);
            return c;
        }
    }

    private static String joinReasons(List<String> reasons) {
        StringBuilder sb = new StringBuilder();
        for (String r : reasons) {
            if (r == null || r.isEmpty()) {
                continue;
            }
            if (sb.length() > 0) {
                sb.append("；");
            }
            sb.append(r);
        }
        return cut(sb.toString(), 120);
    }

    private static Set<String> bigrams(String s) {
        Set<String> out = new HashSet<String>();
        String t = s == null ? "" : s.replaceAll("[\\s\\p{Punct}，。、；：？！（）【】《》“”‘’]", "");
        for (int i = 0; i + 1 < t.length(); i++) {
            out.add(t.substring(i, i + 2));
        }
        return out;
    }

    private static int overlap(Set<String> a, Set<String> b) {
        int n = 0;
        for (String s : a) {
            if (b.contains(s)) {
                n++;
            }
        }
        return n;
    }

    // ==================== 最近变更 ====================

    private AiAssistantResponse changeLog(String userId, String workspaceId, String projectId, List<Project> projects) {
        AiAssistantResponse res = base("change_log");
        ActivityQuery q = new ActivityQuery();
        q.setFromDate(LocalDate.now().minusDays(7).toString());
        ActivityFeed feed = activityService.feed(workspaceId, userId, q, 0, 100);
        List<ActivityFeedItem> items = feed == null ? null : feed.getItems();
        if (items == null) {
            items = new ArrayList<ActivityFeedItem>();
        }
        List<ActivityFeedItem> rows = new ArrayList<ActivityFeedItem>();
        for (ActivityFeedItem item : items) {
            if (projectId != null && !projectId.equals(item.getProjectId())) {
                continue;
            }
            rows.add(item);
        }
        String scope = projectId == null ? "当前可见范围" : ("项目「" + projectName(projectId, projects) + "」");
        res.setContextLabel(scope);
        res.getFacts().add(fact("近 7 天变更", rows.size() + " 条", "normal", "#/analysis"));
        int demandCount = 0, taskCount = 0;
        for (ActivityFeedItem item : rows) {
            if ("demand".equals(item.getEntityType())) {
                demandCount++;
            } else if ("task".equals(item.getEntityType())) {
                taskCount++;
            }
        }
        res.getFacts().add(fact("需求变更", demandCount + " 条", demandCount > 0 ? "warn" : "normal", "#/demands"));
        res.getFacts().add(fact("工作项变更", taskCount + " 条", "normal", "#/board"));
        for (ActivityFeedItem item : rows.subList(0, Math.min(SHOW_FACTS, rows.size()))) {
            String detail = Texts.trimToNull(item.getDetail()) == null ? nz(item.getAction()) : item.getDetail();
            String value = (item.getActorName() == null ? "" : item.getActorName() + " · ")
                    + cut(detail, 50) + " · " + dateText(item.getAt());
            res.getFacts().add(fact(cut(item.getEntityTitle(), 30), value, "normal", hrefOf(item)));
        }
        if (rows.isEmpty()) {
            res.setAnswer(scope + "近 7 天没有记录到变更。");
        } else {
            res.setAnswer(scope + "近 7 天有 " + rows.size() + " 条变更，其中需求 " + demandCount + " 条、工作项 "
                    + taskCount + " 条。下面列出最近 " + Math.min(SHOW_FACTS, rows.size()) + " 条，点开可进入对应对象。");
        }
        res.getLinks().add(link("#/analysis", "运营概览"));
        res.getLinks().add(link("#/demands", "需求池"));
        return res;
    }

    // ==================== 测试计划进度 ====================

    private AiAssistantResponse testPlanProgress(String userId, String workspaceId, List<Project> projects,
                                                 String projectId, String planQuery, String requestedVersion,
                                                 AiAssistantContext ctx, String question) {
        AiAssistantResponse res = base("test_plan_progress");
        String keyword = Texts.trimToNull(planQuery);
        String lower = keyword == null ? null : keyword.toLowerCase();
        /* 版本页：只聚合该版本下的测试计划，避免把项目里其他版本的执行进度混进来 */
        VersionStatsResponse.VersionStat version = null;
        String versionValue = Texts.trimToNull(requestedVersion);
        if (versionValue == null && ctx != null) {
            versionValue = Texts.trimToNull(ctx.getVersionId());
        }
        if (projectId != null && versionValue != null) {
            VersionStatsResponse stats = versionPhaseService.versionStats(workspaceId, projectId, userId);
            version = pickVersion(stats.getVersions(), versionValue, ctx, question);
        }
        List<Project> scope = new ArrayList<Project>();
        if (projectId == null) {
            scope.addAll(projects);
        } else {
            scope.add(new Project(projectId, projectName(projectId, projects)));
        }
        List<TestPlanView> plans = new ArrayList<TestPlanView>();
        for (Project p : scope) {
            PageResult<TestPlanView> page = testPlanService.page(workspaceId, userId, p.id, null, 0, 100);
            if (page == null || page.getItems() == null) {
                continue;
            }
            for (TestPlanView v : page.getItems()) {
                if (version != null && !version.getId().equals(v.getVersionId())) {
                    continue;
                }
                if (lower != null && (v.getName() == null || !v.getName().toLowerCase().contains(lower))) {
                    continue;
                }
                plans.add(v);
            }
        }
        String scopeLabel = version != null ? "版本「" + version.getName() + "」"
                : projectId == null ? "当前可见范围" : ("项目「" + projectName(projectId, projects) + "」");
        res.setContextLabel(scopeLabel);
        if (plans.isEmpty()) {
            res.setAnswer(scopeLabel + (keyword == null
                    ? (version != null ? "还没有测试计划。可以先把版本工作项关联的用例带入计划，再看执行进度。"
                            : "还没有测试计划。可以在「测试 → 测试计划」里从用例库圈选一批。")
                    : "没有名称包含「" + keyword + "」的测试计划。"));
            res.getLinks().add(link(version != null ? versionHref(version.getId(), projectId) : "#/testcases",
                    version != null ? "版本测试" : "测试"));
            return res;
        }
        int cases = 0, executed = 0, passed = 0, failed = 0, blocked = 0, skipped = 0, defects = 0, running = 0;
        for (TestPlanView v : plans) {
            cases += v.getCaseCount();
            executed += v.getExecutedCount();
            passed += v.getPassedCount();
            failed += v.getFailedCount();
            blocked += v.getBlockedCount();
            skipped += v.getSkippedCount();
            defects += v.getDefectCount();
            if ("running".equals(v.getStatus())) {
                running++;
            }
        }
        int rateBase = executed - skipped;
        String rate = rateBase <= 0 ? "—"
                : String.format(java.util.Locale.ROOT, "%.1f%%", passed * 100.0 / rateBase);
        res.getFacts().add(fact("测试计划", plans.size() + " 个 · 执行中 " + running + " 个", "normal", "#/testcases"));
        res.getFacts().add(fact("用例", cases + " 条", "normal", null));
        res.getFacts().add(fact("已执行", executed + " / " + cases + " 条", executed < cases ? "warn" : "good", null));
        res.getFacts().add(fact("通过率", rate, "normal", null));
        res.getFacts().add(fact("失败", failed + " 条", failed > 0 ? "danger" : "good", null));
        res.getFacts().add(fact("阻塞 / 跳过", blocked + " / " + skipped + " 条", blocked > 0 ? "warn" : "normal", null));
        res.getFacts().add(fact("转出缺陷", defects + " 个", defects > 0 ? "warn" : "normal", "#/testcases"));
        for (TestPlanView v : plans.subList(0, Math.min(SHOW_FACTS, plans.size()))) {
            String value = planStatusLabel(v.getStatus()) + " · 进度 " + v.getExecutedCount() + "/" + v.getCaseCount()
                    + " · 通过 " + v.getPassedCount() + " · 失败 " + v.getFailedCount();
            if (Texts.trimToNull(v.getVersionName()) != null) {
                value += " · " + v.getVersionName();
            }
            res.getFacts().add(fact(cut(nz(v.getName()), 30), value, v.getFailedCount() > 0 ? "warn" : "normal", "#/testcases"));
        }
        res.setAnswer(scopeLabel + "有 " + plans.size() + " 个测试计划、共 " + cases + " 条用例，已执行 " + executed
                + " 条，通过率 " + rate + "，失败 " + failed + " 条、转出缺陷 " + defects
                + " 个。下面列出最近的 " + Math.min(SHOW_FACTS, plans.size()) + " 个计划。");
        if (version != null) {
            res.getLinks().add(link(versionHref(version.getId(), projectId), "版本测试"));
        }
        res.getLinks().add(link("#/testcases", "测试"));
        return res;
    }

    // ==================== 用例关联需求 ====================

    /** 当前用例关联的需求：用例只挂一条需求，按可见性复核后直接回答，不做覆盖率统计 */
    private AiAssistantResponse caseDemands(String userId, String workspaceId, AiAssistantContext ctx) {
        AiAssistantResponse res = base("case_demands");
        String caseId = ctx == null ? null : Texts.trimToNull(ctx.getCaseId());
        if (caseId == null) {
            res.setAnswer("请先在测试页打开一条用例，再问它覆盖了哪些需求。");
            res.getLinks().add(link("#/testcases", "测试"));
            return res;
        }
        TestCase c;
        try {
            c = testCaseService.get(workspaceId, caseId);
            projectAccess.assertView(workspaceId, userId, c.getReqId());
        } catch (RuntimeException e) {
            res.setAnswer("这条用例已经不可见或已被删除，先在测试页重新打开再看。");
            res.getLinks().add(link("#/testcases", "测试"));
            return res;
        }
        String title = cut(nz(c.getTitle()), 40);
        res.setContextLabel(title);
        String demandId = Texts.trimToNull(c.getDemandId());
        Demand demand = demandId == null ? null : demandService.getVisible(workspaceId, userId, demandId);
        if (demand == null) {
            res.setAnswer("用例「" + title + "」还没有关联需求。可以在用例编辑里补选关联需求，覆盖率也会按这条关联计算。");
            res.getLinks().add(link("#/testcases", "测试"));
            return res;
        }
        res.getFacts().add(fact("关联需求", cut(nz(demand.getTitle()), 30), "normal",
                "#/demands?demand=" + demand.getId()));
        res.setAnswer("用例「" + title + "」覆盖需求「" + nz(demand.getTitle()) + "」。");
        res.getLinks().add(link("#/demands?demand=" + demand.getId(), "需求详情"));
        res.getLinks().add(link("#/testcases", "测试"));
        return res;
    }

    // ==================== 测试覆盖率 ====================

    /**
     * 需求/用例覆盖：项目范围看「有多少需求还没有用例」；计划范围只看计划圈进来的用例。
     * 覆盖率只读，不改变任何用例或计划状态。
     */
    private AiAssistantResponse testCoverage(String userId, String workspaceId, List<Project> projects,
                                             String projectId, String planQuery, String requestedVersion,
                                             AiAssistantContext ctx, String question) {
        AiAssistantResponse res = base("test_coverage");
        String pid = Texts.trimToNull(projectId);
        TestPlanView plan = null;
        String ctxPlanId = ctx == null ? null : Texts.trimToNull(ctx.getTestPlanId());
        String keyword = Texts.trimToNull(planQuery);
        if (ctxPlanId != null) {
            Map<String, Object> detail = testPlanService.detail(workspaceId, userId, ctxPlanId);
            if (detail != null && detail.get("plan") instanceof TestPlanView) {
                plan = (TestPlanView) detail.get("plan");
            }
        } else if (keyword != null && pid != null) {
            PageResult<TestPlanView> page = testPlanService.page(workspaceId, userId, pid, null, 0, 100);
            if (page != null && page.getItems() != null) {
                for (TestPlanView v : page.getItems()) {
                    if (v.getName() != null && v.getName().toLowerCase().contains(keyword.toLowerCase())) {
                        plan = v;
                        break;
                    }
                }
            }
        }
        if (plan != null) {
            pid = plan.getReqId();
        }
        if (pid == null) {
            res.setAnswer("要统计覆盖率，需要先选定一个项目。可以在「测试」页选好项目后再问，或告诉我项目名。");
            res.getLinks().add(link("#/testcases", "测试"));
            return res;
        }
        String projectName = projectName(pid, projects);
        /* 版本页：按该版本下的测试计划聚合，避免把项目里其他版本的用例混进来 */
        if (plan == null) {
            String versionValue = Texts.trimToNull(requestedVersion);
            if (versionValue == null && ctx != null) {
                versionValue = Texts.trimToNull(ctx.getVersionId());
            }
            if (versionValue != null) {
                VersionStatsResponse stats = versionPhaseService.versionStats(workspaceId, pid, userId);
                VersionStatsResponse.VersionStat version = pickVersion(stats.getVersions(), versionValue, ctx, question);
                if (version != null) {
                    return testCoverageOfVersion(userId, workspaceId, pid, version);
                }
            }
        }
        List<CaseCoverageRow> rows = testCaseService.coverage(workspaceId, userId, pid);
        List<CaseCoverageRow> demands = new ArrayList<CaseCoverageRow>();
        CaseCoverageRow unlinked = null;
        int totalDemands = 0, coveredDemands = 0, projectCases = 0, projectExecuted = 0;
        for (CaseCoverageRow row : rows == null ? new ArrayList<CaseCoverageRow>() : rows) {
            if (Texts.trimToNull(row.getDemandId()) == null) {
                unlinked = row;
                continue;
            }
            demands.add(row);
            totalDemands++;
            int ct = nz(row.getCaseTotal());
            projectCases += ct;
            projectExecuted += Math.max(0, ct - nz(row.getUntested()));
            if (ct > 0) {
                coveredDemands++;
            }
        }
        if (unlinked != null) {
            projectCases += nz(unlinked.getCaseTotal());
            projectExecuted += Math.max(0, nz(unlinked.getCaseTotal()) - nz(unlinked.getUntested()));
        }

        if (plan != null) {
            List<TestPlanCaseView> cases = allPlanCases(workspaceId, userId, plan.getId());
            Set<String> planDemands = new LinkedHashSet<String>();
            int total = 0, executed = 0, passed = 0, failed = 0, required = 0, requiredPassed = 0;
            for (TestPlanCaseView c : cases) {
                total++;
                if (Texts.trimToNull(c.getDemandId()) != null) {
                    planDemands.add(c.getDemandId());
                }
                String result = Texts.trimToNull(c.getResult());
                if (result != null) {
                    executed++;
                }
                if ("passed".equals(result)) {
                    passed++;
                }
                if ("failed".equals(result)) {
                    failed++;
                }
                if (Boolean.TRUE.equals(c.getRequired())) {
                    required++;
                    if ("passed".equals(result)) {
                        requiredPassed++;
                    }
                }
            }
            int outside = 0;
            List<CaseCoverageRow> uncovered = new ArrayList<CaseCoverageRow>();
            for (CaseCoverageRow row : demands) {
                if (!planDemands.contains(row.getDemandId())) {
                    outside++;
                    if (nz(row.getCaseTotal()) == 0) {
                        uncovered.add(row);
                    }
                }
            }
            res.setContextLabel(nz(plan.getName()));
            res.getFacts().add(fact("计划覆盖需求", planDemands.size() + " / " + totalDemands + " 个",
                    outside > 0 ? "warn" : "good", "#/testcases"));
            res.getFacts().add(fact("计划调用例", total + " 条", "normal", null));
            res.getFacts().add(fact("已执行", executed + " / " + total + " 条",
                    executed < total ? "warn" : "good", null));
            res.getFacts().add(fact("必测通过", requiredPassed + " / " + required + " 条",
                    required > 0 && requiredPassed < required ? "warn" : "good", null));
            res.getFacts().add(fact("失败", failed + " 条", failed > 0 ? "danger" : "good", null));
            res.getFacts().add(fact("计划外需求", outside + " 个", outside > 0 ? "warn" : "good", null));
            for (CaseCoverageRow row : uncovered.subList(0, Math.min(SHOW_FACTS, uncovered.size()))) {
                res.getFacts().add(fact(cut(nz(row.getDemandTitle()), 30), "还没有用例", "warn", "#/testcases"));
            }
            res.setAnswer("测试计划「" + nz(plan.getName()) + "」覆盖 " + planDemands.size() + " 个需求、"
                    + total + " 条用例，已执行 " + executed + " 条、通过 " + passed + " 条，必测 " + required
                    + " 条中通过 " + requiredPassed + " 条。项目「" + projectName + "」共 " + totalDemands
                    + " 个需求，其中 " + outside + " 个不在本计划内，另有 " + uncovered.size()
                    + " 个需求还没有任何用例。");
            res.getLinks().add(link("#/testcases", "测试计划"));
            return res;
        }

        int failedCases = 0, blockedCases = 0;
        List<CaseCoverageRow> uncovered = new ArrayList<CaseCoverageRow>();
        for (CaseCoverageRow row : demands) {
            failedCases += nz(row.getFailed());
            blockedCases += nz(row.getBlocked());
            if (nz(row.getCaseTotal()) == 0) {
                uncovered.add(row);
            }
        }
        int totalCases = projectCases;
        int executedCases = projectExecuted;
        int unlinkedCases = unlinked == null ? 0 : nz(unlinked.getCaseTotal());
        int demandPct = totalDemands <= 0 ? 0 : Math.round(coveredDemands * 100f / totalDemands);
        int casePct = totalCases <= 0 ? 0 : Math.round(executedCases * 100f / totalCases);
        res.setContextLabel("项目「" + projectName + "」");
        res.getFacts().add(fact("需求覆盖", coveredDemands + " / " + totalDemands + " 个 · " + demandPct + "%",
                demandPct >= 80 ? "good" : "warn", "#/testcases"));
        res.getFacts().add(fact("未覆盖需求", uncovered.size() + " 个",
                uncovered.isEmpty() ? "good" : "warn", "#/testcases"));
        res.getFacts().add(fact("用例执行覆盖", executedCases + " / " + totalCases + " 条 · " + casePct + "%",
                casePct >= 80 ? "good" : "warn", null));
        res.getFacts().add(fact("失败 / 阻塞", failedCases + " / " + blockedCases + " 条",
                failedCases + blockedCases > 0 ? "danger" : "good", null));
        if (unlinkedCases > 0) {
            res.getFacts().add(fact("未关联需求用例", unlinkedCases + " 条", "normal", null));
        }
        for (CaseCoverageRow row : uncovered.subList(0, Math.min(SHOW_FACTS, uncovered.size()))) {
            res.getFacts().add(fact(cut(nz(row.getDemandTitle()), 30), "还没有用例", "warn", "#/testcases"));
        }
        res.setAnswer("项目「" + projectName + "」需求覆盖率 " + demandPct + "%（" + totalDemands + " 个需求中 "
                + coveredDemands + " 个有用例），用例执行覆盖 " + casePct + "%（" + totalCases + " 条中 "
                + executedCases + " 条有结果），失败 " + failedCases + " 条、阻塞 " + blockedCases
                + " 条。下面列出 " + Math.min(SHOW_FACTS, uncovered.size()) + " 个还没有用例的需求。");
        res.getLinks().add(link("#/testcases", "测试覆盖率"));
        return res;
    }

    /** 版本口径的测试覆盖：只聚合该版本下测试计划的用例，并核对本版本需求是否进计划、是否有用例。 */
    private AiAssistantResponse testCoverageOfVersion(String userId, String workspaceId, String projectId,
                                                      VersionStatsResponse.VersionStat version) {
        AiAssistantResponse res = base("test_coverage");
        String scope = "版本「" + version.getName() + "」";
        res.setContextLabel(version.getName());
        List<TestPlanView> plans = new ArrayList<TestPlanView>();
        PageResult<TestPlanView> page = testPlanService.page(workspaceId, userId, projectId, null, 0, 100);
        if (page != null && page.getItems() != null) {
            for (TestPlanView p : page.getItems()) {
                if (version.getId().equals(p.getVersionId())) {
                    plans.add(p);
                }
            }
        }
        if (plans.isEmpty()) {
            res.setAnswer(scope + "下还没有测试计划。可以先把版本工作项关联的用例带入计划，再看覆盖情况。");
            res.getLinks().add(link(versionHref(version.getId(), projectId), "版本测试"));
            res.getLinks().add(link("#/testcases", "测试计划"));
            return res;
        }
        /* 同一用例可能出现在多个计划里：按 caseId 去重，结果取已执行的那条 */
        Map<String, TestPlanCaseView> caseMap = new LinkedHashMap<String, TestPlanCaseView>();
        for (TestPlanView p : plans) {
            for (TestPlanCaseView c : allPlanCases(workspaceId, userId, p.getId())) {
                String key = Texts.trimToNull(c.getCaseId());
                if (key == null) {
                    key = c.getId();
                }
                TestPlanCaseView prev = caseMap.get(key);
                if (prev == null) {
                    caseMap.put(key, c);
                } else if (Texts.trimToNull(prev.getResult()) == null && Texts.trimToNull(c.getResult()) != null) {
                    if (Boolean.TRUE.equals(prev.getRequired())) {
                        c.setRequired(true);
                    }
                    caseMap.put(key, c);
                } else if (Boolean.TRUE.equals(c.getRequired())) {
                    prev.setRequired(true);
                }
            }
        }
        Set<String> planDemands = new LinkedHashSet<String>();
        int total = 0, executed = 0, passed = 0, failed = 0, required = 0, requiredPassed = 0;
        for (TestPlanCaseView c : caseMap.values()) {
            total++;
            if (Texts.trimToNull(c.getDemandId()) != null) {
                planDemands.add(c.getDemandId());
            }
            String result = Texts.trimToNull(c.getResult());
            if (result != null) {
                executed++;
            }
            if ("passed".equals(result)) {
                passed++;
            }
            if ("failed".equals(result)) {
                failed++;
            }
            if (Boolean.TRUE.equals(c.getRequired())) {
                required++;
                if ("passed".equals(result)) {
                    requiredPassed++;
                }
            }
        }
        DemandQuery dq = new DemandQuery();
        dq.setWorkspaceId(workspaceId);
        dq.setViewerId(userId);
        dq.setLimit(MAX_DEMANDS);
        dq.setSort("priority");
        dq.setReqId(projectId);
        dq.setVersionId(version.getId());
        DemandPage dp = demandService.page(workspaceId, userId, dq);
        List<Demand> demands = dp == null || dp.getItems() == null ? new ArrayList<Demand>() : dp.getItems();
        List<Demand> outside = new ArrayList<Demand>();
        List<Demand> noCase = new ArrayList<Demand>();
        for (Demand d : demands) {
            if ("closed".equals(d.getStatus())) {
                continue;
            }
            if (!planDemands.contains(d.getId())) {
                outside.add(d);
            }
            if (nz(d.getCaseCount()) == 0) {
                noCase.add(d);
            }
        }
        int demandTotal = dp == null ? demands.size() : dp.getTotal();
        res.getFacts().add(fact("测试计划", plans.size() + " 个", "normal", "#/testcases"));
        res.getFacts().add(fact("计划用例", total + " 条", "normal", null));
        res.getFacts().add(fact("已执行", executed + " / " + total + " 条", executed < total ? "warn" : "good", null));
        res.getFacts().add(fact("必测通过", requiredPassed + " / " + required + " 条",
                required > 0 && requiredPassed < required ? "warn" : "good", null));
        res.getFacts().add(fact("失败", failed + " 条", failed > 0 ? "danger" : "good", null));
        res.getFacts().add(fact("计划未覆盖需求", outside.size() + " 个", outside.isEmpty() ? "good" : "warn", null));
        for (Demand d : noCase.subList(0, Math.min(SHOW_FACTS, noCase.size()))) {
            res.getFacts().add(fact(cut(nz(d.getTitle()), 30), "还没有用例", "warn", "#/demands?demand=" + d.getId()));
        }
        res.setAnswer(scope + "有 " + plans.size() + " 个测试计划，共 " + total + " 条用例，已执行 " + executed
                + " 条、通过 " + passed + " 条，必测 " + required + " 条中通过 " + requiredPassed + " 条；"
                + "本版本 " + demandTotal + " 条需求中，" + outside.size() + " 条还没有进入测试计划，"
                + noCase.size() + " 条还没有任何用例。");
        res.getLinks().add(link(versionHref(version.getId(), projectId), "版本测试"));
        res.getLinks().add(link("#/testcases", "测试计划"));
        return res;
    }

    private List<TestPlanCaseView> allPlanCases(String workspaceId, String userId, String planId) {
        List<TestPlanCaseView> out = new ArrayList<TestPlanCaseView>();
        int offset = 0;
        while (offset < 5000) {
            PageResult<TestPlanCaseView> page = testPlanService.cases(workspaceId, userId, planId, offset, 100);
            if (page == null || page.getItems() == null || page.getItems().isEmpty()) {
                break;
            }
            out.addAll(page.getItems());
            offset += page.getItems().size();
            if (page.getItems().size() < 100) {
                break;
            }
        }
        return out;
    }

    // ==================== 分支进展 ====================

    private AiAssistantResponse branchProgress(String userId, String workspaceId, List<Project> projects,
                                               String projectId) {
        AiAssistantResponse res = base("branch_progress");
        List<DevBranch> branches = projectId == null ? branchService.list(workspaceId, userId)
                : branchService.list(workspaceId, userId, projectId);
        if (branches == null) {
            branches = new ArrayList<DevBranch>();
        }
        String scopeLabel = projectId == null ? "当前可见范围" : ("项目「" + projectName(projectId, projects) + "」");
        res.setContextLabel(scopeLabel);
        int dev = 0, testing = 0, merging = 0, released = 0, tasks = 0, done = 0;
        List<DevBranch> open = new ArrayList<DevBranch>();
        for (DevBranch b : branches) {
            tasks += nz(b.getTaskCount());
            done += nz(b.getDoneCount());
            String status = b.getStatus();
            if ("released".equals(status)) {
                released++;
                continue;
            }
            if ("testing".equals(status)) {
                testing++;
            } else if ("merging".equals(status)) {
                merging++;
            } else {
                dev++;
            }
            open.add(b);
        }
        res.getFacts().add(fact("分支", branches.size() + " 条", "normal", "#/branches"));
        res.getFacts().add(fact("开发中", dev + " 条", "normal", null));
        res.getFacts().add(fact("待测试", testing + " 条", testing > 0 ? "warn" : "normal", null));
        res.getFacts().add(fact("待合并", merging + " 条", merging > 0 ? "warn" : "good", null));
        res.getFacts().add(fact("已发布", released + " 条", "good", null));
        res.getFacts().add(fact("关联工作项完成", done + " / " + tasks + " 条", done < tasks ? "warn" : "good", "#/branches"));
        for (DevBranch b : open.subList(0, Math.min(SHOW_FACTS, open.size()))) {
            String value = BranchService.label(b.getStatus()) + " · 工作项 " + nz(b.getDoneCount()) + "/" + nz(b.getTaskCount());
            if (Texts.trimToNull(b.getOwner()) != null) {
                value += " · " + b.getOwner();
            }
            res.getFacts().add(fact(cut(nz(b.getName()), 32), value, "normal", "#/branches"));
        }
        if (branches.isEmpty()) {
            res.setAnswer(scopeLabel + "还没有分支。可以在「分支」页登记或从仓库同步。");
        } else {
            res.setAnswer(scopeLabel + "有 " + branches.size() + " 条分支：开发中 " + dev + "、待测试 " + testing
                    + "、待合并 " + merging + "、已发布 " + released + "。关联工作项已完成 " + done + " / " + tasks
                    + " 条。下面列出未发布的分支。");
        }
        res.getLinks().add(link("#/branches", "分支"));
        return res;
    }

    // ==================== 风险台账 ====================

    private AiAssistantResponse riskRegister(String userId, String workspaceId, List<Project> projects,
                                             String projectId) {
        AiAssistantResponse res = base("risk_register");
        Map<String, Object> data = projectRiskService.list(workspaceId, userId, projectId, null, null);
        Map<?, ?> counts = data == null ? null : (Map<?, ?>) data.get("counts");
        List<?> raw = data == null ? null : (List<?>) data.get("items");
        List<ProjectRiskView> items = new ArrayList<ProjectRiskView>();
        if (raw != null) {
            for (Object o : raw) {
                if (o instanceof ProjectRiskView) {
                    items.add((ProjectRiskView) o);
                }
            }
        }
        String scopeLabel = projectId == null ? "当前可见范围" : ("项目「" + projectName(projectId, projects) + "」");
        res.setContextLabel(scopeLabel);
        int active = countOf(counts, "active");
        int high = countOf(counts, "high");
        int reviewOverdue = countOf(counts, "reviewOverdue");
        int dueSoon = countOf(counts, "dueSoon");
        int stale = countOf(counts, "stale");
        res.getFacts().add(fact("未关闭风险", active + " 条", active > 0 ? "warn" : "good", "#/riskregister"));
        res.getFacts().add(fact("高风险", high + " 条", high > 0 ? "danger" : "good", null));
        res.getFacts().add(fact("复盘逾期", reviewOverdue + " 条", reviewOverdue > 0 ? "danger" : "good", null));
        res.getFacts().add(fact("7 天内复盘", dueSoon + " 条", dueSoon > 0 ? "warn" : "normal", null));
        res.getFacts().add(fact("超过 14 天未更新", stale + " 条", stale > 0 ? "warn" : "good", null));
        /* 先高风险、再复盘逾期 / 即将到期，未关闭的才值得提醒 */
        List<ProjectRiskView> open = new ArrayList<ProjectRiskView>();
        for (ProjectRiskView v : items) {
            if (!"closed".equals(v.getStatus())) {
                open.add(v);
            }
        }
        java.util.Collections.sort(open, new Comparator<ProjectRiskView>() {
            @Override
            public int compare(ProjectRiskView a, ProjectRiskView b) {
                int scoreA = (a.isHigh() ? 8 : 0) + (a.isReviewOverdue() ? 4 : 0) + (a.isDueSoon() ? 2 : 0);
                int scoreB = (b.isHigh() ? 8 : 0) + (b.isReviewOverdue() ? 4 : 0) + (b.isDueSoon() ? 2 : 0);
                return scoreB - scoreA;
            }
        });
        for (ProjectRiskView v : open.subList(0, Math.min(SHOW_FACTS, open.size()))) {
            String value = riskStatusLabel(v.getStatus());
            if (v.isHigh()) {
                value += " · 高风险";
            }
            if (v.getProjectName() != null) {
                value += " · " + v.getProjectName();
            }
            if (Texts.trimToNull(v.getOwnerName()) != null) {
                value += " · " + v.getOwnerName();
            }
            if (v.getReviewDate() != null) {
                value += " · 复盘 " + v.getReviewDate();
            }
            res.getFacts().add(fact(cut(nz(v.getTitle()), 30), value, v.isHigh() ? "danger" : "normal", "#/riskregister"));
        }
        if (active == 0) {
            res.setAnswer(scopeLabel + "没有未关闭的风险。");
        } else {
            res.setAnswer(scopeLabel + "有 " + active + " 条未关闭风险，其中高风险 " + high + " 条、复盘逾期 "
                    + reviewOverdue + " 条、7 天内需要复盘 " + dueSoon + " 条。下面列出最需要注意的 "
                    + Math.min(SHOW_FACTS, open.size()) + " 条。");
        }
        res.getLinks().add(link("#/riskregister", "风险登记"));
        res.getLinks().add(link("#/risks", "逾期与阻塞"));
        return res;
    }

    // ==================== 权限说明 ====================

    private AiAssistantResponse accessExplain(String userId, String workspaceId, String projectId,
                                              List<Project> projects, String memberArg) {
        AiAssistantResponse res = base("access_explain");
        List<WorkspaceMember> members = memberMapper.selectByWorkspace(workspaceId);
        WorkspaceMember self = null;
        if (members != null) {
            for (WorkspaceMember m : members) {
                if (userId.equals(m.getUserId())) {
                    self = m;
                    break;
                }
            }
        }
        WorkspaceMember target = self;
        String targetLabel = "你";
        String wanted = Texts.trimToNull(memberArg);
        if (wanted != null) {
            WorkspaceMember found = findMember(members, wanted);
            if (found == null) {
                res.setContextLabel("空间权限");
                res.setAnswer("没有在当前空间找到成员「" + cut(wanted, 20)
                        + "」。可以换成完整的姓名或登录名再问，或到「设置 → 成员」查看成员名单。");
                res.getLinks().add(link("#/settings", "成员设置"));
                return res;
            }
            target = found;
            targetLabel = Texts.trimToNull(found.getDisplayName()) == null
                    ? nz(found.getUsername()) : found.getDisplayName();
        }
        if (target == null) {
            res.setContextLabel("空间权限");
            res.setAnswer("你不在当前空间成员名单里，无法查看项目权限。");
            return res;
        }
        String role = nz(target.getRole());
        String roleName = roleName(role);
        boolean assigned = ProjectAccessService.isAssigned(target);
        String modeText = assigned ? "按分配（新项目默认不可见）" : "全部项目（未单独配置时默认可参与）";
        if (projectId == null) {
            res.setContextLabel("空间权限");
            res.getFacts().add(fact("空间角色", roleName, "normal", "#/settings"));
            res.getFacts().add(fact("项目范围", modeText, "normal", "#/settings"));
            int visible = 0;
            for (Project p : projects) {
                if (projectAccess.canView(workspaceId, target.getUserId(), p.id)) {
                    visible++;
                }
            }
            res.getFacts().add(fact("可见项目", visible + " / " + projects.size() + " 个", "normal", "#/projects"));
            res.setAnswer(targetLabel + "在当前空间是「" + roleName + "」，项目范围为" + modeText
                    + "，能查看 " + visible + " / " + projects.size() + " 个项目。"
                    + (ProjectAccessService.isPrivileged(role)
                    ? "空间主与管理员默认对所有项目可写。" : "")
                    + "想确认具体项目，可以说「我在某项目有什么权限」。");
            res.getLinks().add(link("#/settings", "成员设置"));
            res.getLinks().add(link("#/projects", "项目"));
            return res;
        }
        String projectName = projectName(projectId, projects);
        if (projectName == null) {
            res.setContextLabel("空间权限");
            res.setAnswer("没有找到这个项目，或目标成员对它没有查看权限。");
            res.getLinks().add(link("#/projects", "项目"));
            return res;
        }
        String configured = projectAccess.configuredAccess(workspaceId, projectId, target.getUserId());
        String configuredText = Texts.trimToNull(configured) == null
                ? "未单独配置（按成员默认口径）" : accessName(configured);
        String effective;
        if (ProjectAccessService.isPrivileged(role)) {
            effective = "可写";
        } else if (ProjectAccessService.isViewer(role)) {
            effective = "只读";
        } else {
            effective = accessName(projectAccess.effectiveAccess(workspaceId, projectId, target));
        }
        boolean visible = projectAccess.canView(workspaceId, target.getUserId(), projectId);
        boolean writable = projectAccess.canWrite(workspaceId, target.getUserId(), projectId);
        res.setContextLabel(projectName);
        res.getFacts().add(fact("成员", targetLabel, "normal", null));
        res.getFacts().add(fact("空间角色", roleName, "normal", "#/settings"));
        res.getFacts().add(fact("项目配置权限", configuredText, "normal", null));
        res.getFacts().add(fact("实际权限", effective, "none".equals(effective) || "不可见".equals(effective)
                ? "warn" : "good", null));
        res.getFacts().add(fact("可见 / 可写", (visible ? "可见" : "不可见") + " / " + (writable ? "可写" : "不可写"),
                visible ? "good" : "warn", null));
        res.setAnswer(targetLabel + "在项目「" + projectName + "」的配置权限是" + configuredText
                + "，实际权限为「" + effective + "」。"
                + (ProjectAccessService.isPrivileged(role)
                ? "空间主与管理员不受项目分配限制。" : (ProjectAccessService.isViewer(role)
                ? "查看者在所有项目只读。" : (assigned && Texts.trimToNull(configured) == null
                ? "该成员按分配管理项目，没有配置的项目默认不可见。" : "")))
                + "权限由空间主或管理员在「设置 → 成员」调整。");
        res.getLinks().add(link("#/settings", "成员设置"));
        res.getLinks().add(link("#/projects", "项目"));
        return res;
    }

    private static WorkspaceMember findMember(List<WorkspaceMember> members, String query) {
        if (members == null || query == null) {
            return null;
        }
        WorkspaceMember fuzzy = null;
        for (WorkspaceMember m : members) {
            if (query.equalsIgnoreCase(nz(m.getUserId())) || query.equalsIgnoreCase(nz(m.getUsername()))
                    || query.equalsIgnoreCase(nz(m.getDisplayName()))) {
                return m;
            }
            if (fuzzy == null && (nz(m.getDisplayName()).contains(query) || nz(m.getUsername()).contains(query))) {
                fuzzy = m;
            }
        }
        return fuzzy;
    }

    private static String roleName(String role) {
        if (ProjectAccessService.ROLE_OWNER.equals(role)) {
            return "空间主";
        }
        if (ProjectAccessService.ROLE_ADMIN.equals(role)) {
            return "管理员";
        }
        if (ProjectAccessService.ROLE_VIEWER.equals(role)) {
            return "查看者";
        }
        if (ProjectAccessService.ROLE_MEMBER.equals(role)) {
            return "成员";
        }
        return Texts.trimToNull(role) == null ? "未加入" : role;
    }

    private static String accessName(String access) {
        String value = ProjectAccessService.normalizeAccess(access);
        if (ProjectAccessService.ACCESS_WRITE.equals(value)) {
            return "可写";
        }
        if (ProjectAccessService.ACCESS_READ.equals(value)) {
            return "只读";
        }
        if (ProjectAccessService.ACCESS_TEST.equals(value)) {
            return "可测试";
        }
        if (ProjectAccessService.ACCESS_NONE.equals(value)) {
            return "不可见";
        }
        return "默认参与";
    }

    // ==================== 项目周报摘要 ====================

    private AiAssistantResponse projectDigest(String userId, String workspaceId, List<Project> projects,
                                              String projectId, AiAssistantContext ctx, String question) {
        if (projectId == null) {
            AiAssistantResponse res = base("project_digest");
            res.setContextLabel("项目周报");
            res.setAnswer("要生成项目周报，需要先选定一个项目：可以打开项目页，或在问题里带上项目名。");
            res.getLinks().add(link("#/projects", "项目"));
            return res;
        }
        AiAssistantResponse health = projectHealth(userId, workspaceId, projects, projectId);
        AiAssistantResponse gaps = demandGaps(userId, workspaceId, projectId, projects, null, ctx, question);
        AiAssistantResponse coverage = testCoverage(userId, workspaceId, projects, projectId, null, null, ctx, question);
        AiAssistantResponse risks = riskRegister(userId, workspaceId, projects, projectId);
        AiAssistantResponse res = base("project_digest");
        res.setContextLabel(projectName(projectId, projects));
        copyFacts(res, health, "健康度", "工作项", "完成率", "已逾期", "被阻塞", "停滞", "超载成员");
        copyFacts(res, gaps, "未关闭需求", "未排期", "无工作项", "无测试用例", "P0/P1 缺期望日期");
        copyFacts(res, coverage, "需求覆盖", "未覆盖需求", "用例执行覆盖", "失败", "阻塞");
        copyFacts(res, risks, "未关闭风险", "高风险", "复盘逾期", "7 天内复盘");
        if (res.getFacts().isEmpty()) {
            res.getFacts().add(fact("项目", projectName(projectId, projects), "normal", "#/projects"));
        }
        String healthValue = factValue(health, "健康度");
        String overdue = factValue(health, "已逾期");
        String blocked = factValue(health, "被阻塞");
        String gapNoTask = factValue(gaps, "无工作项");
        String gapNoCase = factValue(gaps, "无测试用例");
        String riskHigh = factValue(risks, "高风险");
        res.setAnswer("项目「" + projectName(projectId, projects) + "」周报摘要："
                + (healthValue == null ? "" : "健康度 " + healthValue + "；")
                + (overdue == null ? "" : "逾期 " + overdue + "；")
                + (blocked == null ? "" : "被阻塞 " + blocked + "；")
                + (gapNoTask == null ? "" : "无工作项需求 " + gapNoTask + "；")
                + (gapNoCase == null ? "" : "无用例需求 " + gapNoCase + "；")
                + (riskHigh == null ? "" : "高风险 " + riskHigh + "。")
                + "下方指标按健康、需求、测试、风险四组列出，详细清单可在对应页面查看。");
        res.getLinks().add(link("#/projects", "项目"));
        res.getLinks().add(link("#/demands", "需求"));
        res.getLinks().add(link("#/testcases", "测试"));
        res.getLinks().add(link("#/riskregister", "风险"));
        return res;
    }

    private static void copyFacts(AiAssistantResponse target, AiAssistantResponse source, String... labels) {
        if (target == null || source == null || source.getFacts() == null) {
            return;
        }
        Set<String> wanted = new LinkedHashSet<String>(Arrays.asList(labels));
        for (AiAssistantFact f : source.getFacts()) {
            if (f == null || !wanted.contains(f.getLabel())) {
                continue;
            }
            boolean exists = false;
            for (AiAssistantFact existing : target.getFacts()) {
                if (existing != null && existing.getLabel().equals(f.getLabel())) {
                    exists = true;
                    break;
                }
            }
            if (!exists) {
                target.getFacts().add(f);
            }
        }
    }

    private static String factValue(AiAssistantResponse source, String label) {
        if (source == null || source.getFacts() == null) {
            return null;
        }
        for (AiAssistantFact f : source.getFacts()) {
            if (f != null && label.equals(f.getLabel())) {
                return f.getValue();
            }
        }
        return null;
    }

    // ==================== 缺陷分诊 ====================

    @SuppressWarnings("unchecked")
    private AiAssistantResponse bugTriage(String userId, String workspaceId, List<Project> projects,
                                          String projectId) {
        AiAssistantResponse res = base("bug_triage");
        Map<String, Object> data = managerService.portfolio(workspaceId, userId);
        List<Map<String, Object>> tasks = data == null ? null : (List<Map<String, Object>>) data.get("tasks");
        int open = 0, blocker = 0, critical = 0, major = 0, minor = 0, overdue = 0, blocked = 0;
        Map<String, Integer> byProject = new LinkedHashMap<String, Integer>();
        List<Map<String, Object>> hot = new ArrayList<Map<String, Object>>();
        if (tasks != null) {
            for (Map<String, Object> t : tasks) {
                if (!"bug".equals(str(t.get("itemType")))) {
                    continue;
                }
                String pid = str(t.get("reqId"));
                if (projectId != null && !projectId.equals(pid)) {
                    continue;
                }
                if (DONE.equals(str(t.get("boardColumn"))) || CANCELED.equals(str(t.get("boardColumn")))) {
                    continue;
                }
                open++;
                byProject.put(pid, (byProject.get(pid) == null ? 0 : byProject.get(pid)) + 1);
                String severity = str(t.get("severity"));
                if ("blocker".equals(severity)) {
                    blocker++;
                } else if ("critical".equals(severity)) {
                    critical++;
                } else if ("major".equals(severity)) {
                    major++;
                } else if ("minor".equals(severity)) {
                    minor++;
                }
                boolean isOverdue = overdue(t.get("dueDate"));
                boolean isBlocked = Boolean.TRUE.equals(t.get("blocked"));
                if (isOverdue) {
                    overdue++;
                }
                if (isBlocked) {
                    blocked++;
                }
                if (isOverdue || isBlocked || "blocker".equals(severity) || "critical".equals(severity)) {
                    hot.add(t);
                }
            }
        }
        String scope = projectId == null ? "当前可见范围" : ("项目「" + projectName(projectId, projects) + "」");
        res.setContextLabel(scope);
        res.getFacts().add(fact("未关闭缺陷", open + " 个", open > 0 ? "warn" : "good", "#/list"));
        res.getFacts().add(fact("致命 / 严重", blocker + " / " + critical + " 个",
                blocker > 0 ? "danger" : (critical > 0 ? "warn" : "good"), "#/list"));
        res.getFacts().add(fact("一般 / 轻微", major + " / " + minor + " 个", "normal", "#/list"));
        res.getFacts().add(fact("逾期", overdue + " 个", overdue > 0 ? "danger" : "good", "#/list"));
        res.getFacts().add(fact("被阻塞", blocked + " 个", blocked > 0 ? "warn" : "good", "#/list"));
        /* 聚合视图：按项目分布排前三个，点击落到工作列表 */
        List<Map.Entry<String, Integer>> entries = new ArrayList<Map.Entry<String, Integer>>(byProject.entrySet());
        entries.sort(new Comparator<Map.Entry<String, Integer>>() {
            @Override
            public int compare(Map.Entry<String, Integer> a, Map.Entry<String, Integer> b) {
                return b.getValue() - a.getValue();
            }
        });
        for (int i = 0; i < entries.size() && i < 3; i++) {
            Map.Entry<String, Integer> e = entries.get(i);
            res.getFacts().add(fact(projectName(e.getKey(), projects), e.getValue() + " 个未关闭",
                    "normal", "#/list"));
        }
        /* 高风险清单：按严重度、逾期与阻塞排前 6 条 */
        hot.sort(new Comparator<Map<String, Object>>() {
            @Override
            public int compare(Map<String, Object> a, Map<String, Object> b) {
                return scoreOf(b) - scoreOf(a);
            }

            private int scoreOf(Map<String, Object> t) {
                String sev = str(t.get("severity"));
                int score = "blocker".equals(sev) ? 8 : "critical".equals(sev) ? 4 : 0;
                if (overdue(t.get("dueDate"))) {
                    score += 2;
                }
                if (Boolean.TRUE.equals(t.get("blocked"))) {
                    score += 1;
                }
                return score;
            }
        });
        for (int i = 0; i < hot.size() && i < 6; i++) {
            Map<String, Object> t = hot.get(i);
            String value = severityName(str(t.get("severity")));
            if (overdue(t.get("dueDate"))) {
                value += " · 逾期";
            }
            if (Boolean.TRUE.equals(t.get("blocked"))) {
                value += " · 阻塞";
            }
            String owner = str(t.get("owner"));
            if (!owner.isEmpty()) {
                value += " · " + owner;
            }
            res.getFacts().add(fact(cut(nz(str(t.get("title"))), 30), value,
                    "blocker".equals(str(t.get("severity"))) ? "danger" : "warn", "#/list"));
        }
        if (open == 0) {
            res.setAnswer(scope + "没有未关闭的缺陷。");
        } else {
            res.setAnswer(scope + "有 " + open + " 个未关闭缺陷：致命 " + blocker + " 个、严重 " + critical
                    + " 个、一般 " + major + " 个、轻微 " + minor + " 个；逾期 " + overdue + " 个、被阻塞 "
                    + blocked + " 个。建议先处理致命/严重且逾期或被阻塞的缺陷，下面列出 "
                    + Math.min(hot.size(), 6) + " 条。");
        }
        res.getLinks().add(link("#/list", "工作列表"));
        res.getLinks().add(link("#/board", "工作看板"));
        return res;
    }

    private static String severityName(String severity) {
        if ("blocker".equals(severity)) {
            return "致命";
        }
        if ("critical".equals(severity)) {
            return "严重";
        }
        if ("major".equals(severity)) {
            return "一般";
        }
        if ("minor".equals(severity)) {
            return "轻微";
        }
        return "未定级";
    }

    // ==================== 跨文档检索 ====================

    /**
     * 跨文档检索：复用全局搜索的可见范围与章节命中，回答里带文档与章节引用。
     * 只读：不打开、不改文档；命中不足时给出可执行的收窄建议。
     */
    private AiAssistantResponse docSearch(String userId, String workspaceId, String argQuestion, String question) {
        AiAssistantResponse res = base("doc_search");
        String q = Texts.trimToNull(argQuestion);
        if (q == null) {
            q = Texts.trimToNull(question);
        }
        if (q == null) {
            res.setAnswer("请给出要检索的关键词或问题，例如「验收标准 批量导入」。");
            return res;
        }
        List<SearchHit> hits = searchService.search(workspaceId, userId, q, 10);
        List<SearchHit> docs = new ArrayList<SearchHit>();
        Set<String> docIds = new LinkedHashSet<String>();
        for (SearchHit hit : hits) {
            if ("doc".equals(hit.getType())) {
                docs.add(hit);
                docIds.add(hit.getId());
            }
        }
        res.setContextLabel("跨文档检索");
        int shown = 0;
        for (SearchHit hit : docs) {
            if (shown >= 6) {
                break;
            }
            String label = nz(hit.getTitle());
            if (Texts.trimToNull(hit.getSection()) != null) {
                label += " · " + hit.getSection();
            }
            String value = Texts.trimToNull(hit.getSnippet());
            if (value == null) {
                value = Texts.trimToNull(hit.getReqName()) == null ? "命中文档" : hit.getReqName();
            }
            res.getFacts().add(fact(cut(label, 30), cut(value, 70), "normal",
                    "#/requirements?doc=" + hit.getId() + "&view=read"));
            shown++;
        }
        if (docs.isEmpty()) {
            res.setAnswer("在可见文档里没有找到与「" + q + "」相关的内容。可以换个关键词，"
                    + "或到文档页用 Ctrl/⌘+F 在当前文档里查找。");
        } else {
            res.setAnswer("在 " + docIds.size() + " 篇文档里找到与「" + q + "」相关的内容，"
                    + "下面按相关度列出 " + shown + " 条，点击可直接打开对应文档。");
        }
        res.getLinks().add(link("#/requirements", "文档"));
        return res;
    }

    // ==================== 周回顾数据 ====================

    private AiAssistantResponse reviewWeek(String userId, String workspaceId, List<Project> projects,
                                           String projectId, String weekArg) {
        AiAssistantResponse res = base("review_week");
        Integer offset = null;
        String week = Texts.trimToNull(weekArg);
        if (week != null) {
            try {
                offset = Integer.valueOf(week);
            } catch (NumberFormatException ignore) {
                /* 非数字按自动选周处理 */
            }
        }
        boolean privileged = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        ReviewResponse review = reviewService.review(workspaceId, userId, projectId, offset, !privileged);
        String scopeLabel = projectId == null ? (privileged ? "全空间" : "我")
                : (privileged ? "项目「" + projectName(projectId, projects) + "」" : "我在项目「" + projectName(projectId, projects) + "」");
        res.setContextLabel(scopeLabel);
        ReviewResponse.Stats stats = review.getStats();
        int weekMinutes = privileged ? review.getWorkMinutes().getSpaceWeek() : review.getWorkMinutes().getMineWeek();
        String hours = String.format(java.util.Locale.ROOT, "%.1f h", weekMinutes / 60.0);
        res.getFacts().add(fact("周期", nz(review.getLabel()) + " · " + nz(review.getWeekStart()) + " ~ " + nz(review.getWeekEnd()),
                "normal", "#/review"));
        res.getFacts().add(fact("完成", stats.getDone() + " 项", stats.getDone() > 0 ? "good" : "normal", "#/review"));
        res.getFacts().add(fact("按期率", stats.getWithDue() == 0 ? "—" : stats.getOnTimeRate() + "%", "normal", null));
        res.getFacts().add(fact("延期完成", stats.getLate() + " 项", stats.getLate() > 0 ? "warn" : "good", null));
        res.getFacts().add(fact("进行中", review.getDoing() + " 项", "normal", "#/board"));
        res.getFacts().add(fact("未关闭 P0", review.getOpenP0() + " 条", review.getOpenP0() > 0 ? "danger" : "good", "#/demands"));
        res.getFacts().add(fact("本周期工时", hours, "normal", null));
        res.setAnswer(scopeLabel + "在" + nz(review.getLabel()) + "（" + nz(review.getWeekStart()) + " ~ "
                + nz(review.getWeekEnd()) + "）完成 " + stats.getDone() + " 项，按期率 "
                + (stats.getWithDue() == 0 ? "不适用" : stats.getOnTimeRate() + "%") + "，延期 " + stats.getLate()
                + " 项；当前进行中 " + review.getDoing() + " 项、未关闭 P0 " + review.getOpenP0() + " 条。");
        res.getLinks().add(link("#/review", privileged ? "团队周回顾" : "我的周回顾"));
        return res;
    }

    private static String planStatusLabel(String status) {
        if ("running".equals(status)) {
            return "执行中";
        }
        if ("done".equals(status)) {
            return "已完成";
        }
        return "草稿";
    }

    private static String riskStatusLabel(String status) {
        if ("monitoring".equals(status)) {
            return "跟进中";
        }
        if ("closed".equals(status)) {
            return "已关闭";
        }
        return "待处理";
    }

    private static int countOf(Map<?, ?> counts, String key) {
        if (counts == null) {
            return 0;
        }
        Object v = counts.get(key);
        return v instanceof Number ? ((Number) v).intValue() : 0;
    }

    // ==================== 解析与格式化 ====================

    private List<Project> loadProjects(String workspaceId, String userId) {
        List<Project> out = new ArrayList<Project>();
        for (ReqProgress p : requirementService.list(workspaceId, userId)) {
            if (p == null || p.getId() == null || p.getArchivedAt() != null) {
                continue;
            }
            if (!projectAccess.canView(workspaceId, userId, p.getId())) {
                continue;
            }
            out.add(new Project(p.getId(), Texts.cut(nz(p.getName()), 40)));
        }
        return out;
    }

    private String resolveProject(String requested, AiAssistantContext ctx, List<Project> projects, String question) {
        String value = Texts.trimToNull(requested);
        if (value != null) {
            for (Project p : projects) {
                if (p.id.equals(value) || p.name.equals(value)) {
                    return p.id;
                }
            }
        }
        if (ctx != null) {
            String ctxId = Texts.trimToNull(ctx.getProjectId());
            if (ctxId != null) {
                for (Project p : projects) {
                    if (p.id.equals(ctxId)) {
                        return p.id;
                    }
                }
            }
        }
        if (question != null) {
            String q = normalize(question);
            Project hit = null;
            for (Project p : projects) {
                String name = normalize(p.name);
                if (name.length() >= 2 && q.contains(name) && (hit == null || p.name.length() > hit.name.length())) {
                    hit = p;
                }
            }
            if (hit != null) {
                return hit.id;
            }
        }
        return projects.size() == 1 ? projects.get(0).id : null;
    }

    private VersionStatsResponse.VersionStat pickVersion(List<VersionStatsResponse.VersionStat> versions,
                                                         String requested, AiAssistantContext ctx, String question) {
        String value = Texts.trimToNull(requested);
        if (value == null && ctx != null) {
            value = Texts.trimToNull(ctx.getVersionId());
        }
        if (value == null && question != null) {
            Matcher m = QUOTED.matcher(question);
            if (m.find()) {
                value = m.group(1);
            }
        }
        if (value != null) {
            for (VersionStatsResponse.VersionStat v : versions) {
                if (value.equals(v.getId()) || value.equals(v.getName())) {
                    return v;
                }
            }
            String n = normalize(value);
            for (VersionStatsResponse.VersionStat v : versions) {
                if (v.getName() != null && normalize(v.getName()).contains(n)) {
                    return v;
                }
            }
        }
        if (ctx != null && Texts.trimToNull(ctx.getVersionId()) != null) {
            for (VersionStatsResponse.VersionStat v : versions) {
                if (ctx.getVersionId().equals(v.getId())) {
                    return v;
                }
            }
        }
        return null;
    }

    private static String versionHref(String versionId, String reqId) {
        return "#/version?id=" + versionId + (reqId == null ? "" : "&reqId=" + reqId);
    }

    private static String hrefOf(ActivityFeedItem item) {
        String id = item.getEntityId();
        if (id == null) {
            return null;
        }
        if ("task".equals(item.getEntityType())) {
            return "#/board?task=" + id;
        }
        if ("demand".equals(item.getEntityType())) {
            return "#/demands?demand=" + id;
        }
        if ("version".equals(item.getEntityType())) {
            return versionHref(id, item.getProjectId());
        }
        if ("doc".equals(item.getEntityType())) {
            return "#/requirements?doc=" + id + "&view=read";
        }
        if ("branch".equals(item.getEntityType())) {
            return "#/branches";
        }
        if ("project".equals(item.getEntityType())) {
            return "#/projects";
        }
        return null;
    }

    private AiAssistantTaskItem item(Task t, String projectName, String columnName) {
        AiAssistantTaskItem row = new AiAssistantTaskItem();
        row.setId(t.getId());
        row.setTitle(Texts.cut(nz(t.getTitle()), 60));
        row.setProjectName(projectName);
        row.setColumnName(columnName);
        row.setDueDate(t.getDueDate() == null ? null : t.getDueDate().toString());
        row.setBlocked(Boolean.TRUE.equals(t.getBlocked()));
        row.setHref("#/board?task=" + t.getId());
        return row;
    }

    private String projectName(Task t, List<Project> projects) {
        return t.getReqId() == null ? null : projectName(t.getReqId(), projects);
    }

    private static String projectName(String projectId, List<Project> projects) {
        if (projectId == null) {
            return "全部项目";
        }
        for (Project p : projects) {
            if (p.id.equals(projectId)) {
                return p.name;
            }
        }
        return "未命名项目";
    }

    private Set<String> endedColumns(String workspaceId) {
        Set<String> ended = new HashSet<String>();
        List<BoardColumn> columns = metaCache.columns(workspaceId);
        if (columns == null) {
            return ended;
        }
        for (BoardColumn c : columns) {
            if ("ended".equals(c.getProcessingRule())) {
                ended.add(c.getId());
            }
        }
        return ended;
    }

    private String columnName(String workspaceId, String id) {
        if (id == null) {
            return null;
        }
        for (BoardColumn c : metaCache.columns(workspaceId)) {
            if (id.equals(c.getId()) && Texts.trimToNull(c.getName()) != null) {
                return c.getName();
            }
        }
        return Consts.columnName(id);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> findCard(List<Map<String, Object>> cards, String projectId) {
        if (cards == null) {
            return null;
        }
        for (Map<String, Object> card : cards) {
            if (projectId.equals(str(card.get("reqId")))) {
                return card;
            }
        }
        return null;
    }

    private static boolean overdue(Object due) {
        String value = str(due);
        if (value.isEmpty()) {
            return false;
        }
        try {
            return LocalDate.parse(value).isBefore(LocalDate.now());
        } catch (RuntimeException e) {
            return false;
        }
    }

    private static String versionSummary(VersionStatsResponse.VersionStat v) {
        int taskCount = nz(v.getTaskCount());
        int done = nz(v.getDoneCount());
        int pct = taskCount > 0 ? (int) Math.round(done * 100.0 / taskCount) : 0;
        String target = v.getTargetDate() == null ? "未设目标日期" : ("目标 " + v.getTargetDate());
        return (VERSION_STATUS.containsKey(v.getStatus()) ? VERSION_STATUS.get(v.getStatus()) : nz(v.getStatus()))
                + " · " + target + " · 完成 " + done + "/" + taskCount + "（" + pct + "%）";
    }

    private static String deliveryStage(String stage) {
        if ("waiting".equals(stage)) {
            return "待开发";
        }
        if ("active".equals(stage)) {
            return "开发中";
        }
        if ("donePending".equals(stage)) {
            return "完成待发布";
        }
        if ("delivered".equals(stage)) {
            return "已交付";
        }
        return stage;
    }

    private static int healthRank(String health) {
        if ("red".equals(health)) {
            return 0;
        }
        if ("orange".equals(health)) {
            return 1;
        }
        return 2;
    }

    private static String toneOfHealth(String health) {
        if ("red".equals(health)) {
            return "danger";
        }
        if ("orange".equals(health)) {
            return "warn";
        }
        return "good";
    }

    private static String toneOfVersion(String status) {
        if ("released".equals(status)) {
            return "good";
        }
        if ("active".equals(status)) {
            return "warn";
        }
        if ("closed".equals(status) || "canceled".equals(status)) {
            return "normal";
        }
        return "normal";
    }

    private static String hours(int minutes) {
        if (minutes <= 0) {
            return "0 小时";
        }
        int h = minutes / 60;
        int m = minutes % 60;
        if (m == 0) {
            return h + " 小时";
        }
        return h + " 小时 " + m + " 分";
    }

    private static String dateText(LocalDateTime at) {
        if (at == null) {
            return "";
        }
        return at.toLocalDate().toString();
    }

    private static AiAssistantResponse base(String tool) {
        AiAssistantResponse res = new AiAssistantResponse();
        res.setIntent("query");
        res.setQueryType(tool);
        res.setDegraded(true);
        res.setSourceLabel("只读查询");
        res.setAsOf(LocalDateTime.now().format(STATS_TS));
        return res;
    }

    private static AiAssistantFact fact(String label, String value, String tone, String href) {
        return new AiAssistantFact(label, value, tone == null ? "normal" : tone, href);
    }

    private static AiAssistantLink link(String href, String label) {
        return new AiAssistantLink(label, href);
    }

    private static String normalize(String s) {
        return s == null ? "" : s.replaceAll("\\s+", "").toLowerCase();
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }

    private static int nz(Integer v) {
        return v == null ? 0 : v;
    }

    private static int intOf(Object v) {
        return v instanceof Number ? ((Number) v).intValue() : 0;
    }

    private static String str(Object v) {
        return v == null ? "" : String.valueOf(v);
    }

    private static String cut(String s, int max) {
        if (s == null) {
            return "";
        }
        return s.length() > max ? s.substring(0, max) + "…" : s;
    }

    private static final String DONE = Consts.COL_DONE;
    private static final String CANCELED = Consts.COL_CANCELED;

    private static final class Project {
        final String id;
        final String name;

        Project(String id, String name) {
            this.id = id;
            this.name = name;
        }
    }
}

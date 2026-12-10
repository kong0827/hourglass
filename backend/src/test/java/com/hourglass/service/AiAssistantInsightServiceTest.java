package com.hourglass.service;

import com.hourglass.dto.AiAssistantContext;
import com.hourglass.dto.AiAssistantFact;
import com.hourglass.dto.AiAssistantResponse;
import com.hourglass.dto.CaseCoverageRow;
import com.hourglass.dto.DemandPage;
import com.hourglass.dto.DemandQuery;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ProjectRiskView;
import com.hourglass.dto.ReqProgress;
import com.hourglass.dto.ReviewResponse;
import com.hourglass.dto.SearchHit;
import com.hourglass.dto.TaskListResponse;
import com.hourglass.dto.TestPlanCaseView;
import com.hourglass.dto.TestPlanView;
import com.hourglass.dto.VersionStatsResponse;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.BoardColumn;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.Task;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 只读查询层：路由要保守，统计只能覆盖可见范围。 */
class AiAssistantInsightServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final RequirementService requirementService = mock(RequirementService.class);
    private final ProjectAccessService projectAccess = mock(ProjectAccessService.class);
    private final TaskQueryService taskQuery = mock(TaskQueryService.class);
    private final ManagerService managerService = mock(ManagerService.class);
    private final VersionPhaseService versionPhaseService = mock(VersionPhaseService.class);
    private final DeliveryNoteService deliveryNoteService = mock(DeliveryNoteService.class);
    private final VersionReleaseService versionReleaseService = mock(VersionReleaseService.class);
    private final DemandService demandService = mock(DemandService.class);
    private final ActivityService activityService = mock(ActivityService.class);
    private final WorkspaceMetaCache metaCache = mock(WorkspaceMetaCache.class);
    private final UserMapper userMapper = mock(UserMapper.class);
    private final TestPlanService testPlanService = mock(TestPlanService.class);
    private final TestCaseService testCaseService = mock(TestCaseService.class);
    private final BranchService branchService = mock(BranchService.class);
    private final ProjectRiskService projectRiskService = mock(ProjectRiskService.class);
    private final ReviewService reviewService = mock(ReviewService.class);
    private final WorkspaceMemberMapper memberMapper = mock(WorkspaceMemberMapper.class);
    private final SearchService searchService = mock(SearchService.class);

    private final AiAssistantInsightService service = new AiAssistantInsightService(
            requirementService, projectAccess, taskQuery, managerService, versionPhaseService,
            deliveryNoteService, versionReleaseService, demandService, activityService, metaCache, userMapper,
            testPlanService, testCaseService, branchService, projectRiskService, reviewService, memberMapper,
            searchService);

    @Test
    void detectRoutesDataQuestionsButNotHowToOrWrites() {
        assertEquals("my_work", service.detect("我这周还有什么没做完？", null));
        assertEquals("project_health", service.detect("哪个项目风险最高？", null));
        assertEquals("team_load", service.detect("谁最忙？", null));
        assertEquals("demand_gaps", service.detect("有哪些需求没排期？", null));
        assertEquals("release_readiness", service.detect("v2.3 能发了吗？", null));
        assertEquals("test_plan_progress", service.detect("测试计划进度怎么样？", null));
        assertEquals("test_coverage", service.detect("问下测试覆盖率", null));
        assertEquals("test_coverage", service.detect("哪些需求还没有用例覆盖？", null));
        assertEquals("branch_progress", service.detect("这个项目的分支进展怎么样？", null));
        assertEquals("risk_register", service.detect("还有哪些高风险没关闭？", null));
        assertEquals("review_week", service.detect("这周团队完成了什么？", null));
        assertEquals("access_explain", service.detect("我为什么看不到这个项目？", null));
        assertEquals("project_digest", service.detect("生成本周项目周报摘要", null));
        assertEquals("bug_triage", service.detect("帮我做缺陷分诊，哪些应该优先处理？", null));
        assertEquals("doc_search", service.detect("跨文档检索：退款流程", null));

        AiAssistantContext demand = new AiAssistantContext();
        demand.setDemandId("D1");
        assertEquals("demand_trace", service.detect("这个需求到哪了？", demand));

        AiAssistantContext version = new AiAssistantContext();
        version.setVersionId("V1");
        assertEquals("version_progress", service.detect("现在进度到哪了？", version));
        assertEquals("version_progress", service.detect("这个版本进度和风险怎么样？", version));
        assertEquals("demand_gaps", service.detect("这个版本的需求还缺什么？", version),
                "需求缺口不能被发布体检的「还缺什么」接走");
        assertEquals("test_coverage", service.detect("这个版本的测试覆盖怎么样？", version));
        assertEquals("test_plan_progress", service.detect("这个版本测试用例怎么样？", version),
                "测试问题不能被版本进度先接走");
        assertEquals("test_plan_progress", service.detect("版本测试计划进度怎么样？", version));
        assertEquals("release_readiness", service.detect("这个版本发布还缺什么？", version));
        assertEquals("test_coverage", service.detect("哪些必测需求缺少用例？", null),
                "「缺少用例」也是覆盖率问题");

        AiAssistantContext testCase = new AiAssistantContext();
        testCase.setCaseId("C1");
        assertEquals("case_demands", service.detect("这条用例覆盖了哪些需求？", testCase),
                "用例详情问关联需求，不能落成项目覆盖率统计");
        assertEquals("test_coverage", service.detect("这个项目的用例覆盖哪些需求？", testCase),
                "问项目覆盖率不能被当前用例接走");

        assertNull(service.detect("怎么创建工作项？", null), "咨询类走 FAQ");
        assertNull(service.detect("帮我把这条任务移到进行中", null), "写动作不能走只读查询");
        assertNull(service.detect("把本版本工作项关联的用例带入测试计划", version),
                "版本带入是写操作，不能被测试计划只读查询抢走");
        assertNull(service.detect("把本版本需求下的工作项补进版本范围", version), "补进版本范围是写操作");
        assertNull(service.detect("今天天气怎么样", null), "无关问题不硬套工具");
    }

    @Test
    void runReturnsNullForUnsupportedTool() {
        assertNull(service.run("unknown", USER, WS, null, "随便问问", null));
    }

    @Test
    void caseDemandsAnswersLinkedDemandOfCurrentCase() {
        when(requirementService.list(WS, USER)).thenReturn(new ArrayList<ReqProgress>());
        TestCase c = new TestCase();
        c.setId("C1");
        c.setWorkspaceId(WS);
        c.setTitle("登录校验");
        c.setReqId("P1");
        c.setDemandId("D1");
        when(testCaseService.get(WS, "C1")).thenReturn(c);
        Demand d = new Demand();
        d.setId("D1");
        d.setTitle("登录页改版");
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(d);
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setCaseId("C1");

        AiAssistantResponse res = service.run("case_demands", USER, WS, ctx, "这条用例覆盖了哪些需求？", null);

        assertNotNull(res);
        assertEquals("case_demands", res.getQueryType());
        assertTrue(res.getAnswer().contains("登录页改版"));
        assertFact(res, "关联需求", "登录页改版");
    }

    @Test
    void myWorkCountsOnlyVisibleOwnOpenTasks() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(projectAccess.canView(WS, USER, "PX")).thenReturn(false);

        AppUser me = new AppUser();
        me.setDisplayName("孔祥金");
        when(userMapper.selectById(USER)).thenReturn(me);

        when(metaCache.columns(WS)).thenReturn(Arrays.asList(column("doing", "进行中", "active"),
                column("done", "已完成", "ended")));

        LocalDate today = LocalDate.now();
        List<Task> items = new ArrayList<Task>();
        items.add(task("T1", "P1", "doing", "U1", today.minusDays(1), false));
        items.add(task("T2", "P1", "doing", "U1", today, false));
        items.add(task("T3", "P1", "doing", "U1", today.plusDays(2), true));
        items.add(task("T4", "P1", "done", "U1", today.minusDays(3), false));
        items.add(task("T5", "PX", "doing", "U1", today.minusDays(5), false));
        items.add(task("T6", "P1", "doing", "U2", today.minusDays(5), false));
        TaskListResponse page = new TaskListResponse();
        page.setItems(items);
        when(taskQuery.list(eq(WS), eq(USER), any(), anyString(), anyInt(), anyInt(), anyBoolean()))
                .thenReturn(page);

        AiAssistantResponse res = service.run("my_work", USER, WS, null, "我的工作", null);

        assertNotNull(res);
        assertEquals("query", res.getIntent());
        assertEquals("my_work", res.getQueryType());
        assertEquals(3, res.getTotal(), "只统计本人负责、可见项目、未结束列的工作项");
        assertFact(res, "已逾期", "1 项");
        assertFact(res, "今天到期", "1 项");
        assertFact(res, "被阻塞", "1 项");
        assertEquals(3, res.getTasks().size());
        assertEquals("T3", res.getTasks().get(0).getId(), "阻塞项排在最前");
    }

    @Test
    void projectHealthUsesPortfolioCardAndRiskTasks() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);

        Map<String, Object> card = new HashMap<String, Object>();
        card.put("reqId", "P1");
        card.put("name", "支付网关");
        card.put("health", "red");
        card.put("total", 20);
        card.put("done", 8);
        card.put("progressPct", 40);
        card.put("overdue", 3);
        card.put("blocked", 2);
        card.put("doing", 5);
        card.put("backlog", 7);
        card.put("stagnantDays", 5);
        card.put("overloadedMembers", 1);

        Map<String, Object> risky = new HashMap<String, Object>();
        risky.put("reqId", "P1");
        risky.put("boardColumn", "doing");
        risky.put("blocked", true);
        risky.put("dueDate", LocalDate.now().minusDays(2).toString());
        risky.put("title", "登录改造");

        Map<String, Object> data = new HashMap<String, Object>();
        data.put("projects", Arrays.asList(card));
        data.put("tasks", Arrays.asList(risky));
        when(managerService.portfolio(WS, USER)).thenReturn(data);

        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setProjectId("P1");
        AiAssistantResponse res = service.run("project_health", USER, WS, ctx, "这个项目健康度怎么样", null);

        assertNotNull(res);
        assertEquals("支付网关", res.getContextLabel());
        assertFact(res, "健康度", "风险高");
        assertFact(res, "完成率", "40%");
        assertFact(res, "超载成员", "1 人");
        assertTrue(res.getAnswer().contains("支付网关"));
    }

    @Test
    void toolFailureDegradesToReadableAnswer() {
        when(requirementService.list(WS, USER)).thenThrow(new RuntimeException("db down"));
        AiAssistantResponse res = service.run("my_work", USER, WS, null, "我的工作", null);
        assertNotNull(res);
        assertTrue(res.getAnswer().contains("没有取到数据"));
    }

    @Test
    void testPlanProgressAggregatesVisibleProjectPlans() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        TestPlanView running = plan("回归计划", "running", 10, 6, 5, 1, 0, 1, 2);
        TestPlanView done = plan("冒烟", "done", 5, 5, 5, 0, 0, 0, 0);
        when(testPlanService.page(WS, USER, "P1", null, 0, 100))
                .thenReturn(PageResult.of(Arrays.asList(running, done), 2, 0, 100));

        Map<String, String> args = new HashMap<String, String>();
        args.put("project", "P1");
        AiAssistantResponse res = service.run("test_plan_progress", USER, WS, null, "测试计划进度怎么样", args);

        assertNotNull(res);
        assertFact(res, "测试计划", "2 个 · 执行中 1 个");
        assertFact(res, "已执行", "11 / 15 条");
        assertFact(res, "通过率", "100.0%");
        assertFact(res, "失败", "1 条");
        assertFact(res, "转出缺陷", "2 个");
        assertTrue(res.getAnswer().contains("失败 1 条"));
    }

    @Test
    void coverageCountsUncoveredDemandsAndExecutedCases() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(testCaseService.coverage(WS, USER, "P1")).thenReturn(Arrays.asList(
                coverageRow("D1", "登录", 3, 1, 1, 0, 1),
                coverageRow("D2", "导出", 0, 0, 0, 0, 0),
                coverageRow(null, "未关联需求", 2, 0, 0, 0, 2)));

        Map<String, String> args = new HashMap<String, String>();
        args.put("project", "P1");
        AiAssistantResponse res = service.run("test_coverage", USER, WS, null, "测试覆盖率", args);

        assertNotNull(res);
        assertFact(res, "需求覆盖", "1 / 2 个 · 50%");
        assertFact(res, "未覆盖需求", "1 个");
        assertFact(res, "用例执行覆盖", "2 / 5 条 · 40%");
        assertFact(res, "未关联需求用例", "2 条");
        assertTrue(res.getAnswer().contains("需求覆盖率 50%"));
    }

    @Test
    void demandGapsByVersionOnlyCountsVersionDemands() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(versionPhaseService.versionStats(WS, "P1", USER))
                .thenReturn(stats(version("V1", "v2.3"), version("V2", "v2.4")));

        Demand d1 = demand("D1", "登录埋点", "P0", 0, 2, LocalDate.now().plusDays(5), "plan");
        Demand d2 = demand("D2", "导出报表", "P2", 3, 0, null, "pass");
        Demand closed = demand("D3", "已关闭需求", "P0", 0, 0, null, "closed");
        DemandPage versionPage = new DemandPage();
        versionPage.setItems(Arrays.asList(d1, d2, closed));
        versionPage.setTotal(3);
        DemandPage unplannedPage = new DemandPage();
        unplannedPage.setItems(new ArrayList<Demand>());
        unplannedPage.setTotal(4);
        when(demandService.page(eq(WS), eq(USER), any(DemandQuery.class)))
                .thenReturn(versionPage, unplannedPage);

        Map<String, String> args = new HashMap<String, String>();
        args.put("project", "P1");
        args.put("version", "v2.3");
        AiAssistantResponse res = service.run("demand_gaps", USER, WS, null, "这个版本的需求还缺什么？", args);

        assertNotNull(res);
        assertEquals("v2.3", res.getContextLabel());
        assertFact(res, "本版本需求", "3 条");
        assertFact(res, "无工作项", "1 条");
        assertFact(res, "无测试用例", "1 条");
        assertFact(res, "P0/P1 缺期望日期", "0 条");
        assertFact(res, "项目内未排期候选", "4 条");
        assertTrue(res.getAnswer().contains("版本「v2.3」"));
    }

    @Test
    void testPlanProgressByVersionOnlyCountsVersionPlans() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(versionPhaseService.versionStats(WS, "P1", USER))
                .thenReturn(stats(version("V1", "v2.3")));

        TestPlanView own = plan("版本回归", "running", 3, 2, 1, 1, 0, 0, 0);
        own.setId("TP1");
        own.setReqId("P1");
        own.setVersionId("V1");
        TestPlanView other = plan("其他版本", "done", 5, 5, 5, 0, 0, 0, 0);
        other.setId("TP2");
        other.setReqId("P1");
        other.setVersionId("V2");
        when(testPlanService.page(WS, USER, "P1", null, 0, 100))
                .thenReturn(PageResult.of(Arrays.asList(own, other), 2, 0, 100));

        Map<String, String> args = new HashMap<String, String>();
        args.put("project", "P1");
        args.put("version", "v2.3");
        AiAssistantResponse res = service.run("test_plan_progress", USER, WS, null, "这个版本测试用例怎么样？", args);

        assertNotNull(res);
        assertEquals("版本「v2.3」", res.getContextLabel());
        assertFact(res, "测试计划", "1 个 · 执行中 1 个");
        assertFact(res, "用例", "3 条");
        assertFact(res, "已执行", "2 / 3 条");
        assertTrue(res.getAnswer().contains("版本「v2.3」"));
    }

    @Test
    void coverageByVersionAggregatesOnlyVersionPlans() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(versionPhaseService.versionStats(WS, "P1", USER))
                .thenReturn(stats(version("V1", "v2.3")));

        TestPlanView own = plan("版本回归", "running", 3, 2, 1, 1, 0, 0, 0);
        own.setId("TP1");
        own.setReqId("P1");
        own.setVersionId("V1");
        TestPlanView other = plan("其他版本", "done", 5, 5, 5, 0, 0, 0, 0);
        other.setId("TP2");
        other.setReqId("P1");
        other.setVersionId("V2");
        when(testPlanService.page(WS, USER, "P1", null, 0, 100))
                .thenReturn(PageResult.of(Arrays.asList(own, other), 2, 0, 100));
        when(testPlanService.cases(WS, USER, "TP1", 0, 100)).thenReturn(PageResult.of(Arrays.asList(
                planCase("C1", "D1", "passed", true),
                planCase("C2", "D1", null, false),
                planCase("C3", "D2", "failed", false)), 3, 0, 100));

        DemandPage demands = new DemandPage();
        demands.setItems(Arrays.asList(
                demand("D1", "登录埋点", "P0", 2, 2, null, "plan"),
                demand("D2", "导出报表", "P2", 2, 0, null, "plan")));
        demands.setTotal(2);
        when(demandService.page(eq(WS), eq(USER), any(DemandQuery.class))).thenReturn(demands);

        Map<String, String> args = new HashMap<String, String>();
        args.put("project", "P1");
        args.put("version", "v2.3");
        AiAssistantResponse res = service.run("test_coverage", USER, WS, null, "这个版本的测试覆盖怎么样？", args);

        assertNotNull(res);
        assertFact(res, "测试计划", "1 个");
        assertFact(res, "计划用例", "3 条");
        assertFact(res, "已执行", "2 / 3 条");
        assertFact(res, "必测通过", "1 / 1 条");
        assertFact(res, "失败", "1 条");
        assertFact(res, "计划未覆盖需求", "0 个");
        assertTrue(res.getAnswer().contains("版本「v2.3」"));
        verify(testPlanService, never()).cases(eq(WS), eq(USER), eq("TP2"), anyInt(), anyInt());
    }

    @Test
    void coverageByVersionWithoutPlansGuidesToCreate() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(versionPhaseService.versionStats(WS, "P1", USER))
                .thenReturn(stats(version("V1", "v2.3")));
        TestPlanView other = plan("其他版本", "done", 5, 5, 5, 0, 0, 0, 0);
        other.setId("TP2");
        other.setReqId("P1");
        other.setVersionId("V2");
        when(testPlanService.page(WS, USER, "P1", null, 0, 100))
                .thenReturn(PageResult.of(Arrays.asList(other), 1, 0, 100));

        Map<String, String> args = new HashMap<String, String>();
        args.put("project", "P1");
        args.put("version", "v2.3");
        AiAssistantResponse res = service.run("test_coverage", USER, WS, null, "这个版本的测试覆盖怎么样？", args);

        assertNotNull(res);
        assertTrue(res.getAnswer().contains("还没有测试计划"));
        verify(demandService, never()).page(anyString(), anyString(), any(DemandQuery.class));
    }

    private CaseCoverageRow coverageRow(String demandId, String title, int total, int passed, int failed,
                                        int blocked, int untested) {
        CaseCoverageRow row = new CaseCoverageRow();
        row.setDemandId(demandId);
        row.setDemandTitle(title);
        row.setCaseTotal(total);
        row.setPassed(passed);
        row.setFailed(failed);
        row.setBlocked(blocked);
        row.setSkipped(0);
        row.setUntested(untested);
        row.setBugCount(0);
        return row;
    }

    @Test
    void branchProgressCountsStatusesAndLinkedTasks() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(branchService.list(WS, USER, "P1")).thenReturn(Arrays.asList(
                branch("feature/login", "dev", 3, 1, "张三"),
                branch("feature/pay", "merging", 2, 2, null),
                branch("release/1.2", "released", 5, 5, null)));

        AiAssistantResponse res = service.run("branch_progress", USER, WS, null, "分支进展", null);

        assertNotNull(res);
        assertFact(res, "分支", "3 条");
        assertFact(res, "开发中", "1 条");
        assertFact(res, "待合并", "1 条");
        assertFact(res, "已发布", "1 条");
        assertFact(res, "关联工作项完成", "8 / 10 条");
        assertTrue(res.getAnswer().contains("待合并 1"));
    }

    @Test
    void riskRegisterHighlightsOpenRisks() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        Map<String, Object> counts = new HashMap<String, Object>();
        counts.put("active", 2);
        counts.put("high", 1);
        counts.put("reviewOverdue", 1);
        counts.put("dueSoon", 1);
        counts.put("stale", 0);
        Map<String, Object> data = new HashMap<String, Object>();
        data.put("counts", counts);
        data.put("items", Arrays.asList(
                risk("数据迁移失败", "P1", "支付网关", true, true, false, "open", "张三"),
                risk("依赖延期", "P1", "支付网关", false, false, true, "monitoring", "李四"),
                risk("已关闭风险", "P1", "支付网关", false, false, false, "closed", null)));
        when(projectRiskService.list(WS, USER, "P1", null, null)).thenReturn(data);

        AiAssistantResponse res = service.run("risk_register", USER, WS, null, "还有哪些高风险", null);

        assertNotNull(res);
        assertFact(res, "未关闭风险", "2 条");
        assertFact(res, "高风险", "1 条");
        assertFact(res, "复盘逾期", "1 条");
        assertFact(res, "7 天内复盘", "1 条");
        assertTrue(res.getAnswer().contains("2 条未关闭风险"));
    }

    @Test
    void reviewWeekUsesPersonalScopeForRegularMember() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(projectAccess.roleOf(WS, USER)).thenReturn("member");
        ReviewResponse review = new ReviewResponse();
        review.setLabel("本周");
        review.setWeekStart("2026-11-30");
        review.setWeekEnd("2026-12-06");
        ReviewResponse.Stats stats = new ReviewResponse.Stats();
        stats.setDone(3);
        stats.setWithDue(2);
        stats.setOnTimeRate(100);
        stats.setLate(0);
        review.setStats(stats);
        review.setDoing(2);
        review.setOpenP0(0);
        ReviewResponse.WorkMinutes minutes = new ReviewResponse.WorkMinutes();
        minutes.setMineWeek(150);
        review.setWorkMinutes(minutes);
        when(reviewService.review(eq(WS), eq(USER), any(), any(), eq(true))).thenReturn(review);

        AiAssistantResponse res = service.run("review_week", USER, WS, null, "这周团队完成了什么", null);

        assertNotNull(res);
        assertFact(res, "完成", "3 项");
        assertFact(res, "按期率", "100%");
        assertFact(res, "本周期工时", "2.5 h");
        assertTrue(res.getAnswer().contains("完成 3 项"));
    }

    @Test
    void accessExplainShowsConfiguredAndEffectiveAccess() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        WorkspaceMember me = new WorkspaceMember();
        me.setUserId(USER);
        me.setUsername("kong");
        me.setDisplayName("孔祥金");
        me.setRole("member");
        when(memberMapper.selectByWorkspace(WS)).thenReturn(Arrays.asList(me));
        when(projectAccess.configuredAccess(WS, "P1", USER)).thenReturn("write");
        when(projectAccess.effectiveAccess(WS, "P1", me)).thenReturn("write");
        when(projectAccess.canWrite(WS, USER, "P1")).thenReturn(true);

        Map<String, String> args = new HashMap<String, String>();
        args.put("project", "P1");
        AiAssistantResponse res = service.run("access_explain", USER, WS, null, "我在这个项目有什么权限", args);

        assertNotNull(res);
        assertEquals("支付网关", res.getContextLabel());
        assertFact(res, "成员", "你");
        assertFact(res, "空间角色", "成员");
        assertFact(res, "项目配置权限", "可写");
        assertFact(res, "实际权限", "可写");
        assertFact(res, "可见 / 可写", "可见 / 可写");
    }

    @Test
    void bugTriageCountsOpenBugsAndRanksHotList() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        Map<String, Object> blocker = bug("支付回调丢失", "blocker", LocalDate.now().minusDays(2), false);
        Map<String, Object> critical = bug("导出乱码", "critical", null, true);
        Map<String, Object> major = bug("按钮错位", "major", null, false);
        Map<String, Object> closed = bug("已修复", "blocker", null, false);
        closed.put("boardColumn", "done");
        Map<String, Object> task = new HashMap<String, Object>();
        task.put("itemType", "task");
        task.put("reqId", "P1");
        task.put("boardColumn", "doing");
        Map<String, Object> data = new HashMap<String, Object>();
        data.put("tasks", Arrays.asList(blocker, critical, major, closed, task));
        when(managerService.portfolio(WS, USER)).thenReturn(data);

        Map<String, String> args = new HashMap<String, String>();
        args.put("project", "P1");
        AiAssistantResponse res = service.run("bug_triage", USER, WS, null, "帮我做缺陷分诊", args);

        assertNotNull(res);
        assertEquals("项目「支付网关」", res.getContextLabel());
        assertFact(res, "未关闭缺陷", "3 个");
        assertFact(res, "阻断 / 严重", "1 / 1 个");
        assertFact(res, "一般 / 轻微", "1 / 0 个");
        assertFact(res, "逾期", "1 个");
        assertFact(res, "被阻塞", "1 个");
        assertFact(res, "支付回调丢失", "阻断 · 逾期");
        assertTrue(res.getAnswer().contains("建议先处理"));
    }

    @Test
    void projectDigestCombinesHealthDemandTestAndRiskFacts() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);

        Map<String, Object> card = new HashMap<String, Object>();
        card.put("reqId", "P1");
        card.put("name", "支付网关");
        card.put("health", "orange");
        card.put("total", 10);
        card.put("done", 4);
        card.put("progressPct", 40);
        card.put("overdue", 2);
        card.put("blocked", 1);
        Map<String, Object> data = new HashMap<String, Object>();
        data.put("projects", Arrays.asList(card));
        data.put("tasks", new ArrayList<Map<String, Object>>());
        when(managerService.portfolio(WS, USER)).thenReturn(data);

        DemandPage demands = new DemandPage();
        demands.setItems(Arrays.asList(demand("D1", "登录埋点", "P1", 2, 0, null, "plan")));
        demands.setTotal(1);
        when(demandService.page(eq(WS), eq(USER), any(DemandQuery.class))).thenReturn(demands);
        when(testCaseService.coverage(WS, USER, "P1")).thenReturn(Arrays.asList(
                coverageRow("D1", "登录埋点", 2, 1, 0, 0, 1)));

        Map<String, Object> counts = new HashMap<String, Object>();
        counts.put("active", 1);
        counts.put("high", 1);
        counts.put("reviewOverdue", 0);
        counts.put("dueSoon", 0);
        counts.put("stale", 0);
        Map<String, Object> risks = new HashMap<String, Object>();
        risks.put("counts", counts);
        risks.put("items", Arrays.asList(
                risk("数据迁移失败", "P1", "支付网关", true, false, false, "open", "张三")));
        when(projectRiskService.list(WS, USER, "P1", null, null)).thenReturn(risks);

        Map<String, String> args = new HashMap<String, String>();
        args.put("project", "P1");
        AiAssistantResponse res = service.run("project_digest", USER, WS, null, "生成本周项目周报摘要", args);

        assertNotNull(res);
        assertEquals("支付网关", res.getContextLabel());
        assertFact(res, "健康度", "需关注");
        assertFact(res, "无测试用例", "1 条");
        assertFact(res, "需求覆盖", "1 / 1 个 · 100%");
        assertFact(res, "高风险", "1 条");
        assertTrue(res.getAnswer().contains("周报摘要"));
    }

    @Test
    void docSearchReturnsDocHitsWithSectionLinks() {
        when(requirementService.list(WS, USER)).thenReturn(new ArrayList<ReqProgress>());
        SearchHit doc = new SearchHit();
        doc.setType("doc");
        doc.setId("D1");
        doc.setTitle("支付网关设计");
        doc.setSection("退款流程");
        doc.setSnippet("退款失败后按订单号重试");
        SearchHit task = new SearchHit();
        task.setType("task");
        task.setId("T1");
        task.setTitle("退款重试");
        when(searchService.search(WS, USER, "退款", 10)).thenReturn(Arrays.asList(doc, task));

        Map<String, String> args = new HashMap<String, String>();
        args.put("question", "退款");
        AiAssistantResponse res = service.run("doc_search", USER, WS, null, "跨文档检索：退款", args);

        assertNotNull(res);
        assertEquals("doc_search", res.getQueryType());
        assertEquals("跨文档检索", res.getContextLabel());
        assertFact(res, "支付网关设计 · 退款流程", "退款失败后按订单号重试");
        assertTrue(res.getAnswer().contains("在 1 篇文档里找到"));
    }

    private static Map<String, Object> bug(String title, String severity, LocalDate due, boolean blocked) {
        Map<String, Object> t = new HashMap<String, Object>();
        t.put("itemType", "bug");
        t.put("reqId", "P1");
        t.put("boardColumn", "doing");
        t.put("severity", severity);
        t.put("blocked", blocked);
        t.put("title", title);
        if (due != null) {
            t.put("dueDate", due.toString());
        }
        return t;
    }

    private static void assertFact(AiAssistantResponse res, String label, String value) {
        for (AiAssistantFact f : res.getFacts()) {
            if (label.equals(f.getLabel())) {
                assertEquals(value, f.getValue());
                return;
            }
        }
        throw new AssertionError("没有找到指标：" + label);
    }

    private static VersionStatsResponse stats(VersionStatsResponse.VersionStat... versions) {
        VersionStatsResponse res = new VersionStatsResponse();
        res.setVersions(Arrays.asList(versions));
        return res;
    }

    private static VersionStatsResponse.VersionStat version(String id, String name) {
        VersionStatsResponse.VersionStat v = new VersionStatsResponse.VersionStat();
        v.setId(id);
        v.setName(name);
        return v;
    }

    private static Demand demand(String id, String title, String priority, int taskCount, int caseCount,
                                 LocalDate expectDate, String status) {
        Demand d = new Demand();
        d.setId(id);
        d.setTitle(title);
        d.setPriority(priority);
        d.setTaskCount(taskCount);
        d.setCaseCount(caseCount);
        d.setExpectDate(expectDate);
        d.setStatus(status);
        return d;
    }

    private static TestPlanCaseView planCase(String caseId, String demandId, String result, boolean required) {
        TestPlanCaseView c = new TestPlanCaseView();
        c.setId("PC-" + caseId);
        c.setCaseId(caseId);
        c.setDemandId(demandId);
        c.setResult(result);
        c.setRequired(required);
        return c;
    }

    private static TestPlanView plan(String name, String status, int cases, int executed, int passed,
                                     int failed, int blocked, int skipped, int defects) {
        TestPlanView v = new TestPlanView();
        v.setName(name);
        v.setStatus(status);
        v.setCaseCount(cases);
        v.setExecutedCount(executed);
        v.setPassedCount(passed);
        v.setFailedCount(failed);
        v.setBlockedCount(blocked);
        v.setSkippedCount(skipped);
        v.setDefectCount(defects);
        return v;
    }

    private static DevBranch branch(String name, String status, int tasks, int done, String owner) {
        DevBranch b = new DevBranch();
        b.setName(name);
        b.setStatus(status);
        b.setTaskCount(tasks);
        b.setDoneCount(done);
        b.setOwner(owner);
        return b;
    }

    private static ProjectRiskView risk(String title, String reqId, String projectName, boolean high,
                                        boolean reviewOverdue, boolean dueSoon, String status, String owner) {
        ProjectRiskView v = new ProjectRiskView();
        v.setTitle(title);
        v.setReqId(reqId);
        v.setProjectName(projectName);
        v.setHigh(high);
        v.setReviewOverdue(reviewOverdue);
        v.setDueSoon(dueSoon);
        v.setStatus(status);
        v.setOwnerName(owner);
        return v;
    }

    private static ReqProgress project(String id, String name) {
        ReqProgress p = new ReqProgress();
        p.setId(id);
        p.setName(name);
        return p;
    }

    private static BoardColumn column(String id, String name, String rule) {
        BoardColumn c = new BoardColumn();
        c.setId(id);
        c.setName(name);
        c.setProcessingRule(rule);
        return c;
    }

    private static Task task(String id, String reqId, String column, String ownerUserId,
                             LocalDate due, boolean blocked) {
        Task t = new Task();
        t.setId(id);
        t.setWorkspaceId(WS);
        t.setReqId(reqId);
        t.setBoardColumn(column);
        t.setOwnerUserId(ownerUserId);
        t.setDueDate(due);
        t.setBlocked(blocked);
        t.setTitle(id);
        return t;
    }
}

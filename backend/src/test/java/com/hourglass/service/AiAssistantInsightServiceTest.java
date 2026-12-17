package com.hourglass.service;

import com.hourglass.dto.AiAssistantContext;
import com.hourglass.dto.AiAssistantDemandAssignCandidate;
import com.hourglass.dto.AiAssistantDemandAssignSuggestion;
import com.hourglass.dto.AiAssistantDemandGap;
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
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.TaskMapper;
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
import static org.junit.jupiter.api.Assertions.assertFalse;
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
    private final DemandMapper demandMapper = mock(DemandMapper.class);
    private final TaskMapper taskMapper = mock(TaskMapper.class);

    private final AiAssistantInsightService service = new AiAssistantInsightService(
            requirementService, projectAccess, taskQuery, managerService, versionPhaseService,
            deliveryNoteService, versionReleaseService, demandService, activityService, metaCache, userMapper,
            testPlanService, testCaseService, branchService, projectRiskService, reviewService, memberMapper,
            searchService, demandMapper, taskMapper);

    @Test
    void detectRoutesDataQuestionsButNotHowToOrWrites() {
        assertEquals("my_work", service.detect("我这周还有什么没做完？", null));
        assertEquals("project_health", service.detect("哪个项目风险最高？", null));
        assertEquals("team_load", service.detect("谁最忙？", null));
        assertEquals("demand_gaps", service.detect("有哪些需求没排期？", null));
        assertEquals("demand_gaps", service.detect("哪些需求还缺少工作项", null));
        assertEquals("demand_gaps", service.detect("列一下缺少工作项的需求", null));
        assertEquals("demand_gaps", service.detect("哪些需求还没有建工作项？", null));
        assertEquals("test_coverage", service.detect("哪些需求缺少用例", null), "缺少用例仍走覆盖率");
        assertEquals("test_coverage", service.detect("哪些必测需求缺少用例？", null),
                "「缺少用例」也是覆盖率问题");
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

        AiAssistantContext testCase = new AiAssistantContext();
        testCase.setCaseId("C1");
        assertEquals("case_demands", service.detect("这条用例覆盖了哪些需求？", testCase),
                "用例详情问关联需求，不能落成项目覆盖率统计");
        assertEquals("test_coverage", service.detect("这个项目的用例覆盖哪些需求？", testCase),
                "问项目覆盖率不能被当前用例接走");

        assertNull(service.detect("怎么创建工作项？", null), "咨询类走 FAQ");
        assertNull(service.detect("帮我把缺少工作项的需求新建工作项", null), "写动作不能走只读查询");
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
    void demandGapsReturnsStructuredCandidatesWithCreateEligibility() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付网关")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(projectAccess.canWrite(WS, USER, "P1")).thenReturn(true);
        when(projectAccess.canWrite(WS, USER, "P2")).thenReturn(false);

        Demand d1 = demand("D1", "登录埋点", "P0", 0, 0, null, "plan");
        d1.setReqId("P1");
        d1.setVersionId("V1");
        d1.setDeliveryStage("无工作项、无用例、缺少期望日期");
        Demand d2 = demand("D2", "导出报表", "P2", 1, 0, null, "plan");
        d2.setReqId("P1");
        d2.setVersionId("V1");
        Demand d3 = demand("D3", "待评审需求", "P1", 0, 1, null, "review");
        d3.setReqId("P1");
        d3.setVersionId("V1");
        Demand d4 = demand("D4", "只读项目需求", "P1", 0, 1, null, "pass");
        d4.setReqId("P2");
        d4.setVersionId("V1");
        Demand d5 = demand("D5", "已完成需求", "P1", 0, 1, null, "done");
        d5.setReqId("P1");
        d5.setVersionId("V1");
        DemandPage page = new DemandPage();
        page.setItems(Arrays.asList(d1, d2, d3, d4, d5));
        page.setTotal(5);
        when(demandService.page(eq(WS), eq(USER), any(DemandQuery.class))).thenReturn(page);

        AiAssistantResponse res = service.run("demand_gaps", USER, WS, null, "哪些需求还缺少工作项", null);

        assertNotNull(res);
        assertEquals("query", res.getIntent());
        List<AiAssistantDemandGap> rows = res.getDemandGaps();
        assertNotNull(rows);
        assertEquals(5, rows.size());
        AiAssistantDemandGap r1 = rows.get(0);
        assertEquals("D1", r1.getDemandId());
        assertEquals("登录埋点", r1.getTitle());
        assertEquals("P1", r1.getReqId());
        assertEquals("已排期", r1.getStatusName());
        assertEquals("#/demands?demand=D1", r1.getHref());
        assertTrue(r1.isCanCreateTask());
        assertNull(r1.getDisabledReason());
        assertTrue(r1.getGaps().contains("无工作项"));

        assertFalse(rows.get(1).isCanCreateTask());
        assertEquals("已有工作项", rows.get(1).getDisabledReason());
        assertTrue(rows.get(2).isCanCreateTask(), "待评审也可新建工作项");
        assertNull(rows.get(2).getDisabledReason());
        assertFalse(rows.get(3).isCanCreateTask());
        assertEquals("所在项目只读或不可写", rows.get(3).getDisabledReason());
        assertFalse(rows.get(4).isCanCreateTask());
        assertEquals("需求已完成，不能新建工作项", rows.get(4).getDisabledReason());

        assertTrue(res.getAnswer().contains("2 条缺少工作项且你可新建"), res.getAnswer());
        List<AiAssistantDemandGap> snapshot = service.lastDemandGaps(USER, WS);
        assertNotNull(snapshot);
        assertEquals(5, snapshot.size());
        assertEquals("D1", snapshot.get(0).getDemandId());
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
        assertFact(res, "致命 / 严重", "1 / 1 个");
        assertFact(res, "一般 / 轻微", "1 / 0 个");
        assertFact(res, "逾期", "1 个");
        assertFact(res, "被阻塞", "1 个");
        assertFact(res, "支付回调丢失", "致命 · 逾期");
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

    // ==================== 需求适配推荐 ====================

    @Test
    void detectRoutesDemandAssignQuestionsButNotAssignWrites() {
        assertEquals("demand_assign_suggest",
                service.detect("分析一下需求池的需求适合给哪些成员", null));
        assertEquals("demand_assign_suggest", service.detect("哪些成员适合负责这些需求？", null));
        assertEquals("demand_assign_suggest", service.detect("这个需求分配给谁合适", null));
        assertEquals("demand_assign_suggest", service.detect("给这些需求推荐负责人", null));
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setDemandId("D9");
        assertEquals("demand_assign_suggest", service.detect("它适合谁来做？", ctx));
        assertNull(service.detect("把这个需求指派给张三", null), "写操作不能走只读查询");
        assertNull(service.detect("帮我把这条需求分配给李四", null), "写操作不能走只读查询");
        assertNull(service.detect("帮我把缺少工作项的需求新建工作项", null), "新建工作项仍是写操作");
        assertNull(service.detect("今天天气怎么样", null));
    }

    @Test
    void demandAssignSuggestRanksSignalsFiltersByProjectAccessAndLoad() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        Map<String, Object> workload = new HashMap<String, Object>();
        List<Map<String, Object>> wm = new ArrayList<Map<String, Object>>();
        wm.add(workloadRow("U1", 40));
        wm.add(workloadRow("U2", 90));
        wm.add(workloadRow("U3", 20));
        wm.add(workloadRow("U4", 10));
        workload.put("members", wm);
        when(managerService.workload(WS, USER)).thenReturn(workload);
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                member("U1", "张三"), member("U2", "李四"), member("U3", "王五"), member("U4", "赵六")));
        when(projectAccess.canView(WS, "U1", "P1")).thenReturn(true);
        when(projectAccess.canView(WS, "U2", "P1")).thenReturn(true);
        when(projectAccess.canView(WS, "U3", "P1")).thenReturn(true);
        when(projectAccess.canView(WS, "U4", "P1")).thenReturn(false);
        when(metaCache.columns(WS)).thenReturn(Arrays.asList(
                column("C1", "待处理", "backlog"), column("C9", "已完成", "ended")));
        when(taskMapper.selectAllVisible(WS, USER)).thenReturn(Arrays.asList(
                historyTask("T1", "P1", "CAT1", "C9", "U1"),
                historyTask("T2", "P1", "CAT1", "C9", "U1"),
                historyTask("T3", "P1", "CAT1", "C9", "U1")));
        when(demandMapper.selectByWorkspace(WS)).thenReturn(new ArrayList<Demand>());
        Demand d1 = demand("D1", "登录埋点改造", "P0", 0, 0, null, "plan");
        d1.setReqId("P1");
        d1.setCategoryId("CAT1");
        d1.setReviewerUserId("U3");
        d1.setCreatedBy("U2");
        DemandPage page = new DemandPage();
        page.setItems(Arrays.asList(d1));
        when(demandService.page(eq(WS), eq(USER), any(DemandQuery.class))).thenReturn(page);

        AiAssistantResponse res = service.run("demand_assign_suggest", USER, WS, null,
                "分析现在需求池的需求适合给哪些成员", null);

        assertNotNull(res);
        assertEquals("demand_assign_suggest", res.getQueryType());
        assertFact(res, "待适配需求", "1 条");
        assertFact(res, "候选成员", "4 人");
        assertFact(res, "有历史依据推荐", "1 / 1 条");
        List<AiAssistantDemandAssignSuggestion> rows = res.getDemandAssignSuggestions();
        assertEquals(1, rows.size());
        AiAssistantDemandAssignSuggestion row = rows.get(0);
        assertEquals("D1", row.getDemandId());
        assertEquals("项目甲", row.getProjectName());
        assertEquals("#/demands?demand=D1", row.getHref());
        List<AiAssistantDemandAssignCandidate> cands = row.getCandidates();
        assertEquals(3, cands.size(), "无项目权限的 U4 被过滤，最多保留 3 名候选");
        assertEquals("U3", cands.get(0).getUserId());
        assertEquals("demand_reviewer", cands.get(0).getSource());
        assertEquals(0.85, cands.get(0).getConfidence(), 0.001);
        assertFalse(cands.get(0).isLowConfidence());
        assertTrue(cands.get(0).getReason().contains("评审人"));
        assertEquals(Integer.valueOf(20), cands.get(0).getLoadPct());

        assertEquals("U1", cands.get(1).getUserId());
        assertEquals("category_history", cands.get(1).getSource());
        assertEquals(0.8, cands.get(1).getConfidence(), 0.001);
        assertTrue(cands.get(1).getReason().contains("同模块历史工作项 3 个"));
        assertTrue(cands.get(1).getReason().contains("已完成 3 个"));

        assertEquals("U2", cands.get(2).getUserId());
        assertEquals("demand_creator", cands.get(2).getSource());
        assertEquals(0.55, cands.get(2).getConfidence(), 0.001);
        assertTrue(cands.get(2).getReason().contains("创建人"));
        assertTrue(cands.get(2).getReason().contains("当前负载 90% 较高"));

        Map<String, AiAssistantDemandAssignCandidate> prefills =
                service.recommendDemandOwners(WS, USER, Arrays.asList(d1));
        assertNotNull(prefills.get("D1"), "有明确历史依据的头号候选用于草稿预填");
        assertEquals("U3", prefills.get("D1").getUserId());
    }

    @Test
    void demandAssignSuggestFallsBackToLeastLoadedMemberWithoutPrefill() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        Map<String, Object> workload = new HashMap<String, Object>();
        List<Map<String, Object>> wm = new ArrayList<Map<String, Object>>();
        wm.add(workloadRow("U1", 50));
        wm.add(workloadRow("U2", 20));
        workload.put("members", wm);
        when(managerService.workload(WS, USER)).thenReturn(workload);
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                member("U1", "张三"), member("U2", "李四")));
        when(projectAccess.canView(WS, "U1", "P1")).thenReturn(true);
        when(projectAccess.canView(WS, "U2", "P1")).thenReturn(true);
        when(metaCache.columns(WS)).thenReturn(new ArrayList<BoardColumn>());
        when(taskMapper.selectAllVisible(WS, USER)).thenReturn(new ArrayList<Task>());
        when(demandMapper.selectByWorkspace(WS)).thenReturn(new ArrayList<Demand>());
        Demand d2 = demand("D2", "无历史需求", "P2", 0, 0, null, "review");
        d2.setReqId("P1");
        Demand d1 = demand("D1", "另一条需求", "P0", 0, 0, null, "plan");
        d1.setReqId("P1");
        DemandPage page = new DemandPage();
        page.setItems(Arrays.asList(d1, d2));
        when(demandService.page(eq(WS), eq(USER), any(DemandQuery.class))).thenReturn(page);
        when(demandService.getVisible(WS, USER, "D2")).thenReturn(d2);
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setDemandId("D2");

        AiAssistantResponse res = service.run("demand_assign_suggest", USER, WS, ctx,
                "这个需求适合谁？", null);

        assertEquals(1, res.getDemandAssignSuggestions().size());
        AiAssistantDemandAssignSuggestion row = res.getDemandAssignSuggestions().get(0);
        assertEquals("D2", row.getDemandId(), "带上下文时聚焦当前需求");
        List<AiAssistantDemandAssignCandidate> cands = row.getCandidates();
        assertEquals(1, cands.size());
        assertEquals("U2", cands.get(0).getUserId());
        assertEquals("workload", cands.get(0).getSource());
        assertEquals(0.3, cands.get(0).getConfidence(), 0.001);
        assertTrue(cands.get(0).isLowConfidence(), "负载兜底只作参考");
        assertTrue(cands.get(0).getReason().contains("当前负载 20%"));
        assertFact(res, "有历史依据推荐", "0 / 1 条");

        Map<String, AiAssistantDemandAssignCandidate> prefills =
                service.recommendDemandOwners(WS, USER, Arrays.asList(d2));
        assertTrue(prefills.isEmpty(), "低频/兜底候选不预填进草稿");
    }

    @Test
    void demandAssignSuggestUsesSimilarDemandHistoricallyAndFlagsLowConfidence() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                member("U1", "张三"), member("U2", "李四")));
        when(projectAccess.canView(WS, "U1", "P1")).thenReturn(true);
        when(projectAccess.canView(WS, "U2", "P1")).thenReturn(true);
        when(metaCache.columns(WS)).thenReturn(new ArrayList<BoardColumn>());
        when(taskMapper.selectAllVisible(WS, USER)).thenReturn(new ArrayList<Task>());
        Demand d3 = demand("D3", "登录埋点改造", "P1", 0, 0, null, "plan");
        d3.setReqId("P1");
        Demand old = demand("D0", "登录埋点优化", "P1", 3, 0, null, "plan");
        old.setReqId("P1");
        old.setReviewerUserId("U1");
        old.setCreatedBy("U2");
        when(demandMapper.selectByWorkspace(WS)).thenReturn(Arrays.asList(d3, old));
        DemandPage page = new DemandPage();
        page.setItems(Arrays.asList(d3));
        when(demandService.page(eq(WS), eq(USER), any(DemandQuery.class))).thenReturn(page);

        AiAssistantResponse res = service.run("demand_assign_suggest", USER, WS, null,
                "需求适配推荐", null);

        List<AiAssistantDemandAssignCandidate> cands = res.getDemandAssignSuggestions().get(0).getCandidates();
        assertEquals(2, cands.size());
        assertEquals("U1", cands.get(0).getUserId());
        assertEquals("similar_demand", cands.get(0).getSource());
        assertEquals(0.35, cands.get(0).getConfidence(), 0.001);
        assertTrue(cands.get(0).isLowConfidence());
        assertTrue(cands.get(0).getReason().contains("相似需求「登录埋点优化」的评审人"));
        assertEquals("U2", cands.get(1).getUserId());
        assertEquals(0.25, cands.get(1).getConfidence(), 0.001);
        assertTrue(cands.get(1).getReason().contains("创建人"));
        assertTrue(service.recommendDemandOwners(WS, USER, Arrays.asList(d3)).isEmpty(),
                "低置信度候选不自动预填");
    }

    @Test
    void suggestPeopleOwnerFiltersByWriteAccessAndUsesHistory() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                member("U1", "张三"), member("U2", "李四"), member("U3", "王五"), member("U4", "赵六")));
        when(projectAccess.canWrite(WS, "U1", "P1")).thenReturn(true);
        when(projectAccess.canWrite(WS, "U2", "P1")).thenReturn(true);
        when(projectAccess.canWrite(WS, "U3", "P1")).thenReturn(false);
        when(projectAccess.canWrite(WS, "U4", "P1")).thenReturn(true);
        Map<String, Object> workload = new HashMap<String, Object>();
        List<Map<String, Object>> wm = new ArrayList<Map<String, Object>>();
        wm.add(workloadRow("U1", 90));
        wm.add(workloadRow("U2", 20));
        wm.add(workloadRow("U3", 10));
        wm.add(workloadRow("U4", 10));
        workload.put("members", wm);
        when(managerService.workload(WS, USER)).thenReturn(workload);
        when(metaCache.columns(WS)).thenReturn(Arrays.asList(
                column("C1", "待处理", "backlog"), column("C9", "已完成", "ended")));
        when(taskMapper.selectAllVisible(WS, USER)).thenReturn(Arrays.asList(
                historyTask("T1", "P1", "CAT1", "C9", "U1"),
                historyTask("T2", "P1", "CAT1", "C9", "U1"),
                historyTask("T3", "P1", "CAT1", "C9", "U1")));
        when(demandMapper.selectByWorkspace(WS)).thenReturn(new ArrayList<Demand>());

        List<AiAssistantDemandAssignCandidate> list = service.suggestPeople(
                WS, USER, "owner", "登录埋点改造", "P1", "CAT1", null);

        assertNotNull(list);
        boolean hasU3 = list.stream().anyMatch(c -> "U3".equals(c.getUserId()));
        assertFalse(hasU3, "只读权限成员不推荐为可写入的负责人");
        assertEquals(1, list.size(), "无历史信号的成员不硬凑候选");
        assertEquals("U1", list.get(0).getUserId());
        assertEquals("category_history", list.get(0).getSource());
        assertFalse(list.get(0).isLowConfidence());
        assertTrue(list.get(0).getReason().contains("同模块历史工作项 3 个（已完成 3 个）"));
        assertTrue(list.get(0).getReason().contains("当前负载 90% 较高"));
    }

    @Test
    void suggestPeopleReviewerExcludesOperatorAndRequiresWrite() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                member("U1", "张三"), member("U2", "李四"), member("U3", "王五")));
        when(projectAccess.canWrite(WS, "U1", "P1")).thenReturn(true);
        when(projectAccess.canWrite(WS, "U2", "P1")).thenReturn(true);
        when(projectAccess.canWrite(WS, "U3", "P1")).thenReturn(false);
        Map<String, Object> workload = new HashMap<String, Object>();
        List<Map<String, Object>> wm = new ArrayList<Map<String, Object>>();
        wm.add(workloadRow("U1", 10));
        wm.add(workloadRow("U2", 80));
        wm.add(workloadRow("U3", 20));
        workload.put("members", wm);
        when(managerService.workload(WS, USER)).thenReturn(workload);
        when(metaCache.columns(WS)).thenReturn(new ArrayList<BoardColumn>());
        when(taskMapper.selectAllVisible(WS, USER)).thenReturn(new ArrayList<Task>());
        when(demandMapper.selectByWorkspace(WS)).thenReturn(new ArrayList<Demand>());

        List<AiAssistantDemandAssignCandidate> list = service.suggestPeople(
                WS, USER, "reviewer", "登录埋点改造", "P1", null, null);

        assertEquals(1, list.size(), "排除当前操作者与不可写成员");
        assertEquals("U2", list.get(0).getUserId());
        assertEquals("workload", list.get(0).getSource());
        assertTrue(list.get(0).isLowConfidence());
        assertTrue(list.get(0).getReason().contains("当前负载 80%"));
    }

    @Test
    void suggestPeopleExecutorUsesTestAccessInsteadOfWrite() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                member("U1", "张三"), member("U2", "李四"), member("U3", "王五")));
        when(projectAccess.canTest(WS, "U1", "P1")).thenReturn(false);
        when(projectAccess.canTest(WS, "U2", "P1")).thenReturn(true);
        when(projectAccess.canTest(WS, "U3", "P1")).thenReturn(true);
        when(projectAccess.canWrite(WS, "U3", "P1")).thenReturn(false);
        Map<String, Object> workload = new HashMap<String, Object>();
        List<Map<String, Object>> wm = new ArrayList<Map<String, Object>>();
        wm.add(workloadRow("U1", 10));
        wm.add(workloadRow("U2", 20));
        wm.add(workloadRow("U3", 30));
        workload.put("members", wm);
        when(managerService.workload(WS, USER)).thenReturn(workload);
        when(metaCache.columns(WS)).thenReturn(Arrays.asList(
                column("C1", "待处理", "backlog"), column("C9", "已完成", "ended")));
        when(taskMapper.selectAllVisible(WS, USER)).thenReturn(Arrays.asList(
                historyTask("T1", "P1", "CAT1", "C9", "U2"),
                historyTask("T2", "P1", "CAT1", "C9", "U3")));
        when(demandMapper.selectByWorkspace(WS)).thenReturn(new ArrayList<Demand>());

        List<AiAssistantDemandAssignCandidate> list = service.suggestPeople(
                WS, USER, "executor", "回归测试执行", "P1", null, null);

        assertNotNull(list);
        assertFalse(list.stream().anyMatch(c -> "U1".equals(c.getUserId())), "不可测试成员不推荐为执行人");
        assertTrue(list.stream().anyMatch(c -> "U2".equals(c.getUserId())));
        assertTrue(list.stream().anyMatch(c -> "U3".equals(c.getUserId())), "可测试但不可写成员仍可推荐为执行人");
    }

    @Test
    void suggestPeopleWatcherAllowsViewOnlyMembers() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                member("U1", "张三"), member("U2", "李四"), member("U3", "王五")));
        when(projectAccess.canView(WS, "U1", "P1")).thenReturn(true);
        when(projectAccess.canView(WS, "U2", "P1")).thenReturn(false);
        when(projectAccess.canView(WS, "U3", "P1")).thenReturn(true);
        Map<String, Object> workload = new HashMap<String, Object>();
        List<Map<String, Object>> wm = new ArrayList<Map<String, Object>>();
        wm.add(workloadRow("U1", 20));
        wm.add(workloadRow("U2", 10));
        wm.add(workloadRow("U3", 60));
        workload.put("members", wm);
        when(managerService.workload(WS, USER)).thenReturn(workload);
        when(metaCache.columns(WS)).thenReturn(new ArrayList<BoardColumn>());
        when(taskMapper.selectAllVisible(WS, USER)).thenReturn(new ArrayList<Task>());
        when(demandMapper.selectByWorkspace(WS)).thenReturn(new ArrayList<Demand>());

        List<AiAssistantDemandAssignCandidate> list = service.suggestPeople(
                WS, USER, "watcher", "", "P1", null, null);

        assertEquals(1, list.size(), "只推荐对项目可见的成员");
        assertEquals("U1", list.get(0).getUserId());
        assertEquals("workload", list.get(0).getSource());
        assertTrue(list.get(0).getReason().contains("当前负载 20%"));
    }

    private static Map<String, Object> workloadRow(String userId, int pct) {
        Map<String, Object> row = new HashMap<String, Object>();
        row.put("userId", userId);
        row.put("loadPct", pct);
        row.put("overloaded", pct >= 100);
        return row;
    }

    private static AppUser member(String id, String name) {
        AppUser u = new AppUser();
        u.setId(id);
        u.setUsername("user" + id);
        u.setDisplayName(name);
        return u;
    }

    private static Task historyTask(String id, String reqId, String categoryId, String column, String owner) {
        Task t = new Task();
        t.setId(id);
        t.setWorkspaceId(WS);
        t.setReqId(reqId);
        t.setCategoryId(categoryId);
        t.setBoardColumn(column);
        t.setOwnerUserId(owner);
        t.setTitle(id);
        return t;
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

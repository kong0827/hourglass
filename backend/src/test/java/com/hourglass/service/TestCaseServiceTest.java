package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.LoginUser;
import com.hourglass.dto.CaseDefectRequest;
import com.hourglass.dto.CaseRunRequest;
import com.hourglass.dto.CaseStatsView;
import com.hourglass.dto.CaseEffectivenessView;
import com.hourglass.dto.TestCaseSaveRequest;
import com.hourglass.dto.TestCaseView;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.TestCaseRun;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.TestCaseRunMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TestCaseServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String REQ = "R1";

    private final TestCaseMapper cases = mock(TestCaseMapper.class);
    private final TestCaseRunMapper runs = mock(TestCaseRunMapper.class);
    private final TaskCommandService taskCommand = mock(TaskCommandService.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final AttachmentService attachments = mock(AttachmentService.class);
    private final com.hourglass.mapper.AttachmentMapper attachmentMapper =
            mock(com.hourglass.mapper.AttachmentMapper.class);
    private final com.hourglass.mapper.TestPlanCaseMapper planCases = mock(com.hourglass.mapper.TestPlanCaseMapper.class);
    private final com.hourglass.mapper.TestPlanMapper plans = mock(com.hourglass.mapper.TestPlanMapper.class);
    private final AuditService auditService = mock(AuditService.class);
    private final com.hourglass.mapper.TestCaseTaskMapper caseTasks = mock(com.hourglass.mapper.TestCaseTaskMapper.class);
    private final com.hourglass.mapper.TaskMapper tasks = mock(com.hourglass.mapper.TaskMapper.class);
    private final com.hourglass.mapper.DemandMapper demands = mock(com.hourglass.mapper.DemandMapper.class);
    private final com.hourglass.mapper.WorkspaceMemberMapper members = mock(com.hourglass.mapper.WorkspaceMemberMapper.class);
    private final com.hourglass.mapper.TestModuleMapper modules = mock(com.hourglass.mapper.TestModuleMapper.class);
    private final List<AiAgentBusinessEvent> events = new ArrayList<AiAgentBusinessEvent>();
    private final TestCaseService service =
            new TestCaseService(cases, runs, taskCommand, access, reqs,
                    demands, modules,
                    attachmentMapper, attachments,
                    plans,
                    planCases, auditService, mock(NumberSeqService.class),
                    caseTasks, tasks, members,
                    new TestModuleService(new CategoryService(
                            mock(com.hourglass.mapper.CategoryMapper.class),
                            mock(com.hourglass.mapper.RequirementMapper.class),
                            mock(ActivityService.class), mock(DeletionTraceService.class),
                            mock(ProjectAccessService.class), mock(ReleasePermissionService.class),
                            mock(WorkspaceMetaCache.class),
                            mock(com.hourglass.mapper.TestCaseMapper.class),
                            mock(com.hourglass.mapper.CaseSetMapper.class)), auditService),
                    mock(com.hourglass.mapper.CaseSetMapper.class), mock(DemandCompletionService.class),
                    mock(com.hourglass.mapper.CaseCommentMapper.class));

    @BeforeEach
    void setUp() {
        events.clear();
        service.setEventPublisher(e -> events.add((AiAgentBusinessEvent) e));
        when(reqs.selectById(REQ)).thenReturn(requirement(WS));
        LoginUser user = new LoginUser(USER, "u1", "x", "我", "user");
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities()));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void movingCaseToAnotherProjectIsBlockedWhileInOpenPlan() {
        TestCase c = new TestCase();
        c.setId("C1");
        c.setWorkspaceId(WS);
        c.setReqId(REQ);
        c.setTitle("登录");
        when(cases.selectById("C1")).thenReturn(c);
        when(reqs.selectById("R2")).thenReturn(requirement(WS));
        when(planCases.selectOpenPlanNamesByCase(WS, "C1")).thenReturn(java.util.Collections.singletonList("v1.2 回归"));
        com.hourglass.dto.TestCaseSaveRequest req = new com.hourglass.dto.TestCaseSaveRequest();
        req.setReqId("R2");
        req.setTitle("登录");
        AppException ex = assertThrows(AppException.class, () -> service.update(USER, WS, "C1", req));
        org.junit.jupiter.api.Assertions.assertTrue(ex.getMessage().contains("v1.2 回归"));
        verify(cases, never()).update(any(TestCase.class));
    }

    private static Requirement requirement(String wsId) {
        Requirement r = new Requirement();
        r.setId(REQ);
        r.setWorkspaceId(wsId);
        return r;
    }

    private static TestCaseSaveRequest saveRequest(String title) {
        TestCaseSaveRequest req = new TestCaseSaveRequest();
        req.setReqId(REQ);
        req.setTitle(title);
        return req;
    }

    private static TestCaseSaveRequest.StepItem step(String action, String expected) {
        TestCaseSaveRequest.StepItem item = new TestCaseSaveRequest.StepItem();
        item.setAction(action);
        item.setExpected(expected);
        return item;
    }

    private static TestCase existing(String id, String latestStatus) {
        TestCase c = new TestCase();
        c.setId(id);
        c.setWorkspaceId(WS);
        c.setReqId(REQ);
        c.setTitle("登录用例");
        c.setLatestStatus(latestStatus);
        return c;
    }

    /* ---------- 项目校验 ---------- */

    @Test
    void createRejectsMissingProject() {
        TestCaseSaveRequest req = saveRequest("标题");
        req.setReqId("  ");
        AppException error = assertThrows(AppException.class, () -> service.create(USER, WS, req));
        assertEquals(400, error.getCode());
        verify(cases, never()).insert(any(TestCase.class));
    }

    @Test
    void createRejectsUnknownOrCrossWorkspaceProject() {
        TestCaseSaveRequest req = saveRequest("标题");
        when(reqs.selectById("R9")).thenReturn(null);
        AppException missing = assertThrows(AppException.class,
                () -> service.create(USER, WS, saveRequestWithReq("R9")));
        assertEquals(400, missing.getCode());

        Requirement foreign = new Requirement();
        foreign.setId("R2");
        foreign.setWorkspaceId("W2");
        when(reqs.selectById("R2")).thenReturn(foreign);
        AppException cross = assertThrows(AppException.class,
                () -> service.create(USER, WS, saveRequestWithReq("R2")));
        assertEquals(400, cross.getCode());
        verify(cases, never()).insert(any(TestCase.class));
    }

    private static TestCaseSaveRequest saveRequestWithReq(String reqId) {
        TestCaseSaveRequest req = saveRequest("标题");
        req.setReqId(reqId);
        return req;
    }

    /* ---------- 用例—工作项关联 ---------- */

    @Test
    void taskLinksMustBelongToCasePrimaryDemand() {
        TestCase c = existing("C1", null);
        c.setDemandId("D1");
        when(cases.selectById("C1")).thenReturn(c);
        com.hourglass.entity.Demand demand = new com.hourglass.entity.Demand();
        demand.setId("D1");
        demand.setWorkspaceId(WS);
        demand.setReqId(REQ);
        when(demands.selectById("D1")).thenReturn(demand);
        Task foreign = new Task();
        foreign.setId("T9");
        foreign.setWorkspaceId(WS);
        foreign.setReqId(REQ);
        foreign.setDemandId("D2");
        foreign.setTitle("另一个需求的工作项");
        when(tasks.selectById("T9")).thenReturn(foreign);
        TestCaseSaveRequest req = saveRequest("登录");
        req.setDemandId("D1");
        req.setTaskIds(Collections.singletonList("T9"));
        AppException ex = assertThrows(AppException.class, () -> service.update(USER, WS, "C1", req));
        assertTrue(ex.getMessage().contains("不属于用例主需求"));
        verify(caseTasks, never()).insert(any(com.hourglass.entity.TestCaseTask.class));
    }

    @Test
    void taskLinksRequirePrimaryDemand() {
        TestCase c = existing("C1", null);
        when(cases.selectById("C1")).thenReturn(c);
        TestCaseSaveRequest req = saveRequest("登录");
        req.setTaskIds(Collections.singletonList("T9"));
        AppException ex = assertThrows(AppException.class, () -> service.update(USER, WS, "C1", req));
        assertTrue(ex.getMessage().contains("请先关联主需求"));
    }

    /* ---------- 创建与步骤清洗 ---------- */

    @Test
    void createSerializesStepsSkippingEmptyRows() {
        TestCaseSaveRequest req = saveRequest("登录用例");
        req.setPrecondition("已有账号");
        req.setSteps(Arrays.asList(
                step("打开登录页", "页面正常显示"),
                step("  ", "  "),
                step("输入账号密码", "  "),
                step("点击登录", "进入首页")));
        when(cases.selectById(anyString())).thenReturn(existing("C1", null));

        service.create(USER, WS, req);

        ArgumentCaptor<TestCase> captor = ArgumentCaptor.forClass(TestCase.class);
        verify(cases).insert(captor.capture());
        TestCase saved = captor.getValue();
        assertEquals("登录用例", saved.getTitle());
        assertEquals("已有账号", saved.getPrecondition());
        assertEquals(REQ, saved.getReqId());
        assertTrue(saved.getId().startsWith("C"));
        String json = saved.getSteps();
        assertTrue(json.contains("\"action\":\"打开登录页\""));
        assertTrue(json.contains("\"expected\":\"进入首页\""));
        assertTrue(json.indexOf("打开登录页") < json.indexOf("点击登录"));
        /* 全空行被去掉：预期为空的步骤保留 expected:null */
        assertTrue(json.contains("\"expected\":null"));
    }

    @Test
    void createRejectsStepWithExpectedButNoAction() {
        TestCaseSaveRequest req = saveRequest("登录用例");
        req.setSteps(Collections.singletonList(step("  ", "应有结果")));
        AppException error = assertThrows(AppException.class, () -> service.create(USER, WS, req));
        assertEquals(400, error.getCode());
        assertTrue(error.getMessage().contains("操作内容"));
    }

    /* ---------- 查询 ---------- */

    @Test
    void listParsesStepsJsonAndClearsRawField() {
        TestCaseView row = new TestCaseView();
        row.setId("C1");
        row.setTitle("登录用例");
        row.setStepsJson("[{\"action\":\"打开登录页\",\"expected\":\"显示\"}]");
        when(cases.selectViewByReq(WS, REQ)).thenReturn(Collections.singletonList(row));

        List<TestCaseView> result = service.list(WS, USER, REQ);

        assertEquals(1, result.size());
        assertEquals(1, result.get(0).getSteps().size());
        assertEquals("打开登录页", result.get(0).getSteps().get(0).get("action"));
        assertNull(result.get(0).getStepsJson());
        verify(access).assertView(WS, USER, REQ);
    }

    @Test
    void versionsDerivesFromTasksAfterVisibilityCheck() {
        TestCase c = new TestCase();
        c.setId("C1");
        c.setWorkspaceId(WS);
        c.setReqId(REQ);
        when(cases.selectById("C1")).thenReturn(c);
        com.hourglass.dto.CaseVersionRow row = new com.hourglass.dto.CaseVersionRow();
        row.setVersionId("V1");
        row.setVersionName("1.2.0");
        when(cases.selectVersionsByCase(WS, "C1")).thenReturn(Collections.singletonList(row));

        List<com.hourglass.dto.CaseVersionRow> result = service.versions(WS, USER, "C1");

        assertEquals(1, result.size());
        assertEquals("V1", result.get(0).getVersionId());
        verify(access).assertView(WS, USER, REQ);
        verify(cases).selectVersionsByCase(WS, "C1");
    }

    @Test
    void versionsRejectsInvisibleCase() {
        TestCase c = new TestCase();
        c.setId("C1");
        c.setWorkspaceId(WS);
        c.setReqId(REQ);
        when(cases.selectById("C1")).thenReturn(c);
        org.mockito.Mockito.doThrow(new AppException(403, "无权访问"))
                .when(access).assertView(WS, USER, REQ);

        assertThrows(AppException.class, () -> service.versions(WS, USER, "C1"));
        verify(cases, never()).selectVersionsByCase(anyString(), anyString());
    }

    @Test
    void statsCountsStatusesAndDerivesUntested() {
        when(cases.countByReq(WS, REQ)).thenReturn(6);
        List<Map<String, Object>> groups = new ArrayList<Map<String, Object>>();
        groups.add(statusRow("passed", 3));
        groups.add(statusRow("failed", 1));
        groups.add(statusRow("blocked", 1));
        groups.add(statusRow("legacy", 1));
        when(cases.countGroupByStatus(WS, REQ)).thenReturn(groups);

        CaseStatsView stats = service.stats(WS, USER, REQ);

        assertEquals(6, stats.getTotal());
        assertEquals(3, stats.getPassed());
        assertEquals(1, stats.getFailed());
        assertEquals(1, stats.getBlocked());
        assertEquals(1, stats.getUntested());
    }

    @Test
    void statsIncludesExecutionSpanAndStale30() {
        when(cases.countByReq(WS, REQ)).thenReturn(4);
        when(cases.countGroupByStatus(WS, REQ)).thenAnswer(inv -> {
            List<Map<String, Object>> groups = new ArrayList<Map<String, Object>>();
            groups.add(statusRow("passed", 2));
            groups.add(statusRow("failed", 2));
            return groups;
        });
        Map<String, Object> span = new HashMap<String, Object>();
        span.put("min_at", java.sql.Timestamp.valueOf("2026-08-12 09:00:00"));
        span.put("max_at", java.sql.Timestamp.valueOf("2026-12-06 20:14:00"));
        span.put("stale30", 1);
        when(cases.selectLatestSpan(WS, REQ)).thenReturn(span);

        CaseStatsView stats = service.stats(WS, USER, REQ);

        assertEquals(java.time.LocalDateTime.of(2026, 8, 12, 9, 0), stats.getLatestAtMin());
        assertEquals(java.time.LocalDateTime.of(2026, 12, 6, 20, 14), stats.getLatestAtMax());
        assertEquals(1, stats.getStale30());
    }

    private static Map<String, Object> statusRow(String status, int count) {
        Map<String, Object> row = new HashMap<String, Object>();
        row.put("status", status);
        row.put("cnt", count);
        return row;
    }

    @Test
    void effectivenessCombinesStatsWithBugYieldAndStale() {
        when(cases.countByReq(WS, REQ)).thenReturn(10);
        List<Map<String, Object>> groups = new ArrayList<Map<String, Object>>();
        groups.add(statusRow("passed", 4));
        groups.add(statusRow("failed", 2));
        groups.add(statusRow("blocked", 1));
        groups.add(statusRow("skipped", 1));
        when(cases.countGroupByStatus(WS, REQ)).thenReturn(groups);
        Map<String, Object> eff = new HashMap<String, Object>();
        eff.put("bug_runs", 5);
        eff.put("case_with_bug", 3);
        eff.put("stale", 2);
        when(cases.selectEffectiveness(WS, REQ)).thenReturn(eff);

        CaseEffectivenessView v = service.effectiveness(WS, USER, REQ);

        assertEquals(10, v.getTotal());
        assertEquals(4, v.getPassed());
        assertEquals(2, v.getFailed());
        assertEquals(1, v.getBlocked());
        assertEquals(1, v.getSkipped());
        assertEquals(2, v.getUntested());
        assertEquals(8, v.getExecuted());
        assertEquals(5, v.getBugRuns());
        assertEquals(3, v.getCaseWithBug());
        assertEquals(2, v.getStale());
        verify(access).assertView(WS, USER, REQ);
    }

    @Test
    void getRejectsForeignWorkspace() {
        TestCase foreign = existing("C9", null);
        foreign.setWorkspaceId("W2");
        when(cases.selectById("C9")).thenReturn(foreign);
        AppException error = assertThrows(AppException.class, () -> service.get(WS, "C9"));
        assertEquals(404, error.getCode());
    }

    /* ---------- 执行标记 ---------- */

    @Test
    void runAppendsRunRowAndRefreshesLatest() {
        when(cases.selectById("C1")).thenReturn(existing("C1", null), existing("C1", "failed"));
        CaseRunRequest req = new CaseRunRequest();
        req.setStatus("failed");
        req.setNote("  密码框报错  ");

        service.run(USER, WS, "C1", req);

        ArgumentCaptor<TestCaseRun> captor = ArgumentCaptor.forClass(TestCaseRun.class);
        verify(runs).insert(captor.capture());
        TestCaseRun run = captor.getValue();
        assertTrue(run.getId().startsWith("R"));
        assertEquals("C1", run.getCaseId());
        assertEquals(WS, run.getWorkspaceId());
        assertEquals("failed", run.getStatus());
        assertEquals("密码框报错", run.getNote());
        assertEquals("我", run.getExecutedBy());
        assertEquals(USER, run.getExecutedByUserId());
        verify(cases).updateLatest(WS, "C1", "failed", "密码框报错", "我", USER);
    }

    @Test
    void runWithPlanWritesPlanCaseResultAndFlipsDraft() {
        when(cases.selectById("C1")).thenReturn(existing("C1", null));
        com.hourglass.entity.TestPlan plan = new com.hourglass.entity.TestPlan();
        plan.setId("P1");
        plan.setWorkspaceId(WS);
        plan.setStatus("draft");
        when(plans.selectById("P1")).thenReturn(plan);
        CaseRunRequest req = new CaseRunRequest();
        req.setStatus("passed");

        service.run(USER, WS, "C1", req, "P1");

        verify(planCases).updateResult("P1", "C1", "passed", null, "我", USER);
        verify(plans).updateStatus("P1", "running");
        assertTrue(events.isEmpty());
    }

    @Test
    void runFailedPublishesTestFailedEventForCaseProject() {
        when(cases.selectById("C1")).thenReturn(existing("C1", null), existing("C1", "failed"));
        CaseRunRequest req = new CaseRunRequest();
        req.setStatus("failed");

        service.run(USER, WS, "C1", req);

        assertEquals(1, events.size());
        assertEquals("test.failed", events.get(0).getType());
        assertEquals(REQ, events.get(0).getProjectId());
        assertEquals(WS, events.get(0).getWorkspaceId());
    }

    @Test
    void runWithPlanRejectsDonePlan() {
        when(cases.selectById("C1")).thenReturn(existing("C1", null));
        com.hourglass.entity.TestPlan plan = new com.hourglass.entity.TestPlan();
        plan.setId("P1");
        plan.setWorkspaceId(WS);
        plan.setStatus("done");
        when(plans.selectById("P1")).thenReturn(plan);
        CaseRunRequest req = new CaseRunRequest();
        req.setStatus("passed");

        AppException ex = assertThrows(AppException.class, () -> service.run(USER, WS, "C1", req, "P1"));
        assertTrue(ex.getMessage().contains("已完成"));
        verify(planCases, never()).updateResult(anyString(), anyString(), anyString(), any(), anyString(), anyString());
    }

    @Test
    void createRecordsCreatorDistinctFromExecutor() {
        when(cases.selectById(anyString())).thenReturn(existing("C1", null));
        service.create(USER, WS, saveRequest("登录用例"));
        ArgumentCaptor<TestCase> captor = ArgumentCaptor.forClass(TestCase.class);
        verify(cases).insert(captor.capture());
        assertEquals("我", captor.getValue().getCreatedBy());
        assertEquals(USER, captor.getValue().getCreatedByUserId());
    }

    @Test
    void runRecordsEnvironmentAndProxyExecutor() {
        when(cases.selectById("C1")).thenReturn(existing("C1", null));
        com.hourglass.entity.WorkspaceMember m = new com.hourglass.entity.WorkspaceMember();
        m.setUserId("U2");
        m.setDisplayName("张三");
        when(members.selectByWorkspace(WS)).thenReturn(Collections.singletonList(m));
        CaseRunRequest req = new CaseRunRequest();
        req.setStatus("failed");
        req.setEnvironment("  Chrome 120 / Win11  ");
        req.setExecutedByUserId("U2");

        service.run(USER, WS, "C1", req);

        ArgumentCaptor<TestCaseRun> captor = ArgumentCaptor.forClass(TestCaseRun.class);
        verify(runs).insert(captor.capture());
        TestCaseRun run = captor.getValue();
        assertEquals("Chrome 120 / Win11", run.getEnvironment());
        assertEquals("张三", run.getExecutedBy());
        assertEquals("U2", run.getExecutedByUserId());
        verify(cases).updateLatest(WS, "C1", "failed", null, "张三", "U2");
    }

    @Test
    void runRejectsExecutorOutsideWorkspace() {
        when(cases.selectById("C1")).thenReturn(existing("C1", null));
        when(members.selectByWorkspace(WS)).thenReturn(Collections.<com.hourglass.entity.WorkspaceMember>emptyList());
        CaseRunRequest req = new CaseRunRequest();
        req.setStatus("passed");
        req.setExecutedByUserId("U9");
        AppException error = assertThrows(AppException.class, () -> service.run(USER, WS, "C1", req));
        assertEquals(400, error.getCode());
        assertTrue(error.getMessage().contains("空间成员"));
        verify(runs, never()).insert(any(TestCaseRun.class));
    }

    @Test
    void runDetailReturnsSelectedRunAndItsEvidence() {
        when(cases.selectById("C1")).thenReturn(existing("C1", "passed"));
        TestCaseRun run = new TestCaseRun();
        run.setId("R1");
        run.setCaseId("C1");
        run.setWorkspaceId(WS);
        run.setStatus("failed");
        run.setNote("历史失败备注");
        run.setEnvironment("Chrome 120");
        run.setBugTaskId("T1");
        run.setExecutedBy("我");
        run.setStepResults("[{\"idx\":1,\"status\":\"failed\",\"note\":\"报错\"}]");
        when(runs.selectById("R1")).thenReturn(run);
        com.hourglass.entity.Attachment evidence = new com.hourglass.entity.Attachment();
        evidence.setId("A1");
        evidence.setTargetId("R1");
        evidence.setFilename("failure.png");
        when(attachmentMapper.selectByTargets(WS, AttachmentService.KIND_CASE_RUN,
                Collections.singletonList("R1"))).thenReturn(Collections.singletonList(evidence));

        com.hourglass.dto.CaseRunView view = service.runDetail(WS, USER, "C1", "R1");

        assertEquals("R1", view.getId());
        assertEquals("failed", view.getStatus());
        assertEquals("历史失败备注", view.getNote());
        assertEquals("Chrome 120", view.getEnvironment());
        assertEquals("T1", view.getBugTaskId());
        assertEquals(1, view.getStepResults().size());
        assertEquals("failure.png", view.getAttachments().get(0).getFilename());
        verify(access).assertView(WS, USER, REQ);
    }

    @Test
    void runDetailRejectsRunOutsideSelectedCase() {
        when(cases.selectById("C1")).thenReturn(existing("C1", "failed"));
        TestCaseRun run = new TestCaseRun();
        run.setId("R9");
        run.setCaseId("C2");
        run.setWorkspaceId(WS);
        when(runs.selectById("R9")).thenReturn(run);

        AppException error = assertThrows(AppException.class,
                () -> service.runDetail(WS, USER, "C1", "R9"));

        assertEquals(404, error.getCode());
        verify(attachmentMapper, never()).selectByTargets(anyString(), anyString(), any());
    }

    /* ---------- 逐步勾选 ---------- */

    private static com.hourglass.dto.CaseRunStepResult stepResult(int idx, String status, String note) {
        com.hourglass.dto.CaseRunStepResult s = new com.hourglass.dto.CaseRunStepResult();
        s.setIdx(idx);
        s.setStatus(status);
        s.setNote(note);
        return s;
    }

    private static TestCase caseWithSteps(String id, int n) {
        TestCase c = existing(id, null);
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < n; i++) {
            if (i > 0) {
                sb.append(",");
            }
            sb.append("{\"action\":\"操作").append(i + 1).append("\",\"expected\":\"预期").append(i + 1).append("\"}");
        }
        c.setSteps(sb.append("]").toString());
        return c;
    }

    @Test
    void runWithStepResultsDerivesFailedAndStoresJson() {
        when(cases.selectById("C1")).thenReturn(caseWithSteps("C1", 3));
        CaseRunRequest req = new CaseRunRequest();
        req.setStatus("passed"); // 与步骤推导冲突时以步骤为准
        req.setStepResults(java.util.Arrays.asList(
                stepResult(1, "passed", null),
                stepResult(2, "failed", "密码框报错"),
                stepResult(3, "passed", null)));

        service.run(USER, WS, "C1", req);

        ArgumentCaptor<TestCaseRun> captor = ArgumentCaptor.forClass(TestCaseRun.class);
        verify(runs).insert(captor.capture());
        TestCaseRun run = captor.getValue();
        assertEquals("failed", run.getStatus());
        assertTrue(run.getStepResults().contains("\"idx\":2"));
        assertTrue(run.getStepResults().contains("密码框报错"));
        verify(cases).updateLatest(WS, "C1", "failed", null, "我", USER);
    }

    @Test
    void runWithStepResultsDerivesBlockedWhenNoFailed() {
        when(cases.selectById("C1")).thenReturn(caseWithSteps("C1", 2));
        CaseRunRequest req = new CaseRunRequest();
        req.setStatus("passed");
        req.setStepResults(java.util.Arrays.asList(
                stepResult(1, "blocked", "依赖服务未部署"),
                stepResult(2, "passed", null)));

        service.run(USER, WS, "C1", req);

        ArgumentCaptor<TestCaseRun> captor = ArgumentCaptor.forClass(TestCaseRun.class);
        verify(runs).insert(captor.capture());
        assertEquals("blocked", captor.getValue().getStatus());
        verify(cases).updateLatest(WS, "C1", "blocked", null, "我", USER);
    }

    @Test
    void runRejectsStepResultsWithoutCaseSteps() {
        when(cases.selectById("C1")).thenReturn(existing("C1", null));
        CaseRunRequest req = new CaseRunRequest();
        req.setStatus("failed");
        req.setStepResults(java.util.Collections.singletonList(stepResult(1, "failed", null)));
        AppException error = assertThrows(AppException.class, () -> service.run(USER, WS, "C1", req));
        assertEquals(400, error.getCode());
        verify(runs, never()).insert(any(TestCaseRun.class));
    }

    @Test
    void runRejectsStepResultsIdxOutOfRange() {
        when(cases.selectById("C1")).thenReturn(caseWithSteps("C1", 2));
        CaseRunRequest req = new CaseRunRequest();
        req.setStatus("failed");
        req.setStepResults(java.util.Collections.singletonList(stepResult(3, "failed", null)));
        AppException error = assertThrows(AppException.class, () -> service.run(USER, WS, "C1", req));
        assertEquals(400, error.getCode());
        verify(runs, never()).insert(any(TestCaseRun.class));
    }

    @Test
    void fileDefectDescriptionIncludesFailedStepsFromRun() {
        TestCase c = existing("C1", "failed");
        c.setSteps("[{\"action\":\"输入错误密码\",\"expected\":\"提示错误\"},{\"action\":\"连续五次\",\"expected\":\"锁定账号\"}]");
        when(cases.selectById("C1")).thenReturn(c);
        Task task = new Task();
        task.setId("T1");
        when(taskCommand.create(eq(USER), eq(WS), any())).thenReturn(task);
        TestCaseRun latest = new TestCaseRun();
        latest.setId("R1");
        latest.setCaseId("C1");
        latest.setWorkspaceId(WS);
        latest.setStatus("failed");
        latest.setStepResults("[{\"idx\":2,\"status\":\"failed\",\"note\":\"未出现锁定提示\"}]");
        when(runs.selectByIdForUpdate("R1")).thenReturn(latest);

        CaseDefectRequest req = new CaseDefectRequest();
        req.setRunId("R1");
        req.setSeverity("major");
        service.fileDefect(USER, WS, "C1", req);

        ArgumentCaptor<com.hourglass.dto.TaskSaveRequest> captor =
                ArgumentCaptor.forClass(com.hourglass.dto.TaskSaveRequest.class);
        verify(taskCommand).create(eq(USER), eq(WS), captor.capture());
        String desc = captor.getValue().getDescription();
        assertTrue(desc.contains("未通过步骤"));
        assertTrue(desc.contains("第 2 步 连续五次"));
        assertTrue(desc.contains("未出现锁定提示"));
    }

    /* ---------- 失败转缺陷 ---------- */

    @Test
    void fileDefectRejectsWhenSelectedRunIsNotFailed() {
        when(cases.selectById("C1")).thenReturn(existing("C1", "failed"));
        TestCaseRun run = new TestCaseRun();
        run.setId("R1");
        run.setCaseId("C1");
        run.setWorkspaceId(WS);
        run.setStatus("passed");
        when(runs.selectByIdForUpdate("R1")).thenReturn(run);
        CaseDefectRequest req = new CaseDefectRequest();
        req.setRunId("R1");
        req.setSeverity("major");
        AppException error = assertThrows(AppException.class, () -> service.fileDefect(USER, WS, "C1", req));
        assertEquals(400, error.getCode());
        verify(taskCommand, never()).create(anyString(), anyString(), any());
    }

    @Test
    void fileDefectCreatesBugTaskAndLinksBackToCaseAndRun() {
        TestCase c = existing("C1", "failed");
        c.setPrecondition("已有账号");
        c.setSteps("[{\"action\":\"点击登录\",\"expected\":\"进入首页\"}]");
        c.setLatestNote("点击后无响应");
        when(cases.selectById("C1")).thenReturn(c);

        Task task = new Task();
        task.setId("T1");
        when(taskCommand.create(eq(USER), eq(WS), any())).thenReturn(task);

        TestCaseRun latest = new TestCaseRun();
        latest.setId("R1");
        latest.setCaseId("C1");
        latest.setWorkspaceId(WS);
        latest.setStatus("failed");
        latest.setNote("点击后无响应");
        when(runs.selectByIdForUpdate("R1")).thenReturn(latest);

        CaseDefectRequest req = new CaseDefectRequest();
        req.setRunId("R1");
        req.setSeverity("major");
        req.setEnvironment("Chrome");
        req.setFoundVersionId("V-1.2");

        Task result = service.fileDefect(USER, WS, "C1", req);

        assertEquals("T1", result.getId());
        ArgumentCaptor<com.hourglass.dto.TaskSaveRequest> captor =
                ArgumentCaptor.forClass(com.hourglass.dto.TaskSaveRequest.class);
        verify(taskCommand).create(eq(USER), eq(WS), captor.capture());
        com.hourglass.dto.TaskSaveRequest tReq = captor.getValue();
        assertEquals("bug", tReq.getItemType());
        assertEquals("major", tReq.getSeverity());
        assertEquals("Chrome", tReq.getEnvironment());
        assertEquals("V-1.2", tReq.getFoundVersionId());
        assertEquals(REQ, tReq.getReqId());
        assertEquals("登录用例", tReq.getTitle());
        String desc = tReq.getDescription();
        assertTrue(desc.contains("前置条件：\n已有账号"));
        assertTrue(desc.contains("1. 点击登录（预期：进入首页）"));
        assertTrue(desc.contains("失败备注：点击后无响应"));
        verify(cases).updateLatestBug(WS, "C1", "T1");
        verify(runs).updateBugTask("R1", "T1");
    }

    private static com.hourglass.entity.WorkspaceMember member(String id, String role) {
        com.hourglass.entity.WorkspaceMember m = new com.hourglass.entity.WorkspaceMember();
        m.setWorkspaceId(WS);
        m.setUserId(id);
        m.setRole(role);
        return m;
    }

    private void stubFailedRun() {
        TestCase c = existing("C1", "failed");
        when(cases.selectById("C1")).thenReturn(c);
        TestCaseRun run = new TestCaseRun();
        run.setId("R1");
        run.setCaseId("C1");
        run.setWorkspaceId(WS);
        run.setStatus("failed");
        when(runs.selectByIdForUpdate("R1")).thenReturn(run);
        Task task = new Task();
        task.setId("T1");
        when(taskCommand.create(eq(USER), eq(WS), any())).thenReturn(task);
    }

    @Test
    void fileDefectWritesChosenOwnerWhenApprovable() {
        stubFailedRun();
        when(members.selectMember(WS, "U2")).thenReturn(member("U2", "member"));
        when(access.canView(WS, "U2", REQ)).thenReturn(true);
        CaseDefectRequest req = new CaseDefectRequest();
        req.setRunId("R1");
        req.setSeverity("major");
        req.setOwnerUserId(" U2 ");

        service.fileDefect(USER, WS, "C1", req);

        ArgumentCaptor<com.hourglass.dto.TaskSaveRequest> captor =
                ArgumentCaptor.forClass(com.hourglass.dto.TaskSaveRequest.class);
        verify(taskCommand).create(eq(USER), eq(WS), captor.capture());
        assertEquals("U2", captor.getValue().getOwnerUserId());
    }

    @Test
    void fileDefectLeavesOwnerEmptyByDefault() {
        stubFailedRun();
        CaseDefectRequest req = new CaseDefectRequest();
        req.setRunId("R1");
        req.setSeverity("major");

        service.fileDefect(USER, WS, "C1", req);

        ArgumentCaptor<com.hourglass.dto.TaskSaveRequest> captor =
                ArgumentCaptor.forClass(com.hourglass.dto.TaskSaveRequest.class);
        verify(taskCommand).create(eq(USER), eq(WS), captor.capture());
        assertNull(captor.getValue().getOwnerUserId());
    }

    @Test
    void fileDefectRejectsInvalidOwner() {
        stubFailedRun();
        CaseDefectRequest req = new CaseDefectRequest();
        req.setRunId("R1");
        req.setSeverity("major");
        req.setOwnerUserId("U404");
        when(members.selectMember(WS, "U404")).thenReturn(null);
        AppException missing = assertThrows(AppException.class, () -> service.fileDefect(USER, WS, "C1", req));
        assertEquals(400, missing.getCode());
        assertTrue(missing.getMessage().contains("不是该空间成员"));

        req.setOwnerUserId("V1");
        when(members.selectMember(WS, "V1")).thenReturn(member("V1", "viewer"));
        AppException viewer = assertThrows(AppException.class, () -> service.fileDefect(USER, WS, "C1", req));
        assertTrue(viewer.getMessage().contains("查看者"));

        req.setOwnerUserId("U2");
        when(members.selectMember(WS, "U2")).thenReturn(member("U2", "member"));
        when(access.canView(WS, "U2", REQ)).thenReturn(false);
        AppException hidden = assertThrows(AppException.class, () -> service.fileDefect(USER, WS, "C1", req));
        assertTrue(hidden.getMessage().contains("看不到目标项目"));
        verify(taskCommand, never()).create(anyString(), anyString(), any());
    }

    @Test
    void fileDefectUsesSelectedHistoricalRunEvenWhenLatestPassed() {
        TestCase c = existing("C1", "passed");
        c.setLatestNote("最新通过备注");
        when(cases.selectById("C1")).thenReturn(c);
        Task task = new Task();
        task.setId("T1");
        when(taskCommand.create(eq(USER), eq(WS), any())).thenReturn(task);
        TestCaseRun run = new TestCaseRun();
        run.setId("R1");
        run.setCaseId("C1");
        run.setWorkspaceId(WS);
        run.setStatus("failed");
        run.setNote("历史失败备注");
        when(runs.selectByIdForUpdate("R1")).thenReturn(run);

        CaseDefectRequest req = new CaseDefectRequest();
        req.setRunId("R1");
        req.setSeverity("minor");
        service.fileDefect(USER, WS, "C1", req);

        verify(cases).updateLatestBug(WS, "C1", "T1");
        verify(runs).updateBugTask("R1", "T1");
        ArgumentCaptor<com.hourglass.dto.TaskSaveRequest> captor =
                ArgumentCaptor.forClass(com.hourglass.dto.TaskSaveRequest.class);
        verify(taskCommand).create(eq(USER), eq(WS), captor.capture());
        assertTrue(captor.getValue().getDescription().contains("历史失败备注"));
        assertTrue(!captor.getValue().getDescription().contains("最新通过备注"));
    }

    @Test
    void fileDefectRejectsMissingRunId() {
        when(cases.selectById("C1")).thenReturn(existing("C1", "failed"));
        CaseDefectRequest req = new CaseDefectRequest();
        req.setSeverity("major");
        AppException error = assertThrows(AppException.class, () -> service.fileDefect(USER, WS, "C1", req));
        assertEquals(400, error.getCode());
        verify(runs, never()).selectByIdForUpdate(anyString());
        verify(taskCommand, never()).create(anyString(), anyString(), any());
    }

    @Test
    void fileDefectRejectsRunFromAnotherCase() {
        when(cases.selectById("C1")).thenReturn(existing("C1", "failed"));
        TestCaseRun run = new TestCaseRun();
        run.setId("R1");
        run.setCaseId("C2");
        run.setWorkspaceId(WS);
        run.setStatus("failed");
        when(runs.selectByIdForUpdate("R1")).thenReturn(run);
        CaseDefectRequest req = new CaseDefectRequest();
        req.setRunId("R1");
        req.setSeverity("major");
        AppException error = assertThrows(AppException.class, () -> service.fileDefect(USER, WS, "C1", req));
        assertEquals(404, error.getCode());
        verify(taskCommand, never()).create(anyString(), anyString(), any());
    }

    @Test
    void fileDefectReturnsExistingBugForSameRun() {
        when(cases.selectById("C1")).thenReturn(existing("C1", "failed"));
        TestCaseRun run = new TestCaseRun();
        run.setId("R1");
        run.setCaseId("C1");
        run.setWorkspaceId(WS);
        run.setStatus("failed");
        run.setBugTaskId("T1");
        when(runs.selectByIdForUpdate("R1")).thenReturn(run);
        Task task = new Task();
        task.setId("T1");
        task.setWorkspaceId(WS);
        when(tasks.selectById("T1")).thenReturn(task);
        CaseDefectRequest req = new CaseDefectRequest();
        req.setRunId("R1");
        req.setSeverity("major");

        Task result = service.fileDefect(USER, WS, "C1", req);

        assertEquals("T1", result.getId());
        verify(taskCommand, never()).create(anyString(), anyString(), any());
        verify(runs, never()).updateBugTask(anyString(), anyString());
    }

    @Test
    void fileDefectTruncatesTitleAndDescriptionToTaskLimits() {
        TestCase c = existing("C1", "failed");
        c.setTitle(repeat("长标题", 20)); // 60 字：用例口径允许，任务上限 60
        c.setSteps("[{\"action\":\"" + repeat("操作", 50) + "\",\"expected\":\"预期\"}]");
        c.setLatestNote(repeat("备注", 60));
        when(cases.selectById("C1")).thenReturn(c);
        Task task = new Task();
        task.setId("T1");
        when(taskCommand.create(eq(USER), eq(WS), any())).thenReturn(task);
        TestCaseRun run = new TestCaseRun();
        run.setId("R1");
        run.setCaseId("C1");
        run.setWorkspaceId(WS);
        run.setStatus("failed");
        when(runs.selectByIdForUpdate("R1")).thenReturn(run);

        CaseDefectRequest req = new CaseDefectRequest();
        req.setRunId("R1");
        req.setSeverity("major");
        service.fileDefect(USER, WS, "C1", req);

        ArgumentCaptor<com.hourglass.dto.TaskSaveRequest> captor =
                ArgumentCaptor.forClass(com.hourglass.dto.TaskSaveRequest.class);
        verify(taskCommand).create(eq(USER), eq(WS), captor.capture());
        com.hourglass.dto.TaskSaveRequest tReq = captor.getValue();
        /* 截断后必须落在任务保存校验上限内，否则转缺陷被 400 拒绝 */
        assertEquals(60, tReq.getTitle().length());
        assertTrue(tReq.getDescription().length() <= 2000);
    }

    @Test
    void fileDefectCarriesEvidenceAndAppendsNoteByDefault() {
        TestCase c = existing("C1", "failed");
        when(cases.selectById("C1")).thenReturn(c);
        Task task = new Task();
        task.setId("T1");
        task.setTitle("登录用例");
        when(taskCommand.create(eq(USER), eq(WS), any())).thenReturn(task);
        TestCaseRun latest = new TestCaseRun();
        latest.setId("R1");
        latest.setCaseId("C1");
        latest.setWorkspaceId(WS);
        latest.setStatus("failed");
        latest.setExecutedBy("张三");
        latest.setEnvironment("Chrome 120");
        latest.setCreatedAt(java.time.LocalDateTime.of(2026, 11, 14, 10, 30));
        when(runs.selectByIdForUpdate("R1")).thenReturn(latest);
        when(attachments.copyRunEvidenceToTask(USER, WS, "R1", "T1")).thenReturn(2);

        CaseDefectRequest req = new CaseDefectRequest();
        req.setRunId("R1");
        req.setSeverity("critical");
        req.setNote("  刷新后可复现  ");
        service.fileDefect(USER, WS, "C1", req);

        ArgumentCaptor<com.hourglass.dto.TaskSaveRequest> captor =
                ArgumentCaptor.forClass(com.hourglass.dto.TaskSaveRequest.class);
        verify(taskCommand).create(eq(USER), eq(WS), captor.capture());
        String desc = captor.getValue().getDescription();
        assertTrue(desc.contains("执行人：张三"));
        assertTrue(desc.contains("执行时间：2026-11-14 10:30"));
        assertTrue(desc.contains("执行环境：Chrome 120"));
        assertTrue(desc.contains("转缺陷补充：刷新后可复现"));
        verify(attachments).copyRunEvidenceToTask(USER, WS, "R1", "T1");
        ArgumentCaptor<String> detail = ArgumentCaptor.forClass(String.class);
        verify(auditService).recordCurrent(eq(WS), eq("test_case_defect"), eq("test_case"), eq("C1"),
                any(), eq(true), detail.capture(), isNull());
        assertTrue(detail.getValue().contains("携带 2 份失败证据"));
    }

    @Test
    void fileDefectSkipsEvidenceWhenCarryDisabled() {
        when(cases.selectById("C1")).thenReturn(existing("C1", "failed"));
        Task task = new Task();
        task.setId("T1");
        when(taskCommand.create(eq(USER), eq(WS), any())).thenReturn(task);
        TestCaseRun latest = new TestCaseRun();
        latest.setId("R1");
        latest.setCaseId("C1");
        latest.setWorkspaceId(WS);
        latest.setStatus("failed");
        when(runs.selectByIdForUpdate("R1")).thenReturn(latest);

        CaseDefectRequest req = new CaseDefectRequest();
        req.setRunId("R1");
        req.setSeverity("minor");
        req.setCarryEvidence(false);
        service.fileDefect(USER, WS, "C1", req);

        verify(attachments, never()).copyRunEvidenceToTask(anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void byBugTaskFiltersProjectsInvisibleToViewer() {
        com.hourglass.dto.CaseBugLink visible = new com.hourglass.dto.CaseBugLink();
        visible.setCaseId("C1");
        visible.setReqId(REQ);
        com.hourglass.dto.CaseBugLink hidden = new com.hourglass.dto.CaseBugLink();
        hidden.setCaseId("C2");
        hidden.setReqId("R2");
        when(runs.selectByBugTask(WS, "T1")).thenReturn(Arrays.asList(visible, hidden));
        when(access.canView(WS, USER, REQ)).thenReturn(true);
        when(access.canView(WS, USER, "R2")).thenReturn(false);

        List<com.hourglass.dto.CaseBugLink> out = service.byBugTask(WS, USER, "T1");

        assertEquals(1, out.size());
        assertEquals("C1", out.get(0).getCaseId());
    }

    private static String repeat(String unit, int times) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < times; i++) {
            sb.append(unit);
        }
        return sb.toString();
    }

    /* ---------- 删除与级联 ---------- */

    @Test
    void deleteCascadesRunsFirst() {
        when(cases.selectById("C1")).thenReturn(existing("C1", "passed"));
        service.delete(USER, WS, "C1");
        verify(runs).deleteByCase(WS, "C1");
        verify(cases).delete(WS, "C1");
        verify(auditService).recordCurrent(eq(WS), eq("test_case_delete"), eq("test_case"), eq("C1"),
                any(), eq(true), anyString(), isNull());
    }

    @Test
    void deleteByReqCleansUpAndReturnsCount() {
        when(cases.countByReq(WS, REQ)).thenReturn(3);
        assertEquals(3, service.deleteByReq(WS, REQ));
        verify(runs).deleteByReq(WS, REQ);
        verify(cases).deleteByReq(WS, REQ);
    }

    @Test
    void deleteByReqSkipsCleanupWhenEmpty() {
        when(cases.countByReq(WS, REQ)).thenReturn(0);
        assertEquals(0, service.deleteByReq(WS, REQ));
        verify(runs, never()).deleteByReq(anyString(), anyString());
        verify(cases, never()).deleteByReq(anyString(), anyString());
    }

    /* ---------- 变更记录 ---------- */

    @Test
    void updateAuditDetailNamesChangedFields() {
        TestCase c = existing("C1", null);
        c.setModule("登录");
        c.setPriority("P2");
        c.setPrecondition("旧条件");
        c.setTestData("旧数据");
        c.setSteps("[]");
        when(cases.selectById("C1")).thenReturn(c);

        TestCaseSaveRequest req = saveRequest("登录用例");
        req.setModule("认证");
        req.setPriority("P1");
        req.setPrecondition("新条件");
        req.setTestData("旧数据");
        req.setSteps(Collections.singletonList(step("打开登录页", "页面正常显示")));
        service.update(USER, WS, "C1", req);

        ArgumentCaptor<String> detail = ArgumentCaptor.forClass(String.class);
        verify(auditService).recordCurrent(eq(WS), eq("test_case_update"), eq("test_case"), eq("C1"),
                any(), eq(true), detail.capture(), isNull());
        String text = detail.getValue();
        assertTrue(text.contains("分类由「登录」改为「认证」"));
        assertTrue(text.contains("优先级 P2 → P1"));
        assertTrue(text.contains("修改前置条件"));
        assertTrue(text.contains("修改执行步骤"));
        assertTrue(!text.contains("修改测试数据"), "测试数据未变不应写入差异：" + text);
    }

    @Test
    void timelineChecksProjectVisibilityBeforeReadingAudit() {
        when(cases.selectById("C1")).thenReturn(existing("C1", "passed"));
        List<com.hourglass.dto.EntityTimelineItem> rows = new ArrayList<>();
        when(auditService.timeline(WS, "test_case", "C1", 100)).thenReturn(rows);

        assertTrue(service.timeline(WS, USER, "C1").isEmpty());
        verify(access).assertView(WS, USER, REQ);
        verify(auditService).timeline(WS, "test_case", "C1", 100);
    }

    @Test
    void timelineRejectsCaseOutsideWorkspace() {
        TestCase other = existing("C1", "passed");
        other.setWorkspaceId("W2");
        when(cases.selectById("C1")).thenReturn(other);

        AppException ex = assertThrows(AppException.class, () -> service.timeline(WS, USER, "C1"));
        assertTrue(ex.getMessage().contains("用例不存在"));
        verify(access, never()).assertView(anyString(), anyString(), anyString());
        verify(auditService, never()).timeline(anyString(), anyString(), anyString(), org.mockito.ArgumentMatchers.anyInt());
    }
}

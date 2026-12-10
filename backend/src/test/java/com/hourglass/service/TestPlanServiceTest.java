package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.LoginUser;
import com.hourglass.dto.PlanBatchRequest;
import com.hourglass.dto.PlanBatchRunResult;
import com.hourglass.dto.TestPlanSaveRequest;
import com.hourglass.dto.TestPlanView;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.TestPlan;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.TestPlanCaseMapper;
import com.hourglass.mapper.TestPlanMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** A2：测试计划圈选/批量执行/快照口径 */
class TestPlanServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String REQ = "R1";
    private static final String PLAN = "TP1";

    private final TestPlanMapper plans = mock(TestPlanMapper.class);
    private final TestPlanCaseMapper planCases = mock(TestPlanCaseMapper.class);
    private final TestCaseMapper cases = mock(TestCaseMapper.class);
    private final TestCaseService caseService = mock(TestCaseService.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final com.hourglass.mapper.ProjectVersionMapper versions = mock(com.hourglass.mapper.ProjectVersionMapper.class);
    private final AuditService auditService = mock(AuditService.class);
    private final com.hourglass.mapper.WorkspaceMemberMapper members =
            mock(com.hourglass.mapper.WorkspaceMemberMapper.class);
    private final NotificationEventService notifications = mock(NotificationEventService.class);
    private final PlanBatchRunService batchRuns = mock(PlanBatchRunService.class);
    private final TestPlanService service =
            new TestPlanService(plans, planCases, cases, caseService, access, versions, auditService,
                    mock(com.hourglass.mapper.TestCaseTaskMapper.class),
                    members, notifications, batchRuns);

    @BeforeEach
    void setUp() {
        LoginUser user = new LoginUser(USER, "u1", "x", "测试同学", "user");
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities()));
        when(plans.update(any(TestPlan.class))).thenReturn(1);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private static TestPlan plan(String status) {
        TestPlan p = new TestPlan();
        p.setId(PLAN);
        p.setWorkspaceId(WS);
        p.setReqId(REQ);
        p.setName("v1.2 回归");
        p.setStatus(status);
        return p;
    }

    private static TestCase testCase(String id, String reqId) {
        TestCase c = new TestCase();
        c.setId(id);
        c.setWorkspaceId(WS);
        c.setReqId(reqId);
        c.setTitle("用例 " + id);
        return c;
    }

    @Test
    void addCasesSkipsExistingAndRejectsForeignCase() {
        when(plans.selectById(PLAN)).thenReturn(plan("draft"));
        when(planCases.selectCaseIds(PLAN)).thenReturn(new ArrayList<String>(Arrays.asList("C1")));
        when(cases.selectById("C2")).thenReturn(testCase("C2", REQ));
        when(cases.selectById("C3")).thenReturn(testCase("C3", "R2"));

        PlanBatchRequest req = new PlanBatchRequest();
        req.setCaseIds(Arrays.asList("C1", "C2"));
        assertEquals(1, service.addCases(USER, WS, PLAN, req), "已在计划内的 C1 静默跳过，只新增 C2");
        verify(planCases).insert(any(com.hourglass.entity.TestPlanCase.class));

        req.setCaseIds(Arrays.asList("C3"));
        assertThrows(AppException.class, () -> service.addCases(USER, WS, PLAN, req));
    }

    @Test
    void addCasesRejectsDonePlan() {
        when(plans.selectById(PLAN)).thenReturn(plan("done"));
        PlanBatchRequest req = new PlanBatchRequest();
        req.setCaseIds(Arrays.asList("C2"));
        assertThrows(AppException.class, () -> service.addCases(USER, WS, PLAN, req));
        verify(planCases, never()).insert(any(com.hourglass.entity.TestPlanCase.class));
    }

    @Test
    void batchRunDelegatesToIdempotentPipeline() throws Exception {
        PlanBatchRequest req = new PlanBatchRequest();
        req.setCaseIds(Arrays.asList("C1"));
        req.setStatus("failed");
        req.setRequestKey("batch-request-0001");
        PlanBatchRunResult expected = new PlanBatchRunResult();
        when(batchRuns.batchRun(USER, WS, PLAN, req)).thenReturn(expected);

        assertEquals(expected, service.batchRun(USER, WS, PLAN, req));
        verify(batchRuns).batchRun(USER, WS, PLAN, req);
        assertNull(TestPlanService.class.getMethod("batchRun", String.class, String.class, String.class,
                PlanBatchRequest.class).getAnnotation(Transactional.class));
    }

    @Test
    void setStatusDoneRequiresCasesAndUpdateLocksSnapshot() {
        when(plans.selectById(PLAN)).thenReturn(plan("running"));
        TestPlanView empty = new TestPlanView();
        empty.setCaseCount(0);
        when(plans.selectViewById(PLAN)).thenReturn(empty);
        assertThrows(AppException.class, () -> service.setStatus(USER, WS, PLAN, "done", null));

        TestPlanView full = new TestPlanView();
        full.setCaseCount(3);
        when(plans.selectViewById(PLAN)).thenReturn(full);
        service.setStatus(USER, WS, PLAN, "done", null);
        verify(plans).updateStatus(PLAN, "done");
        verify(auditService).recordCurrent(eq(WS), eq("test_plan_status"), eq("test_plan"), eq(PLAN),
                any(), eq(true), contains("running → done"), isNull());

        assertThrows(AppException.class, () -> service.setStatus(USER, WS, PLAN, "archived", null));

        /* done 之后计划是快照：update 也必须拒绝 */
        when(plans.selectById(PLAN)).thenReturn(plan("done"));
        TestPlanSaveRequest save = new TestPlanSaveRequest();
        save.setReqId(REQ);
        save.setName("改名");
        assertThrows(AppException.class, () -> service.update(USER, WS, PLAN, save));
    }

    @Test
    void reopeningDonePlanRequiresReasonAndWritesItToAudit() {
        when(plans.selectById(PLAN)).thenReturn(plan("done"));

        AppException error = assertThrows(AppException.class,
                () -> service.setStatus(USER, WS, PLAN, "running", "  "));
        assertEquals(400, error.getCode());
        verify(plans, never()).updateStatus(any(String.class), any(String.class));

        service.setStatus(USER, WS, PLAN, "running", "发现必测用例漏跑，需要补测");
        verify(plans).updateStatus(PLAN, "running");
        verify(auditService).recordCurrent(eq(WS), eq("test_plan_status"), eq("test_plan"), eq(PLAN),
                any(), eq(true), contains("回退原因：发现必测用例漏跑，需要补测"), isNull());
    }

    @Test
    void updateRejectsStaleUpdatedAtWithConflict() {
        when(plans.selectById(PLAN)).thenReturn(plan("running"));
        when(plans.update(any(TestPlan.class))).thenReturn(0);

        TestPlanSaveRequest save = new TestPlanSaveRequest();
        save.setReqId(REQ);
        save.setName("改名");
        save.setUpdatedAt(java.time.LocalDateTime.of(2026, 11, 20, 9, 0));

        AppException error = assertThrows(AppException.class, () -> service.update(USER, WS, PLAN, save));

        assertEquals(409, error.getCode());
        org.mockito.ArgumentCaptor<TestPlan> saved = org.mockito.ArgumentCaptor.forClass(TestPlan.class);
        verify(plans).update(saved.capture());
        assertEquals(java.time.LocalDateTime.of(2026, 11, 20, 9, 0), saved.getValue().getUpdatedAt());
    }

    @Test
    void createForcesDraftAndValidatesVersionOwnership() {
        com.hourglass.entity.ProjectVersion own = new com.hourglass.entity.ProjectVersion();
        own.setId("V1"); own.setWorkspaceId(WS); own.setReqId(REQ);
        com.hourglass.entity.ProjectVersion foreign = new com.hourglass.entity.ProjectVersion();
        foreign.setId("V9"); foreign.setWorkspaceId("W2"); foreign.setReqId(REQ);
        com.hourglass.entity.ProjectVersion otherProject = new com.hourglass.entity.ProjectVersion();
        otherProject.setId("V8"); otherProject.setWorkspaceId(WS); otherProject.setReqId("R2");
        when(versions.selectById("V1")).thenReturn(own);
        when(versions.selectById("V9")).thenReturn(foreign);
        when(versions.selectById("V8")).thenReturn(otherProject);

        TestPlanSaveRequest req = new TestPlanSaveRequest();
        req.setReqId(REQ);
        req.setName("回归");
        req.setStatus("done");
        req.setVersionId("V1");
        service.create(USER, WS, req);
        org.mockito.ArgumentCaptor<TestPlan> saved = org.mockito.ArgumentCaptor.forClass(TestPlan.class);
        verify(plans).insert(saved.capture());
        assertEquals("draft", saved.getValue().getStatus(), "完成态只能经 setStatus，且需先圈选用例");
        assertEquals("V1", saved.getValue().getVersionId());

        req.setVersionId("V9");
        assertThrows(AppException.class, () -> service.create(USER, WS, req), "跨空间版本拒绝");
        req.setVersionId("V8");
        assertThrows(AppException.class, () -> service.create(USER, WS, req), "其他项目的版本拒绝");
    }

    @Test
    void updateCannotMovePlanToAnotherProject() {
        when(plans.selectById(PLAN)).thenReturn(plan("draft"));
        TestPlanSaveRequest save = new TestPlanSaveRequest();
        save.setReqId("R2");
        save.setName("改项目");
        assertThrows(AppException.class, () -> service.update(USER, WS, PLAN, save));
        verify(plans, never()).update(any(TestPlan.class));
    }

    @Test
    void deleteRemovesPlanCasesFirst() {
        when(plans.selectById(PLAN)).thenReturn(plan("done"));
        service.delete(USER, WS, PLAN);
        verify(planCases).deleteByPlan(PLAN);
        verify(plans).deleteById(WS, PLAN);
    }

    @Test
    void removeCasesDeletesOnlyInPlanIdsAndRejectsAllMissed() {
        when(plans.selectById(PLAN)).thenReturn(plan("draft"));
        when(planCases.selectCaseIds(PLAN)).thenReturn(new ArrayList<String>(Arrays.asList("C1", "C2")));
        when(cases.selectById("C1")).thenReturn(testCase("C1", REQ));

        assertEquals(1, service.removeCases(USER, WS, PLAN, Arrays.asList("C1", "C9", "C1")),
                "计划内重复只删一次，不在计划内的静默跳过");
        verify(planCases).deleteByPlanAndCase(PLAN, "C1");
        verify(planCases, never()).deleteByPlanAndCase(eq(PLAN), eq("C9"));
        verify(auditService).recordCurrent(eq(WS), eq("test_plan_cases_remove"), eq("test_plan"), eq(PLAN),
                eq("v1.2 回归"), eq(true), contains("移出 1 条用例"), isNull());

        assertThrows(AppException.class, () -> service.removeCases(USER, WS, PLAN, Arrays.asList("C9")));
    }

    @Test
    void copyWrapsSourceCasesAndAssignmentsIntoNewDraftPlan() {
        TestPlan source = plan("running");
        source.setPlannedStart(java.time.LocalDate.of(2026, 12, 1));
        source.setPlannedEnd(java.time.LocalDate.of(2026, 12, 10));
        when(plans.selectById(PLAN)).thenReturn(source);
        TestPlanView created = new TestPlanView();
        created.setId("TP2");
        created.setName("v1.2 回归（副本）");
        created.setStatus("draft");
        when(plans.selectViewById(any(String.class))).thenReturn(created);

        com.hourglass.entity.TestPlanCase r1 = new com.hourglass.entity.TestPlanCase();
        r1.setCaseId("C1");
        r1.setRequired(true);
        r1.setAssigneeUserId("U2");
        r1.setAssignee("李四");
        com.hourglass.entity.TestPlanCase r2 = new com.hourglass.entity.TestPlanCase();
        r2.setCaseId("C2");
        when(planCases.selectAllByPlan(PLAN)).thenReturn(Arrays.asList(r1, r2));

        TestPlanView out = service.copy(USER, WS, PLAN, null, null, null);

        assertEquals(created, out);
        org.mockito.ArgumentCaptor<TestPlan> captor = org.mockito.ArgumentCaptor.forClass(TestPlan.class);
        verify(plans).insert(captor.capture());
        assertEquals("v1.2 回归（副本）", captor.getValue().getName(), "缺省名称沿用原名加副本");
        assertEquals("draft", captor.getValue().getStatus(), "复制出的计划从草稿开始");
        verify(planCases, org.mockito.Mockito.times(2)).insert(any(com.hourglass.entity.TestPlanCase.class));
        verify(planCases).updateAssignee("TP2", "C1", "U2", "李四");
        verify(auditService).recordCurrent(eq(WS), eq("test_plan_copy"), eq("test_plan"), eq("TP2"),
                eq("v1.2 回归（副本）"), eq(true), contains("带入 2 条用例"), isNull());
    }

    @Test
    void assignCasesChecksProjectScopeAndNotifiesAssignee() {
        when(plans.selectById(PLAN)).thenReturn(plan("running"));
        when(planCases.selectCaseIds(PLAN)).thenReturn(new ArrayList<String>(Arrays.asList("C1", "C2")));
        when(planCases.updateAssignee(PLAN, "C1", "U2", "李四")).thenReturn(1);
        when(planCases.updateAssignee(PLAN, "C2", "U2", "李四")).thenReturn(1);
        com.hourglass.entity.WorkspaceMember member = new com.hourglass.entity.WorkspaceMember();
        member.setWorkspaceId(WS);
        member.setUserId("U2");
        member.setDisplayName("李四");
        when(members.selectMember(WS, "U2")).thenReturn(member);
        when(access.can(WS, "U2", REQ, AccessPolicyService.CAP_EXECUTE_CASE)).thenReturn(true);

        com.hourglass.dto.PlanCaseAssignRequest req = new com.hourglass.dto.PlanCaseAssignRequest();
        req.setCaseIds(Arrays.asList("C1", "C2", "C1"));
        req.setAssigneeUserId("U2");

        assertEquals(2, service.assignCases(USER, WS, PLAN, req), "重复 ID 只更新一次");
        verify(planCases).updateAssignee(PLAN, "C1", "U2", "李四");
        verify(planCases).updateAssignee(PLAN, "C2", "U2", "李四");
        verify(auditService).recordCurrent(eq(WS), eq("test_plan_assign"), eq("test_plan"), eq(PLAN),
                any(), eq(true), contains("分派给「李四」"), isNull());
        verify(notifications).notifyLinkedActor(eq(USER), eq("U2"), eq(WS),
                eq(UserNotificationPreferenceService.TEST_PLAN_ASSIGNED), any(), contains("2 条用例"),
                eq("test_plan"), eq(PLAN), eq(REQ));
    }

    @Test
    void assignCasesRejectsCaseOutsidePlanAndAssigneeWithoutCapability() {
        when(plans.selectById(PLAN)).thenReturn(plan("running"));
        when(planCases.selectCaseIds(PLAN)).thenReturn(new ArrayList<String>(Arrays.asList("C1")));

        com.hourglass.dto.PlanCaseAssignRequest foreign = new com.hourglass.dto.PlanCaseAssignRequest();
        foreign.setCaseIds(Arrays.asList("C9"));
        assertThrows(AppException.class, () -> service.assignCases(USER, WS, PLAN, foreign));
        verify(planCases, never()).updateAssignee(any(String.class), any(String.class),
                any(String.class), any(String.class));

        com.hourglass.entity.WorkspaceMember member = new com.hourglass.entity.WorkspaceMember();
        member.setUserId("U2");
        member.setDisplayName("李四");
        when(members.selectMember(WS, "U2")).thenReturn(member);
        when(access.can(WS, "U2", REQ, AccessPolicyService.CAP_EXECUTE_CASE)).thenReturn(false);
        com.hourglass.dto.PlanCaseAssignRequest noCap = new com.hourglass.dto.PlanCaseAssignRequest();
        noCap.setCaseIds(Arrays.asList("C1"));
        noCap.setAssigneeUserId("U2");
        AppException error = assertThrows(AppException.class,
                () -> service.assignCases(USER, WS, PLAN, noCap));
        assertTrueContains(error.getMessage(), "没有测试执行权限");
        verify(planCases, never()).updateAssignee(any(String.class), any(String.class),
                any(String.class), any(String.class));
    }

    @Test
    void assignCasesCanClearAndIsLockedOnDonePlan() {
        when(plans.selectById(PLAN)).thenReturn(plan("running"));
        when(planCases.selectCaseIds(PLAN)).thenReturn(new ArrayList<String>(Arrays.asList("C1")));
        when(planCases.updateAssignee(PLAN, "C1", null, null)).thenReturn(1);

        com.hourglass.dto.PlanCaseAssignRequest clear = new com.hourglass.dto.PlanCaseAssignRequest();
        clear.setCaseIds(Arrays.asList("C1"));
        assertEquals(1, service.assignCases(USER, WS, PLAN, clear));
        verify(planCases).updateAssignee(PLAN, "C1", null, null);
        verify(auditService).recordCurrent(eq(WS), eq("test_plan_assign"), eq("test_plan"), eq(PLAN),
                any(), eq(true), contains("取消 1 条用例的分派"), isNull());
        verify(notifications, never()).notifyLinkedActor(any(String.class), any(String.class),
                any(String.class), any(String.class), any(String.class), any(String.class),
                any(String.class), any(String.class), any(String.class));

        when(plans.selectById(PLAN)).thenReturn(plan("done"));
        AppException error = assertThrows(AppException.class,
                () -> service.assignCases(USER, WS, PLAN, clear));
        assertTrueContains(error.getMessage(), "计划已完成");
    }

    @Test
    void myCasesClampsPageSizeAndReturnsTotal() {
        when(planCases.countMyCases(WS, USER, true)).thenReturn(1);
        com.hourglass.dto.MyTestTaskRow row = new com.hourglass.dto.MyTestTaskRow();
        row.setPlanId(PLAN);
        row.setCaseId("C1");
        when(planCases.selectMyCases(WS, USER, true, 0, 100))
                .thenReturn(Collections.singletonList(row));

        com.hourglass.dto.PageResult<com.hourglass.dto.MyTestTaskRow> page =
                service.myCases(WS, USER, true, -5, 500);
        assertEquals(1, page.getTotal());
        assertEquals(1, page.getItems().size());
        assertEquals("C1", page.getItems().get(0).getCaseId());
    }

    @Test
    void updateAuditDetailNamesDateVersionAndNoteChanges() {
        TestPlan p = plan("running");
        p.setVersionId("VOLD");
        p.setPlannedStart(java.time.LocalDate.of(2026, 11, 1));
        p.setPlannedEnd(java.time.LocalDate.of(2026, 11, 10));
        p.setNote("旧备注");
        when(plans.selectById(PLAN)).thenReturn(p);
        com.hourglass.entity.ProjectVersion oldV = new com.hourglass.entity.ProjectVersion();
        oldV.setId("VOLD");
        oldV.setName("v1.1");
        oldV.setWorkspaceId(WS);
        oldV.setReqId(REQ);
        com.hourglass.entity.ProjectVersion newV = new com.hourglass.entity.ProjectVersion();
        newV.setId("VNEW");
        newV.setName("v1.2");
        newV.setWorkspaceId(WS);
        newV.setReqId(REQ);
        when(versions.selectById("VOLD")).thenReturn(oldV);
        when(versions.selectById("VNEW")).thenReturn(newV);

        TestPlanSaveRequest save = new TestPlanSaveRequest();
        save.setReqId(REQ);
        save.setName("v1.2 回归");
        save.setVersionId("VNEW");
        save.setPlannedStart(java.time.LocalDate.of(2026, 11, 3));
        save.setPlannedEnd(java.time.LocalDate.of(2026, 11, 12));
        save.setNote("新备注");
        service.update(USER, WS, PLAN, save);

        org.mockito.ArgumentCaptor<String> detail = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(auditService).recordCurrent(eq(WS), eq("test_plan_update"), eq("test_plan"), eq(PLAN),
                any(), eq(true), detail.capture(), isNull());
        String text = detail.getValue();
        assertTrueContains(text, "关联版本由「v1.1」改为「v1.2」");
        assertTrueContains(text, "计划时间 2026-11-01 → 2026-11-10 改为 2026-11-03 → 2026-11-12");
        assertTrueContains(text, "修改备注");
    }

    @Test
    void timelineChecksProjectVisibilityBeforeReadingAudit() {
        when(plans.selectById(PLAN)).thenReturn(plan("running"));
        List<com.hourglass.dto.EntityTimelineItem> rows = new ArrayList<>();
        when(auditService.timeline(WS, "test_plan", PLAN, 100)).thenReturn(rows);

        assertEquals(rows, service.timeline(WS, USER, PLAN));
        verify(access).assertView(WS, USER, REQ);
        verify(auditService).timeline(WS, "test_plan", PLAN, 100);
    }

    @Test
    void timelineRejectsPlanOutsideWorkspace() {
        TestPlan other = plan("running");
        other.setWorkspaceId("W2");
        when(plans.selectById(PLAN)).thenReturn(other);

        assertThrows(AppException.class, () -> service.timeline(WS, USER, PLAN));
        verify(access, never()).assertView(any(String.class), any(String.class), any(String.class));
        verify(auditService, never()).timeline(any(String.class), any(String.class), any(String.class),
                org.mockito.ArgumentMatchers.anyInt());
    }

    private static void assertTrueContains(String actual, String part) {
        org.junit.jupiter.api.Assertions.assertTrue(actual != null && actual.contains(part),
                "报错信息应包含「" + part + "」，实际：" + actual);
    }
}

package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.LoginUser;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.TestCase;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TestCaseMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class CaseReviewServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String REQ = "P1";

    private final TestCaseMapper cases = mock(TestCaseMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final ReleasePermissionService releasePermission = mock(ReleasePermissionService.class);
    private final NotificationEventService events = mock(NotificationEventService.class);
    private final AuditService auditService = mock(AuditService.class);
    private final CaseReviewService service = new CaseReviewService(cases, reqs, access,
            releasePermission, events, auditService);

    @BeforeEach
    void setUp() {
        LoginUser user = new LoginUser(USER, "u1", "x", "我", "user");
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities()));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private TestCase aCase(String reviewStatus) {
        return aCase("C1", reviewStatus);
    }

    private TestCase aCase(String id, String reviewStatus) {
        TestCase c = new TestCase();
        c.setId(id);
        c.setWorkspaceId(WS);
        c.setReqId(REQ);
        c.setTitle("登录校验");
        c.setCreatedByUserId("U-creator");
        c.setReviewStatus(reviewStatus);
        when(cases.selectById(id)).thenReturn(c);
        return c;
    }

    private Requirement project(int enabled, String ownerUserId) {
        Requirement r = new Requirement();
        r.setId(REQ);
        r.setWorkspaceId(WS);
        r.setName("沙漏");
        r.setCaseReviewEnabled(enabled);
        r.setOwnerUserId(ownerUserId);
        when(reqs.selectById(REQ)).thenReturn(r);
        return r;
    }

    @Test
    void submitMovesDraftToPendingAndNotifiesOwner() {
        project(1, "U-owner");
        aCase("draft");

        service.submit(USER, WS, "C1");

        verify(cases).submitReview(WS, "C1", "我");
        verify(events).notifyLinkedAs(eq("U-owner"), eq(WS),
                eq(UserNotificationPreferenceService.CASE_REVIEW),
                eq(UserNotificationPreferenceService.CASE_REVIEW),
                eq("用例「登录校验」待评审"), anyString(), eq("case"), eq("C1"), eq(REQ));
    }

    @Test
    void submitRejectsWhenCaseAlreadyPendingOrApproved() {
        project(1, "U-owner");
        aCase("pending");
        AppException pending = assertThrows(AppException.class, () -> service.submit(USER, WS, "C1"));
        assertTrue(pending.getMessage().contains("已在评审中"));

        aCase("approved");
        AppException approved = assertThrows(AppException.class, () -> service.submit(USER, WS, "C1"));
        assertTrue(approved.getMessage().contains("已通过评审"));
        verify(cases, never()).submitReview(anyString(), anyString(), anyString());
    }

    @Test
    void submitRejectsWhenReviewDisabled() {
        project(0, "U-owner");
        aCase("none");
        AppException ex = assertThrows(AppException.class, () -> service.submit(USER, WS, "C1"));
        assertTrue(ex.getMessage().contains("未开启用例评审"));
    }

    @Test
    void rejectRequiresNote() {
        project(1, "U-owner");
        aCase("pending");
        AppException ex = assertThrows(AppException.class,
                () -> service.decide(USER, WS, "C1", "reject", "  "));
        assertTrue(ex.getMessage().contains("驳回用例时必须填写原因"));
        verify(cases, never()).decideReview(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString());
    }

    @Test
    void approveRecordsDecisionAndNotifiesCreator() {
        project(1, "U-owner");
        aCase("pending");

        service.decide(USER, WS, "C1", "approve", null);

        verify(releasePermission).assertManageProject(USER, WS, REQ);
        verify(cases).decideReview(eq(WS), eq("C1"), eq("approved"), eq(null), eq("我"), eq(USER));
        verify(events).notifyLinkedAsActor(eq(USER), eq("U-creator"), eq(WS),
                eq(UserNotificationPreferenceService.CASE_REVIEW),
                eq(UserNotificationPreferenceService.CASE_REVIEW),
                eq("用例「登录校验」已通过评审"), anyString(), eq("case"), eq("C1"), eq(REQ));
    }

    @Test
    void decideRejectsWhenNotPending() {
        project(1, "U-owner");
        aCase("draft");
        AppException ex = assertThrows(AppException.class,
                () -> service.decide(USER, WS, "C1", "approve", null));
        assertTrue(ex.getMessage().contains("不在评审中"));
    }

    @Test
    void approveBatchApprovesOnlyPendingAndSkipsOthers() {
        project(1, "U-owner");
        aCase("pending");
        aCase("C2", "draft");
        when(releasePermission.canManageProject(USER, WS, REQ)).thenReturn(true);

        Map<String, Object> out = service.approveBatch(USER, WS, Arrays.asList("C1", "C2"));

        assertEquals(Integer.valueOf(1), out.get("approved"));
        assertEquals(Integer.valueOf(2), out.get("total"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> skipped = (List<Map<String, Object>>) out.get("skipped");
        assertEquals(1, skipped.size());
        assertEquals("C2", skipped.get(0).get("id"));
        assertEquals("不在评审中", skipped.get(0).get("reason"));
        verify(cases).decideReview(WS, "C1", "approved", null, "我", USER);
        verify(events).notifyLinkedAsActor(eq(USER), eq("U-creator"), eq(WS),
                eq(UserNotificationPreferenceService.CASE_REVIEW),
                eq(UserNotificationPreferenceService.CASE_REVIEW),
                eq("用例「登录校验」已通过评审"), anyString(), eq("case"), eq("C1"), eq(REQ));
        verify(cases, never()).decideReview(eq(WS), eq("C2"), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void approveBatchSkipsMissingCase() {
        project(1, "U-owner");
        when(cases.selectById("X1")).thenReturn(null);

        Map<String, Object> out = service.approveBatch(USER, WS, Arrays.asList("X1"));

        assertEquals(Integer.valueOf(0), out.get("approved"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> skipped = (List<Map<String, Object>>) out.get("skipped");
        assertEquals("用例不存在", skipped.get(0).get("reason"));
        verify(cases, never()).decideReview(anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
        verifyNoInteractions(events);
    }

    @Test
    void approveBatchSkipsWithoutManagePermission() {
        project(1, "U-owner");
        aCase("pending");
        when(releasePermission.canManageProject(USER, WS, REQ)).thenReturn(false);

        Map<String, Object> out = service.approveBatch(USER, WS, Arrays.asList("C1"));

        assertEquals(Integer.valueOf(0), out.get("approved"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> skipped = (List<Map<String, Object>>) out.get("skipped");
        assertEquals("无评审管理权限", skipped.get(0).get("reason"));
        verify(cases, never()).decideReview(anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
        verifyNoInteractions(events);
    }

    @Test
    void approveBatchSkipsWhenReviewDisabled() {
        project(0, "U-owner");
        aCase("pending");
        when(releasePermission.canManageProject(USER, WS, REQ)).thenReturn(true);

        Map<String, Object> out = service.approveBatch(USER, WS, Arrays.asList("C1"));

        assertEquals(Integer.valueOf(0), out.get("approved"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> skipped = (List<Map<String, Object>>) out.get("skipped");
        assertEquals("项目未开启评审", skipped.get(0).get("reason"));
        verify(cases, never()).decideReview(anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
        verifyNoInteractions(events);
    }

    @Test
    void approveBatchRequiresSelection() {
        AppException ex = assertThrows(AppException.class,
                () -> service.approveBatch(USER, WS, java.util.Collections.emptyList()));
        assertTrue(ex.getMessage().contains("请先勾选用例"));
    }

    @Test
    void enablingReviewMarksHistoricalNoneCasesAsDraft() {
        project(1, "U-owner");
        when(cases.markDraftForAllNone(WS, REQ)).thenReturn(7);

        Map<String, Object> state = service.setEnabled(USER, WS, REQ, true);

        verify(releasePermission).assertManageProject(USER, WS, REQ);
        verify(reqs).updateCaseReviewEnabled(WS, REQ, 1);
        verify(cases).markDraftForAllNone(WS, REQ);
        assertEquals(Boolean.TRUE, state.get("enabled"));
    }

    @Test
    void stateReportsEnabledPendingAndCanManage() {
        project(1, null);
        when(cases.countPendingReview(WS, REQ)).thenReturn(3);
        when(releasePermission.canManageProject(USER, WS, REQ)).thenReturn(true);

        Map<String, Object> state = service.state(USER, WS, REQ);

        assertEquals(Boolean.TRUE, state.get("enabled"));
        assertEquals(3, state.get("pendingCount"));
        assertEquals(Boolean.TRUE, state.get("canManage"));
    }
}

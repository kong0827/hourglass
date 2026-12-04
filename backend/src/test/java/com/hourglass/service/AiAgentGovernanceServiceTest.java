package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.entity.AiAgentGrant;
import com.hourglass.entity.AiAgentPolicy;
import com.hourglass.mapper.AiAgentMapper;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AiAgentGovernanceServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private final AiAgentMapper mapper = mock(AiAgentMapper.class);
    private final AiUsageService usage = mock(AiUsageService.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final AiAgentGovernanceService service = new AiAgentGovernanceService(mapper, usage, access);

    @Test
    void killSwitchBlocksChatAndPlanEntryPoints() {
        AiAgentPolicy policy = new AiAgentPolicy();
        policy.setKillSwitch(Boolean.TRUE);
        when(mapper.selectPolicy(WS)).thenReturn(policy);

        AppException error = assertThrows(AppException.class, () -> service.assertRunnable(WS));

        assertEquals(423, error.getCode());
    }

    @Test
    void callAndTokenBudgetsRejectAtLimitButZeroMeansUnlimited() {
        AiAgentPolicy policy = new AiAgentPolicy();
        policy.setDailyCallBudget(10);
        policy.setDailyTokenBudget(1000);
        when(mapper.selectPolicy(WS)).thenReturn(policy);
        when(usage.allCallsToday(WS)).thenReturn(10);
        assertEquals(429, assertThrows(AppException.class, () -> service.assertBudget(WS)).getCode());

        when(usage.allCallsToday(WS)).thenReturn(9);
        when(usage.tokensToday(WS)).thenReturn(1000L);
        assertEquals(429, assertThrows(AppException.class, () -> service.assertBudget(WS)).getCode());

        when(usage.allCallsToday(WS)).thenReturn(99999);
        when(usage.tokensToday(WS)).thenReturn(999999L);
        policy.setDailyCallBudget(0);
        policy.setDailyTokenBudget(0);
        service.assertBudget(WS);
    }

    @Test
    void callReservationIsAtomicAndRejectedWhenBudgetIsExhausted() {
        when(mapper.reserveCall(eq(WS), any(java.time.LocalDate.class), any(java.time.LocalDateTime.class), anyLong()))
                .thenReturn(1, 0);
        AiAgentGovernanceService.Reservation reservation = service.reserveCall(WS, 100);
        assertEquals(8292L, reservation.tokens);
        assertEquals(429, assertThrows(AppException.class, () -> service.reserveCall(WS)).getCode());
        org.mockito.Mockito.verify(mapper).reserveCall(eq(WS), eq(java.time.LocalDate.now()),
                any(java.time.LocalDateTime.class), eq(8292L));
        org.mockito.Mockito.verify(mapper, org.mockito.Mockito.times(2))
                .ensurePolicy(eq(WS), any(java.time.LocalDateTime.class));
    }

    @Test
    void successfulUsageSettlesReservationOnceOnItsReservationDay() {
        when(mapper.reserveCall(eq(WS), any(java.time.LocalDate.class), any(), eq(8292L))).thenReturn(1);
        when(usage.record(eq(WS), any(java.time.LocalDate.class), eq("assistant"), any(), eq(true), anyLong()))
                .thenReturn(true);
        AiAgentGovernanceService.Reservation reservation = service.reserveCall(WS, 100);
        com.hourglass.dto.AiUsage actual = new com.hourglass.dto.AiUsage();
        actual.setPromptTokens(100);
        actual.setCompletionTokens(200);

        service.completeCall(reservation, "assistant", actual, true, 20);
        service.completeCall(reservation, "assistant", actual, true, 20);

        org.mockito.Mockito.verify(mapper).settleCall(eq(WS), eq(java.time.LocalDate.now()), eq(8292L), eq(0), eq(0L), any());
        org.mockito.Mockito.verify(usage).record(eq(WS), eq(java.time.LocalDate.now()), eq("assistant"),
                any(), eq(true), anyLong());
    }

    @Test
    void failedUsageReleasesReservedTokensButKeepsOneFailedCall() {
        when(mapper.reserveCall(eq(WS), any(java.time.LocalDate.class), any(), eq(8192L))).thenReturn(1);
        when(usage.record(eq(WS), any(java.time.LocalDate.class), eq("assistant"), any(), eq(false), anyLong()))
                .thenReturn(true);
        AiAgentGovernanceService.Reservation reservation = service.reserveCall(WS);

        service.completeCall(reservation, "assistant", null, false, 10);

        org.mockito.Mockito.verify(mapper).settleCall(eq(WS), eq(java.time.LocalDate.now()), eq(8192L), eq(0), eq(0L), any());
    }

    @Test
    void projectScopedAutoGrantNeverLeaksToAnotherProject() {
        AiAgentGrant grant = grant("update_task", "P1", "auto", true);
        when(mapper.selectGrants(WS, USER)).thenReturn(Collections.singletonList(grant));

        assertTrue(service.autoApproved(USER, WS, "update_task", "P1"));
        assertFalse(service.autoApproved(USER, WS, "update_task", "P2"));
        assertFalse(service.autoApproved(USER, WS, "move_task", "P1"));
        assertTrue(service.autoApproved(USER, WS, "query", "P2"));
    }

    @Test
    void disabledAndConfirmGrantsDoNotAllowBackgroundWrites() {
        when(mapper.selectGrants(WS, USER)).thenReturn(Arrays.asList(
                grant("create_task", "", "confirm", true),
                grant("create_demand", "", "auto", false)));

        assertFalse(service.autoApproved(USER, WS, "create_task", "P1"));
        assertFalse(service.autoApproved(USER, WS, "create_demand", "P1"));
        assertEquals(403, assertThrows(AppException.class,
                () -> service.assertAutoAllowed(USER, WS, "create_task", "P1")).getCode());
    }

    @Test
    void onlyPrivilegedMembersCanChangeWorkspacePolicy() {
        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        assertEquals(403, assertThrows(AppException.class,
                () -> service.savePolicy(USER, WS, true, 1, 1)).getCode());

        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_OWNER);
        final java.util.concurrent.atomic.AtomicReference<AiAgentPolicy> stored =
                new java.util.concurrent.atomic.AtomicReference<AiAgentPolicy>();
        when(mapper.selectPolicy(WS)).thenAnswer(invocation -> stored.get());
        when(mapper.upsertPolicy(any(AiAgentPolicy.class))).thenAnswer(invocation -> {
            stored.set(invocation.getArgument(0));
            return 1;
        });
        AiAgentPolicy saved = service.savePolicy(USER, WS, true, 1, 1);
        assertTrue(saved.getKillSwitch());
        org.mockito.Mockito.verify(mapper).upsertPolicy(saved);
    }

    @Test
    void preferencesAreExplicitDataAndRejectOversizedValues() {
        service.savePreference(USER, WS, "language", "zh-CN");
        org.mockito.ArgumentCaptor<com.hourglass.entity.AiAgentPreference> captor =
                org.mockito.ArgumentCaptor.forClass(com.hourglass.entity.AiAgentPreference.class);
        org.mockito.Mockito.verify(mapper).upsertPreference(captor.capture());
        assertEquals("language", captor.getValue().getPrefKey());
        assertEquals("zh-CN", captor.getValue().getPrefValue());
        assertEquals(400, assertThrows(AppException.class,
                () -> service.savePreference(USER, WS, "language", repeat('x', 1001))).getCode());

        service.deletePreference(USER, WS, "  language  ");
        org.mockito.Mockito.verify(mapper).deletePreference(WS, USER, "language");
        assertEquals(400, assertThrows(AppException.class,
                () -> service.deletePreference(USER, WS, "   ")).getCode());
    }

    private static AiAgentGrant grant(String action, String projectId, String mode, boolean enabled) {
        AiAgentGrant grant = new AiAgentGrant();
        grant.setAction(action);
        grant.setProjectId(projectId);
        grant.setMode(mode);
        grant.setEnabled(enabled);
        return grant;
    }

    private static String repeat(char value, int count) {
        char[] chars = new char[count];
        Arrays.fill(chars, value);
        return new String(chars);
    }
}

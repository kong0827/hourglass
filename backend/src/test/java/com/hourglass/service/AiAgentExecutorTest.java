package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.AiAssistantPlanConfirmRequest;
import com.hourglass.dto.AiAssistantPlanStepEdit;
import com.hourglass.entity.AiAgentRun;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AiAgentExecutorTest {

    private final AiAgentPlanStore store = mock(AiAgentPlanStore.class);
    private final AiAssistantService assistant = mock(AiAssistantService.class);
    private final AiAgentGovernanceService governance = mock(AiAgentGovernanceService.class);
    private final AiAgentExecutor executor = new AiAgentExecutor(store, assistant, governance);

    @Test
    void resumesQueuedRunWithPersistedSelectionAndBackgroundAuthorization() {
        AiAgentRun run = run();
        when(store.resumable(10)).thenReturn(Collections.singletonList(run));
        when(store.readSkip(run)).thenReturn(Arrays.asList(1));
        when(store.readEdits(run)).thenReturn(Collections.singletonList(new AiAssistantPlanStepEdit()));

        executor.resume();

        ArgumentCaptor<AiAssistantPlanConfirmRequest> request = ArgumentCaptor.forClass(AiAssistantPlanConfirmRequest.class);
        verify(assistant).confirmPlan(org.mockito.ArgumentMatchers.eq("U1"), org.mockito.ArgumentMatchers.eq("W1"), request.capture(), any());
        assertEquals("R1", request.getValue().getRequestId());
        assertTrue(request.getValue().isBackground());
        assertEquals(Arrays.asList(1), request.getValue().getSkip());
        assertEquals(1, request.getValue().getSteps().size());
        verify(store, never()).fail(anyString(), anyString());
    }

    @Test
    void failedResumeStopsRetryLoopWithoutOverwritingActiveRun() {
        AiAgentRun run = run();
        when(store.resumable(10)).thenReturn(Collections.singletonList(run));
        when(assistant.confirmPlan(anyString(), anyString(), any(AiAssistantPlanConfirmRequest.class), any()))
                .thenThrow(new AppException(403, "自动执行授权已收回"));

        executor.resume();

        verify(store).fail("R1", "后台执行失败：自动执行授权已收回");
    }

    @Test
    void concurrentClaimConflictIsNotRecordedAsFailure() {
        AiAgentRun run = run();
        when(store.resumable(10)).thenReturn(Collections.singletonList(run));
        when(assistant.confirmPlan(anyString(), anyString(), any(AiAssistantPlanConfirmRequest.class), any()))
                .thenThrow(new AppException(409, "计划正在执行"));

        executor.resume();

        verify(store, never()).fail(anyString(), anyString());
    }

    @Test
    void pausedWorkspaceKeepsQueuedRunForLaterRecovery() {
        AiAgentRun run = run();
        when(store.resumable(10)).thenReturn(Collections.singletonList(run));
        doThrow(new AppException(423, "AI 助手已被空间管理员暂停")).when(governance).assertRunnable("W1");

        executor.resume();

        verify(store).defer("R1");
        verify(store, never()).fail(anyString(), anyString());
        verify(assistant, never()).confirmPlan(anyString(), anyString(), any(AiAssistantPlanConfirmRequest.class), any());
    }

    private static AiAgentRun run() {
        AiAgentRun run = new AiAgentRun();
        run.setId("R1");
        run.setUserId("U1");
        run.setWorkspaceId("W1");
        run.setStatus("queued");
        return run;
    }
}

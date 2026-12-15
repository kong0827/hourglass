package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.AiAssistantPlanConfirmResponse;
import com.hourglass.dto.AiAssistantPlanConfirmRequest;
import com.hourglass.dto.AiAssistantRequest;
import com.hourglass.dto.AiAssistantResponse;
import com.hourglass.entity.AiAgentTrigger;
import com.hourglass.mapper.AiAgentMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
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

class AiAgentTriggerServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private final AiAgentMapper mapper = mock(AiAgentMapper.class);
    private final AiAssistantService assistant = mock(AiAssistantService.class);
    private final AiAgentGovernanceService governance = mock(AiAgentGovernanceService.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final AiAgentTriggerService service = new AiAgentTriggerService(mapper, assistant, governance, access);

    @Test
    void dailyCronComputesTomorrowWhenTodaysTimeHasPassed() {
        AiAgentTrigger input = trigger("schedule");
        input.setScheduleCron("5 9 * * *");

        AiAgentTrigger saved = service.save(USER, WS, input);

        ArgumentCaptor<AiAgentTrigger> captor = ArgumentCaptor.forClass(AiAgentTrigger.class);
        verify(mapper).upsertTrigger(captor.capture());
        LocalDateTime next = captor.getValue().getNextRunAt();
        assertNotNull(next);
        assertEquals(9, next.getHour());
        assertEquals(5, next.getMinute());
        assertTrue(next.isAfter(LocalDateTime.now()));
    }

    @Test
    void invalidCronAndUnsupportedEventAreRejected() {
        AiAgentTrigger schedule = trigger("schedule");
        schedule.setScheduleCron("每天九点");
        assertEquals(400, assertThrows(AppException.class, () -> service.save(USER, WS, schedule)).getCode());

        AiAgentTrigger event = trigger("event");
        event.setEventType("task.deleted");
        assertEquals(400, assertThrows(AppException.class, () -> service.save(USER, WS, event)).getCode());
    }

    @Test
    void releaseAndFailedRunEventsAreAcceptedForEventTriggers() {
        AiAgentTrigger released = trigger("event");
        released.setEventType("version.published");
        assertEquals("version.published", service.save(USER, WS, released).getEventType());

        AiAgentTrigger failed = trigger("event");
        failed.setEventType("test.failed");
        assertEquals("test.failed", service.save(USER, WS, failed).getEventType());
    }

    @Test
    void updatingAnotherUsersTriggerIsRejectedWithoutUpsert() {
        AiAgentTrigger existing = trigger("event");
        existing.setId("T1");
        existing.setOwnerUserId("U2");
        when(mapper.selectTrigger("T1")).thenReturn(existing);
        AiAgentTrigger input = trigger("event");
        input.setId("T1");

        assertEquals(404, assertThrows(AppException.class, () -> service.save(USER, WS, input)).getCode());
        verify(mapper, never()).upsertTrigger(any(AiAgentTrigger.class));
    }

    @Test
    void eventTriggerOnlyReadsUnlessThePlanHasExplicitAutoGrants() {
        AiAgentTrigger trigger = trigger("event");
        trigger.setId("T1");
        when(access.canView(WS, USER, "P1")).thenReturn(true);
        when(mapper.selectEventTriggers(WS, "task.changed", "P1")).thenReturn(Collections.singletonList(trigger));
        when(mapper.claimEventTrigger(eq("T1"), eq(WS), eq("task.changed"), eq("P1"), eq(1),
                anyString(), any(LocalDateTime.class), any(LocalDateTime.class))).thenAnswer(invocation -> {
                    active(trigger, invocation.getArgument(5));
                    return 1;
                });
        when(mapper.selectTrigger("T1")).thenReturn(trigger);
        AiAssistantResponse answer = new AiAssistantResponse();
        answer.setIntent("answer");
        when(assistant.chat(eq(USER), eq(WS), eq(WS), any(AiAssistantRequest.class), isNull(), any())).thenReturn(answer);

        service.onEvent(WS, "task.changed", "P1");

        verify(assistant).chat(eq(USER), eq(WS), eq(WS), any(AiAssistantRequest.class), isNull(), any());
        verify(assistant, never()).confirmPlan(anyString(), anyString(), any(AiAssistantPlanConfirmRequest.class), any());
        verify(mapper).touchTrigger(eq("T1"), anyString(), any(LocalDateTime.class), isNull(), eq("已完成"));
    }

    @Test
    void scheduledPlanIsConfirmedInBackgroundAndReceivesProjectContext() {
        AiAgentTrigger trigger = trigger("schedule");
        trigger.setId("T1");
        trigger.setProjectId("P1");
        LocalDateTime now = LocalDateTime.now();
        when(access.canView(WS, USER, "P1")).thenReturn(true);
        when(mapper.selectDueScheduleTriggers(any(LocalDateTime.class), eq(10)))
                .thenReturn(Collections.singletonList(trigger));
        when(mapper.selectTrigger("T1")).thenReturn(trigger);
        when(mapper.claimScheduleTrigger(eq("T1"), anyString(), eq(1), any(LocalDateTime.class), any(LocalDateTime.class)))
                .thenAnswer(invocation -> {
                    active(trigger, invocation.getArgument(1));
                    return 1;
                });
        AiAssistantResponse plan = new AiAssistantResponse();
        plan.setPlan(new com.hourglass.dto.AiAssistantPlan());
        plan.setRequestId("R1");
        when(assistant.chat(eq(USER), eq(WS), eq(WS), any(AiAssistantRequest.class), isNull(), any())).thenReturn(plan);
        AiAssistantPlanConfirmResponse confirmed = new AiAssistantPlanConfirmResponse();
        confirmed.setStatus("completed");
        when(assistant.confirmPlan(eq(USER), eq(WS), any(AiAssistantPlanConfirmRequest.class), isNull()))
                .thenReturn(confirmed);

        service.runDue();

        ArgumentCaptor<AiAssistantRequest> request = ArgumentCaptor.forClass(AiAssistantRequest.class);
        verify(assistant).chat(eq(USER), eq(WS), eq(WS), request.capture(), isNull(), any());
        assertEquals("P1", request.getValue().getContext().getProjectId());
        ArgumentCaptor<AiAssistantPlanConfirmRequest> confirm = ArgumentCaptor.forClass(AiAssistantPlanConfirmRequest.class);
        verify(assistant).confirmPlan(eq(USER), eq(WS), confirm.capture(), isNull());
        assertTrue(confirm.getValue().isBackground());
        assertEquals("R1", confirm.getValue().getRequestId());
        verify(mapper).touchTrigger(eq("T1"), anyString(), any(LocalDateTime.class), any(LocalDateTime.class), eq("已完成"));
    }

    @Test
    void aiWritesAreIsolatedFromBusinessEventTriggers() {
        assertFalse(AiAgentTriggerService.isAiAction());
        String result = AiAgentTriggerService.runIsolated(() -> {
            assertTrue(AiAgentTriggerService.isAiAction());
            return "done";
        });
        assertEquals("done", result);
        assertFalse(AiAgentTriggerService.isAiAction());
    }

    @Test
    void eventTriggerSkipsProjectHiddenFromItsOwner() {
        AiAgentTrigger trigger = trigger("event");
        trigger.setId("T1");
        trigger.setConfigVersion(1);
        when(mapper.selectEventTriggers(WS, "task.changed", "P1")).thenReturn(Collections.singletonList(trigger));

        service.onEvent(WS, "task.changed", "P1");

        verify(mapper, never()).claimEventTrigger(anyString(), anyString(), anyString(), anyString(),
                org.mockito.ArgumentMatchers.anyInt(), anyString(), any(), any());
        verify(assistant, never()).chat(anyString(), anyString(), anyString(), any(), any(), any());
    }

    @Test
    void editedTriggerInvalidatesAnInFlightRunBeforeWriting() {
        AiAgentTrigger trigger = trigger("event");
        trigger.setId("T1");
        when(mapper.selectEventTriggers(WS, "task.changed", "P1")).thenReturn(Collections.singletonList(trigger));
        when(access.canView(WS, USER, "P1")).thenReturn(true);
        java.util.concurrent.atomic.AtomicReference<AiAgentTrigger> current =
                new java.util.concurrent.atomic.AtomicReference<AiAgentTrigger>();
        when(mapper.claimEventTrigger(eq("T1"), eq(WS), eq("task.changed"), eq("P1"), eq(1),
                anyString(), any(), any())).thenAnswer(invocation -> {
                    active(trigger, invocation.getArgument(5));
                    AiAgentTrigger snapshot = new AiAgentTrigger();
                    org.springframework.beans.BeanUtils.copyProperties(trigger, snapshot);
                    current.set(snapshot);
                    return 1;
                });
        when(mapper.selectTrigger("T1")).thenAnswer(invocation -> current.get());
        java.util.concurrent.atomic.AtomicBoolean answered = new java.util.concurrent.atomic.AtomicBoolean();
        org.mockito.Mockito.doAnswer(invocation -> {
            answered.set(true);
            current.get().setConfigVersion(2);
            ((Runnable) invocation.getArgument(5)).run();
            return new AiAssistantResponse();
        }).when(assistant).chat(eq(USER), eq(WS), eq(WS), any(AiAssistantRequest.class), isNull(), any());

        service.onEvent(WS, "task.changed", "P1");

        assertTrue(answered.get(), "chat 回调应被执行");
        verify(assistant).chat(eq(USER), eq(WS), eq(WS), any(AiAssistantRequest.class), isNull(), any());
        verify(assistant, never()).confirmAuto(anyString(), anyString(), anyString());
        verify(mapper).touchTrigger(eq("T1"), anyString(), any(LocalDateTime.class), isNull(),
                org.mockito.ArgumentMatchers.startsWith("失败："));
    }

    @Test
    void derivedSignalEventsAreAcceptedOnlyWithProjectScope() {
        when(access.canView(WS, USER, "P1")).thenReturn(true);
        String[] derived = new String[]{"task.overdue", "task.blocked", "demand.review_stale",
                "defect.density_up", "version.readiness_changed"};
        for (String eventType : derived) {
            AiAgentTrigger withProject = trigger("event");
            withProject.setEventType(eventType);
            withProject.setProjectId("P1");
            assertEquals(eventType, service.save(USER, WS, withProject).getEventType());

            AiAgentTrigger noProject = trigger("event");
            noProject.setEventType(eventType);
            assertEquals(400, assertThrows(AppException.class, () -> service.save(USER, WS, noProject)).getCode());
        }
        AiAgentTrigger businessEvent = trigger("event");
        businessEvent.setEventType("task.changed");
        assertEquals("task.changed", service.save(USER, WS, businessEvent).getEventType());
    }

    private static void active(AiAgentTrigger trigger, String owner) {
        trigger.setConfigVersion(1);
        trigger.setLockedBy(owner);
        trigger.setLockedUntil(LocalDateTime.now().plusMinutes(1));
    }

    private static AiAgentTrigger trigger(String type) {
        AiAgentTrigger trigger = new AiAgentTrigger();
        trigger.setWorkspaceId(WS);
        trigger.setOwnerUserId(USER);
        trigger.setName("助手任务");
        trigger.setPrompt("检查当前项目进展");
        trigger.setTriggerType(type);
        trigger.setScheduleCron("0 9 5 * * *");
        trigger.setEventType("task.changed");
        trigger.setEnabled(Boolean.TRUE);
        trigger.setConfigVersion(1);
        return trigger;
    }
}

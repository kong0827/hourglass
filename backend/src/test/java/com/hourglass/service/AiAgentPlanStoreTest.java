package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.mapper.AiAgentMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AiAgentPlanStoreTest {

    private final AiAgentMapper mapper = mock(AiAgentMapper.class);
    private final AiAgentPlanStore store = new AiAgentPlanStore(mapper, new ObjectMapper());

    @Test
    void confirmationInputIsSavedUnderTheSameLockBeforeClaiming() {
        com.hourglass.entity.AiAgentRun run = new com.hourglass.entity.AiAgentRun();
        run.setId("R1");
        run.setUserId("U1");
        run.setWorkspaceId("W1");
        run.setStatus("failed");
        when(mapper.selectRunForUpdate("R1")).thenReturn(run);
        when(mapper.claimRun(eq("R1"), eq("owner"), any(LocalDateTime.class), any(LocalDateTime.class))).thenReturn(1);

        assertTrue(store.saveAndClaim("U1", "W1", "R1", "owner",
                java.util.Collections.singletonList(1), java.util.Collections.emptyList(), 120));

        org.mockito.InOrder order = org.mockito.Mockito.inOrder(mapper);
        order.verify(mapper).selectRunForUpdate("R1");
        order.verify(mapper).updateRun(run);
        order.verify(mapper).claimRun(eq("R1"), eq("owner"), any(LocalDateTime.class), any(LocalDateTime.class));
        assertTrue(run.getSkipJson().contains("1"));
    }

    @Test
    void runningPlanRejectsNewConfirmationInput() {
        com.hourglass.entity.AiAgentRun run = new com.hourglass.entity.AiAgentRun();
        run.setId("R1");
        run.setUserId("U1");
        run.setWorkspaceId("W1");
        run.setStatus("running");
        when(mapper.selectRunForUpdate("R1")).thenReturn(run);

        org.junit.jupiter.api.Assertions.assertEquals(409, org.junit.jupiter.api.Assertions.assertThrows(
                com.hourglass.common.AppException.class, () -> store.saveAndClaim("U1", "W1", "R1", "owner",
                        java.util.Collections.emptyList(), java.util.Collections.emptyList(), 120)).getCode());
        org.mockito.Mockito.verify(mapper, org.mockito.Mockito.never()).updateRun(any());
    }

    @Test
    void renewalRequiresActiveRunOwnedBySameLeaseHolder() {
        LocalDateTime now = LocalDateTime.of(2026, 12, 1, 9, 0);
        when(mapper.renewRun(eq("R1"), eq("owner"), any(LocalDateTime.class), any(LocalDateTime.class)))
                .thenAnswer(invocation -> {
                    LocalDateTime start = invocation.getArgument(2);
                    LocalDateTime until = invocation.getArgument(3);
                    assertTrue(until.isAfter(start), "续期必须推进租约截止时间");
                    return 1;
                }).thenReturn(0);
        when(mapper.renewRun(eq("R1"), eq("other"), any(LocalDateTime.class), any(LocalDateTime.class)))
                .thenReturn(0);

        assertTrue(store.renew("R1", "owner", 120));
        assertFalse(store.renew("R1", "other", 120));
        assertFalse(store.renew("R1", "owner", 120));
    }
}

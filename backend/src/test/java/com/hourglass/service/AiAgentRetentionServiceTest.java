package com.hourglass.service;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.lang.reflect.Field;
import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AiAgentRetentionServiceTest {

    @Test
    void purgeOnceStopsAfterShortBatch() {
        AiAgentPlanStore store = mock(AiAgentPlanStore.class);
        when(store.purgeBefore(any(LocalDateTime.class), anyInt())).thenReturn(3);
        AiAgentRetentionService service = service(store, true, 90, 10);

        assertEquals(3, service.purgeOnce());
        verify(store, times(1)).purgeBefore(any(LocalDateTime.class), anyInt());
    }

    @Test
    void purgeOnceLoopsUntilBatchShorterThanSize() {
        AiAgentPlanStore store = mock(AiAgentPlanStore.class);
        when(store.purgeBefore(any(LocalDateTime.class), anyInt())).thenReturn(2, 2, 1);
        AiAgentRetentionService service = service(store, true, 90, 2);

        assertEquals(5, service.purgeOnce());
        verify(store, times(3)).purgeBefore(any(LocalDateTime.class), anyInt());
    }

    @Test
    void purgeOnceStopsAtMaxBatchesEvenWhenFull() {
        AiAgentPlanStore store = mock(AiAgentPlanStore.class);
        when(store.purgeBefore(any(LocalDateTime.class), anyInt())).thenReturn(1);
        AiAgentRetentionService service = service(store, true, 90, 1);

        assertEquals(40, service.purgeOnce());
        verify(store, times(40)).purgeBefore(any(LocalDateTime.class), anyInt());
    }

    @Test
    void purgeOnceUsesRetentionWindowForCutoff() {
        AiAgentPlanStore store = mock(AiAgentPlanStore.class);
        when(store.purgeBefore(any(LocalDateTime.class), anyInt())).thenReturn(0);
        AiAgentRetentionService service = service(store, true, 90, 500);
        LocalDateTime before = LocalDateTime.now().minusDays(90);

        service.purgeOnce();

        ArgumentCaptor<LocalDateTime> cutoff = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(store).purgeBefore(cutoff.capture(), anyInt());
        assertTrue(cutoff.getValue().isAfter(before.minusMinutes(1)));
        assertTrue(cutoff.getValue().isBefore(before.plusMinutes(1)));
    }

    @Test
    void purgeSkipsEntirelyWhenDisabled() {
        AiAgentPlanStore store = mock(AiAgentPlanStore.class);
        AiAgentRetentionService service = service(store, false, 90, 500);

        service.purge();

        verify(store, never()).purgeBefore(any(LocalDateTime.class), anyInt());
    }

    private static AiAgentRetentionService service(AiAgentPlanStore store, boolean enabled,
                                                   int days, int batch) {
        AiAgentRetentionService service = new AiAgentRetentionService(store);
        set(service, "enabled", enabled);
        set(service, "retentionDaysDefault", days);
        set(service, "batchSize", batch);
        return service;
    }

    private static void set(AiAgentRetentionService service, String field, Object value) {
        try {
            Field f = AiAgentRetentionService.class.getDeclaredField(field);
            f.setAccessible(true);
            f.set(service, value);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }
}

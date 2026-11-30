package com.hourglass.service;

import com.hourglass.common.AppException;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** 能力额度：0 = 不限额；超限返回 429；助手不按次数计量 */
class AiCapabilityGuardTest {

    private final AiUsageService usageService = mock(AiUsageService.class);
    private final AiCapabilityGuard guard = new AiCapabilityGuard(usageService);

    @Test
    void unlimitedDoesNotTouchUsage() {
        ReflectionTestUtils.setField(guard, "dailyLimit", 0);
        assertDoesNotThrow(() -> guard.check("W1", "reqdoc.testcases"));
        verifyNoInteractions(usageService);
    }

    @Test
    void blocksWhenTodayCountReachesLimit() {
        ReflectionTestUtils.setField(guard, "dailyLimit", 2);
        when(usageService.callsToday("W1", "feature:testcase_gen")).thenReturn(2);

        AppException e = assertThrows(AppException.class, () -> guard.check("W1", "reqdoc.testcases"));
        assertEquals(429, e.getCode());
        assertEquals(true, e.getMessage().contains("今日 AI 次数已用完"));
    }

    @Test
    void allowsWhenBelowLimit() {
        ReflectionTestUtils.setField(guard, "dailyLimit", 2);
        when(usageService.callsToday("W1", "feature:testcase_gen")).thenReturn(1);

        assertDoesNotThrow(() -> guard.check("W1", "reqdoc.testcases"));
        verify(usageService).callsToday("W1", "feature:testcase_gen");
    }

    @Test
    void assistantIsNotMetered() {
        ReflectionTestUtils.setField(guard, "dailyLimit", 2);
        assertDoesNotThrow(() -> guard.check("W1", "assistant.chat"));
        verify(usageService, org.mockito.Mockito.never()).callsToday(anyString(), anyString());
    }
}

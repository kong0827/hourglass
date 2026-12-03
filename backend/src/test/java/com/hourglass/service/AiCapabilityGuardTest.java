package com.hourglass.service;

import com.hourglass.common.AppException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** 能力额度与能力域：0 = 不限额；关闭的域拒绝；只建议档位不放行写入 */
class AiCapabilityGuardTest {

    private final AiUsageService usageService = mock(AiUsageService.class);
    private final AiDomainSettingService domainSettings = mock(AiDomainSettingService.class);
    private final AiCapabilityGuard guard = new AiCapabilityGuard(usageService, domainSettings);

    @BeforeEach
    void defaults() {
        when(domainSettings.isEnabled(anyString(), anyString())).thenReturn(true);
        when(domainSettings.tier(anyString(), anyString())).thenReturn("confirm");
    }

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
        verify(usageService, never()).callsToday(anyString(), anyString());
    }

    @Test
    void disabledDomainBlocksGeneration() {
        when(domainSettings.isEnabled("W1", "compose")).thenReturn(false);
        AppException e = assertThrows(AppException.class, () -> guard.check("W1", "reqdoc.testcases"));
        assertEquals(403, e.getCode());
        assertEquals(true, e.getMessage().contains("成文"));
    }

    @Test
    void suggestTierBlocksApplyButNotGenerate() {
        when(domainSettings.tier("W1", "compose")).thenReturn("suggest");
        assertDoesNotThrow(() -> guard.check("W1", "reqdoc.testcases"));

        AppException e = assertThrows(AppException.class, () -> guard.checkApply("W1", "reqdoc.testcases"));
        assertEquals(403, e.getCode());
        assertEquals(true, e.getMessage().contains("只建议"));
    }

    @Test
    void applyWithoutEndpointIsAlwaysAllowed() {
        when(domainSettings.tier("W1", "doc")).thenReturn("suggest");
        assertDoesNotThrow(() -> guard.checkApply("W1", "reqdoc.summary"));
    }

    @Test
    void assistantApplyIsNeverGatedByDomain() {
        assertDoesNotThrow(() -> guard.checkApply("W1", "assistant.chat"));
    }
}

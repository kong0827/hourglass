package com.hourglass.service;

import com.hourglass.dto.AiPlanAuditResponse;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** 计划发布结论：必测是硬门槛，失败/阻塞/未执行算风险，其余才算就绪 */
class AiPlanAuditServiceTest {

    @Test
    void requiredNotPassedBlocksRegardlessOfOtherCounts() {
        AiPlanAuditResponse res = res(1, 0, 0, 0);
        assertEquals("blocked", AiPlanAuditService.verdictOf(res));
    }

    @Test
    void failuresBlockedOrUnexecutedStayAtRisk() {
        assertEquals("at_risk", AiPlanAuditService.verdictOf(res(0, 2, 0, 0)));
        assertEquals("at_risk", AiPlanAuditService.verdictOf(res(0, 0, 1, 0)));
        assertEquals("at_risk", AiPlanAuditService.verdictOf(res(0, 0, 0, 3)));
    }

    @Test
    void onlyPassedOrSkippedIsReady() {
        assertEquals("ready", AiPlanAuditService.verdictOf(res(0, 0, 0, 0)));
    }

    @Test
    void unknownLevelFallsBackToInfo() {
        assertEquals("info", AiPlanAuditService.normalizeLevel("fatal"));
        assertEquals("warn", AiPlanAuditService.normalizeLevel(" WARN "));
        assertEquals("blocker", AiPlanAuditService.normalizeLevel("blocker"));
    }

    private static AiPlanAuditResponse res(int requiredNotPassed, int failed, int blocked, int unexecuted) {
        AiPlanAuditResponse res = new AiPlanAuditResponse();
        res.setRequiredNotPassedCount(requiredNotPassed);
        res.setFailedCount(failed);
        res.setBlockedCount(blocked);
        res.setUnexecutedCount(unexecuted);
        return res;
    }
}

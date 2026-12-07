package com.hourglass.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** 用例完整性检查的计分口径：部分覆盖按半分，结论只由缺口与覆盖率决定 */
class AiCaseAuditServiceTest {

    @Test
    void coverageWeightsPartialAsHalf() {
        assertEquals(100, AiCaseAuditService.coverageOf(4, 0, 4));
        assertEquals(88, AiCaseAuditService.coverageOf(3, 1, 4));
        assertEquals(50, AiCaseAuditService.coverageOf(1, 2, 4));
        assertEquals(0, AiCaseAuditService.coverageOf(0, 0, 0));
    }

    @Test
    void verdictNeverCallsGapsComplete() {
        assertEquals("complete", AiCaseAuditService.verdictOf(100, 0, 0));
        assertEquals("gaps", AiCaseAuditService.verdictOf(80, 0, 1), "部分覆盖也不算完整");
        assertEquals("gaps", AiCaseAuditService.verdictOf(60, 1, 0));
        assertEquals("thin", AiCaseAuditService.verdictOf(40, 3, 0));
    }

    @Test
    void unknownStatusFallsBackToMissing() {
        assertEquals("covered", AiCaseAuditService.normalizeStatus(" Covered "));
        assertEquals("partial", AiCaseAuditService.normalizeStatus("PARTIAL"));
        assertEquals("missing", AiCaseAuditService.normalizeStatus("done"));
        assertEquals("missing", AiCaseAuditService.normalizeStatus(null));
    }
}

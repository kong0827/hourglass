package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.PlanBatchActionResult;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

/** 批量动作逐项执行：一项失败不影响其他项，失败原因原样带回。 */
public class TestPlanBatchServiceTest {

    private final TestPlanService planService = mock(TestPlanService.class);
    private final TestPlanBatchService service = new TestPlanBatchService(planService);

    @Test
    public void linkVersionKeepsPartialSuccess() {
        doThrow(new AppException(403, "无权修改该计划"))
                .when(planService).setVersion("U1", "W1", "TP2", "V1");

        PlanBatchActionResult result = service.linkVersion("U1", "W1", Arrays.asList("TP1", "TP2"), "V1");

        assertNotNull(result);
        assertEquals(1, result.getSucceeded());
        assertEquals(1, result.getFailed());
        assertEquals(2, result.getItems().size());
        assertTrue(result.getItems().get(0).isOk());
        assertEquals("无权修改该计划", result.getItems().get(1).getMessage());
        verify(planService).setVersion("U1", "W1", "TP1", "V1");
        verify(planService).setVersion("U1", "W1", "TP2", "V1");
    }

    @Test
    public void setStatusRequiresStatus() {
        AppException e = assertThrows(AppException.class,
                () -> service.setStatus("U1", "W1", Collections.singletonList("TP1"), " ", null));
        assertEquals(400, e.getCode());
        verify(planService, never()).setStatus(anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    public void emptyIdsRejected() {
        AppException e = assertThrows(AppException.class,
                () -> service.delete("U1", "W1", Collections.<String>emptyList()));
        assertEquals(400, e.getCode());
    }

    @Test
    public void setRequiredPerCaseKeepsPartialSuccess() {
        doThrow(new AppException(404, "用例不在计划内"))
                .when(planService).setRequired("U1", "W1", "TP1", "C2", true);

        PlanBatchActionResult result = service.setRequired("U1", "W1", "TP1", Arrays.asList("C1", "C2"), true);

        assertEquals(1, result.getSucceeded());
        assertEquals(1, result.getFailed());
        assertTrue(result.getItems().get(0).getMessage().contains("必测"));
        assertEquals("用例不在计划内", result.getItems().get(1).getMessage());
        verify(planService).setRequired("U1", "W1", "TP1", "C1", true);
    }

    @Test
    public void removeCasesUsesSingleCaseService() {
        PlanBatchActionResult result = service.removeCases("U1", "W1", "TP1", Arrays.asList("C1", "C2"));

        assertEquals(2, result.getSucceeded());
        verify(planService).removeCase("U1", "W1", "TP1", "C1");
        verify(planService).removeCase("U1", "W1", "TP1", "C2");
    }

    @Test
    public void deleteFallsBackToGenericMessage() {
        doThrow(new RuntimeException((String) null))
                .when(planService).delete("U1", "W1", "TP1");

        PlanBatchActionResult result = service.delete("U1", "W1", Collections.singletonList("TP1"));

        assertEquals(0, result.getSucceeded());
        assertEquals(1, result.getFailed());
        assertEquals("操作失败", result.getItems().get(0).getMessage());
    }
}

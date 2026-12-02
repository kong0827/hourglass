package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.dto.PlanBatchRequest;
import com.hourglass.dto.PlanBatchRunResult;
import com.hourglass.entity.TestPlan;
import com.hourglass.mapper.TestPlanCaseMapper;
import com.hourglass.mapper.TestPlanMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.transaction.PlatformTransactionManager;

import java.security.MessageDigest;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class PlanBatchRunServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String PLAN = "TP1";
    private static final String KEY = "batch-request-0001";

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final TestPlanMapper plans = mock(TestPlanMapper.class);
    private final TestPlanCaseMapper planCases = mock(TestPlanCaseMapper.class);
    private final TestCaseService caseService = mock(TestCaseService.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final AuditService audit = mock(AuditService.class);
    private final ObjectMapper json = new ObjectMapper();
    private final PlanBatchRunService service = new PlanBatchRunService(jdbc,
            mock(PlatformTransactionManager.class), json, plans, planCases, caseService, access, audit);

    @Test
    void rejectsMissingRequestKeyBeforeWriting() {
        PlanBatchRequest req = request();
        req.setRequestKey(null);
        assertThrows(AppException.class, () -> service.batchRun(USER, WS, PLAN, req));
        verifyNoInteractions(jdbc);
    }

    @Test
    void completedRequestReplaysSavedResultEvenWhenPlanIsDone() throws Exception {
        TestPlan plan = plan("done");
        when(plans.selectById(PLAN)).thenReturn(plan);
        PlanBatchRunService.Batch batch = new PlanBatchRunService.Batch("PB1", requestHash(request()), true);
        when(jdbc.query(anyString(), ArgumentMatchers.<RowMapper<PlanBatchRunService.Batch>>any(),
                eq(WS), eq(USER), eq(PLAN), eq(KEY))).thenReturn(Collections.singletonList(batch));
        when(jdbc.queryForObject(anyString(), eq(Integer.class), eq("PB1"))).thenReturn(1);
        PlanBatchRunResult.Item item = new PlanBatchRunResult.Item();
        item.setCaseId("C1");
        item.setOutcome("saved");
        item.setStatus("failed");
        item.setRunId("RUN1");
        when(jdbc.query(anyString(), ArgumentMatchers.<RowMapper<PlanBatchRunResult.Item>>any(), eq("PB1")))
                .thenReturn(Collections.singletonList(item));

        PlanBatchRunResult result = service.batchRun(USER, WS, PLAN, request());

        assertEquals(1, result.getSucceeded());
        assertEquals("RUN1", result.getItems().get(0).getRunId());
        verify(caseService, never()).runForBatch(any(), any(), any(), any(), any());
    }

    @Test
    void rejectsRequestKeyReuseWithDifferentPayload() throws Exception {
        when(plans.selectById(PLAN)).thenReturn(plan("running"));
        PlanBatchRunService.Batch batch = new PlanBatchRunService.Batch("PB1", "different", false);
        when(jdbc.query(anyString(), ArgumentMatchers.<RowMapper<PlanBatchRunService.Batch>>any(),
                eq(WS), eq(USER), eq(PLAN), eq(KEY))).thenReturn(Collections.singletonList(batch));
        PlanBatchRequest req = request();
        req.setNote("changed");

        AppException ex = assertThrows(AppException.class, () -> service.batchRun(USER, WS, PLAN, req));

        assertEquals(409, ex.getCode());
        verify(caseService, never()).runForBatch(any(), any(), any(), any(), any());
    }

    /** 单条执行失败（如 403）时：整批仍能提交，失败项的 case_id 必须记请求里的用例 ID，
        而不是 pending 行里尚为 NULL 的 case_id（否则前端无法把失败定位回具体用例）。 */
    @Test
    void failedItemKeepsRequestCaseIdAndBatchStillCompletes() throws Exception {
        when(plans.selectById(PLAN)).thenReturn(plan("running"));
        when(planCases.selectCaseIds(PLAN)).thenReturn(Collections.singletonList("C1"));
        when(caseService.runForBatch(eq(USER), eq(WS), eq("C1"), any(), eq(PLAN)))
                .thenThrow(new AppException(403, "无执行权限"));
        final Map<String, Object> savedRow = new LinkedHashMap<String, Object>();
        when(jdbc.update(anyString(), ArgumentMatchers.<Object[]>any())).thenAnswer(inv -> {
            String sql = inv.getArgument(0);
            if (sql.startsWith("UPDATE test_plan_batch_run_item SET case_id=?")) {
                Object[] args = inv.getArguments();
                savedRow.put("caseId", args[1]);
                savedRow.put("outcome", args[2]);
                savedRow.put("errorCode", args[6]);
                savedRow.put("message", args[7]);
            }
            return 1;
        });
        when(jdbc.query(anyString(), ArgumentMatchers.<RowMapper<Object>>any(), anyString(), eq(0)))
                .thenAnswer(inv -> {
                    PlanBatchRunResult.Item pending = new PlanBatchRunResult.Item();
                    return Collections.singletonList(pending);
                });
        when(jdbc.query(anyString(), ArgumentMatchers.<RowMapper<Object>>any(), anyString()))
                .thenAnswer(inv -> {
                    PlanBatchRunResult.Item item = new PlanBatchRunResult.Item();
                    item.setCaseId((String) savedRow.get("caseId"));
                    item.setOutcome((String) savedRow.get("outcome"));
                    item.setErrorCode((String) savedRow.get("errorCode"));
                    item.setMessage((String) savedRow.get("message"));
                    return Collections.singletonList(item);
                });
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any())).thenReturn(1);

        PlanBatchRunResult result = service.batchRun(USER, WS, PLAN, request());

        assertEquals(1, result.getFailed());
        assertEquals(0, result.getSucceeded());
        assertEquals("C1", result.getItems().get(0).getCaseId());
        assertEquals("HTTP_403", result.getItems().get(0).getErrorCode());
        assertEquals("C1", savedRow.get("caseId"));
    }

    private static PlanBatchRequest request() {
        PlanBatchRequest req = new PlanBatchRequest();
        req.setCaseIds(Collections.singletonList("C1"));
        req.setStatus("failed");
        req.setNote("failure");
        req.setEnvironment("Chrome 121");
        req.setRequestKey(KEY);
        return req;
    }

    private static TestPlan plan(String status) {
        TestPlan plan = new TestPlan();
        plan.setId(PLAN);
        plan.setWorkspaceId(WS);
        plan.setReqId("R1");
        plan.setName("回归");
        plan.setStatus(status);
        return plan;
    }

    private String requestHash(PlanBatchRequest req) throws Exception {
        Map<String, Object> payload = new LinkedHashMap<String, Object>();
        payload.put("caseIds", req.getCaseIds());
        payload.put("status", req.getStatus());
        payload.put("note", req.getNote());
        payload.put("environment", req.getEnvironment());
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(payload));
        StringBuilder hex = new StringBuilder(digest.length * 2);
        for(byte b : digest){
            hex.append(Character.forDigit((b >>> 4) & 0xf, 16));
            hex.append(Character.forDigit(b & 0xf, 16));
        }
        return hex.toString();
    }
}

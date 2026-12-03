package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiReleaseFixRequest;
import com.hourglass.dto.AiReleaseFixResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 发布表单 AI 修正：候选校验、字段白名单、枚举与空值语义 */
class AiReleaseFixServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String PROJECT = "P1";

    private final AiConfigService configs = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final AiReleaseFixService service = new AiReleaseFixService(configs, client, access);

    @BeforeEach
    void setUp() {
        when(configs.resolve(anyString(), eq(WS))).thenReturn(mock(AiConfig.class));
    }

    private static AiClient.Reply reply(String json) {
        AiClient.Reply r = new AiClient.Reply();
        r.content = json;
        r.model = "mock-model";
        r.promptTokens = 120;
        r.completionTokens = 45;
        r.sourceLabel = "团队 AI";
        return r;
    }

    private static AiReleaseFixRequest request(String mode) {
        AiReleaseFixRequest req = new AiReleaseFixRequest();
        req.setProjectId(PROJECT);
        req.setMode(mode);
        req.setVersionName("2.4.0");
        req.setError("关联计划的目标键与实际目标键不一致");
        AiReleaseFixRequest.Draft draft = new AiReleaseFixRequest.Draft();
        draft.setEnvironment("production");
        draft.setResult("success");
        draft.setOperation("deploy");
        draft.setCoverage("full");
        req.setDraft(draft);
        return req;
    }

    private static AiReleaseFixRequest.Plan plan(String id, String name, String status, String keys) {
        AiReleaseFixRequest.Plan p = new AiReleaseFixRequest.Plan();
        p.setId(id);
        p.setName(name);
        p.setEnvironment("production");
        p.setCoverage("full");
        p.setStatus(status);
        p.setTargetKeys(keys);
        p.setPlannedAt("2026-12-01 10:00");
        return p;
    }

    private static AiReleaseFixRequest.Event event(String id, String label, String result,
                                                   String operation, String keys) {
        AiReleaseFixRequest.Event e = new AiReleaseFixRequest.Event();
        e.setId(id);
        e.setLabel(label);
        e.setResult(result);
        e.setEnvironment("production");
        e.setOperation(operation);
        e.setTargetKeys(keys);
        e.setOccurredAt("2026-11-20 09:00");
        return e;
    }

    @Test
    void appliesCandidatePlanAndEnvironmentWithServerLabels() {
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true)))
                .thenReturn(reply("{\"changes\":["
                        + "{\"field\":\"planId\",\"to\":\"PLAN-1\",\"reason\":\"选择就绪计划\"},"
                        + "{\"field\":\"environment\",\"to\":\"staging\",\"reason\":\"目标环境是预发布\"}],"
                        + "\"note\":\"按计划校验修正\"}"));
        AiReleaseFixRequest req = request(AiReleaseFixService.MODE_RECORD);
        req.setPlans(Arrays.asList(plan("PLAN-1", "2.4.0 正式发布", "ready", "cn-north")));

        AiReleaseFixResponse res = service.generate(USER, WS, req);

        assertEquals(AiReleaseFixService.MODE_RECORD, res.getMode());
        assertEquals(2, res.getChanges().size());
        AiReleaseFixResponse.Change first = res.getChanges().get(0);
        assertEquals("planId", first.getField());
        assertEquals("PLAN-1", first.getTo());
        assertEquals("未关联计划", first.getFromLabel());
        assertEquals("2.4.0 正式发布", first.getToLabel());
        AiReleaseFixResponse.Change second = res.getChanges().get(1);
        assertEquals("environment", second.getField());
        assertEquals("生产", second.getFromLabel());
        assertEquals("预发布", second.getToLabel());
        assertEquals("按计划校验修正", res.getNote());
        assertEquals(165, res.getUsage().getTotalTokens());
        verify(access).assertWrite(WS, USER, PROJECT);
    }

    @Test
    void inventedPlanIdIsIgnored() {
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true)))
                .thenReturn(reply("{\"changes\":[{\"field\":\"planId\",\"to\":\"PLAN-GHOST\",\"reason\":\"猜的\"}],\"note\":\"\"}"));
        AiReleaseFixRequest req = request(AiReleaseFixService.MODE_RECORD);
        req.getDraft().setPlanId("PLAN-1");
        req.setPlans(Arrays.asList(plan("PLAN-1", "2.4.0 正式发布", "ready", "cn-north")));

        AiReleaseFixResponse res = service.generate(USER, WS, req);

        assertTrue(res.getChanges().isEmpty(), "编造的计划 ID 不应产生变更");
        assertTrue(res.getNote().contains("没有可安全自动修正"));
    }

    @Test
    void forbiddenFieldsAreDropped() {
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true)))
                .thenReturn(reply("{\"changes\":["
                        + "{\"field\":\"occurredAt\",\"to\":\"2026-01-01\",\"reason\":\"改时间\"},"
                        + "{\"field\":\"executorId\",\"to\":\"U-9\",\"reason\":\"改人\"},"
                        + "{\"field\":\"result\",\"to\":\"failed\",\"reason\":\"应记失败\"}],\"note\":\"\"}"));
        AiReleaseFixRequest req = request(AiReleaseFixService.MODE_RECORD);

        AiReleaseFixResponse res = service.generate(USER, WS, req);

        assertEquals(1, res.getChanges().size());
        assertEquals("result", res.getChanges().get(0).getField());
        assertEquals("失败", res.getChanges().get(0).getToLabel());
    }

    @Test
    void targetKeysMustMatchCandidateSet() {
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true)))
                .thenReturn(reply("{\"changes\":[{\"field\":\"targetKeys\",\"to\":\"cn-west\",\"reason\":\"按计划\"}],\"note\":\"\"}"));
        AiReleaseFixRequest req = request(AiReleaseFixService.MODE_WORKBENCH);
        req.setPlans(Arrays.asList(plan("PLAN-1", "2.4.0 正式发布", "ready", "cn-north\ncn-east")));

        AiReleaseFixResponse res = service.generate(USER, WS, req);

        assertTrue(res.getChanges().isEmpty(), "不在候选清单内的目标键不应被采用");
    }

    @Test
    void targetKeysCopyCandidateSet() {
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true)))
                .thenReturn(reply("{\"changes\":[{\"field\":\"targetKeys\",\"to\":\"cn-east\\ncn-north\",\"reason\":\"按计划\"}],\"note\":\"\"}"));
        AiReleaseFixRequest req = request(AiReleaseFixService.MODE_WORKBENCH);
        req.setPlans(Arrays.asList(plan("PLAN-1", "2.4.0 正式发布", "ready", "cn-north\ncn-east")));

        AiReleaseFixResponse res = service.generate(USER, WS, req);

        assertEquals(1, res.getChanges().size());
        assertEquals("cn-north\ncn-east", res.getChanges().get(0).getTo(), "应采用候选清单的原始顺序");
        assertEquals("cn-north / cn-east", res.getChanges().get(0).getToLabel());
    }

    @Test
    void absentFieldsAreNotCleared() {
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true)))
                .thenReturn(reply("{\"changes\":[{\"field\":\"result\",\"to\":\"failed\",\"reason\":\"应记失败\"}],\"note\":\"\"}"));
        AiReleaseFixRequest req = request(AiReleaseFixService.MODE_RECORD);
        req.getDraft().setPlanId("PLAN-1");
        req.getDraft().setRelatedReleaseId("REL-1");
        req.getDraft().setArtifactRef("artifact-2.4.0.tar");
        req.setPlans(Arrays.asList(plan("PLAN-1", "2.4.0 正式发布", "ready", "cn-north")));
        req.setEvents(Arrays.asList(event("REL-1", "FIX-1001", "success", "deploy", "cn-north")));

        AiReleaseFixResponse res = service.generate(USER, WS, req);

        assertEquals(1, res.getChanges().size());
        assertEquals("result", res.getChanges().get(0).getField());
        for (AiReleaseFixResponse.Change ch : res.getChanges()) {
            assertFalse("planId".equals(ch.getField()), "模型没提的字段不能被清空");
            assertFalse("relatedReleaseId".equals(ch.getField()), "模型没提的字段不能被清空");
            assertFalse("artifactRef".equals(ch.getField()), "模型没提的字段不能被清空");
        }
    }

    @Test
    void noOpValueDoesNotBecomeChange() {
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true)))
                .thenReturn(reply("{\"changes\":["
                        + "{\"field\":\"environment\",\"to\":\"production\",\"reason\":\"保持\"},"
                        + "{\"field\":\"result\",\"to\":\"success\",\"reason\":\"保持\"}],\"note\":\"\"}"));
        AiReleaseFixRequest req = request(AiReleaseFixService.MODE_RECORD);

        AiReleaseFixResponse res = service.generate(USER, WS, req);

        assertTrue(res.getChanges().isEmpty(), "与原值相同的建议不应变成变更");
        assertTrue(res.getNote().contains("没有可安全自动修正"));
    }

    @Test
    void workbenchAppliesOperationCoverageAndDigestFromCandidates() {
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true)))
                .thenReturn(reply("{\"changes\":["
                        + "{\"field\":\"operation\",\"to\":\"rollback\",\"reason\":\"这次是回滚\"},"
                        + "{\"field\":\"coverage\",\"to\":\"partial\",\"reason\":\"只回滚部分实例\"},"
                        + "{\"field\":\"artifactDigest\",\"to\":\"ABC123\",\"reason\":\"沿用历史制品\"}],\"note\":\"\"}"));
        AiReleaseFixRequest req = request(AiReleaseFixService.MODE_WORKBENCH);
        AiReleaseFixRequest.Event e = event("REL-1", "FIX-1001", "success", "deploy", "cn-north");
        e.setArtifactDigest("abc123");
        req.setEvents(Arrays.asList(e));

        AiReleaseFixResponse res = service.generate(USER, WS, req);

        assertEquals(3, res.getChanges().size());
        assertEquals("operation", res.getChanges().get(0).getField());
        assertEquals("回滚", res.getChanges().get(0).getToLabel());
        assertEquals("coverage", res.getChanges().get(1).getField());
        assertEquals("部分", res.getChanges().get(1).getToLabel());
        assertEquals("artifactDigest", res.getChanges().get(2).getField());
        assertEquals("abc123", res.getChanges().get(2).getTo(), "SHA256 统一小写");
    }

    @Test
    void readOnlyProjectIsRejectedBeforeCallingModel() {
        doThrow(new AppException(403, "只读"))
                .when(access).assertWrite(WS, USER, PROJECT);

        AppException e = assertThrows(AppException.class,
                () -> service.generate(USER, WS, request(AiReleaseFixService.MODE_RECORD)));

        assertEquals(403, e.getCode());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    @Test
    void invalidModeIsRejectedBeforeCallingModel() {
        AiReleaseFixRequest req = request("other");

        AppException e = assertThrows(AppException.class, () -> service.generate(USER, WS, req));

        assertEquals(400, e.getCode());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    @Test
    void blankErrorIsRejectedBeforeCallingModel() {
        AiReleaseFixRequest req = request(AiReleaseFixService.MODE_RECORD);
        req.setError("   ");

        AppException e = assertThrows(AppException.class, () -> service.generate(USER, WS, req));

        assertEquals(400, e.getCode());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    @Test
    void promptCarriesErrorAndCandidates() {
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true)))
                .thenReturn(reply("{\"changes\":[],\"note\":\"人工处理\"}"));
        ArgumentCaptor<String> system = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> user = ArgumentCaptor.forClass(String.class);
        AiReleaseFixRequest req = request(AiReleaseFixService.MODE_WORKBENCH);
        req.setPlans(Arrays.asList(plan("PLAN-1", "2.4.0 正式发布", "ready", "cn-north")));

        service.generate(USER, WS, req);

        verify(client).chat(any(AiConfig.class), system.capture(), user.capture(), eq(true));
        assertTrue(system.getValue().contains("只能修改这些字段"));
        assertTrue(user.getValue().contains("关联计划的目标键与实际目标键不一致"));
        assertTrue(user.getValue().contains("id=PLAN-1"));
    }
}

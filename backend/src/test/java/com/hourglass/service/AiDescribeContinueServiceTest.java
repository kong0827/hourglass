package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiContinueRequest;
import com.hourglass.dto.AiContinueResponse;
import com.hourglass.entity.Demand;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 描述续写：清洗、去重、静默降级与字段白名单。 */
class AiDescribeContinueServiceTest {

    private final DemandService demandService = mock(DemandService.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);

    private final com.hourglass.mapper.TaskMapper taskMapper = mock(com.hourglass.mapper.TaskMapper.class);

    private final AiDescribeContinueService service =
            new AiDescribeContinueService(demandService, taskMapper, configService, client);

    @Test
    void returnsSanitizedContinuation() {
        demand("对账单导出");
        configOk();
        reply("{\"continuation\":\"\\\"支持按项目筛选后导出。\\\"\"}");

        AiContinueResponse res = service.continueText("U1", "W1", req("description",
                "财务月结时需要按项目导出对账单。当前只能整库导出后人工筛选", ""));

        assertFalse(res.isDegraded());
        assertEquals("支持按项目筛选后导出。", res.getContinuation());
        assertEquals(6, res.getUsage().getTotalTokens());
    }

    @Test
    void shortDraftSkipsModel() {
        demand("对账单导出");

        AiContinueResponse res = service.continueText("U1", "W1", req("description", "短", ""));

        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
        assertEquals("", res.getContinuation());
        assertFalse(res.isDegraded());
        assertNull(res.getUsage());
    }

    @Test
    void upstreamFailureSilent() {
        demand("对账单导出");
        configOk();
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean()))
                .thenThrow(new AppException(502, "上游超时"));

        AiContinueResponse res = service.continueText("U1", "W1", req("description",
                "财务月结时需要按项目导出对账单。当前只能整库导出后人工筛选", ""));

        assertTrue(res.isDegraded());
        assertEquals("", res.getContinuation());
    }

    @Test
    void duplicateOfBeforeDropped() {
        demand("对账单导出");
        configOk();
        reply("{\"continuation\":\"支持按项目筛选后导出。\"}");

        AiContinueResponse res = service.continueText("U1", "W1", req("description",
                "财务月结时需要按项目导出对账单，支持按项目筛选后导出。", ""));

        assertFalse(res.isDegraded());
        assertEquals("", res.getContinuation());
    }

    @Test
    void unconfiguredDegradesSilently() {
        demand("对账单导出");
        when(configService.resolve("U1", "W1")).thenThrow(AppException.badRequest("你还没配置 AI"));

        AiContinueResponse res = service.continueText("U1", "W1", req("description",
                "财务月结时需要按项目导出对账单。当前只能整库导出后人工筛选", ""));

        assertTrue(res.isDegraded());
        assertEquals("", res.getContinuation());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    @Test
    void fieldWhitelistRejected() {
        AppException e = assertThrows(AppException.class,
                () -> service.continueText("U1", "W1", req("title", "一些已经写好的描述内容", "")));
        assertEquals(400, e.getCode());
    }

    @Test
    void plainTextReplyAccepted() {
        demand("对账单导出");
        configOk();
        reply("支持按项目筛选后导出。");

        AiContinueResponse res = service.continueText("U1", "W1", req("description",
                "财务月结时需要按项目导出对账单。当前只能整库导出后人工筛选", ""));

        assertEquals("支持按项目筛选后导出。", res.getContinuation());
    }

    private AiContinueRequest req(String field, String before, String after) {
        AiContinueRequest r = new AiContinueRequest();
        r.setKind("demand");
        r.setId("D1");
        r.setField(field);
        r.setBefore(before);
        r.setAfter(after);
        return r;
    }

    private void demand(String title) {
        Demand d = new Demand();
        d.setId("D1");
        d.setWorkspaceId("W1");
        d.setTitle(title);
        when(demandService.getVisible("W1", "U1", "D1")).thenReturn(d);
    }

    private void configOk() {
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
    }

    private void reply(String content) {
        AiClient.Reply r = new AiClient.Reply();
        r.content = content;
        r.model = "test-model";
        r.promptTokens = 4;
        r.completionTokens = 2;
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean())).thenReturn(r);
    }
}

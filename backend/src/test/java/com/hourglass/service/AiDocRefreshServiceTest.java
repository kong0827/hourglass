package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDocRefreshResponse;
import com.hourglass.dto.AiDocStalenessResponse;
import com.hourglass.entity.RequirementDoc;
import org.junit.jupiter.api.Test;

import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 文档修订草稿：按节改前 / 改后，只接受 Markdown，未 stale 不调模型。 */
class AiDocRefreshServiceTest {

    private final RequirementDocService docService = mock(RequirementDocService.class);
    private final DocStalenessService stalenessService = mock(DocStalenessService.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);

    private final AiDocRefreshService service =
            new AiDocRefreshService(docService, stalenessService, configService, client);

    @Test
    void rewritesOnlyAffectedSectionAndKeepsHeading() {
        RequirementDoc doc = doc("markdown", "先读这段。\n\n# 背景\n旧背景\n# 范围\n范围不变\n");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(stalenessService.evaluate("W1", doc)).thenReturn(stale());
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(client.chat(any(), anyString(), anyString(), anyBoolean()))
                .thenReturn(reply("{\"sections\":[{\"id\":1,\"content\":\"新背景\"}],\"reason\":\"按最新状态\"}"));

        AiDocRefreshResponse res = service.propose("U1", "W1", "D1");

        assertEquals("先读这段。\n\n", res.getPreamble());
        assertEquals(2, res.getSections().size());
        AiDocRefreshResponse.Section first = res.getSections().get(0);
        assertTrue(first.isChanged());
        assertEquals("# 背景", first.getHeading());
        assertEquals("旧背景\n", first.getBefore());
        assertEquals("新背景", first.getAfter());
        assertFalse(res.getSections().get(1).isChanged());
        assertEquals("范围不变\n", res.getSections().get(1).getAfter());
        assertEquals("按最新状态", res.getReason());
        assertEquals(7, res.getUsage().getTotalTokens());
    }

    @Test
    void invalidModelIdsAreIgnored() {
        RequirementDoc doc = doc("markdown", "# 一\n甲\n# 二\n乙\n");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        when(stalenessService.evaluate("W1", doc)).thenReturn(stale());
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(client.chat(any(), anyString(), anyString(), anyBoolean()))
                .thenReturn(reply("{\"sections\":[{\"id\":0,\"content\":\"x\"},{\"id\":9,\"content\":\"y\"}]}"));

        AiDocRefreshResponse res = service.propose("U1", "W1", "D1");

        assertFalse(res.getSections().get(0).isChanged());
        assertFalse(res.getSections().get(1).isChanged());
        assertTrue(res.getReason().contains("0 节修订草稿"));
    }

    @Test
    void nonMarkdownIsRejected() {
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc("html", "<h1>背景</h1>"));

        AppException e = assertThrows(AppException.class, () -> service.propose("U1", "W1", "D1"));
        assertEquals(400, e.getCode());
        verify(client, never()).chat(any(), anyString(), anyString(), anyBoolean());
    }

    @Test
    void notStaleSkipsModel() {
        RequirementDoc doc = doc("markdown", "# 一\n甲\n");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);
        AiDocStalenessResponse clean = new AiDocStalenessResponse();
        when(stalenessService.evaluate("W1", doc)).thenReturn(clean);

        AiDocRefreshResponse res = service.propose("U1", "W1", "D1");

        assertFalse(res.isStale());
        assertTrue(res.getSections().isEmpty());
        assertTrue(res.getReason().contains("暂不需要修订"));
        verify(client, never()).chat(any(), anyString(), anyString(), anyBoolean());
    }

    private static RequirementDoc doc(String format, String content) {
        RequirementDoc d = new RequirementDoc();
        d.setId("D1");
        d.setTitle("对账中心");
        d.setFormat(format);
        d.setContent(content);
        return d;
    }

    private static AiDocStalenessResponse stale() {
        AiDocStalenessResponse s = new AiDocStalenessResponse();
        s.setStale(true);
        AiDocStalenessResponse.Item item = new AiDocStalenessResponse.Item();
        item.setKind("task_updated");
        item.setId("T1");
        item.setTitle("对账任务");
        item.setDetail("工作项在文档更新后修改");
        s.setItems(Collections.singletonList(item));
        return s;
    }

    private static AiClient.Reply reply(String content) {
        AiClient.Reply r = new AiClient.Reply();
        r.content = content;
        r.model = "m";
        r.promptTokens = 3;
        r.completionTokens = 4;
        return r;
    }
}

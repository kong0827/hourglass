package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.dto.DemandCheckRequest;
import com.hourglass.dto.DemandCheckResponse;
import com.hourglass.dto.SimilarCheckRequest;
import com.hourglass.dto.SimilarCheckResponse;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 需求提交前预审：相似需求动作只给真实可执行的查看 / 忽略，不再承诺自动关联或合并 */
class AiStage1DemandPrecheckTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String REQ = "P1";

    @Test
    @SuppressWarnings("unchecked")
    void similarRowOnlyOffersViewAndIgnoreActions() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class, inv -> {
            if ("queryForObject".equals(inv.getMethod().getName())
                    && inv.getArguments().length >= 2
                    && inv.getArguments()[0] instanceof String
                    && ((String) inv.getArguments()[0]).startsWith("select count(*) from workspace_member")) {
                return 1;
            }
            return 0;
        });
        DemandQualityService quality = mock(DemandQualityService.class);
        SimilarItemService similarItem = mock(SimilarItemService.class);
        DemandCheckResponse check = new DemandCheckResponse();
        DemandCheckResponse.Similar row = new DemandCheckResponse.Similar();
        row.setId("D9");
        row.setTitle("订单同步重试");
        row.setDemandNo(18);
        row.setStatus("review");
        row.setPriority("P1");
        row.setScore(80);
        check.getSimilar().add(row);
        when(quality.check(anyString(), anyString(), any(DemandCheckRequest.class))).thenReturn(check);
        when(similarItem.check(anyString(), anyString(), any(SimilarCheckRequest.class))).thenReturn(new SimilarCheckResponse());

        AiStage1Service service = new AiStage1Service(jdbc, new ObjectMapper(),
                mock(ProjectAccessService.class), quality, similarItem);
        Map<String, Object> body = new LinkedHashMap<String, Object>();
        body.put("reqId", REQ);
        body.put("title", "订单同步重试方案");
        Map<String, Object> out = service.demandPrecheck(USER, WS, body);

        assertEquals(Boolean.FALSE, out.get("blocking"));
        List<Map<String, Object>> similar = (List<Map<String, Object>>) out.get("similar");
        assertEquals(1, similar.size());
        Map<String, Object> item = similar.get(0);
        assertEquals("D9", item.get("id"));
        List<Map<String, Object>> actions = (List<Map<String, Object>>) item.get("actions");
        assertEquals(2, actions.size());
        assertEquals("view", actions.get(0).get("key"));
        assertEquals("ignore", actions.get(1).get("key"));
        for (Map<String, Object> a : actions) {
            assertNotEquals("link", a.get("key"));
            assertNotEquals("merge", a.get("key"));
        }
        String advice = String.valueOf(item.get("advice"));
        assertFalse(advice.contains("关联"));
        assertFalse(advice.contains("合并"));
    }
}

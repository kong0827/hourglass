package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiMessageDigestChatRequest;
import com.hourglass.dto.AiMessageDigestChatResponse;
import com.hourglass.entity.TaskFacetRow;
import com.hourglass.mapper.TaskMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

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

/** 通知中心 AI 解读：事实拼装、到期口径、无数据不调模型、历史压平与追问。 */
class AiMessageDigestChatTest {

    private final FakeDb db = new FakeDb();
    private final TaskMapper taskMapper = mock(TaskMapper.class);
    private final ProjectAccessService projectAccess = mock(ProjectAccessService.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);

    private final AiMessageDigestChatService service = new AiMessageDigestChatService(
            db.jdbc, taskMapper, projectAccess, configService, client);

    @Test
    void summaryFeedsUnreadAndDueFactsAndHonorsAdjustment() {
        when(projectAccess.viewerScope("W1", "U1")).thenReturn("U1");
        LocalDate today = LocalDate.now();
        when(taskMapper.selectBoardFacets("W1", "U1")).thenReturn(Arrays.asList(
                facet("T1", "P0", today.minusDays(5)),
                facet("T2", "P1", today),
                facet("T3", "P2", today.plusDays(2))));
        db.facets = null;
        db.titles.add(titleRow("T1", "修复登录超时", "沙漏"));
        db.titles.add(titleRow("T2", "发布前回归", "支付"));
        db.titles.add(titleRow("T3", "补监控告警", "沙漏"));
        db.totalUnread = 3;
        db.mentions = 1;
        db.typeRows.add(typeRow("task_mention", 1));
        db.typeRows.add(typeRow("version_released", 2));
        db.rows.add(noticeRow("N1", "task_mention", "张三在「登录改造」提到了你", "请看一下接口", "T1", null, null));
        db.rows.add(noticeRow("N2", "version_released", "支付 v2.1 已发布", "发布说明", null, "version", "V1"));
        db.rows.add(noticeRow("N3", "version_released", "支付 v2.1 已发布", "重复通知", null, "version", "V1"));
        reply("## 先处理\n先回应张三的提及，再处理逾期工作项。");

        AiMessageDigestChatRequest req = new AiMessageDigestChatRequest();
        req.setMessage("只看 @ 提及");
        AiMessageDigestChatResponse res = service.chat("U1", "W1", req);

        assertEquals("## 先处理\n先回应张三的提及，再处理逾期工作项。", res.getReply());
        assertEquals(5, res.getSuggestions().size());
        assertEquals("test-model", res.getUsage().getModel());

        String prompt = promptCaptor().getValue();
        assertTrue(prompt.contains("未读消息总数：3 条"), prompt);
        assertTrue(prompt.contains("其中 @ 提及我的 1 条"), prompt);
        assertTrue(prompt.contains("评论与提及 1 条"), prompt);
        assertTrue(prompt.contains("发布动态 2 条"), prompt);
        assertTrue(prompt.contains("张三在「登录改造」提到了你"), prompt);
        assertTrue(prompt.contains("2 条未读"), prompt);
        assertTrue(prompt.contains("逾期 1 项、今天到期 1 项、3 天内到期 1 项"), prompt);
        assertTrue(prompt.contains("修复登录超时（沙漏，逾期 5 天）"), prompt);
        assertTrue(prompt.contains("发布前回归（支付，今天到期）"), prompt);
        assertTrue(prompt.contains("补监控告警（沙漏，2 天后到期）"), prompt);
        assertTrue(prompt.contains("本轮要求：只看 @ 提及"), prompt);
    }

    @Test
    void emptyDataSkipsModel() {
        when(projectAccess.viewerScope("W1", "U1")).thenReturn("U1");
        when(taskMapper.selectBoardFacets("W1", "U1")).thenReturn(Collections.<TaskFacetRow>emptyList());

        AiMessageDigestChatResponse res = service.chat("U1", "W1", new AiMessageDigestChatRequest());

        assertTrue(res.getReply().contains("没有未读消息"), res.getReply());
        assertNull(res.getUsage());
        assertFalse(res.getSuggestions().isEmpty());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
        verify(configService, never()).resolve(anyString(), anyString());
    }

    @Test
    void historyKeepsLatestTurnsAndTruncates() {
        when(projectAccess.viewerScope("W1", "U1")).thenReturn("U1");
        when(taskMapper.selectBoardFacets("W1", "U1")).thenReturn(Collections.<TaskFacetRow>emptyList());
        db.totalUnread = 1;
        db.rows.add(noticeRow("N1", "task_assigned", "你被指派了一个工作项", "", "T9", null, null));
        reply("好的。");

        AiMessageDigestChatRequest req = new AiMessageDigestChatRequest();
        List<AiMessageDigestChatRequest.Turn> turns = new ArrayList<AiMessageDigestChatRequest.Turn>();
        for (int i = 0; i < 10; i++) {
            AiMessageDigestChatRequest.Turn t = new AiMessageDigestChatRequest.Turn();
            t.setRole(i % 2 == 0 ? "user" : "assistant");
            t.setContent("OLD-TURN-" + i + longText(i == 9));
            turns.add(t);
        }
        req.setHistory(turns);
        service.chat("U1", "W1", req);

        String prompt = promptCaptor().getValue();
        assertTrue(prompt.contains("最近对话"), prompt);
        assertTrue(prompt.contains("助手："), prompt);
        assertFalse(prompt.contains("OLD-TURN-0"), prompt);
        assertFalse(prompt.contains("OLD-TURN-1"), prompt);
        assertTrue(prompt.contains("OLD-TURN-9"), prompt);
        assertTrue(prompt.contains("…"), prompt);
        assertTrue(prompt.contains("本轮要求：按默认结构总结"), prompt);
    }

    @Test
    void nonMemberCannotReadDigestChat() {
        db.member = false;
        assertEquals(400, assertThrows(AppException.class,
                () -> service.chat("U1", "W1", new AiMessageDigestChatRequest())).getCode());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean());
    }

    private String longText(boolean longOne) {
        if (!longOne) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 500; i++) {
            sb.append("长");
        }
        return sb.toString();
    }

    private ArgumentCaptor<String> promptCaptor() {
        ArgumentCaptor<String> user = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), user.capture(), anyBoolean());
        return user;
    }

    private void reply(String content) {
        when(configService.resolve("U1", "W1")).thenReturn(mock(AiConfig.class));
        AiClient.Reply r = new AiClient.Reply();
        r.content = content;
        r.model = "test-model";
        r.promptTokens = 4;
        r.completionTokens = 2;
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean())).thenReturn(r);
    }

    private TaskFacetRow facet(String id, String priority, LocalDate due) {
        TaskFacetRow f = new TaskFacetRow();
        f.setId(id);
        f.setBoardColumn("doing");
        f.setPriority(priority);
        f.setDueDate(due);
        return f;
    }

    private Map<String, Object> typeRow(String type, int cnt) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("type", type);
        m.put("cnt", cnt);
        return m;
    }

    private Map<String, Object> noticeRow(String id, String type, String title, String body,
                                          String refTaskId, String refKind, String refId) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", id);
        m.put("type", type);
        m.put("title", title);
        m.put("body", body);
        m.put("ref_task_id", refTaskId);
        m.put("ref_kind", refKind);
        m.put("ref_id", refId);
        m.put("created_at", "2026-12-17 10:20:00");
        return m;
    }

    private Map<String, Object> titleRow(String id, String title, String project) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", id);
        m.put("title", title);
        m.put("project_name", project);
        return m;
    }

    private final class FakeDb {
        boolean member = true;
        int totalUnread;
        int mentions;
        final List<Map<String, Object>> typeRows = new ArrayList<Map<String, Object>>();
        final List<Map<String, Object>> rows = new ArrayList<Map<String, Object>>();
        final List<Map<String, Object>> titles = new ArrayList<Map<String, Object>>();
        Object facets;

        final JdbcTemplate jdbc = mock(JdbcTemplate.class, inv -> {
            String method = inv.getMethod().getName();
            Object[] raw = inv.getArguments();
            if ("queryForObject".equals(method) && raw.length >= 2 && raw[0] instanceof String) {
                String sql = (String) raw[0];
                if (sql.startsWith("select count(*) from workspace_member")) {
                    return member ? 1 : 0;
                }
                if (sql.startsWith("select count(*) from app_notification")) {
                    return sql.contains("task_mention") ? mentions : totalUnread;
                }
                return 0;
            }
            if ("queryForList".equals(method) && raw.length >= 1 && raw[0] instanceof String) {
                String sql = (String) raw[0];
                if (sql.startsWith("select type, count(*) as cnt")) {
                    return typeRows;
                }
                if (sql.startsWith("select id, type, title, body")) {
                    return rows;
                }
                if (sql.startsWith("select t.id, t.title, r.name as project_name")) {
                    return titles;
                }
                return Collections.emptyList();
            }
            return null;
        });
    }
}

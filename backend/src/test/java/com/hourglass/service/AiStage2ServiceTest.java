package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.entity.Task;
import com.hourglass.wecom.WeComNotifyService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 阶段 2：洞察收件箱、防打扰偏好、转任务与定时简报投递（不依赖数据库） */
class AiStage2ServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String P1 = "P1";
    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    private final LocalDate today = LocalDate.now(ZONE);
    private final FakeDb db = new FakeDb();
    private final ObjectMapper json = new ObjectMapper();
    private final ProjectAccessService projectAccess = mock(ProjectAccessService.class);
    private final TaskCommandService taskCommandService = mock(TaskCommandService.class);
    private final AiStage1Service stage1 = mock(AiStage1Service.class);
    private final AiAgentGovernanceService governance = mock(AiAgentGovernanceService.class);
    private final AppNotificationService appNotificationService = mock(AppNotificationService.class);
    private final MailDeliveryService mailDeliveryService = mock(MailDeliveryService.class);
    private final WeComNotifyService weComNotifyService = mock(WeComNotifyService.class);
    private final AiStage2Service service = new AiStage2Service(db.jdbc, json, projectAccess, taskCommandService,
            stage1, governance, appNotificationService, mailDeliveryService, weComNotifyService);

    // ==================== 洞察收件箱 ====================

    @Test
    void insightsGenerateFourScenesWithEvidenceConfidenceAndImpact() {
        seedInsights();
        Map<String, Object> res = service.insights(USER, WS, null, 0, 20);

        assertEquals(Boolean.TRUE, res.get("enabled"));
        assertEquals(Boolean.FALSE, res.get("paused"));
        assertEquals(4, res.get("total"));
        assertEquals(0, res.get("offset"));
        assertEquals(20, res.get("limit"));
        assertEquals(Boolean.FALSE, res.get("hasMore"));
        assertNotNull(res.get("basis"));
        assertTrue(String.valueOf(res.get("basis")).contains("不调用外部模型"));
        Map<?, ?> counts = (Map<?, ?>) res.get("counts");
        assertEquals(1, counts.get("version_readiness"));
        assertEquals(1, counts.get("duplicate_defects"));
        assertEquals(1, counts.get("risk_suggestion"));
        assertEquals(1, counts.get("review_stale"));
        Map<?, ?> hidden = (Map<?, ?>) res.get("hidden");
        assertEquals(0, hidden.get("lowConfidence"));
        assertEquals(0, hidden.get("ignored"));
        assertEquals(0, hidden.get("snoozed"));
        assertEquals(0, hidden.get("converted"));

        List<Map<String, Object>> items = list(res.get("items"));
        assertEquals(4, items.size());
        double prevScore = Double.MAX_VALUE;
        for (Map<String, Object> it : items) {
            double score = ((Number) it.get("score")).doubleValue();
            assertTrue(score <= prevScore, "洞察应按影响分倒序");
            prevScore = score;
            assertFalse(list(it.get("evidence")).isEmpty());
            assertNotNull(it.get("confidence"));
            assertNotNull(it.get("impactLabel"));
            assertNotNull(it.get("href"));
            assertNotNull(it.get("suggestion"));
        }

        Map<String, Object> ready = byKind(items, "version_readiness");
        assertNotNull(ready);
        assertEquals("version_readiness:V1", ready.get("key"));
        assertEquals(0.88, ((Number) ready.get("confidence")).doubleValue());
        assertEquals("high", ready.get("impact"));
        assertEquals("#/version?id=V1&reqId=" + P1, ready.get("href"));
        String readyEvidence = String.valueOf(ready.get("evidence"));
        assertTrue(readyEvidence.contains("其中逾期 1 项"));
        assertTrue(readyEvidence.contains("未关闭的致命/严重缺陷 1 个"));
        assertTrue(String.valueOf(ready.get("summary")).contains("仍有 2 项未完成"));
        Map<?, ?> readySug = (Map<?, ?>) ready.get("suggestion");
        assertEquals("P1", readySug.get("priority"));
        assertEquals(today.plusDays(1).toString(), readySug.get("dueDate"));

        Map<String, Object> dup = byKind(items, "duplicate_defects");
        assertNotNull(dup);
        assertEquals("duplicate_defects:B1,B2", dup.get("key"));
        assertEquals("task", dup.get("targetType"));
        assertEquals("B1", dup.get("targetId"));
        assertTrue(((Number) dup.get("confidence")).doubleValue() >= 0.8);
        assertEquals("high", dup.get("impact"));
        assertTrue(String.valueOf(dup.get("evidence")).contains("标题字面相似度"));
        assertTrue(String.valueOf(((Map<?, ?>) dup.get("suggestion")).get("title")).contains("登录页点击无响应"));

        Map<String, Object> risk = byKind(items, "risk_suggestion");
        assertNotNull(risk);
        assertEquals("risk_suggestion:task:T1", risk.get("key"));
        assertEquals(0.84, ((Number) risk.get("confidence")).doubleValue());
        assertEquals("#/board?task=T1", risk.get("href"));
        String riskEvidence = String.valueOf(risk.get("evidence"));
        assertTrue(riskEvidence.contains("阻塞原因：等待第三方"));
        assertTrue(riskEvidence.contains("尚未登记未关闭的风险登记"));
        assertEquals("P1", ((Map<?, ?>) risk.get("suggestion")).get("priority"));

        Map<String, Object> review = byKind(items, "review_stale");
        assertNotNull(review);
        assertEquals("review_stale:D1", review.get("key"));
        assertEquals(0.9, ((Number) review.get("confidence")).doubleValue());
        assertEquals("#/demands?demand=D1", review.get("href"));
        String script = String.valueOf(review.get("nudgeScript"));
        assertTrue(script.contains("「张三」"));
        assertTrue(script.contains("停留 3 天"));
        assertTrue(String.valueOf(review.get("evidence")).contains("评审人：张三"));
    }

    @Test
    void insightsFilterByKindPaginateAndApplyConfidenceThreshold() {
        seedInsights();
        Map<String, Object> page1 = service.insights(USER, WS, null, 0, 2);
        assertEquals(2, list(page1.get("items")).size());
        assertEquals(Boolean.TRUE, page1.get("hasMore"));
        Map<String, Object> page2 = service.insights(USER, WS, null, 2, 2);
        assertEquals(2, list(page2.get("items")).size());
        assertEquals(Boolean.FALSE, page2.get("hasMore"));
        assertEquals(page1.get("total"), page2.get("total"));
        assertFalse(list(page1.get("items")).get(0).get("key").equals(list(page2.get("items")).get(0).get("key")));

        Map<String, Object> onlyReview = service.insights(USER, WS, "review_stale", 0, 20);
        assertEquals(1, onlyReview.get("total"));
        assertEquals("review_stale", list(onlyReview.get("items")).get(0).get("kind"));

        AppException badKind = assertThrows(AppException.class, () -> service.insights(USER, WS, "unknown", 0, 20));
        assertEquals(400, badKind.getCode());

        db.prefs.put(prefKey(PREF_INSIGHT), "{\"minConfidence\":0.89}");
        Map<String, Object> strict = service.insights(USER, WS, null, 0, 20);
        assertEquals(1, strict.get("total"));
        assertEquals("review_stale", list(strict.get("items")).get(0).get("kind"));
        assertEquals(3, ((Map<?, ?>) strict.get("hidden")).get("lowConfidence"));
    }

    @Test
    void insightPrefsValidateBoundsQuietHoursAndPause() {
        seedInsights();
        Map<String, Object> defaults = service.insightPrefs(USER, WS);
        assertEquals(Boolean.TRUE, defaults.get("enabled"));
        assertEquals(0.55, ((Number) defaults.get("minConfidence")).doubleValue());
        assertEquals(5, defaults.get("dailyLimit"));
        assertEquals("22:00", defaults.get("quietStart"));
        assertEquals("08:00", defaults.get("quietEnd"));
        assertEquals(3, defaults.get("snoozeDays"));

        assertEquals(400, assertThrows(AppException.class, () -> service.insightPrefsSave(USER, WS, map("minConfidence", 0.2))).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightPrefsSave(USER, WS, map("minConfidence", 0.96))).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightPrefsSave(USER, WS, map("dailyLimit", 0))).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightPrefsSave(USER, WS, map("dailyLimit", 21))).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightPrefsSave(USER, WS, map("snoozeDays", 0))).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightPrefsSave(USER, WS, map("snoozeDays", 31))).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightPrefsSave(USER, WS, map("quietStart", "22:00"))).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightPrefsSave(USER, WS, map("quietStart", "22:00", "quietEnd", "22:00"))).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightPrefsSave(USER, WS, map("quietStart", "25:00", "quietEnd", "08:00"))).getCode());

        Map<String, Object> saved = service.insightPrefsSave(USER, WS, map(
                "enabled", false, "minConfidence", 0.7, "dailyLimit", 10, "snoozeDays", 5,
                "quietStart", "21:30", "quietEnd", "07:00"));
        assertEquals(Boolean.FALSE, saved.get("enabled"));
        assertEquals(0.7, ((Number) saved.get("minConfidence")).doubleValue());
        assertEquals(10, saved.get("dailyLimit"));
        assertEquals(5, saved.get("snoozeDays"));
        assertEquals("21:30", saved.get("quietStart"));
        assertEquals("07:00", saved.get("quietEnd"));

        Map<String, Object> paused = service.insights(USER, WS, null, 0, 20);
        assertEquals(Boolean.TRUE, paused.get("paused"));
        assertEquals(Boolean.FALSE, paused.get("enabled"));
        assertTrue(String.valueOf(paused.get("summaryText")).contains("已暂停"));

        Map<String, Object> cleared = service.insightPrefsSave(USER, WS, map("quietStart", "", "quietEnd", "", "enabled", true));
        assertEquals("", cleared.get("quietStart"));
        assertEquals("", cleared.get("quietEnd"));
        assertEquals(Boolean.FALSE, service.insights(USER, WS, null, 0, 20).get("paused"));
    }

    @Test
    void ignoreSnoozeRestoreUpdateHiddenCountsAndExpireSnooze() {
        seedInsights();
        String key = "risk_suggestion:task:T1";
        Map<String, Object> ignored = service.insightAction(USER, WS, "ignore", map("insightKey", key, "note", "已评估"));
        assertEquals("ignored", ignored.get("status"));
        assertEquals(1, db.states.size());
        assertEquals("ignored", db.states.get(key).get("status"));
        assertEquals("已评估", db.states.get(key).get("note"));
        Map<String, Object> afterIgnore = service.insights(USER, WS, null, 0, 20);
        assertEquals(3, afterIgnore.get("total"));
        assertEquals(1, ((Map<?, ?>) afterIgnore.get("hidden")).get("ignored"));
        assertEquals(0, ((Map<?, ?>) afterIgnore.get("counts")).get("risk_suggestion"));

        Map<String, Object> restored = service.insightAction(USER, WS, "restore", map("insightKey", key));
        assertEquals(Boolean.TRUE, restored.get("ok"));
        assertTrue(db.states.isEmpty());
        assertEquals(4, service.insights(USER, WS, null, 0, 20).get("total"));

        Map<String, Object> snoozed = service.insightAction(USER, WS, "snooze", map("insightKey", key, "days", 3));
        assertEquals("snoozed", snoozed.get("status"));
        assertEquals(today.plusDays(3).toString(), snoozed.get("snoozeUntil"));
        Map<String, Object> afterSnooze = service.insights(USER, WS, null, 0, 20);
        assertEquals(3, afterSnooze.get("total"));
        assertEquals(1, ((Map<?, ?>) afterSnooze.get("hidden")).get("snoozed"));

        // 稍后到期后重新出现
        db.states.get(key).put("snooze_until", today.minusDays(1));
        Map<String, Object> expired = service.insights(USER, WS, null, 0, 20);
        assertEquals(4, expired.get("total"));
        assertEquals(0, ((Map<?, ?>) expired.get("hidden")).get("snoozed"));

        assertEquals(400, assertThrows(AppException.class, () -> service.insightAction(USER, WS, "snooze", map("insightKey", key, "days", 0))).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightAction(USER, WS, "snooze", map("insightKey", key, "days", 31))).getCode());
        assertEquals(404, assertThrows(AppException.class, () -> service.insightAction(USER, WS, "ignore", map("insightKey", "nope"))).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightAction(USER, WS, "delete", map("insightKey", key))).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightAction(USER, WS, "ignore", map())).getCode());
    }

    @Test
    void convertCreatesTaskRecordsStateAndLedger() {
        seedInsights();
        Task created = new Task();
        created.setId("NT1");
        when(taskCommandService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(created);

        String key = "risk_suggestion:task:T1";
        Map<String, Object> res = service.insightAction(USER, WS, "convert", map("insightKey", key,
                "task", map("title", "手工标题", "priority", "P0", "dueDate", "2026-12-20")));

        assertEquals("converted", res.get("status"));
        assertEquals("NT1", res.get("taskId"));
        assertEquals("#/board?task=NT1", res.get("href"));
        ArgumentCaptor<TaskSaveRequest> cap = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskCommandService).create(eq(USER), eq(WS), cap.capture());
        TaskSaveRequest req = cap.getValue();
        assertEquals("手工标题", req.getTitle());
        assertEquals("P0", req.getPriority());
        assertEquals(P1, req.getReqId());
        assertEquals("backlog", req.getBoardColumn());
        assertEquals("task", req.getItemType());
        assertEquals(LocalDate.of(2026, 12, 20), req.getDueDate());
        assertTrue(req.getDescription().contains("建议在项目风险登记中补充记录"));
        verify(projectAccess).assertWriteForUpdate(WS, USER, P1);

        assertEquals("converted", db.states.get(key).get("status"));
        assertEquals("NT1", db.states.get(key).get("task_id"));
        assertEquals(1, db.ledgerRows.size());
        Map<String, Object> ledger = db.ledgerRows.get(0);
        assertEquals("insight_convert_task", ledger.get("action"));
        assertEquals("stage2", ledger.get("source"));
        assertEquals("NT1", ledger.get("target_id"));
        assertEquals(P1, ledger.get("project_id"));
        assertEquals("applied", ledger.get("status"));
        assertEquals(0, ledger.get("undoable"));

        Map<String, Object> after = service.insights(USER, WS, null, 0, 20);
        assertEquals(3, after.get("total"));
        assertEquals(1, ((Map<?, ?>) after.get("hidden")).get("converted"));
    }

    @Test
    void convertUsesSuggestionDefaultsAndCutsTitle() {
        seedInsights();
        Task created = new Task();
        created.setId("NT2");
        when(taskCommandService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(created);

        StringBuilder longTitle = new StringBuilder();
        for (int i = 0; i < 30; i++) {
            longTitle.append("超长标题");
        }
        Map<String, Object> res = service.insightAction(USER, WS, "convert", map("insightKey", "review_stale:D1",
                "task", map("title", longTitle.toString(), "priority", "PX")));
        assertEquals("converted", res.get("status"));
        ArgumentCaptor<TaskSaveRequest> cap = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskCommandService).create(eq(USER), eq(WS), cap.capture());
        TaskSaveRequest req = cap.getValue();
        assertEquals(60, req.getTitle().length());
        assertTrue(req.getTitle().startsWith("超长标题"));
        assertEquals("P1", req.getPriority());
        assertTrue(req.getDescription().contains("评审催办话术"));
        assertNull(req.getDueDate());
        assertNull(req.getOwnerUserId());

        Map<String, Object> defaults = service.insightAction(USER, WS, "convert", map("insightKey", "risk_suggestion:task:T1"));
        assertEquals("converted", defaults.get("status"));
        ArgumentCaptor<TaskSaveRequest> cap2 = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskCommandService, times(2)).create(eq(USER), eq(WS), cap2.capture());
        TaskSaveRequest req2 = cap2.getAllValues().get(1);
        assertEquals("登记风险并跟进：支付联调", req2.getTitle());
        assertEquals("P1", req2.getPriority());
        assertNull(req2.getDueDate());

        assertEquals(400, assertThrows(AppException.class, () -> service.insightAction(USER, WS, "convert",
                map("insightKey", "risk_suggestion:task:T1", "task", map("dueDate", "2026/12/20")))).getCode());
    }

    @Test
    void convertRequiresProjectWritePermission() {
        seedInsights();
        doThrow(AppException.forbidden("没有编辑权限"))
                .when(projectAccess).assertWriteForUpdate(WS, USER, P1);

        AppException ex = assertThrows(AppException.class, () -> service.insightAction(USER, WS, "convert",
                map("insightKey", "risk_suggestion:task:T1")));
        assertEquals(403, ex.getCode());
        verify(taskCommandService, never()).create(anyString(), anyString(), any(TaskSaveRequest.class));
        assertTrue(db.states.isEmpty());
        assertTrue(db.ledgerRows.isEmpty());
    }

    @Test
    void nonMemberCannotReadOrChangeInsights() {
        seedInsights();
        db.member = false;
        assertEquals(400, assertThrows(AppException.class, () -> service.insights(USER, WS, null, 0, 20)).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightPrefsSave(USER, WS, map())).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.insightAction(USER, WS, "ignore", map("insightKey", "x"))).getCode());
    }

    // ==================== 定时简报订阅 ====================

    @Test
    void briefDeliversToSubscribedChannelsOncePerPeriod() {
        stubBriefChannels();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"inApp\":true,\"email\":true,\"wecom\":true}}"));
        when(stage1.brief(USER, WS)).thenReturn(briefSample(2));

        Map<String, Object> first = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 5));
        assertEquals(1, first.get("users"));
        assertEquals(3, first.get("sent"));
        assertEquals(0, first.get("skipped"));
        assertEquals(0, first.get("failed"));

        ArgumentCaptor<String> body = ArgumentCaptor.forClass(String.class);
        verify(appNotificationService, times(1)).pushImmediate(eq(USER), eq(WS), eq("daily_digest"),
                eq("[沙漏] 今日 AI 简报 · 12-15"), body.capture(), isNull(), eq("mywork"), eq(WS), isNull());
        assertTrue(body.getValue().contains("今天有 2 项要处理"));
        assertTrue(body.getValue().contains("今天做什么"));
        assertTrue(body.getValue().contains("· 任务A（今天截止）"));
        verify(mailDeliveryService, times(1)).enqueue(eq("a@b.com"), eq("[沙漏] 今日 AI 简报 · 12-15"),
                anyString(), eq("daily_digest"), eq(WS), eq(WS));
        verify(weComNotifyService, times(1)).enqueueForUser(eq(WS), eq(USER), eq("daily_digest"),
                eq("[沙漏] 今日 AI 简报 · 12-15"), anyString(), eq("/#/mine"));
        assertEquals(3, db.deliveries.size());
        for (Map<String, Object> d : db.deliveries.values()) {
            assertEquals("delivered", d.get("status"));
            assertEquals(2, d.get("item_count"));
            assertEquals("daily:2026-12-15", d.get("period_key"));
        }

        Map<String, Object> second = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 10, 5));
        assertEquals(1, second.get("users"));
        assertEquals(0, second.get("sent"));
        assertEquals(0, second.get("skipped"));
        verify(appNotificationService, times(1)).pushImmediate(any(), any(), any(), any(), any(), any(), any(), any(), any());
        verify(mailDeliveryService, times(1)).enqueue(anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
        verify(weComNotifyService, times(1)).enqueueForUser(anyString(), anyString(), anyString(), anyString(), anyString(), anyString());

        Map<String, Object> nextDay = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 16, 9, 5));
        assertEquals(3, nextDay.get("sent"));
        verify(appNotificationService, times(2)).pushImmediate(any(), any(), any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void briefRespectsQuietHoursDisabledPrefsAndBeforeEight() {
        stubBriefChannels();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"inApp\":true}}"));
        when(stage1.brief(USER, WS)).thenReturn(briefSample(1));

        Map<String, Object> early = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 7, 59));
        assertEquals(1, early.get("skipped"));
        verify(stage1, never()).brief(anyString(), anyString());

        Map<String, Object> quiet = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 23, 30));
        assertEquals(1, quiet.get("skipped"));

        Map<String, Object> quietMorning = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 7, 30));
        assertEquals(1, quietMorning.get("skipped"));

        db.prefs.put(prefKey(PREF_INSIGHT), "{\"enabled\":false}");
        Map<String, Object> disabled = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0));
        assertEquals(1, disabled.get("skipped"));

        db.prefs.put(prefKey(PREF_INSIGHT), "{\"quietStart\":\"09:00\",\"quietEnd\":\"10:00\"}");
        assertEquals(1, service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 30)).get("skipped"));

        db.prefs.put(prefKey(PREF_INSIGHT), "{\"quietStart\":\"09:00\",\"quietEnd\":\"10:00\"}");
        Map<String, Object> outside = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 10, 0));
        assertEquals(1, outside.get("sent"));
    }

    @Test
    void weeklyBriefOnlyDeliversOnMonday() {
        stubBriefChannels();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"weekly\","
                + "\"channels\":{\"inApp\":true}}"));
        when(stage1.brief(USER, WS)).thenReturn(briefSample(1));

        Map<String, Object> tuesday = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0));
        assertEquals(1, tuesday.get("skipped"));
        assertEquals(0, tuesday.get("sent"));

        Map<String, Object> monday = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 21, 9, 0));
        assertEquals(1, monday.get("sent"));
        String periodKey = String.valueOf(db.deliveries.keySet().iterator().next());
        assertTrue(periodKey.contains("weekly:2026-W52"));
        assertEquals("weekly", db.deliveries.values().iterator().next().get("frequency"));
    }

    @Test
    void briefSkipsWhenMutedDailyLimitReachedOrNoChannels() {
        stubBriefChannels();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"inApp\":true},\"muted\":true,\"mutedUntil\":\"2026-12-20\"}"));
        when(stage1.brief(USER, WS)).thenReturn(briefSample(1));

        assertEquals(1, service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0)).get("skipped"));

        db.briefPrefRows.clear();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"inApp\":true},\"muted\":true}"));
        assertEquals(1, service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0)).get("skipped"));

        db.briefPrefRows.clear();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"inApp\":true},\"muted\":true,\"mutedUntil\":\"2026-12-10\"}"));
        assertEquals(1, service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0)).get("sent"));

        // 次日触发每日上限检查
        db.prefs.put(prefKey(PREF_INSIGHT), "{\"dailyLimit\":1}");
        db.todayDelivered = 1;
        assertEquals(1, service.runBriefDeliveries(LocalDateTime.of(2026, 12, 16, 9, 0)).get("skipped"));
        db.todayDelivered = 0;

        db.briefPrefRows.clear();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"inApp\":false,\"email\":false,\"wecom\":false}}"));
        assertEquals(1, service.runBriefDeliveries(LocalDateTime.of(2026, 12, 17, 9, 0)).get("skipped"));
    }

    @Test
    void briefWithNoItemsRecordsSkippedDelivery() {
        stubBriefChannels();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"inApp\":true,\"email\":true}}"));
        when(stage1.brief(USER, WS)).thenReturn(briefSample(0));

        Map<String, Object> res = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0));
        assertEquals(0, res.get("sent"));
        assertEquals(2, res.get("skipped"));
        verify(appNotificationService, never()).pushImmediate(any(), any(), any(), any(), any(), any(), any(), any(), any());
        verify(mailDeliveryService, never()).enqueue(anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
        for (Map<String, Object> d : db.deliveries.values()) {
            assertEquals("skipped", d.get("status"));
            assertEquals("没有需要关注的事项", d.get("detail"));
        }
    }

    @Test
    void briefObeysKillSwitchAndBudget() {
        stubBriefChannels();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"inApp\":true}}"));
        when(stage1.brief(USER, WS)).thenReturn(briefSample(1));
        doThrow(new AppException(403, "AI 功能已暂停")).when(governance).assertRunnable(WS);
        assertEquals(1, service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0)).get("skipped"));
        verify(appNotificationService, never()).pushImmediate(any(), any(), any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void briefObeysBudgetLimit() {
        stubBriefChannels();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"inApp\":true}}"));
        when(stage1.brief(USER, WS)).thenReturn(briefSample(1));
        doThrow(new AppException(429, "已超过每日调用上限")).when(governance).assertBudget(WS);
        assertEquals(1, service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0)).get("skipped"));
        verify(appNotificationService, never()).pushImmediate(any(), any(), any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void briefChannelsReportMissingTargetsHonestly() {
        stubBriefChannels();
        db.workspaceInApp = 0;
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"inApp\":true}}"));
        when(stage1.brief(USER, WS)).thenReturn(briefSample(1));
        Map<String, Object> inAppOff = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0));
        assertEquals(1, inAppOff.get("skipped"));
        assertEquals("空间已关闭站内通知", db.deliveries.values().iterator().next().get("detail"));

        db.briefPrefRows.clear();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"email\":true}}"));
        db.userEmail = null;
        Map<String, Object> noEmail = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0));
        assertEquals(1, noEmail.get("skipped"));

        when(mailDeliveryService.enqueue(anyString(), anyString(), anyString(), anyString(), anyString(), anyString())).thenReturn(false);
        db.userEmail = "a@b.com";
        Map<String, Object> mailOff = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 16, 9, 0));
        assertEquals(1, mailOff.get("skipped"));

        db.briefPrefRows.clear();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"wecom\":true}}"));
        when(weComNotifyService.enqueueForUser(anyString(), anyString(), anyString(), anyString(), anyString(), anyString()))
                .thenReturn(0);
        Map<String, Object> wecomOff = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0));
        assertEquals(1, wecomOff.get("skipped"));
    }

    @Test
    void briefInAppFailureIsCountedAsFailed() {
        stubBriefChannels();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\","
                + "\"channels\":{\"inApp\":true}}"));
        when(stage1.brief(USER, WS)).thenReturn(briefSample(1));
        when(appNotificationService.pushImmediate(any(), any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(AppNotificationService.PushResult.FAILED);

        Map<String, Object> res = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0));
        assertEquals(0, res.get("sent"));
        assertEquals(1, res.get("failed"));
        Map<String, Object> d = db.deliveries.values().iterator().next();
        assertEquals("failed", d.get("status"));
        assertEquals("站内通知写入失败", d.get("detail"));
    }

    @Test
    void briefIgnoresUnsubscribedInvalidRowsNonMembersAndBriefErrors() {
        stubBriefChannels();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":false,\"frequency\":\"daily\",\"channels\":{\"inApp\":true}}"));
        db.briefPrefRows.add(briefRow("U9", "{\"subscribed\":true,\"frequency\":\"monthly\",\"channels\":{\"inApp\":true}}"));
        Map<String, Object> none = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0));
        assertEquals(0, none.get("users"));
        assertEquals(0, none.get("sent"));

        db.briefPrefRows.clear();
        db.briefPrefRows.add(briefRow(USER, "{\"subscribed\":true,\"frequency\":\"daily\",\"channels\":{\"inApp\":true}}"));
        db.member = false;
        assertEquals(1, service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0)).get("skipped"));

        db.member = true;
        when(stage1.brief(USER, WS)).thenThrow(new IllegalStateException("brief down"));
        Map<String, Object> failed = service.runBriefDeliveries(LocalDateTime.of(2026, 12, 15, 9, 0));
        assertEquals(0, failed.get("sent"));
        assertEquals(1, failed.get("failed"));
    }

    // ==================== 夹具 ====================

    private static final String PREF_BRIEF = "brief_prefs";
    private static final String PREF_INSIGHT = "insight_prefs";

    private String prefKey(String key) {
        return WS + "|" + USER + "|" + key;
    }

    private void seedInsights() {
        db.member = true;
        when(projectAccess.canView(eq(WS), eq(USER), eq(P1))).thenReturn(true);
        db.requirementRows = Collections.singletonList(map("id", P1, "name", "项目甲"));
        db.versionRows = Arrays.asList(
                map("id", "V1", "req_id", P1, "name", "v1.0", "target_date", today.plusDays(1), "project_name", "项目甲"),
                map("id", "V2", "req_id", P1, "name", "v2.0", "target_date", today.plusDays(10), "project_name", "项目甲"));
        db.versionStats.put("V1", map("total", 5, "open_cnt", 2, "overdue_cnt", 1, "blocked_cnt", 0, "severe_bug_cnt", 1));
        db.versionStats.put("V2", map("total", 3, "open_cnt", 1, "overdue_cnt", 0, "blocked_cnt", 0, "severe_bug_cnt", 0));
        db.bugRows = Arrays.asList(
                map("id", "B1", "title", "登录页点击无响应", "severity", "critical", "priority", "P1", "board_column", "doing",
                        "created_at", LocalDateTime.now(ZONE).minusDays(1)),
                map("id", "B2", "title", "登录页点击无响应问题", "severity", "minor", "priority", "P2", "board_column", "backlog",
                        "created_at", LocalDateTime.now(ZONE).minusHours(5)),
                map("id", "B3", "title", "导出按钮错位", "severity", "minor", "priority", "P3", "board_column", "backlog",
                        "created_at", LocalDateTime.now(ZONE).minusHours(2)));
        db.riskTaskRows = Arrays.asList(
                map("id", "T1", "title", "支付联调", "priority", "P0", "is_blocked", Boolean.TRUE,
                        "blocked_reason", "等待第三方接口", "due_date", today.minusDays(2), "risk_cnt", 0),
                map("id", "T2", "title", "已登记风险项", "priority", "P0", "is_blocked", Boolean.TRUE,
                        "blocked_reason", "已记录", "due_date", today.minusDays(1), "risk_cnt", 1));
        db.reviewRows = Collections.singletonList(
                map("id", "D1", "title", "需求A", "priority", "P1", "item_kind", "feature",
                        "created_by", "U2", "reviewer_user_id", "U3", "reviewer_name", "张三", "creator_name", "李四",
                        "updated_at", LocalDateTime.now(ZONE).minusDays(3)));
    }

    private void stubBriefChannels() {
        db.member = true;
        db.userEmail = "a@b.com";
        db.workspaceInApp = 1;
        when(appNotificationService.pushImmediate(any(), any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(AppNotificationService.PushResult.INSERTED);
        when(mailDeliveryService.enqueue(anyString(), anyString(), anyString(), anyString(), anyString(), anyString())).thenReturn(true);
        when(weComNotifyService.enqueueForUser(anyString(), anyString(), anyString(), anyString(), anyString(), anyString()))
                .thenReturn(1);
    }

    private static Map<String, Object> briefRow(String userId, String prefValue) {
        return map("workspace_id", WS, "user_id", userId, "pref_value", prefValue);
    }

    private static Map<String, Object> briefSample(int count) {
        List<Object> todayList = new ArrayList<Object>();
        if (count > 0) {
            todayList.add(map("title", "任务A", "hint", "今天截止"));
        }
        Map<String, Object> sections = new LinkedHashMap<String, Object>();
        sections.put("today", todayList);
        sections.put("blocked", new ArrayList<Object>());
        sections.put("waiting", new ArrayList<Object>());
        sections.put("yesterday", new ArrayList<Object>());
        return map("summaryText", "今天有 " + count + " 项要处理",
                "counts", map("today", count, "waiting", 0, "blocked", 0, "yesterday", 0),
                "sections", sections);
    }

    private static Map<String, Object> byKind(List<Map<String, Object>> items, String kind) {
        for (Map<String, Object> it : items) {
            if (kind.equals(it.get("kind"))) {
                return it;
            }
        }
        return null;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Object v) {
        return v == null ? Collections.<Map<String, Object>>emptyList() : (List<Map<String, Object>>) v;
    }

    private static Map<String, Object> map(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        for (int i = 0; i + 1 < kv.length; i += 2) {
            m.put(String.valueOf(kv[i]), kv[i + 1]);
        }
        return m;
    }

    private static final class FakeDb {
        boolean member = true;
        int riskCount = 0;
        int todayDelivered = 0;
        int workspaceInApp = 1;
        String userEmail = "a@b.com";
        String displayName = "管理员";

        List<Map<String, Object>> requirementRows = Collections.emptyList();
        List<Map<String, Object>> versionRows = Collections.emptyList();
        final Map<String, Map<String, Object>> versionStats = new HashMap<String, Map<String, Object>>();
        List<Map<String, Object>> bugRows = Collections.emptyList();
        List<Map<String, Object>> riskTaskRows = Collections.emptyList();
        List<Map<String, Object>> reviewRows = Collections.emptyList();

        final Map<String, String> prefs = new HashMap<String, String>();
        final Map<String, Map<String, Object>> states = new LinkedHashMap<String, Map<String, Object>>();
        List<Map<String, Object>> briefPrefRows = new ArrayList<Map<String, Object>>();
        final List<Map<String, Object>> ledgerRows = new ArrayList<Map<String, Object>>();
        final Map<String, Map<String, Object>> deliveries = new LinkedHashMap<String, Map<String, Object>>();

        final JdbcTemplate jdbc = mock(JdbcTemplate.class, inv -> {
            String method = inv.getMethod().getName();
            Object[] raw = inv.getArguments();
            if ("queryForList".equals(method) && raw.length >= 2 && raw[0] instanceof String) {
                return queryList((String) raw[0], varargs(raw, 1));
            }
            if ("queryForObject".equals(method) && raw.length >= 2 && raw[0] instanceof String) {
                return queryObject((String) raw[0], varargs(raw, 2));
            }
            if ("update".equals(method) && raw.length >= 1 && raw[0] instanceof String) {
                return update((String) raw[0], varargs(raw, 1));
            }
            return null;
        });

        private Object queryList(String sql, Object[] args) {
            if (sql.startsWith("select id, name from requirement")) {
                return requirementRows;
            }
            if (sql.contains("from project_version v join requirement r")) {
                return versionRows;
            }
            if (sql.contains("from version_task vt join task t")) {
                String vid = String.valueOf(args[2]);
                Map<String, Object> st = versionStats.get(vid);
                return st == null ? Collections.emptyList() : Collections.singletonList(st);
            }
            if (sql.contains("t.item_type = 'bug'")) {
                return bugRows;
            }
            if (sql.contains("risk_cnt") && sql.contains("from task t where t.workspace_id = ?")) {
                return riskTaskRows;
            }
            if (sql.contains("from demand d where d.workspace_id = ? and d.req_id = ?")) {
                return reviewRows;
            }
            if (sql.contains("from ai_insight_state where workspace_id")) {
                return new ArrayList<Map<String, Object>>(states.values());
            }
            if (sql.startsWith("select workspace_id, user_id, pref_value from ai_agent_preference")) {
                return briefPrefRows;
            }
            if (sql.startsWith("select pref_value from ai_agent_preference")) {
                String key = String.valueOf(args[0]) + "|" + String.valueOf(args[1]) + "|" + String.valueOf(args[2]);
                String v = prefs.get(key);
                return v == null ? Collections.emptyList() : Collections.singletonList(map("pref_value", v));
            }
            if (sql.startsWith("select display_name from app_user")) {
                return Collections.singletonList(map("display_name", displayName));
            }
            if (sql.startsWith("select email from app_user")) {
                return userEmail == null ? Collections.emptyList() : Collections.singletonList(map("email", userEmail));
            }
            if (sql.startsWith("select notify_in_app_enabled from workspace")) {
                return Collections.singletonList(map("notify_in_app_enabled", workspaceInApp));
            }
            return Collections.emptyList();
        }

        private Object queryObject(String sql, Object[] args) {
            if (sql.startsWith("select count(*) from workspace_member")) {
                return member ? 1 : 0;
            }
            if (sql.startsWith("select count(*) from project_risk")) {
                return riskCount;
            }
            if (sql.startsWith("select count(*) from ai_brief_delivery")) {
                return todayDelivered;
            }
            return 0;
        }

        private Object update(String sql, Object[] args) {
            if (sql.startsWith("insert into ai_insight_state")) {
                Map<String, Object> row = map("insight_key", args[3], "kind", args[4], "target_type", args[5],
                        "target_id", args[6], "project_id", args[7], "title", args[8], "status", args[9],
                        "snooze_until", args[10], "task_id", args[11], "note", args[12]);
                states.put(String.valueOf(args[3]), row);
                return 1;
            }
            if (sql.startsWith("delete from ai_insight_state")) {
                states.remove(String.valueOf(args[2]));
                return 1;
            }
            if (sql.startsWith("insert into ai_action_ledger")) {
                ledgerRows.add(map("id", args[0], "workspace_id", args[1], "user_id", args[2], "user_name", args[3],
                        "project_id", args[4], "action", args[5], "action_name", args[6], "target_type", args[7],
                        "target_id", args[8], "target_title", args[9], "summary", args[10], "undo_reason", args[11],
                        "source", args[12], "status", "applied", "undoable", 0));
                return 1;
            }
            if (sql.startsWith("insert into ai_agent_preference")) {
                prefs.put(String.valueOf(args[0]) + "|" + String.valueOf(args[1]) + "|" + String.valueOf(args[2]),
                        String.valueOf(args[3]));
                return 1;
            }
            if (sql.startsWith("insert ignore into ai_brief_delivery")) {
                String key = args[3] + "|" + args[4] + "|" + args[5];
                if (deliveries.containsKey(key)) {
                    return 0;
                }
                deliveries.put(key, map("id", args[0], "workspace_id", args[1], "user_id", args[2],
                        "channel", args[3], "frequency", args[4], "period_key", args[5], "status", "pending",
                        "item_count", 0, "detail", null));
                return 1;
            }
            if (sql.startsWith("update ai_brief_delivery set status")) {
                String key = args[5] + "|" + args[6] + "|" + args[7];
                Map<String, Object> d = deliveries.get(key);
                if (d != null) {
                    d.put("status", args[0]);
                    d.put("item_count", args[1]);
                    d.put("detail", args[2]);
                }
                return 1;
            }
            return 1;
        }

        private static Object[] varargs(Object[] raw, int idx) {
            if (raw.length <= idx) {
                return new Object[0];
            }
            if (raw.length == idx + 1 && raw[idx] instanceof Object[]) {
                return (Object[]) raw[idx];
            }
            List<Object> out = new ArrayList<Object>();
            for (int i = idx; i < raw.length; i++) {
                if (i == raw.length - 1 && raw[i] instanceof Object[]) {
                    out.addAll(Arrays.asList((Object[]) raw[i]));
                } else {
                    out.add(raw[i]);
                }
            }
            return out.toArray();
        }
    }
}

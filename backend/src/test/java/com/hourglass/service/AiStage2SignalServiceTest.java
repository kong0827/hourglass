package com.hourglass.service;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEvent;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 阶段 2 派生事件扫描：条件判断、按项目去重与发布/释放 */
class AiStage2SignalServiceTest {

    private static final String WS = "W1";
    private static final String P1 = "P1";

    private final FakeDb db = new FakeDb();
    private final AutomationSettingsService settings = mock(AutomationSettingsService.class);
    private final ApplicationEventPublisher publisher = mock(ApplicationEventPublisher.class);
    private final AiStage2SignalService service = new AiStage2SignalService(db.jdbc, settings, publisher);

    @Test
    void overdueSignalPublishesOncePerDayAndStopsWhenClaimRejected() {
        db.targets.put("task.overdue", Collections.<Map<String, Object>>singletonList(target(WS, P1)));
        db.counts.put("from task where workspace_id = ? and req_id = ? and deleted_at is null and completed_at is null and canceled_at is null and due_date is not null and due_date < ?", 2);
        LocalDateTime now = LocalDateTime.of(2026, 12, 15, 9, 20);
        when(settings.claim(WS, "ai_sig_overdue", "p:" + P1, now.toLocalDate())).thenReturn(true, false);

        Map<String, Object> first = service.scan(now);
        assertEquals(1, first.get("published"));
        assertEquals(1, first.get("projects"));
        assertEquals(1, ((int[]) first.get("counts"))[0]);
        ArgumentCaptor<ApplicationEvent> ev = ArgumentCaptor.forClass(ApplicationEvent.class);
        verify(publisher).publishEvent(ev.capture());
        AiAgentBusinessEvent event = (AiAgentBusinessEvent) ev.getValue();
        assertEquals("task.overdue", event.getType());
        assertEquals(P1, event.getProjectId());
        assertEquals(WS, event.getWorkspaceId());

        Map<String, Object> second = service.scan(now);
        assertEquals(0, second.get("published"));
        verify(publisher).publishEvent(any(ApplicationEvent.class));
    }

    @Test
    void blockedReviewAndVersionReadinessSignalsUseTheirOwnRules() {
        db.targets.put("task.blocked", Collections.<Map<String, Object>>singletonList(target(WS, P1)));
        db.targets.put("demand.review_stale", Collections.<Map<String, Object>>singletonList(target(WS, P1)));
        db.targets.put("version.readiness_changed", Collections.<Map<String, Object>>singletonList(target(WS, P1)));
        db.counts.put("from task where workspace_id = ? and req_id = ? and deleted_at is null and completed_at is null and canceled_at is null and is_blocked = 1", 1);
        db.counts.put("from demand where workspace_id = ? and req_id = ? and deleted_at is null and status = 'review' and updated_at <= ?", 1);
        db.counts.put("from project_version v where v.workspace_id = ? and v.req_id = ? and v.status = 'active' and v.target_date is not null and v.target_date <= ?", 1);
        LocalDateTime now = LocalDateTime.of(2026, 12, 15, 9, 20);
        when(settings.claim(eq(WS), anyString(), eq("p:" + P1), any(java.time.LocalDate.class))).thenReturn(true);

        Map<String, Object> res = service.scan(now);

        assertEquals(3, res.get("published"));
        int[] counts = (int[]) res.get("counts");
        assertEquals(1, counts[1]);
        assertEquals(1, counts[2]);
        assertEquals(1, counts[4]);
        verify(settings).claim(WS, "ai_sig_blocked", "p:" + P1, now.toLocalDate());
        verify(settings).claim(WS, "ai_sig_review", "p:" + P1, now.toLocalDate());
        verify(settings).claim(WS, "ai_sig_ready", "p:" + P1, now.toLocalDate());
        ArgumentCaptor<ApplicationEvent> ev = ArgumentCaptor.forClass(ApplicationEvent.class);
        verify(publisher, org.mockito.Mockito.times(3)).publishEvent(ev.capture());
        List<String> types = new ArrayList<String>();
        for (Object o : ev.getAllValues()) {
            types.add(((AiAgentBusinessEvent) o).getType());
        }
        assertTrue(types.containsAll(Arrays.asList("task.blocked", "demand.review_stale", "version.readiness_changed")));
    }

    @Test
    void conditionNotMetSkipsClaimAndPublish() {
        db.targets.put("task.overdue", Collections.<Map<String, Object>>singletonList(target(WS, P1)));
        db.counts.put("due_date is not null and due_date < ?", 0);

        Map<String, Object> res = service.scan(LocalDateTime.of(2026, 12, 15, 9, 20));

        assertEquals(0, res.get("published"));
        verify(settings, never()).claim(anyString(), anyString(), anyString(), any(java.time.LocalDate.class));
        verify(publisher, never()).publishEvent(any(ApplicationEvent.class));
    }

    @Test
    void defectDensityNeedsAtLeastThreeRecentAndAnIncreaseOverPreviousWeek() {
        db.targets.put("defect.density_up", Collections.<Map<String, Object>>singletonList(target(WS, P1)));
        LocalDateTime monday = LocalDateTime.of(2026, 12, 14, 9, 20);
        when(settings.claim(WS, "ai_sig_defect", "p:" + P1 + ":W2026-W51", monday.toLocalDate())).thenReturn(true);

        db.defectRows = rows(rowOf("recent", 2, "prev", 0));
        assertEquals(0, service.scan(monday).get("published"));
        db.defectRows = rows(rowOf("recent", 3, "prev", 3));
        assertEquals(0, service.scan(monday).get("published"));
        db.defectRows = rows(rowOf("recent", 4, "prev", 2));
        Map<String, Object> res = service.scan(monday);
        assertEquals(1, res.get("published"));
        verify(settings).claim(WS, "ai_sig_defect", "p:" + P1 + ":W2026-W51", monday.toLocalDate());
        ArgumentCaptor<ApplicationEvent> ev = ArgumentCaptor.forClass(ApplicationEvent.class);
        verify(publisher).publishEvent(ev.capture());
        assertEquals("defect.density_up", ((AiAgentBusinessEvent) ev.getValue()).getType());
    }

    @Test
    void publishFailureReleasesClaimAndDoesNotCountAsPublished() {
        db.targets.put("task.overdue", Collections.<Map<String, Object>>singletonList(target(WS, P1)));
        db.counts.put("due_date is not null and due_date < ?", 1);
        LocalDateTime now = LocalDateTime.of(2026, 12, 15, 9, 20);
        when(settings.claim(WS, "ai_sig_overdue", "p:" + P1, now.toLocalDate())).thenReturn(true);
        doThrow(new IllegalStateException("publisher down")).when(publisher).publishEvent(any(ApplicationEvent.class));

        Map<String, Object> res = service.scan(now);

        assertEquals(0, res.get("published"));
        verify(settings).release(WS, "ai_sig_overdue", "p:" + P1, now.toLocalDate());
    }

    @Test
    void noConfiguredTriggerTargetsMeansNoQueries() {
        LocalDateTime now = LocalDateTime.of(2026, 12, 15, 9, 20);
        Map<String, Object> res = service.scan(now);
        assertEquals(0, res.get("published"));
        assertEquals(0, res.get("projects"));
        assertTrue(((int[]) res.get("counts")).length == 5);
    }

    private static Map<String, Object> target(String ws, String pid) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("workspace_id", ws);
        m.put("project_id", pid);
        return m;
    }

    private static Map<String, Object> rowOf(String k1, int v1, String k2, int v2) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put(k1, v1);
        m.put(k2, v2);
        return m;
    }

    private static List<Map<String, Object>> rows(Map<String, Object> row) {
        return Collections.singletonList(row);
    }

    private static final class FakeDb {
        final Map<String, List<Map<String, Object>>> targets = new HashMap<String, List<Map<String, Object>>>();
        final Map<String, Integer> counts = new HashMap<String, Integer>();
        List<Map<String, Object>> defectRows = Collections.emptyList();

        final JdbcTemplate jdbc = mock(JdbcTemplate.class, inv -> {
            String method = inv.getMethod().getName();
            Object[] raw = inv.getArguments();
            if ("queryForList".equals(method) && raw.length >= 2 && raw[0] instanceof String) {
                String sql = (String) raw[0];
                Object[] args = varargs(raw, 1);
                if (sql.startsWith("select distinct workspace_id, project_id from ai_agent_trigger")) {
                    return targets.getOrDefault(String.valueOf(args[0]), Collections.<Map<String, Object>>emptyList());
                }
                if (sql.contains("coalesce(sum(case when created_at >= ? then 1 else 0 end),0) recent")) {
                    return defectRows;
                }
                return Collections.emptyList();
            }
            if ("queryForObject".equals(method) && raw.length >= 2 && raw[0] instanceof String) {
                String sql = (String) raw[0];
                if (sql.startsWith("select count(*)")) {
                    for (Map.Entry<String, Integer> e : counts.entrySet()) {
                        if (sql.contains(e.getKey())) {
                            return e.getValue();
                        }
                    }
                    return 0;
                }
            }
            return null;
        });

        private static Object[] varargs(Object[] raw, int idx) {
            if (raw.length <= idx) return new Object[0];
            if (raw.length == idx + 1 && raw[idx] instanceof Object[]) return (Object[]) raw[idx];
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

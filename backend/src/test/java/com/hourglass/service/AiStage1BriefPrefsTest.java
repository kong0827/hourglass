package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

/** 阶段 2：简报订阅偏好默认值、保存与一键退订（不依赖数据库） */
class AiStage1BriefPrefsTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final FakeDb db = new FakeDb();
    private final AiStage1Service service = new AiStage1Service(db.jdbc, new ObjectMapper(),
            mock(ProjectAccessService.class), mock(DemandQualityService.class), mock(SimilarItemService.class));

    @Test
    void defaultsAreOptOutWithInAppOnly() {
        Map<String, Object> prefs = service.briefPrefsSave(USER, WS, Collections.<String, Object>emptyMap());
        assertEquals(Boolean.FALSE, prefs.get("subscribed"));
        assertEquals(Boolean.FALSE, prefs.get("muted"));
        assertNull(prefs.get("mutedUntil"));
        assertEquals("daily", prefs.get("frequency"));
        Map<?, ?> channels = (Map<?, ?>) prefs.get("channels");
        assertEquals(Boolean.TRUE, channels.get("inApp"));
        assertEquals(Boolean.FALSE, channels.get("email"));
        assertEquals(Boolean.FALSE, channels.get("wecom"));
    }

    @Test
    void saveSubscriptionChannelsAndRejectInvalidFrequency() {
        Map<String, Object> body = new LinkedHashMap<String, Object>();
        body.put("subscribed", true);
        body.put("frequency", "weekly");
        Map<String, Object> channels = new LinkedHashMap<String, Object>();
        channels.put("inApp", true);
        channels.put("email", true);
        channels.put("wecom", 1);
        body.put("channels", channels);

        Map<String, Object> saved = service.briefPrefsSave(USER, WS, body);
        assertEquals(Boolean.TRUE, saved.get("subscribed"));
        assertEquals("weekly", saved.get("frequency"));
        Map<?, ?> savedChannels = (Map<?, ?>) saved.get("channels");
        assertEquals(Boolean.TRUE, savedChannels.get("inApp"));
        assertEquals(Boolean.TRUE, savedChannels.get("email"));
        assertEquals(Boolean.TRUE, savedChannels.get("wecom"));

        Map<String, Object> bad = new LinkedHashMap<String, Object>();
        bad.put("frequency", "monthly");
        assertEquals(400, assertThrows(AppException.class, () -> service.briefPrefsSave(USER, WS, bad)).getCode());
    }

    @Test
    void unsubscribeTurnsSubscriptionAndMuteOffButKeepsChannels() {
        Map<String, Object> body = new LinkedHashMap<String, Object>();
        body.put("subscribed", true);
        body.put("muted", true);
        body.put("mutedUntil", "2026-12-31");
        body.put("frequency", "off");
        Map<String, Object> channels = new LinkedHashMap<String, Object>();
        channels.put("inApp", false);
        channels.put("email", true);
        channels.put("wecom", false);
        body.put("channels", channels);
        service.briefPrefsSave(USER, WS, body);

        Map<String, Object> off = service.briefUnsubscribe(USER, WS);
        assertEquals(Boolean.FALSE, off.get("subscribed"));
        assertEquals(Boolean.FALSE, off.get("muted"));
        assertNull(off.get("mutedUntil"));
        assertEquals("daily", off.get("frequency"));
        Map<?, ?> ch = (Map<?, ?>) off.get("channels");
        assertEquals(Boolean.FALSE, ch.get("inApp"));
        assertEquals(Boolean.TRUE, ch.get("email"));
        assertTrue(String.valueOf(db.prefs.get(WS + "|" + USER + "|brief_prefs")).contains("\"subscribed\":false"));
    }

    @Test
    void nonMemberCannotSaveOrUnsubscribe() {
        db.member = false;
        assertEquals(400, assertThrows(AppException.class, () -> service.briefUnsubscribe(USER, WS)).getCode());
        assertEquals(400, assertThrows(AppException.class,
                () -> service.briefPrefsSave(USER, WS, Collections.<String, Object>emptyMap())).getCode());
    }

    private static final class FakeDb {
        boolean member = true;
        final Map<String, String> prefs = new HashMap<String, String>();

        final JdbcTemplate jdbc = mock(JdbcTemplate.class, inv -> {
            String method = inv.getMethod().getName();
            Object[] raw = inv.getArguments();
            if ("queryForList".equals(method) && raw.length >= 2 && raw[0] instanceof String) {
                String sql = (String) raw[0];
                if (sql.startsWith("select pref_value from ai_agent_preference")) {
                    Object[] args = varargs(raw, 1);
                    String key = args[0] + "|" + args[1] + "|" + args[2];
                    String v = prefs.get(key);
                    if (v == null) {
                        return Collections.emptyList();
                    }
                    Map<String, Object> row = new LinkedHashMap<String, Object>();
                    row.put("pref_value", v);
                    return Collections.singletonList(row);
                }
                return Collections.emptyList();
            }
            if ("queryForObject".equals(method) && raw.length >= 2 && raw[0] instanceof String) {
                String sql = (String) raw[0];
                if (sql.startsWith("select count(*) from workspace_member")) {
                    return member ? 1 : 0;
                }
                return 0;
            }
            if ("update".equals(method) && raw.length >= 1 && raw[0] instanceof String) {
                String sql = (String) raw[0];
                if (sql.startsWith("insert into ai_agent_preference")) {
                    Object[] args = varargs(raw, 1);
                    prefs.put(args[0] + "|" + args[1] + "|" + args[2], String.valueOf(args[3]));
                    return 1;
                }
                return 1;
            }
            return null;
        });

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

package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.entity.PlatformSetting;
import com.hourglass.mapper.PlatformSettingMapper;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 平台运行参数：环境变量兜底、覆盖落库、等于默认值即回退、越界拒绝。 */
class PlatformSettingsTest {

    @Test
    void defaultsComeFromEnvironmentThenHardDefault() {
        MockEnvironment env = new MockEnvironment().withProperty("app.share.default-days", "45");
        PlatformSettings settings = new PlatformSettings(new MemMapper(), env);

        assertEquals(45, settings.getInt(PlatformSettingKey.SHARE_DEFAULT_DAYS));
        assertEquals(120, settings.getInt(PlatformSettingKey.API_RATE_READ_PER_MINUTE));
    }

    @Test
    void saveStoresOverrideAndDeletesRowWhenBackToDefault() {
        MemMapper mapper = new MemMapper();
        MockEnvironment env = new MockEnvironment().withProperty("app.share.default-days", "30");
        PlatformSettings settings = new PlatformSettings(mapper, env);

        Map<String, Integer> body = new HashMap<String, Integer>();
        body.put("shareDefaultDays", 15);
        Map<String, Object> view = settings.save(body, "管理员");

        assertEquals(15, view.get("shareDefaultDays"));
        assertEquals("管理员", view.get("updatedBy"));
        assertEquals(15, settings.getInt(PlatformSettingKey.SHARE_DEFAULT_DAYS));
        assertEquals(1, mapper.rows.size());
        assertEquals("15", mapper.rows.get("share.default-days").getSettingValue());

        body.put("shareDefaultDays", 30);
        settings.save(body, "管理员");

        assertTrue(mapper.rows.isEmpty(), "等于环境默认值时应删除覆盖行");
        assertEquals(30, settings.getInt(PlatformSettingKey.SHARE_DEFAULT_DAYS));
    }

    @Test
    void nullFieldsAreSkipped() {
        MemMapper mapper = new MemMapper();
        PlatformSettings settings = new PlatformSettings(mapper, new MockEnvironment());

        Map<String, Integer> body = new HashMap<String, Integer>();
        body.put("shareDefaultDays", null);
        body.put("auditRetainDays", 180);
        settings.save(body, "管理员");

        assertEquals(1, mapper.rows.size());
        assertTrue(mapper.rows.containsKey("audit.retain-days"));
    }

    @Test
    void outOfRangeIsRejectedBeforeWriting() {
        MemMapper mapper = new MemMapper();
        PlatformSettings settings = new PlatformSettings(mapper, new MockEnvironment());

        Map<String, Integer> body = new HashMap<String, Integer>();
        body.put("shareDefaultDays", 366);
        AppException ex = assertThrows(AppException.class, () -> settings.save(body, "管理员"));

        assertTrue(ex.getMessage().contains("1–365 天"), ex.getMessage());
        assertTrue(mapper.rows.isEmpty());
    }

    @Test
    void millisecondTimeoutsUseMillisecondRange() {
        MemMapper mapper = new MemMapper();
        PlatformSettings settings = new PlatformSettings(mapper, new MockEnvironment());

        Map<String, Integer> body = new HashMap<String, Integer>();
        body.put("notifyReadTimeoutMs", 300000);
        settings.save(body, "管理员");

        assertEquals(300000, settings.getInt(PlatformSettingKey.NOTIFY_READ_TIMEOUT_MS));

        body.put("notifyReadTimeoutMs", 999);
        assertThrows(AppException.class, () -> settings.save(body, "管理员"));
    }

    @Test
    void corruptOrOutOfRangeStoredRowsFallBackToDefault() {
        MemMapper mapper = new MemMapper();
        mapper.put("share.default-days", "abc");
        mapper.put("audit.retain-days", "1");
        MockEnvironment env = new MockEnvironment()
                .withProperty("app.share.default-days", "30")
                .withProperty("app.audit.retain-days", "90");
        PlatformSettings settings = new PlatformSettings(mapper, env);

        assertEquals(30, settings.getInt(PlatformSettingKey.SHARE_DEFAULT_DAYS));
        assertEquals(90, settings.getInt(PlatformSettingKey.AUDIT_RETAIN_DAYS));
    }

    @Test
    void viewCarriesDefaultsAndLatestEditor() {
        MemMapper mapper = new MemMapper();
        mapper.put("trash.retain-days", "20");
        PlatformSettings settings = new PlatformSettings(mapper, new MockEnvironment());

        Map<String, Object> view = settings.view();
        @SuppressWarnings("unchecked")
        Map<String, Object> defaults = (Map<String, Object>) view.get("defaults");

        assertEquals(20, view.get("trashRetainDays"));
        assertEquals(30, defaults.get("trashRetainDays"));
        assertEquals("管理员", view.get("updatedBy"));
    }

    @Test
    void changedLabelsComparesBeforeAndAfter() {
        Map<String, Object> before = new HashMap<String, Object>();
        before.put("shareDefaultDays", 30);
        before.put("auditRetainDays", 90);
        Map<String, Object> after = new HashMap<String, Object>();
        after.put("shareDefaultDays", 30);
        after.put("auditRetainDays", 180);

        List<String> changed = PlatformSettings.changedLabels(before, after);

        assertEquals(1, changed.size());
        assertEquals("审计日志保留天数", changed.get(0));
    }

    private static class MemMapper implements PlatformSettingMapper {
        final Map<String, PlatformSetting> rows = new LinkedHashMap<String, PlatformSetting>();

        void put(String key, String value) {
            PlatformSetting row = new PlatformSetting();
            row.setSettingKey(key);
            row.setSettingValue(value);
            row.setUpdatedBy("管理员");
            row.setUpdatedAt(LocalDateTime.now());
            rows.put(key, row);
        }

        @Override
        public List<PlatformSetting> selectAll() {
            return new ArrayList<PlatformSetting>(rows.values());
        }

        @Override
        public int upsert(PlatformSetting row) {
            PlatformSetting cur = rows.get(row.getSettingKey());
            if (cur == null) {
                cur = new PlatformSetting();
                cur.setSettingKey(row.getSettingKey());
                rows.put(row.getSettingKey(), cur);
            }
            cur.setSettingValue(row.getSettingValue());
            cur.setUpdatedBy(row.getUpdatedBy());
            cur.setUpdatedAt(LocalDateTime.now());
            return 1;
        }

        @Override
        public int deleteByKey(String settingKey) {
            return rows.remove(settingKey) == null ? 0 : 1;
        }
    }
}

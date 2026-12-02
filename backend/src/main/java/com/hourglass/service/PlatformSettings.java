package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.entity.PlatformSetting;
import com.hourglass.mapper.PlatformSettingMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 平台运行参数的运行时取值：页面保存的值优先，没保存就沿用环境变量默认值。
 *
 * <p>这些参数（出站超时、分享默认天数、API 令牌与限流、各类保留天数）被多个服务读取，
 * 统一收在这里，避免各处再注入一半 @Value 一半数据库。读多写少，15 秒缓存；
 * 保存后调用 {@link #refresh()} 立即生效。
 *
 * <p>页面提交的值与环境变量默认值一致时不落库（等同回到默认），
 * 这样「当前是否单独调整过」判断准确，也不会让表里堆满无意义的行。
 */
@Service
public class PlatformSettings {

    private static final Logger log = LoggerFactory.getLogger(PlatformSettings.class);
    private static final long CACHE_TTL_MS = 15000L;
    private static final DateTimeFormatter TIME_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final PlatformSettingMapper mapper;
    private final Environment env;

    private volatile long loadedAt;
    private volatile Map<String, Integer> overrides = Collections.emptyMap();
    private volatile String updatedBy;
    private volatile String updatedAt;

    public PlatformSettings(PlatformSettingMapper mapper, Environment env) {
        this.mapper = mapper;
        this.env = env;
    }

    /** 保存配置后调用：下次读取时重新查库 */
    public void refresh() {
        loadedAt = 0L;
    }

    public int getInt(PlatformSettingKey key) {
        ensureFresh();
        Integer v = overrides.get(key.storageKey());
        return v == null ? key.defaultValue(env) : v;
    }

    public int defaultOf(PlatformSettingKey key) {
        return key.defaultValue(env);
    }

    /** 管理员视图：生效值 + 默认值 + 最近修改人 */
    public Map<String, Object> view() {
        ensureFresh();
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        Map<String, Object> defaults = new LinkedHashMap<String, Object>();
        for (PlatformSettingKey key : PlatformSettingKey.values()) {
            data.put(key.jsonName(), getInt(key));
            defaults.put(key.jsonName(), key.defaultValue(env));
        }
        data.put("defaults", defaults);
        data.put("updatedBy", updatedBy);
        data.put("updatedAt", updatedAt);
        return data;
    }

    /**
     * 保存管理员提交的参数：只处理请求里出现的键（null 表示不修改），
     * 值等于环境默认值则删掉覆盖行。返回保存后的视图。
     */
    public Map<String, Object> save(Map<String, Integer> values, String actor) {
        ensureFresh();
        Map<String, Integer> stored = overrides;
        List<PlatformSetting> writes = new ArrayList<PlatformSetting>();
        List<String> deletes = new ArrayList<String>();

        for (PlatformSettingKey key : PlatformSettingKey.values()) {
            Integer req = values == null ? null : values.get(key.jsonName());
            if (req == null) {
                continue;
            }
            if (req < key.min() || req > key.max()) {
                throw AppException.badRequest(key.label() + "需在 " + key.rangeText() + " 之间");
            }
            if (req == key.defaultValue(env)) {
                if (stored.containsKey(key.storageKey())) {
                    deletes.add(key.storageKey());
                }
            } else {
                PlatformSetting s = new PlatformSetting();
                s.setSettingKey(key.storageKey());
                s.setSettingValue(String.valueOf(req));
                s.setUpdatedBy(actor);
                writes.add(s);
            }
        }

        for (PlatformSetting s : writes) {
            mapper.upsert(s);
        }
        for (String storageKey : deletes) {
            mapper.deleteByKey(storageKey);
        }
        refresh();
        return view();
    }

    /** 对比保存前后的视图，返回实际发生变化的参数名（用于审计「改了哪些项」） */
    public static List<String> changedLabels(Map<String, Object> before, Map<String, Object> after) {
        List<String> changed = new ArrayList<String>();
        for (PlatformSettingKey key : PlatformSettingKey.values()) {
            Object beforeValue = before == null ? null : before.get(key.jsonName());
            Object afterValue = after == null ? null : after.get(key.jsonName());
            if (beforeValue != null && !beforeValue.equals(afterValue)) {
                changed.add(key.label());
            }
        }
        return changed;
    }

    private void ensureFresh() {
        long now = System.currentTimeMillis();
        if (loadedAt != 0L && now - loadedAt < CACHE_TTL_MS) {
            return;
        }
        synchronized (this) {
            now = System.currentTimeMillis();
            if (loadedAt != 0L && now - loadedAt < CACHE_TTL_MS) {
                return;
            }
            load();
            loadedAt = now;
        }
    }

    private void load() {
        try {
            List<PlatformSetting> rows = mapper.selectAll();
            Map<String, Integer> parsed = new LinkedHashMap<String, Integer>();
            String latestBy = null;
            LocalDateTime latestAt = null;
            if (rows != null) {
                for (PlatformSetting row : rows) {
                    Integer v = parse(row.getSettingValue());
                    if (v == null) {
                        log.warn("平台运行参数 {} 的值「{}」不是整数，已忽略并沿用默认值",
                                row.getSettingKey(), row.getSettingValue());
                        continue;
                    }
                    PlatformSettingKey key = byStorageKey(row.getSettingKey());
                    if (key == null) {
                        continue;
                    }
                    if (v < key.min() || v > key.max()) {
                        log.warn("平台运行参数 {} 的值 {} 超出允许范围 {}，已忽略并沿用默认值",
                                row.getSettingKey(), v, key.rangeText());
                        continue;
                    }
                    parsed.put(row.getSettingKey(), v);
                    if (row.getUpdatedAt() != null
                            && (latestAt == null || row.getUpdatedAt().isAfter(latestAt))) {
                        latestAt = row.getUpdatedAt();
                        latestBy = row.getUpdatedBy();
                    }
                }
            }
            overrides = parsed;
            updatedBy = latestBy;
            updatedAt = latestAt == null ? null : latestAt.format(TIME_FMT);
        } catch (RuntimeException e) {
            /* 配置表短暂不可用时沿用上一次读到的值，不能因为读配置失败让业务停摆 */
            log.warn("读取平台运行参数失败，沿用当前值：{}", e.getMessage());
        }
    }

    private static PlatformSettingKey byStorageKey(String storageKey) {
        for (PlatformSettingKey key : PlatformSettingKey.values()) {
            if (key.storageKey().equals(storageKey)) {
                return key;
            }
        }
        return null;
    }

    private static Integer parse(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return null;
        }
        try {
            return Integer.valueOf(raw.trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }
}

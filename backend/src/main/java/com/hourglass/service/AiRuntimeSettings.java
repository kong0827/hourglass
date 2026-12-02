package com.hourglass.service;

import com.hourglass.entity.AiSharedSetting;
import com.hourglass.mapper.AiSharedSettingMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * AI 出站超时的运行时取值：平台管理员在「设置 → 团队 AI」里填的值优先，没填就沿用环境变量默认值。
 *
 * <p>只依赖配置表不依赖 AiClient / SharedAiSettingService，避免三者形成循环依赖。
 * 平台行读多写少，这里做 15 秒缓存；保存配置后调用 {@link #refresh()} 立即生效。
 */
@Service
public class AiRuntimeSettings {

    private static final Logger log = LoggerFactory.getLogger(AiRuntimeSettings.class);

    /** 连接超时范围（毫秒） */
    public static final int CONNECT_MIN_MS = 1000;
    public static final int CONNECT_MAX_MS = 60000;
    /** 回答（读）超时范围（毫秒） */
    public static final int READ_MIN_MS = 5000;
    public static final int READ_MAX_MS = 600000;
    /** 流式回答超时范围（毫秒） */
    public static final int STREAM_MIN_MS = 10000;
    public static final int STREAM_MAX_MS = 900000;

    private static final long CACHE_TTL_MS = 15000L;

    private final AiSharedSettingMapper mapper;
    private final int defaultConnectMs;
    private final int defaultReadMs;
    private final int defaultStreamMs;

    private volatile long loadedAt;
    private volatile Integer connectOverride;
    private volatile Integer readOverride;
    private volatile Integer streamOverride;

    public AiRuntimeSettings(AiSharedSettingMapper mapper,
                             @Value("${app.ai.connect-timeout-ms:10000}") int defaultConnectMs,
                             @Value("${app.ai.read-timeout-ms:90000}") int defaultReadMs,
                             @Value("${app.ai.stream-timeout-ms:200000}") int defaultStreamMs) {
        this.mapper = mapper;
        this.defaultConnectMs = defaultConnectMs;
        this.defaultReadMs = defaultReadMs;
        this.defaultStreamMs = defaultStreamMs;
    }

    /** 保存配置后调用：下次读取时重新查库 */
    public void refresh() {
        loadedAt = 0L;
    }

    public int connectTimeoutMs() {
        ensureFresh();
        Integer v = connectOverride;
        return v == null ? defaultConnectMs : v;
    }

    public int readTimeoutMs() {
        ensureFresh();
        Integer v = readOverride;
        return v == null ? defaultReadMs : v;
    }

    public int streamTimeoutMs() {
        ensureFresh();
        Integer v = streamOverride;
        return v == null ? defaultStreamMs : v;
    }

    public int defaultConnectTimeoutMs() {
        return defaultConnectMs;
    }

    public int defaultReadTimeoutMs() {
        return defaultReadMs;
    }

    public int defaultStreamTimeoutMs() {
        return defaultStreamMs;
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
            AiSharedSetting s = mapper.select(SharedAiSettingService.SCOPE_PLATFORM,
                    SharedAiSettingService.PLATFORM_ID);
            connectOverride = valid(s == null ? null : s.getConnectTimeoutMs(),
                    CONNECT_MIN_MS, CONNECT_MAX_MS, "连接超时");
            readOverride = valid(s == null ? null : s.getReadTimeoutMs(),
                    READ_MIN_MS, READ_MAX_MS, "回答超时");
            streamOverride = valid(s == null ? null : s.getStreamTimeoutMs(),
                    STREAM_MIN_MS, STREAM_MAX_MS, "流式回答超时");
        } catch (RuntimeException e) {
            /* 配置表短暂不可用时沿用上一次读到的值，不能因为读配置失败就让 AI 全部不可用 */
            log.warn("读取团队 AI 超时配置失败，沿用当前值：{}", e.getMessage());
        }
    }

    private static Integer valid(Integer v, int min, int max, String label) {
        if (v == null) {
            return null;
        }
        if (v < min || v > max) {
            log.warn("团队 AI {} 配置值 {}ms 超出允许范围 {}–{}ms，已忽略并沿用默认值", label, v, min, max);
            return null;
        }
        return v;
    }
}

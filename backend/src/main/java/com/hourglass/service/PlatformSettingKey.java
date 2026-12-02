package com.hourglass.service;

import org.springframework.core.env.Environment;

/**
 * 平台运行参数的键定义：一处声明存储键、环境变量默认值、合法范围与页面字段名。
 *
 * <p>时间类超时以毫秒存储、按秒展示；保留天数按天；限流按次每分钟。
 * 环境变量始终是默认值来源，页面保存的值只在表里存一份覆盖。
 */
public enum PlatformSettingKey {

    NOTIFY_CONNECT_TIMEOUT_MS("notify.connect-timeout-ms", "app.notify.connect-timeout-ms",
            "notifyConnectTimeoutMs", "推送连接超时", 2000, 1000, 60000, 1000, "秒"),
    NOTIFY_READ_TIMEOUT_MS("notify.read-timeout-ms", "app.notify.read-timeout-ms",
            "notifyReadTimeoutMs", "推送读取超时", 3000, 1000, 600000, 1000, "秒"),
    WECOM_CONNECT_TIMEOUT_MS("wecom.connect-timeout-ms", "app.wecom.connect-timeout-ms",
            "wecomConnectTimeoutMs", "企微连接超时", 3000, 1000, 60000, 1000, "秒"),
    WECOM_READ_TIMEOUT_MS("wecom.read-timeout-ms", "app.wecom.read-timeout-ms",
            "wecomReadTimeoutMs", "企微读取超时", 10000, 1000, 600000, 1000, "秒"),
    GIT_CONNECT_TIMEOUT_MS("git.connect-timeout-ms", "app.git.connect-timeout-ms",
            "gitConnectTimeoutMs", "Git 连接超时", 5000, 1000, 60000, 1000, "秒"),
    GIT_READ_TIMEOUT_MS("git.read-timeout-ms", "app.git.read-timeout-ms",
            "gitReadTimeoutMs", "Git 读取超时", 30000, 1000, 600000, 1000, "秒"),

    SHARE_DEFAULT_DAYS("share.default-days", "app.share.default-days",
            "shareDefaultDays", "分享链接默认有效期", 30, 1, 365, 1, "天"),
    API_TOKEN_DAYS("api.token-days", "app.api.token-days",
            "apiTokenDays", "API 令牌默认有效期", 90, 1, 3650, 1, "天"),
    API_RATE_READ_PER_MINUTE("api.rate.read-per-minute", "app.api.rate.read-per-minute",
            "apiRateReadPerMinute", "API 只读限流", 120, 1, 10000, 1, "次/分钟"),
    API_RATE_WRITE_PER_MINUTE("api.rate.write-per-minute", "app.api.rate.write-per-minute",
            "apiRateWritePerMinute", "API 写入限流", 30, 1, 10000, 1, "次/分钟"),

    TRASH_RETAIN_DAYS("trash.retain-days", "app.trash.retain-days",
            "trashRetainDays", "回收站保留天数", 30, 1, 365, 1, "天"),
    NOTIFICATION_RETAIN_DAYS("notification.retain-days", "app.notification.retain-days",
            "notificationRetainDays", "站内通知保留天数", 90, 1, 365, 1, "天"),
    AUDIT_RETAIN_DAYS("audit.retain-days", "app.audit.retain-days",
            "auditRetainDays", "审计日志保留天数", 90, 7, 3650, 1, "天"),
    WECOM_MSG_RETAIN_DAYS("wecom.msg-retain-days", "app.wecom.msg-retain-days",
            "wecomMsgRetainDays", "企微消息保留天数", 30, 1, 365, 1, "天"),
    ASSISTANT_RETENTION_DAYS("assistant.retention.days", "app.assistant.retention.days",
            "assistantRetentionDays", "助手运行轨迹保留天数", 90, 7, 3650, 1, "天");

    private final String storageKey;
    private final String propertyKey;
    private final String jsonName;
    private final String label;
    private final int hardDefault;
    private final int min;
    private final int max;
    private final int unitDivisor;
    private final String unitLabel;

    PlatformSettingKey(String storageKey, String propertyKey, String jsonName, String label,
                       int hardDefault, int min, int max, int unitDivisor, String unitLabel) {
        this.storageKey = storageKey;
        this.propertyKey = propertyKey;
        this.jsonName = jsonName;
        this.label = label;
        this.hardDefault = hardDefault;
        this.min = min;
        this.max = max;
        this.unitDivisor = unitDivisor;
        this.unitLabel = unitLabel;
    }

    public String storageKey() {
        return storageKey;
    }

    public String propertyKey() {
        return propertyKey;
    }

    public String jsonName() {
        return jsonName;
    }

    public String label() {
        return label;
    }

    public int min() {
        return min;
    }

    public int max() {
        return max;
    }

    /** 页面展示单位换算：毫秒 → 秒时除 1000，其余为 1 */
    public int unitDivisor() {
        return unitDivisor;
    }

    public String unitLabel() {
        return unitLabel;
    }

    /** 合法范围的可读文案，如「1–60 秒」 */
    public String rangeText() {
        return (min / unitDivisor) + "–" + (max / unitDivisor) + " " + unitLabel;
    }

    /** 部署默认值：环境变量优先，未设置时用内置默认值 */
    public int defaultValue(Environment env) {
        Integer v = env.getProperty(propertyKey, Integer.class);
        return v == null ? hardDefault : v;
    }
}

package com.hourglass.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;

/**
 * 助手运行轨迹保留策略：只清理已结束（completed/failed/canceled）且超过保留期的运行，
 * 步骤随外键级联删除。进行中的运行、排队与草稿永不清理，避免影响可恢复执行。
 *
 * <p>默认保留 90 天，可在配置里调整或关闭；批量删除是为了不长时间持有表锁。
 */
@Service
public class AiAgentRetentionService {

    private static final Logger log = LoggerFactory.getLogger(AiAgentRetentionService.class);
    private static final int MAX_BATCHES = 40;

    private final AiAgentPlanStore store;

    @Value("${app.assistant.retention.enabled:true}")
    private boolean enabled;

    @Value("${app.assistant.retention.days:90}")
    private int retentionDaysDefault = 90;

    /** 平台设置里的保留天数优先；脱离 Spring 的单测未注入时退回字段默认值 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlatformSettings platformSettings;

    private int retentionDays() {
        return platformSettings == null
                ? retentionDaysDefault
                : platformSettings.getInt(PlatformSettingKey.ASSISTANT_RETENTION_DAYS);
    }

    @Value("${app.assistant.retention.batch:500}")
    private int batchSize;

    public AiAgentRetentionService(AiAgentPlanStore store) {
        this.store = store;
    }

    @Scheduled(cron = "${app.assistant.retention.cron:0 30 3 * * *}")
    public void purge() {
        if (!enabled) {
            return;
        }
        try {
            int deleted = purgeOnce();
            if (deleted > 0) {
                log.info("助手运行轨迹清理完成：删除 {} 条，保留 {} 天", deleted, Math.max(1, retentionDays()));
            }
        } catch (RuntimeException e) {
            log.warn("助手运行轨迹清理失败", e);
        }
    }

    /** 供测试与手工触发：返回本次删除的运行条数 */
    public int purgeOnce() {
        LocalDateTime cutoff = LocalDateTime.now().minusDays(Math.max(1, retentionDays()));
        int size = batchSize <= 0 ? 500 : batchSize;
        int total = 0;
        for (int i = 0; i < MAX_BATCHES; i++) {
            int deleted = store.purgeBefore(cutoff, size);
            total += deleted;
            if (deleted < size) {
                break;
            }
        }
        return total;
    }
}

package com.hourglass.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 定时提醒投递：每 30 秒扫一次到期记录。
 * 单条记录的领取/退回由 ReminderService 用租约保证，多实例部署也不会重复投递。
 */
@Component
public class ReminderScheduler {

    private static final Logger log = LoggerFactory.getLogger(ReminderScheduler.class);

    private final ReminderService reminderService;

    public ReminderScheduler(ReminderService reminderService) {
        this.reminderService = reminderService;
    }

    @Scheduled(fixedDelayString = "${app.reminder.poll-ms:30000}")
    public void poll() {
        try {
            int delivered = reminderService.scanDue();
            if (delivered > 0) {
                log.info("定时提醒投递完成：{} 人次", delivered);
            }
        } catch (Exception e) {
            /* 本轮失败不推进任何记录，下一轮扫描仍会重试 */
            log.warn("定时提醒扫描失败", e);
        }
    }
}

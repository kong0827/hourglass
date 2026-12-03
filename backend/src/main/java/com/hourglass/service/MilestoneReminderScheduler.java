package com.hourglass.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDate;

/**
 * 里程碑到期提醒：每天 09:20 扫描。
 * 在发布准备（09:05）与版本逾期（09:10）之后，避免同一时段集中打扰。
 */
@Component
public class MilestoneReminderScheduler {

    private static final Logger log = LoggerFactory.getLogger(MilestoneReminderScheduler.class);

    private final MilestoneReminderService reminderService;

    public MilestoneReminderScheduler(MilestoneReminderService reminderService) {
        this.reminderService = reminderService;
    }

    @Scheduled(cron = "${app.milestone.reminder.cron:0 20 9 * * *}")
    public void daily() {
        try {
            int delivered = reminderService.scan(LocalDate.now());
            if (delivered > 0) {
                log.info("里程碑提醒完成：投递 {} 人次", delivered);
            }
        } catch (Exception e) {
            /* 单日失败不推进任何记录，次日扫描仍会补发 */
            log.warn("里程碑提醒扫描失败", e);
        }
    }
}

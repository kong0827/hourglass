package com.hourglass.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDate;

/** 版本逾期提醒：每天 09:10 扫描计划中/进行中且目标日期已过的版本。 */
@Component
public class VersionOverdueScheduler {

    private static final Logger log = LoggerFactory.getLogger(VersionOverdueScheduler.class);

    private final VersionMemberService memberService;

    public VersionOverdueScheduler(VersionMemberService memberService) {
        this.memberService = memberService;
    }

    @Scheduled(cron = "${app.version.overdue.cron:0 10 9 * * *}")
    public void daily() {
        try {
            int delivered = memberService.scanOverdue(LocalDate.now());
            if (delivered > 0) {
                log.info("版本逾期提醒完成：投递 {} 人", delivered);
            }
        } catch (Exception e) {
            /* 单日失败不记录已发送标记，次日扫描仍会补发 */
            log.warn("版本逾期提醒扫描失败", e);
        }
    }
}

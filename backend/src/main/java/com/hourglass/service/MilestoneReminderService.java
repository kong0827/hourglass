package com.hourglass.service;

import com.hourglass.common.Texts;
import com.hourglass.dto.MilestoneView;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.ProjectMilestoneMapper;
import com.hourglass.mapper.WorkspaceMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * 里程碑到期提醒。
 *
 * <p>档位：目标日前 T-7 / T-3 / T-1 / 当天，逾期后每周一次。
 * 收件人：关键里程碑 = 负责人 + 项目负责人；非关键只发负责人。
 * 首期只开站内；自动型不进「待我处理」，人工确认型才进。
 * 同一 (里程碑, 收件人, 档位, 目标日) 只发一次，改期后按新日期重排。
 */
@Service
public class MilestoneReminderService {

    private static final Logger log = LoggerFactory.getLogger(MilestoneReminderService.class);
    /** 提前提醒最大档位：用于一次取回候选，实际发送仍按每个里程碑自己的档位 */
    private static final int MAX_LOOKAHEAD_DAYS = 31;

    private final ProjectMilestoneService milestoneService;
    private final ProjectMilestoneMapper milestoneMapper;
    private final WorkspaceMapper workspaceMapper;
    private final NotificationEventService notifications;

    public MilestoneReminderService(ProjectMilestoneService milestoneService,
                                    ProjectMilestoneMapper milestoneMapper,
                                    WorkspaceMapper workspaceMapper,
                                    NotificationEventService notifications) {
        this.milestoneService = milestoneService;
        this.milestoneMapper = milestoneMapper;
        this.workspaceMapper = workspaceMapper;
        this.notifications = notifications;
    }

    /** 每日扫描；返回实际投递的收件人次，便于调度日志。 */
    public int scan(LocalDate today) {
        int delivered = 0;
        for (Workspace workspace : workspaceMapper.selectAll()) {
            if (workspace == null || Texts.trimToNull(workspace.getId()) == null) {
                continue;
            }
            List<MilestoneView> views;
            try {
                views = milestoneService.viewsForReminder(workspace.getId(),
                        today.plusDays(MAX_LOOKAHEAD_DAYS));
            } catch (Exception e) {
                log.warn("里程碑提醒候选读取失败：workspace={}", workspace.getId(), e);
                continue;
            }
            for (MilestoneView view : views) {
                try {
                    delivered += remind(workspace.getId(), view, today);
                } catch (Exception e) {
                    log.warn("里程碑提醒发送失败：workspace={} milestone={}", workspace.getId(), view.getId(), e);
                }
            }
        }
        return delivered;
    }

    private int remind(String workspaceId, MilestoneView view, LocalDate today) {
        String status = view.getStatus();
        if (!"pending".equals(status) && !"overdue".equals(status)) {
            return 0;
        }
        LocalDate target = view.getTargetDate();
        if (target == null || view.getReminderOffsets() == null || view.getReminderOffsets().isEmpty()) {
            return 0;
        }
        List<String> slots = slotsFor(view, today);
        if (slots.isEmpty()) {
            return 0;
        }
        Set<String> recipients = recipientsOf(view);
        if (recipients.isEmpty()) {
            return 0;
        }
        int sent = 0;
        for (String slot : slots) {
            String notificationType = notificationType(view, today);
            String title = titleOf(view, today);
            String body = bodyOf(view, today);
            for (String userId : recipients) {
                if (milestoneMapper.insertReminderIgnore(workspaceId, view.getId(), userId, slot, target) != 1) {
                    continue;
                }
                boolean ok;
                try {
                    String mailSuffix = notifications.linkSuffix(workspaceId, "milestone", view.getId(),
                            UserNotificationPreferenceService.MILESTONE_REMINDER);
                    ok = notifications.notifyLinkedAs(userId, workspaceId,
                            UserNotificationPreferenceService.MILESTONE_REMINDER, notificationType,
                            title, body, "milestone", view.getId(), view.getReqId(), mailSuffix);
                } catch (Exception e) {
                    ok = false;
                    log.warn("里程碑提醒投递异常：milestone={} user={} slot={}", view.getId(), userId, slot, e);
                }
                if (!ok) {
                    /* 没有投递出任何渠道就撤回记录，次日补发窗口仍可命中 */
                    milestoneMapper.deleteReminder(workspaceId, view.getId(), userId, slot, target);
                } else {
                    sent++;
                }
            }
        }
        return sent;
    }

    private Set<String> recipientsOf(MilestoneView view) {
        Set<String> ids = new LinkedHashSet<String>();
        addUser(ids, view.getOwnerUserId());
        if (Boolean.TRUE.equals(view.getKeyMilestone())) {
            addUser(ids, view.getProjectOwnerUserId());
        }
        return ids;
    }

    private static void addUser(Set<String> ids, String userId) {
        String id = Texts.trimToNull(userId);
        if (id != null) {
            ids.add(id);
        }
    }

    /** 当天命中的档位；提前档位留一天补发窗口，当天档位只认当天；逾期按 D+1 / 每周。 */
    private List<String> slotsFor(MilestoneView view, LocalDate today) {
        List<String> slots = new ArrayList<String>();
        LocalDate target = view.getTargetDate();
        for (Integer offset : view.getReminderOffsets()) {
            if (offset == null || offset < 0) {
                continue;
            }
            LocalDate at = target.minusDays(offset);
            boolean hit = offset == 0
                    ? today.equals(at)
                    : (today.equals(at) || today.equals(at.plusDays(1)));
            if (hit) {
                slots.add("T-" + offset);
            }
        }
        if (today.isAfter(target)) {
            long overdueDays = ChronoUnit.DAYS.between(target, today);
            if (overdueDays == 1 || (overdueDays - 1) % 7 == 0) {
                slots.add("OD" + overdueDays);
            }
        }
        return slots;
    }

    private String notificationType(MilestoneView view, LocalDate today) {
        if ("manual".equals(view.getKind())) {
            return "milestone_confirm";
        }
        return today.isAfter(view.getTargetDate()) ? "milestone_overdue" : "milestone_due";
    }

    private String titleOf(MilestoneView view, LocalDate today) {
        String name = view.getName();
        String prefix = Boolean.TRUE.equals(view.getKeyMilestone()) ? "关键里程碑" : "里程碑";
        LocalDate target = view.getTargetDate();
        if (today.isAfter(target)) {
            long days = ChronoUnit.DAYS.between(target, today);
            return prefix + "已逾期 " + days + " 天：" + name;
        }
        long days = ChronoUnit.DAYS.between(today, target);
        if ("manual".equals(view.getKind())) {
            return "里程碑待确认 · " + (days == 0 ? "今天到期" : days + " 天后到期") + "：" + name;
        }
        return prefix + (days == 0 ? "今天到期" : "还有 " + days + " 天") + "：" + name;
    }

    private String bodyOf(MilestoneView view, LocalDate today) {
        List<String> parts = new ArrayList<String>();
        if (Texts.trimToNull(view.getReqName()) != null) {
            parts.add(view.getReqName());
        }
        if (Texts.trimToNull(view.getGapText()) != null) {
            parts.add(view.getGapText());
        }
        if (today.isAfter(view.getTargetDate())) {
            parts.add("请确认达成情况或改期");
        } else if ("manual".equals(view.getKind())) {
            parts.add("请在项目里程碑中确认或改期");
        }
        return String.join(" · ", parts);
    }
}

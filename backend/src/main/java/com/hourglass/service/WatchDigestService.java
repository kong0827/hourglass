package com.hourglass.service;

import com.hourglass.dto.WatchDigestRow;
import com.hourglass.mapper.WatchDigestMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 关注周摘要：关注了但长期没变化的对象，不再靠频繁提醒刷存在感，
 * 改为每周一上午给关注人一条汇总，一次看完。
 *
 * <p>「没变化」= 对象自身的 updated_at 超过 7 天未变，且对象仍在进行中。
 * 每行仍按对象可见性复核，看不到的对象不会出现在摘要里；关注类通知偏好关闭的人跳过。
 */
@Service
public class WatchDigestService {

    private static final Logger log = LoggerFactory.getLogger(WatchDigestService.class);

    /** 超过这些天没有更新就算「没动静」 */
    private static final int STALE_DAYS = 7;
    /** 单轮最多扫描的关注行；周任务失败下一周会再来，不追求一次覆盖全部 */
    private static final int SCAN_LIMIT = 500;
    /** 一条摘要最多列出的对象数，其余折叠为「等共 N 个」 */
    private static final int MAX_ITEMS = 8;

    private final WatchDigestMapper mapper;
    private final ReminderService reminderService;
    private final UserNotificationPreferenceService preferences;
    private final AppNotificationService appNotifications;

    public WatchDigestService(WatchDigestMapper mapper, ReminderService reminderService,
                              UserNotificationPreferenceService preferences,
                              AppNotificationService appNotifications) {
        this.mapper = mapper;
        this.reminderService = reminderService;
        this.preferences = preferences;
        this.appNotifications = appNotifications;
    }

    @Scheduled(cron = "${app.watch.digest-cron:0 30 9 * * 1}")
    public void weeklyDigest() {
        List<WatchDigestRow> rows;
        try {
            rows = mapper.selectStale(LocalDateTime.now().minusDays(STALE_DAYS), SCAN_LIMIT);
        } catch (Exception e) {
            log.warn("关注周摘要：读取长期未更新的关注对象失败，本周跳过", e);
            return;
        }
        if (rows == null || rows.isEmpty()) {
            return;
        }
        Map<String, List<WatchDigestRow>> byUser = new LinkedHashMap<String, List<WatchDigestRow>>();
        for (WatchDigestRow row : rows) {
            if (!prefEnabled(row)) {
                continue;
            }
            boolean visible;
            try {
                visible = reminderService.canView(row.getWorkspaceId(), row.getUserId(),
                        row.getObjectType(), row.getObjectId());
            } catch (Exception e) {
                visible = false;
            }
            if (!visible) {
                continue;
            }
            String key = row.getWorkspaceId() + "\u0000" + row.getUserId();
            List<WatchDigestRow> list = byUser.get(key);
            if (list == null) {
                list = new ArrayList<WatchDigestRow>();
                byUser.put(key, list);
            }
            list.add(row);
        }
        int sent = 0;
        for (List<WatchDigestRow> list : byUser.values()) {
            WatchDigestRow head = list.get(0);
            try {
                String body = buildBody(list);
                String title = "关注周报：" + list.size() + " 个对象近一周没动静";
                AppNotificationService.PushResult result = appNotifications.pushImmediate(
                        head.getUserId(), head.getWorkspaceId(), "watch_digest", title, body,
                        null, null, null, null);
                if (result == AppNotificationService.PushResult.INSERTED) {
                    sent++;
                }
            } catch (Exception e) {
                log.warn("关注周摘要投递失败（空间 {}，用户 {}），跳过该用户",
                        head.getWorkspaceId(), head.getUserId(), e);
            }
        }
        log.info("关注周摘要完成：扫描 {} 条关注，{} 人收到汇总", rows.size(), sent);
    }

    /** 关注摘要复用各类型的「关注动态」站内偏好：用户关掉某类关注通知，摘要里也不出现该类对象。 */
    private boolean prefEnabled(WatchDigestRow row) {
        try {
            return preferences.inAppEnabled(row.getUserId(), watchPrefOf(row.getObjectType()));
        } catch (Exception e) {
            return true;
        }
    }

    private static String watchPrefOf(String objectType) {
        if (ObjectWatchService.DEMAND.equals(objectType)) {
            return UserNotificationPreferenceService.DEMAND_WATCH;
        }
        if (ObjectWatchService.TASK.equals(objectType)) {
            return UserNotificationPreferenceService.TASK_WATCH;
        }
        if (ObjectWatchService.DOC.equals(objectType)) {
            return UserNotificationPreferenceService.DOC_WATCH;
        }
        if (ObjectWatchService.VERSION.equals(objectType)) {
            return UserNotificationPreferenceService.VERSION_WATCH;
        }
        return UserNotificationPreferenceService.RELEASE_WATCH;
    }

    private String buildBody(List<WatchDigestRow> list) {
        StringBuilder body = new StringBuilder("你关注的这些对象近一周没有更新，有空可以看一眼：");
        int n = Math.min(list.size(), MAX_ITEMS);
        for (int i = 0; i < n; i++) {
            WatchDigestRow row = list.get(i);
            body.append("\n· [").append(ObjectWatchService.typeLabel(row.getObjectType())).append("] ");
            String title = row.getTitle() == null ? row.getObjectId() : row.getTitle();
            body.append(title.length() > 60 ? title.substring(0, 60) + "…" : title);
        }
        if (list.size() > n) {
            body.append("\n…等共 ").append(list.size()).append(" 个");
        }
        body.append("\n（关注周报每周一早上汇总一次；对象有评论或状态变化时仍会即时通知。）");
        return body.toString();
    }
}

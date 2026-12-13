package com.hourglass.service;

import com.hourglass.common.Texts;
import com.hourglass.entity.AppNotification;
import com.hourglass.mapper.AppNotificationMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 应用内通知中心（N-1）：
 * 让"到点提醒该做事的人"不再依赖外部群机器人——铃铛即通知中心（未读角标 + 列表 + 已读）。
 * 通知写入失败绝不影响主业务（提醒链路是增强，不是关键路径）。
 */
@Service
public class AppNotificationService {

    private static final Logger log = LoggerFactory.getLogger(AppNotificationService.class);
    /** 同一收件人 + 同一任务 + 同一类型 的去重窗口，防提醒风暴 */
    private static final int DEDUP_HOURS = 6;
    private static final int MAX_TITLE = 120;
    private static final int MAX_BODY = 500;
    /** 文档评论聚合窗口：同一收件人 + 同一文档，窗口内只保留一条站内通知 */
    private static final int COMMENT_DIGEST_MINUTES = 30;
    /** 摘要里最多保留的参与人显示名，超出用「等 N 人」概括 */
    private static final int COMMENT_DIGEST_MAX_ACTORS = 5;
    private static final int MAX_ACTORS_FIELD = 500;

    /** 站内通知的写入结局：调用方必须区分「真的写入」「6 小时内已发过」「写入失败」。 */
    public enum PushResult { INSERTED, DEDUPED, FAILED }

    /** 站内通知保留天数：超出后每天自动清理，避免表无限增长；字段初始化保留默认值，便于脱离 Spring 的单元测试 */
    @Value("${app.notification.retain-days:90}")
    private int retainDaysDefault = 90;
    /** 平台设置里的保留天数优先；脱离 Spring 的单测未注入时退回字段默认值 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlatformSettings platformSettings;

    private int retainDays() {
        return platformSettings == null
                ? retainDaysDefault
                : platformSettings.getInt(PlatformSettingKey.NOTIFICATION_RETAIN_DAYS);
    }

    private final AppNotificationMapper mapper;

    public AppNotificationService(AppNotificationMapper mapper) {
        this.mapper = mapper;
    }

    /**
     * 业务事件通知不使用提醒的 6 小时去重窗口；每次真实事件都应可见。
     * 定时提醒仍调用 {@link #push(String, String, String, String, String, String)}。
     */
    public void pushImmediate(String userId, String workspaceId, String type,
                              String title, String body, String refTaskId) {
        pushImmediate(userId, workspaceId, type, title, body, refTaskId, null, null);
    }

    /** 非任务事件通知：refKind/refId 指向需求、文档、分支、版本、项目或空间，供通知中心深链。 */
    public void pushImmediate(String userId, String workspaceId, String type,
                              String title, String body, String refTaskId,
                              String refKind, String refId) {
        pushImmediate(userId, workspaceId, type, title, body, refTaskId, refKind, refId, null);
    }

    /**
     * 事件通知不去重，每次真实事件都写入；返回写入结局，汇总类调用方据此如实统计送达。
     *
     * @param reqId 业务对象所属项目；项目被设为不可见后，这条历史通知随之隐藏。
     *              项目类深链（refKind=project）未显式传入时按 refId 归属。
     */
    public PushResult pushImmediate(String userId, String workspaceId, String type,
                                    String title, String body, String refTaskId,
                                    String refKind, String refId, String reqId) {
        return pushImmediate(userId, workspaceId, type, title, body, refTaskId, refKind, refId, reqId, null);
    }

    /**
     * @param refSubId 关联对象内的子对象 ID（如文档评论 ID），通知中心据此精确定位；
     *                 为空时只打开关联对象本身。
     */
    public PushResult pushImmediate(String userId, String workspaceId, String type,
                                    String title, String body, String refTaskId,
                                    String refKind, String refId, String reqId, String refSubId) {
        return insert(userId, workspaceId, type, title, body, refTaskId, refKind, refId, reqId, refSubId,
                null, null);
    }

    /**
     * 文档评论聚合：窗口内已有同一收件人 + 同一文档的非提及评论通知时原地合并，
     * 否则按首条写入。合并后标题显示条数、正文显示参与人与最新一条，并重置未读。
     * 邮件等其它渠道仍由调用方按每条评论投递，聚合只作用于通知中心。
     *
     * @param firstTitle 首条的原始标题（如有新评论 / 的评论有回复）
     * @param docTitle   文档标题，用于合并后的摘要标题
     * @param actorName  本条评论作者显示名，记入参与人
     * @param body       本条评论预览（作者：内容）
     */
    @Transactional
    public PushResult pushDocCommentDigest(String userId, String workspaceId, String type,
                                           String firstTitle, String docTitle, String actorName, String body,
                                           String refKind, String refId, String refSubId, String reqId) {
        if (userId == null || workspaceId == null || firstTitle == null || refKind == null || refId == null) {
            return PushResult.FAILED;
        }
        try {
            LocalDateTime since = LocalDateTime.now().minusMinutes(COMMENT_DIGEST_MINUTES);
            if (mapper.lockDocForCommentDigest(workspaceId, refId) == null) {
                return PushResult.FAILED;
            }
            AppNotification recent = mapper.selectRecentDocCommentDigest(userId, refKind, refId, type, since);
            if (recent == null) {
                return insert(userId, workspaceId, type, firstTitle, body, null, refKind, refId, reqId,
                        refSubId, 1, actorName);
            }
            int count = (recent.getAggCount() == null || recent.getAggCount() < 1 ? 1 : recent.getAggCount()) + 1;
            List<String> actors = parseActors(recent.getAggActors());
            String actor = Texts.trimToNull(actorName);
            if (actor != null && actors.size() < COMMENT_DIGEST_MAX_ACTORS && !actors.contains(actor)) {
                actors.add(actor);
            }
            String title = "文档「" + (docTitle == null ? "" : docTitle) + "」有 " + count + " 条新评论";
            String summary = actorSummary(actors);
            String mergedBody = summary == null ? body : summary + "\n最新 " + body;
            if (mapper.updateDocCommentDigest(recent.getId(), userId, cut(title, MAX_TITLE),
                    cut(mergedBody, MAX_BODY), reqId, refSubId, count,
                    cut(joinActors(actors), MAX_ACTORS_FIELD)) != 1) {
                return PushResult.FAILED;
            }
            return PushResult.INSERTED;
        } catch (Exception e) {
            log.warn("文档评论聚合通知写入失败（不影响主流程）：user={} doc={}", userId, refId, e);
            return PushResult.FAILED;
        }
    }

    private PushResult insert(String userId, String workspaceId, String type, String title, String body,
                              String refTaskId, String refKind, String refId, String reqId, String refSubId,
                              Integer aggCount, String aggActors) {
        if (userId == null || workspaceId == null || title == null) {
            return PushResult.FAILED;
        }
        try {
            AppNotification n = new AppNotification();
            n.setUserId(userId);
            n.setWorkspaceId(workspaceId);
            n.setType(type);
            n.setTitle(cut(title, MAX_TITLE));
            n.setBody(cut(body, MAX_BODY));
            n.setRefTaskId(refTaskId);
            n.setRefKind(refKind);
            n.setRefId(refId);
            n.setRefSubId(refSubId);
            n.setReqId(reqId != null ? reqId : ("project".equals(refKind) ? refId : null));
            n.setAggCount(aggCount);
            n.setAggActors(aggActors == null ? null : cut(aggActors, MAX_ACTORS_FIELD));
            mapper.insert(n);
            return PushResult.INSERTED;
        } catch (Exception e) {
            log.warn("事件站内通知写入失败（不影响主流程）：user={} type={}", userId, type, e);
            return PushResult.FAILED;
        }
    }

    private static List<String> parseActors(String raw) {
        List<String> actors = new java.util.ArrayList<String>();
        String s = Texts.trimToNull(raw);
        if (s == null) {
            return actors;
        }
        for (String part : s.split("、")) {
            String name = Texts.trimToNull(part);
            if (name != null && !actors.contains(name) && actors.size() < COMMENT_DIGEST_MAX_ACTORS) {
                actors.add(name);
            }
        }
        return actors;
    }

    /** 参与人摘要：最多列出 5 人，名单写满时补「等参与评论」表示可能还有其他人 */
    private static String actorSummary(List<String> actors) {
        if (actors == null || actors.isEmpty()) {
            return null;
        }
        String names = joinActors(actors);
        if (actors.size() >= COMMENT_DIGEST_MAX_ACTORS) {
            return names + " 等参与评论";
        }
        return names + " 评论";
    }

    private static String joinActors(List<String> actors) {
        StringBuilder sb = new StringBuilder();
        for (String a : actors) {
            if (sb.length() > 0) {
                sb.append("、");
            }
            sb.append(a);
        }
        return sb.toString();
    }

    /**
     * 推一条应用内通知（幂等窗口内去重；任何异常都只记日志）。
     * 返回是否真的写入了一条新通知：去重命中或写入失败为 false。
     * 需要区分「去重」与「写入失败」时请调用 {@link #pushResult}，不要把两者都当成功或都当失败。
     */
    public boolean push(String userId, String workspaceId, String type, String title, String body, String refTaskId) {
        return pushResult(userId, workspaceId, type, title, body, refTaskId) == PushResult.INSERTED;
    }

    /**
     * 同 {@link #push}，但把「写入」「去重命中」「写入失败」分三态返回。
     * 定时提醒、每日汇总、催办等需要如实统计送达的调用方必须用这个版本。
     */
    public PushResult pushResult(String userId, String workspaceId, String type, String title, String body, String refTaskId) {
        if (userId == null || workspaceId == null || title == null) {
            return PushResult.FAILED;
        }
        try {
            boolean recent = refTaskId != null
                    ? mapper.countRecent(userId, refTaskId, type, LocalDateTime.now().minusHours(DEDUP_HOURS)) > 0
                    : mapper.countRecentNoRef(workspaceId, userId, type, LocalDateTime.now().minusHours(DEDUP_HOURS)) > 0;
            if (recent) {
                return PushResult.DEDUPED;
            }
            AppNotification n = new AppNotification();
            n.setUserId(userId);
            n.setWorkspaceId(workspaceId);
            n.setType(type);
            n.setTitle(cut(title, MAX_TITLE));
            n.setBody(cut(body, MAX_BODY));
            n.setRefTaskId(refTaskId);
            mapper.insert(n);
            return PushResult.INSERTED;
        } catch (Exception e) {
            log.warn("应用内通知写入失败（不影响主流程）：user={} type={}", userId, type, e);
            return PushResult.FAILED;
        }
    }

    public com.hourglass.dto.PageResult<AppNotification> list(
            String userId, String workspaceId, String filter, int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        String normalized = normalizeFilter(filter);
        int total = mapper.countByUser(userId, workspaceId, normalized);
        List<AppNotification> items = total <= safeOffset ? new java.util.ArrayList<AppNotification>()
                : mapper.selectByUser(userId, workspaceId, normalized, safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    public int unread(String userId, String workspaceId) {
        return mapper.countUnread(userId, workspaceId);
    }

    public int total(String userId, String workspaceId) {
        return mapper.countAll(userId, workspaceId);
    }

    /** 未读的 @ 提及数量（筛选页签计数用；口径与 unread 一致，读完即归零） */
    public int mentions(String userId, String workspaceId) {
        return mapper.countMentions(userId, workspaceId);
    }

    /** 当前筛选（全部 / 未读 / 提及）下按类型的全量计数：消息中心不按已加载的一页回算 */
    public java.util.Map<String, Integer> typeCounts(String userId, String workspaceId, String filter) {
        java.util.Map<String, Integer> out = new java.util.LinkedHashMap<String, Integer>();
        List<java.util.Map<String, Object>> rows = mapper.countByType(userId, workspaceId, normalizeFilter(filter));
        if (rows == null) {
            return out;
        }
        for (java.util.Map<String, Object> row : rows) {
            Object type = row.get("type");
            Object count = row.get("cnt");
            if (type == null || count == null) {
                continue;
            }
            out.put(String.valueOf(type), count instanceof Number
                    ? ((Number) count).intValue() : Integer.parseInt(String.valueOf(count)));
        }
        return out;
    }

    private String normalizeFilter(String filter) {
        if ("unread".equals(filter) || "mention".equals(filter)) {
            return filter;
        }
        return "all";
    }

    public void markRead(String userId, Long id) {
        mapper.markRead(id, userId);
    }

    /**
     * 稍后提醒：到点前从列表与未读计数里隐藏，到点后原样浮回（仍保持未读）。
     * 只接受 1–7 天，超出范围按最近边界处理，避免误传几十天把消息「藏没」。
     */
    public boolean snooze(String userId, Long id, int days) {
        if (id == null) {
            return false;
        }
        int safeDays = Math.max(1, Math.min(7, days));
        return mapper.snooze(id, userId, LocalDateTime.now().plusDays(safeDays)) > 0;
    }

    public void markAllRead(String userId, String workspaceId) {
        mapper.markAllRead(userId, workspaceId);
    }

    /** 每天 03:20 清理超过保留期的站内通知 */
    @Scheduled(cron = "0 20 3 * * *")
    public void purgeExpired() {
        try {
            int days = retainDays();
            int count = mapper.deleteOlderThan(LocalDateTime.now().minusDays(days));
            if (count > 0) {
                log.info("清理站内通知 {} 条（超过 {} 天）", count, days);
            }
        } catch (Exception e) {
            log.warn("站内通知清理失败", e);
        }
    }

    private String cut(String s, int max) {
        if (s == null) {
            return null;
        }
        return s.length() <= max ? s : s.substring(0, max);
    }
}

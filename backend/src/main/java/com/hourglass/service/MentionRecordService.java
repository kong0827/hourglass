package com.hourglass.service;

import com.hourglass.dto.MentionKindCount;
import com.hourglass.dto.MentionPersonOption;
import com.hourglass.dto.MentionRecipientRow;
import com.hourglass.dto.MentionRecipientStateRow;
import com.hourglass.dto.MentionRecipientView;
import com.hourglass.dto.MentionRecordView;
import com.hourglass.entity.MentionRecord;
import com.hourglass.entity.MentionRecordRecipient;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.MentionRecordMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 「我发出的提及」：只记录我发出的 @ 提及（评论区 / 文档正文 / 文档表格），供通知中心回看。
 * 写入是增强链路：任何异常只记日志，绝不影响评论、文档保存等主流程。
 * 读取一律分页：count 与明细分开查，每页 20–50 条，被 @ 人阅读状态按对方站内通知实时派生。
 */
@Service
public class MentionRecordService {

    private static final Logger log = LoggerFactory.getLogger(MentionRecordService.class);

    public static final String KIND_TASK = "task";
    public static final String KIND_DOC = "doc";
    public static final String KIND_SHEET = "sheet";
    public static final String KIND_DEMAND = "demand";
    public static final String KIND_CASE = "case";
    public static final String KIND_VERSION = "version";
    public static final List<String> KINDS = Collections.unmodifiableList(
            Arrays.asList(KIND_TASK, KIND_DOC, KIND_SHEET, KIND_DEMAND, KIND_CASE, KIND_VERSION));

    /** 单条评论正文快照上限（text 列按 64KB 上限留余量） */
    private static final int MAX_CONTENT = 12000;
    private static final int MAX_TITLE = 200;
    private static final int MAX_LOCATION = 120;
    private static final int MAX_RECIPIENT_NAME = 100;
    private static final int MAX_PEOPLE = 200;
    private static final int DEFAULT_LIMIT = 20;
    private static final int MAX_LIMIT = 50;

    private final MentionRecordMapper mapper;

    /** 平台设置里的通知保留天数与站内通知同口径；脱离 Spring 的单测为 null */
    @Autowired(required = false)
    private PlatformSettings platformSettings;

    /** 取成员显示名做快照；脱离 Spring 的单测为 null，退回账号 ID */
    @Autowired(required = false)
    private WorkspaceMemberMapper memberMapper;

    @Value("${app.notification.retain-days:90}")
    private int retainDaysDefault = 90;

    public MentionRecordService(MentionRecordMapper mapper) {
        this.mapper = mapper;
    }

    public int retainDays() {
        if (platformSettings != null) {
            try {
                return Math.max(1, platformSettings.getInt(PlatformSettingKey.NOTIFICATION_RETAIN_DAYS));
            } catch (Exception e) {
                log.warn("读取通知保留天数失败，按默认 {} 天处理", retainDaysDefault, e);
            }
        }
        return Math.max(1, retainDaysDefault);
    }

    // ------------------------------------------------------------------ 写入

    /**
     * 记录一次评论（或文档正文/表格）里的 @ 提及。
     * 同一对象 + 评论 ID 唯一：编辑时原地更新正文与被 @ 人，保留原发表时间；没有有效收件人时删除记录。
     * 收件人自动去重并排除发送者自己。
     *
     * @param kind      列表分组：task | doc | sheet | demand | case | version
     * @param refKind   关联对象类型：task | doc | demand | case | version
     * @param refSubId  评论 ID；文档正文/表格传空串
     */
    public void recordComment(String workspaceId, String actorId, String kind, String refKind, String refId,
                              String refSubId, String reqId, String objectTitle, String location,
                              String content, List<String> recipientIds) {
        if (isBlank(workspaceId) || isBlank(actorId) || isBlank(kind) || isBlank(refKind) || isBlank(refId)) {
            return;
        }
        String subId = refSubId == null ? "" : refSubId;
        List<String> recipients = sanitizeRecipients(recipientIds, actorId);
        try {
            if (recipients.isEmpty()) {
                deleteByRef(workspaceId, refKind, refId, subId);
                return;
            }
            Map<String, String> names = resolveNames(workspaceId);
            MentionRecord existing = mapper.selectByRef(workspaceId, refKind, refId, subId);
            Long mentionId;
            if (existing == null) {
                MentionRecord rec = new MentionRecord();
                rec.setWorkspaceId(workspaceId);
                rec.setActorId(actorId);
                rec.setKind(kind);
                rec.setRefKind(refKind);
                rec.setRefId(refId);
                rec.setRefSubId(subId);
                rec.setReqId(reqId);
                rec.setObjectTitle(cut(objectTitle, MAX_TITLE));
                rec.setLocation(cut(location == null ? "" : location, MAX_LOCATION));
                rec.setContent(cut(content, MAX_CONTENT));
                rec.setCommentDeleted(0);
                mapper.insert(rec);
                mentionId = rec.getId();
            } else {
                mentionId = existing.getId();
                mapper.updateSnapshot(mentionId, reqId, cut(objectTitle, MAX_TITLE),
                        cut(location == null ? "" : location, MAX_LOCATION), cut(content, MAX_CONTENT));
                mapper.deleteRecipientsByMentionId(mentionId);
            }
            if (mentionId == null) {
                return;
            }
            for (String uid : recipients) {
                MentionRecordRecipient r = new MentionRecordRecipient();
                r.setWorkspaceId(workspaceId);
                r.setMentionId(mentionId);
                r.setRecipientId(uid);
                String name = names.get(uid);
                r.setRecipientName(cut(name == null || name.isEmpty() ? uid : name, MAX_RECIPIENT_NAME));
                mapper.insertRecipient(r);
            }
        } catch (Exception e) {
            log.warn("写入提及记录失败（不影响主流程）：ws={} actor={} ref={}/{}", workspaceId, actorId, refKind, refId, e);
        }
    }

    /** 评论被删除：保留记录，只标记原评论已删除（含整棵回复子树） */
    public void markCommentsDeleted(String workspaceId, String refKind, String refId, List<String> commentIds) {
        if (isBlank(workspaceId) || isBlank(refKind) || isBlank(refId) || commentIds == null || commentIds.isEmpty()) {
            return;
        }
        Set<String> ids = new LinkedHashSet<String>();
        for (String id : commentIds) {
            if (id != null) {
                String trimmed = id.trim();
                if (!trimmed.isEmpty()) {
                    ids.add(trimmed);
                }
            }
        }
        if (ids.isEmpty()) {
            return;
        }
        try {
            mapper.markCommentDeleted(workspaceId, refKind, refId, new ArrayList<String>(ids));
        } catch (Exception e) {
            log.warn("标记提及原评论已删除失败（不影响主流程）：ws={} ref={}/{}", workspaceId, refKind, refId, e);
        }
    }

    /** 删除一条提及记录及其收件人（如文档正文里的 @ 被全部移除） */
    public void deleteByRef(String workspaceId, String refKind, String refId, String refSubId) {
        if (isBlank(workspaceId) || isBlank(refKind) || isBlank(refId)) {
            return;
        }
        try {
            MentionRecord existing = mapper.selectByRef(workspaceId, refKind, refId,
                    refSubId == null ? "" : refSubId);
            if (existing == null) {
                return;
            }
            mapper.deleteRecipientsByMentionId(existing.getId());
            mapper.deleteById(existing.getId());
        } catch (Exception e) {
            log.warn("删除提及记录失败（不影响主流程）：ws={} ref={}/{}", workspaceId, refKind, refId, e);
        }
    }

    // ------------------------------------------------------------------ 读取

    /**
     * 当前空间下我发出的 @ 提及（分页）。
     * 先查总数再取当前页明细；被 @ 人与阅读状态只按本页 ID 批量查询，不一次拉全量。
     *
     * @param kind        对象类型筛选，空或非法值表示全部
     * @param recipientId 被 @ 的人筛选，空表示全部
     */
    public Map<String, Object> listSent(String workspaceId, String actorId, String kind,
                                        String recipientId, int offset, int limit) {
        String ws = isBlank(workspaceId) ? "" : workspaceId;
        String actor = isBlank(actorId) ? "" : actorId;
        String safeKind = normalizeKind(kind);
        String safeRecipient = isBlank(recipientId) ? null : recipientId.trim();
        int safeOffset = Math.max(0, offset);
        int safeLimit = limit <= 0 ? DEFAULT_LIMIT : Math.max(1, Math.min(MAX_LIMIT, limit));
        int days = retainDays();
        LocalDateTime since = LocalDateTime.now().minusDays(days);

        int total = 0;
        List<MentionRecord> records = Collections.emptyList();
        if (!ws.isEmpty() && !actor.isEmpty()) {
            total = mapper.countSent(ws, actor, safeKind, safeRecipient, since);
            if (total > safeOffset) {
                List<MentionRecord> rows = mapper.selectSent(ws, actor, safeKind, safeRecipient, since,
                        safeOffset, safeLimit);
                records = rows == null ? Collections.<MentionRecord>emptyList() : rows;
            }
        }

        List<MentionRecordView> items = new ArrayList<MentionRecordView>();
        if (!records.isEmpty()) {
            List<Long> ids = new ArrayList<Long>();
            for (MentionRecord rec : records) {
                if (rec.getId() != null) {
                    ids.add(rec.getId());
                }
            }
            Map<String, String> stateByKey = new HashMap<String, String>();
            if (!ids.isEmpty()) {
                List<MentionRecipientStateRow> states = mapper.selectRecipientStates(ids);
                if (states != null) {
                    for (MentionRecipientStateRow s : states) {
                        if (s.getMentionId() != null && s.getRecipientId() != null) {
                            stateByKey.put(s.getMentionId() + ":" + s.getRecipientId(), s.state());
                        }
                    }
                }
            }
            Map<Long, MentionRecordView> byId = new LinkedHashMap<Long, MentionRecordView>();
            for (MentionRecord rec : records) {
                MentionRecordView v = toView(rec);
                items.add(v);
                if (rec.getId() != null) {
                    byId.put(rec.getId(), v);
                }
            }
            if (!ids.isEmpty()) {
                List<MentionRecipientRow> rows = mapper.selectRecipientsByMentionIds(ids);
                if (rows != null) {
                    for (MentionRecipientRow r : rows) {
                        MentionRecordView v = byId.get(r.getMentionId());
                        if (v == null) {
                            continue;
                        }
                        MentionRecipientView rv = new MentionRecipientView();
                        rv.setId(r.getRecipientId());
                        String name = r.getRecipientName();
                        rv.setName(name == null || name.isEmpty() ? r.getRecipientId() : name);
                        String st = stateByKey.get(r.getMentionId() + ":" + r.getRecipientId());
                        rv.setState(st == null ? "none" : st);
                        v.getRecipients().add(rv);
                    }
                }
            }
        }

        Map<String, Integer> kindCounts = new LinkedHashMap<String, Integer>();
        int allCount = 0;
        for (String k : KINDS) {
            kindCounts.put(k, 0);
        }
        if (!ws.isEmpty() && !actor.isEmpty()) {
            List<MentionKindCount> rows = mapper.countSentByKind(ws, actor, safeRecipient, since);
            if (rows != null) {
                for (MentionKindCount row : rows) {
                    if (row.getKind() != null && kindCounts.containsKey(row.getKind())) {
                        kindCounts.put(row.getKind(), row.getCount());
                        allCount += row.getCount();
                    }
                }
            }
        }
        Map<String, Object> countsWithAll = new LinkedHashMap<String, Object>();
        countsWithAll.put("all", allCount);
        for (Map.Entry<String, Integer> e : kindCounts.entrySet()) {
            countsWithAll.put(e.getKey(), e.getValue());
        }

        List<MentionPersonOption> people = new ArrayList<MentionPersonOption>();
        if (!ws.isEmpty() && !actor.isEmpty()) {
            try {
                List<MentionPersonOption> rows = mapper.selectSentRecipients(ws, actor, safeKind, since, MAX_PEOPLE);
                if (rows != null) {
                    people = rows;
                }
            } catch (Exception e) {
                log.warn("查询我发出的提及收件人筛选项失败：ws={} actor={}", ws, actor, e);
            }
        }
        for (MentionPersonOption p : people) {
            if (p.getName() == null || p.getName().isEmpty()) {
                p.setName(p.getId());
            }
        }

        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("items", items);
        res.put("offset", safeOffset);
        res.put("limit", safeLimit);
        res.put("hasMore", total > safeOffset + items.size());
        res.put("total", total);
        res.put("typeCounts", countsWithAll);
        res.put("people", people);
        res.put("retainDays", days);
        return res;
    }

    private MentionRecordView toView(MentionRecord rec) {
        MentionRecordView v = new MentionRecordView();
        v.setId(rec.getId());
        v.setKind(rec.getKind());
        v.setRefKind(rec.getRefKind());
        v.setRefId(rec.getRefId());
        v.setRefSubId(rec.getRefSubId() == null ? "" : rec.getRefSubId());
        v.setReqId(rec.getReqId());
        v.setObjectTitle(rec.getObjectTitle());
        v.setLocation(rec.getLocation());
        v.setContent(rec.getContent());
        v.setCommentDeleted(rec.getCommentDeleted() != null && rec.getCommentDeleted() == 1);
        v.setCreatedAt(rec.getCreatedAt());
        return v;
    }

    // ------------------------------------------------------------------ 清理

    /** 每天 03:40 清理超过保留期的提及记录（与站内通知同口径） */
    @Scheduled(cron = "0 40 3 * * *")
    public void purgeExpired() {
        try {
            LocalDateTime cutoff = LocalDateTime.now().minusDays(retainDays());
            mapper.deleteRecipientsOlderThan(cutoff);
            int count = mapper.deleteRecordsOlderThan(cutoff);
            if (count > 0) {
                log.info("清理我发出的提及记录 {} 条（超过 {} 天）", count, retainDays());
            }
        } catch (Exception e) {
            log.warn("清理提及记录失败", e);
        }
    }

    // ------------------------------------------------------------------ 内部

    private String normalizeKind(String kind) {
        if (isBlank(kind)) {
            return null;
        }
        String k = kind.trim();
        return KINDS.contains(k) ? k : null;
    }

    private List<String> sanitizeRecipients(List<String> ids, String actorId) {
        Set<String> out = new LinkedHashSet<String>();
        if (ids != null) {
            for (String id : ids) {
                if (id != null && !id.trim().isEmpty()) {
                    String uid = id.trim();
                    if (!uid.equals(actorId)) {
                        out.add(uid);
                    }
                }
            }
        }
        return new ArrayList<String>(out);
    }

    private Map<String, String> resolveNames(String workspaceId) {
        Map<String, String> names = new HashMap<String, String>();
        if (memberMapper == null) {
            return names;
        }
        try {
            List<WorkspaceMember> members = memberMapper.selectByWorkspace(workspaceId);
            if (members != null) {
                for (WorkspaceMember m : members) {
                    if (m == null || m.getUserId() == null) {
                        continue;
                    }
                    String name = m.getDisplayName();
                    if (name == null || name.trim().isEmpty()) {
                        name = m.getUsername();
                    }
                    if (name != null && !name.trim().isEmpty()) {
                        names.put(m.getUserId(), name);
                    }
                }
            }
        } catch (Exception e) {
            log.warn("解析被 @ 人显示名失败，退回账号 ID：ws={}", workspaceId, e);
        }
        return names;
    }

    private static boolean isBlank(String s) {
        return s == null || s.trim().isEmpty();
    }

    private static String cut(String s, int max) {
        if (s == null) {
            return null;
        }
        return s.length() <= max ? s : s.substring(0, max);
    }
}

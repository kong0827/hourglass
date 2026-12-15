package com.hourglass.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 阶段 3 管理侧 AI 质量看板：用量与失败率、草稿采纳率、点踩原因、写操作台账与改动幅度、自动化规则状态。
 * 只读聚合，只给管理员看；不暴露模型密钥或用户原始内容。
 */
@Service
public class AiQualityService {

    private static final Logger log = LoggerFactory.getLogger(AiQualityService.class);
    private static final DateTimeFormatter DT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final JdbcTemplate jdbc;
    private final AiUsageService usageService;

    public AiQualityService(JdbcTemplate jdbc, AiUsageService usageService) {
        this.jdbc = jdbc;
        this.usageService = usageService;
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> overview(String workspaceId, Integer days) {
        int d = days == null ? 14 : Math.max(1, Math.min(90, days));
        LocalDate fromDay = LocalDate.now().minusDays(d - 1L);
        LocalDateTime since = fromDay.atStartOfDay();
        Timestamp sinceTs = Timestamp.valueOf(since);

        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("days", d);
        out.put("from", fromDay.toString());
        out.put("workspaceId", workspaceId);

        Map<String, Object> usageOut = new LinkedHashMap<String, Object>();
        try {
            Map<String, Object> usage = usageService.dashboard(workspaceId, d);
            Map<String, Object> totals = usage.get("totals") instanceof Map
                    ? (Map<String, Object>) usage.get("totals") : new LinkedHashMap<String, Object>();
            usageOut.put("calls", num(totals.get("calls")));
            usageOut.put("failures", num(totals.get("failures")));
            usageOut.put("tokens", num(totals.get("tokens")));
            usageOut.put("promptTokens", num(totals.get("promptTokens")));
            usageOut.put("completionTokens", num(totals.get("completionTokens")));
            usageOut.put("avgMs", num(totals.get("avgMs")));
            usageOut.put("successRatePct", totals.get("successRatePct"));
            long calls = num(totals.get("calls"));
            long failures = num(totals.get("failures"));
            usageOut.put("failureRatePct", calls == 0 ? null : pct(failures, calls));
            usageOut.put("top", usage.get("top") == null ? new ArrayList<Object>() : usage.get("top"));
            usageOut.put("daily", usage.get("daily") == null ? new ArrayList<Object>() : usage.get("daily"));
        } catch (RuntimeException e) {
            log.warn("AI 质量看板：用量聚合失败", e);
        }
        out.put("usage", usageOut);

        out.put("drafts", drafts(workspaceId, since, sinceTs));
        out.put("draftReasons", draftReasons(workspaceId, sinceTs));
        out.put("ledger", ledger(workspaceId, sinceTs));
        out.put("ledgerActions", ledgerActions(workspaceId, sinceTs));
        out.put("automation", automation(workspaceId));
        out.put("knowledge", knowledge(workspaceId));
        out.put("generatedAt", LocalDateTime.now().format(DT));
        return out;
    }

    private Map<String, Object> drafts(String workspaceId, LocalDateTime since, Timestamp sinceTs) {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        long total = 0, adopted = 0, helpful = 0, unhelpful = 0, unrated = 0;
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select count(*) as total, "
                            + "coalesce(sum(case when adopted = 1 then 1 else 0 end), 0) as adopted, "
                            + "coalesce(sum(case when feedback = 'helpful' then 1 else 0 end), 0) as helpful, "
                            + "coalesce(sum(case when feedback = 'unhelpful' then 1 else 0 end), 0) as unhelpful "
                            + "from ai_draft_item where workspace_id = ? and is_latest = 1 and status = 'active' "
                            + "and created_at >= ?", workspaceId, sinceTs);
            if (!rows.isEmpty()) {
                Map<String, Object> r = rows.get(0);
                total = num(r.get("total"));
                adopted = num(r.get("adopted"));
                helpful = num(r.get("helpful"));
                unhelpful = num(r.get("unhelpful"));
                unrated = Math.max(0, total - helpful - unhelpful);
            }
        } catch (RuntimeException e) {
            log.warn("AI 质量看板：草稿统计失败", e);
        }
        out.put("total", total);
        out.put("adopted", adopted);
        out.put("adoptionRatePct", total == 0 ? null : pct(adopted, total));
        out.put("helpful", helpful);
        out.put("unhelpful", unhelpful);
        out.put("unrated", unrated);
        out.put("helpfulRatePct", (helpful + unhelpful) == 0 ? null : pct(helpful, helpful + unhelpful));
        return out;
    }

    private List<Map<String, Object>> draftReasons(String workspaceId, Timestamp sinceTs) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select coalesce(nullif(trim(feedback_reason), ''), '未填写原因') as reason, count(*) as cnt "
                            + "from ai_draft_item where workspace_id = ? and is_latest = 1 and status = 'active' "
                            + "and feedback = 'unhelpful' and updated_at >= ? group by 1 order by cnt desc limit 10",
                    workspaceId, sinceTs);
            for (Map<String, Object> r : rows) {
                Map<String, Object> m = new LinkedHashMap<String, Object>();
                m.put("reason", str(r.get("reason"), "未填写原因"));
                m.put("count", num(r.get("cnt")));
                out.add(m);
            }
        } catch (RuntimeException e) {
            log.warn("AI 质量看板：点踩原因聚合失败", e);
        }
        return out;
    }

    private Map<String, Object> ledger(String workspaceId, Timestamp sinceTs) {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        long total = 0, applied = 0, failed = 0, undone = 0, undoable = 0;
        Double avgFields = null;
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select count(*) as total, "
                            + "coalesce(sum(case when status = 'applied' then 1 else 0 end), 0) as applied, "
                            + "coalesce(sum(case when status = 'failed' then 1 else 0 end), 0) as failed, "
                            + "coalesce(sum(case when status = 'undone' then 1 else 0 end), 0) as undone, "
                            + "coalesce(sum(case when undoable = 1 then 1 else 0 end), 0) as undoable, "
                            + "avg(case when diff_json is not null and json_valid(diff_json) "
                            + "then json_length(diff_json) end) as avg_fields "
                            + "from ai_action_ledger where workspace_id = ? and created_at >= ?", workspaceId, sinceTs);
            if (!rows.isEmpty()) {
                Map<String, Object> r = rows.get(0);
                total = num(r.get("total"));
                applied = num(r.get("applied"));
                failed = num(r.get("failed"));
                undone = num(r.get("undone"));
                undoable = num(r.get("undoable"));
                if (r.get("avg_fields") instanceof Number) {
                    avgFields = Math.round(((Number) r.get("avg_fields")).doubleValue() * 10.0) / 10.0;
                }
            }
        } catch (RuntimeException e) {
            log.warn("AI 质量看板：台账聚合失败", e);
        }
        out.put("total", total);
        out.put("applied", applied);
        out.put("failed", failed);
        out.put("undone", undone);
        out.put("undoable", undoable);
        out.put("undoableRatePct", total == 0 ? null : pct(undoable, total));
        out.put("avgFieldsPerWrite", avgFields);
        return out;
    }

    private List<Map<String, Object>> ledgerActions(String workspaceId, Timestamp sinceTs) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select action, coalesce(max(action_name), action) as action_name, count(*) as cnt, "
                            + "coalesce(sum(case when status = 'failed' then 1 else 0 end), 0) as failed "
                            + "from ai_action_ledger where workspace_id = ? and created_at >= ? "
                            + "group by action order by cnt desc limit 8", workspaceId, sinceTs);
            for (Map<String, Object> r : rows) {
                Map<String, Object> m = new LinkedHashMap<String, Object>();
                m.put("action", str(r.get("action"), ""));
                m.put("actionName", str(r.get("action_name"), str(r.get("action"), "")));
                m.put("count", num(r.get("cnt")));
                m.put("failed", num(r.get("failed")));
                out.add(m);
            }
        } catch (RuntimeException e) {
            log.warn("AI 质量看板：台账动作聚合失败", e);
        }
        return out;
    }

    private Map<String, Object> automation(String workspaceId) {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        long total = 0, enabled = 0, failed = 0, noMatch = 0, sent = 0, skipped = 0;
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select count(*) as total, "
                            + "coalesce(sum(case when enabled = 1 then 1 else 0 end), 0) as enabled, "
                            + "coalesce(sum(case when last_status = 'sent' then 1 else 0 end), 0) as sent, "
                            + "coalesce(sum(case when last_status = 'no_match' then 1 else 0 end), 0) as no_match, "
                            + "coalesce(sum(case when last_status = 'skipped' then 1 else 0 end), 0) as skipped, "
                            + "coalesce(sum(case when last_status = 'failed' then 1 else 0 end), 0) as failed "
                            + "from ai_automation_rule where workspace_id = ?", workspaceId);
            if (!rows.isEmpty()) {
                Map<String, Object> r = rows.get(0);
                total = num(r.get("total"));
                enabled = num(r.get("enabled"));
                sent = num(r.get("sent"));
                noMatch = num(r.get("no_match"));
                skipped = num(r.get("skipped"));
                failed = num(r.get("failed"));
            }
        } catch (RuntimeException e) {
            log.warn("AI 质量看板：自动化规则统计失败", e);
        }
        out.put("rules", total);
        out.put("enabledRules", enabled);
        out.put("lastSent", sent);
        out.put("lastNoMatch", noMatch);
        out.put("lastSkipped", skipped);
        out.put("lastFailed", failed);
        return out;
    }

    private Map<String, Object> knowledge(String workspaceId) {
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select status, source_count, chunk_count, last_built_at, last_duration_ms from ai_knowledge_index_state "
                            + "where workspace_id = ?", workspaceId);
            if (!rows.isEmpty()) {
                Map<String, Object> r = rows.get(0);
                Map<String, Object> m = new LinkedHashMap<String, Object>();
                m.put("status", str(r.get("status"), "idle"));
                m.put("sourceCount", num(r.get("source_count")));
                m.put("chunkCount", num(r.get("chunk_count")));
                m.put("lastBuiltAt", timeText(r.get("last_built_at")));
                m.put("lastDurationMs", num(r.get("last_duration_ms")));
                return m;
            }
        } catch (RuntimeException e) {
            log.warn("AI 质量看板：语义索引状态读取失败", e);
        }
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("status", "idle");
        m.put("sourceCount", 0);
        m.put("chunkCount", 0);
        m.put("lastBuiltAt", null);
        m.put("lastDurationMs", 0);
        return m;
    }

    private static double pct(long part, long whole) {
        return whole == 0 ? 0.0 : Math.round(part * 1000.0 / whole) / 10.0;
    }

    private static long num(Object v) {
        return v instanceof Number ? ((Number) v).longValue() : 0L;
    }

    private static String str(Object o, String def) {
        return o == null ? def : String.valueOf(o);
    }

    private static String timeText(Object o) {
        if (o == null) {
            return null;
        }
        if (o instanceof Timestamp) {
            return ((Timestamp) o).toLocalDateTime().format(DT);
        }
        if (o instanceof LocalDateTime) {
            return ((LocalDateTime) o).format(DT);
        }
        return String.valueOf(o);
    }
}

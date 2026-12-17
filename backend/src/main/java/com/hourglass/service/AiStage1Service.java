package com.hourglass.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.SimilarityText;
import com.hourglass.common.Texts;
import com.hourglass.dto.DemandCheckRequest;
import com.hourglass.dto.DemandCheckResponse;
import com.hourglass.dto.SimilarCheckRequest;
import com.hourglass.dto.SimilarCheckResponse;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * AI 阶段 1 能力：今日简报、需求提交前预审、测试失败分诊、版本提测起草、未读摘要、结果卡下一步动作。
 *
 * <p>这些能力默认是「规则汇总 + 可编辑草稿」，不替人做结论、不自动写库：
 * 预审与分诊只返回可执行建议；提测与简报由人确认后再发送/保存。
 */
@Service
public class AiStage1Service {

    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    private static final DateTimeFormatter DT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final DateTimeFormatter D = DateTimeFormatter.ofPattern("yyyy-MM-dd");
    private static final Pattern TAG = Pattern.compile("<[^>]+>");
    private static final Pattern WS = Pattern.compile("\\s+");
    private static final Pattern ASCII_WORD = Pattern.compile("[A-Za-z0-9_]{2,}");
    private static final String PREF_BRIEF = "brief_prefs";
    private static final String PREF_DIGEST = "digest_snooze_date";

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final ProjectAccessService projectAccess;
    private final DemandQualityService demandQualityService;
    private final SimilarItemService similarItemService;

    public AiStage1Service(JdbcTemplate jdbc, ObjectMapper json, ProjectAccessService projectAccess,
                           DemandQualityService demandQualityService, SimilarItemService similarItemService) {
        this.jdbc = jdbc;
        this.json = json;
        this.projectAccess = projectAccess;
        this.demandQualityService = demandQualityService;
        this.similarItemService = similarItemService;
    }

    // ==================== 我的工作 · 今日 AI 简报 ====================

    public Map<String, Object> brief(String userId, String workspaceId) {
        requireMember(workspaceId, userId);
        LocalDate today = LocalDate.now(ZONE);
        LocalDateTime dayStart = today.atStartOfDay();
        LocalDateTime yStart = today.minusDays(1).atStartOfDay();
        Map<String, Object> prefs = briefPrefs(userId, workspaceId);
        String frequency = str(prefs.get("frequency"));
        boolean off = "off".equals(frequency);
        String mutedUntilRaw = trim(str(prefs.get("mutedUntil")));
        boolean dayMuted = mutedUntilRaw != null && mutedUntilRaw.compareTo(today.toString()) >= 0;
        boolean indefiniteMuted = Boolean.TRUE.equals(prefs.get("muted")) && mutedUntilRaw == null;
        boolean muted = off || dayMuted || indefiniteMuted;
        String mutedUntil = dayMuted ? mutedUntilRaw : null;
        String name = userName(userId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("date", today.toString());
        out.put("generatedAt", nowText());
        out.put("greeting", (hourNow() < 12 ? "早上好" : hourNow() < 18 ? "下午好" : "晚上好")
                + (name == null ? "" : "，" + name));
        out.put("muted", muted);
        out.put("mutedUntil", mutedUntil);
        out.put("prefs", prefs);
        out.put("basis", "规则汇总（读取当前空间内你可见且与你相关的工作项与需求，不调用外部模型）");
        if (muted) {
            out.put("sections", emptySections());
            out.put("summaryText", off ? "简报订阅已关闭，可在订阅设置里重新开启。"
                    : "今日简报已暂停提醒；需要时可在卡片上恢复。");
            out.put("counts", zeroCounts());
            return out;
        }
        Map<String, String> boardNames = boardColumnNames(workspaceId);

        List<Map<String, Object>> todayItems = new ArrayList<Map<String, Object>>();
        List<Object> todayArgs = new ArrayList<Object>();
        todayArgs.add(workspaceId);
        todayArgs.add(userId);
        String todayScope = visibleScopeSql(workspaceId, userId, "t", todayArgs);
        String todayWhere = " from task t where t.workspace_id = ? and t.owner_user_id = ? and t.deleted_at is null "
                + "and t.completed_at is null and t.canceled_at is null" + todayScope;
        int todayTotal = nzInt(count("select count(*)" + todayWhere, todayArgs.toArray()));
        List<Object> overdueArgs = new ArrayList<Object>(todayArgs);
        overdueArgs.add(today);
        int overdueTotal = nzInt(count("select count(*)" + todayWhere + " and t.due_date is not null and t.due_date < ?",
                overdueArgs.toArray()));
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select t.id, t.title, t.board_column, t.due_date, t.priority, t.req_id, r.name as project_name "
                        + "from task t left join requirement r on r.id = t.req_id "
                        + "where t.workspace_id = ? and t.owner_user_id = ? and t.deleted_at is null "
                        + "and t.completed_at is null and t.canceled_at is null" + todayScope
                        + " order by (t.due_date is null), t.due_date asc, field(t.priority, 'P0','P1','P2','P3') asc limit 6",
                todayArgs.toArray());
        for (Map<String, Object> r : rows) {
            LocalDate due = localDate(r.get("due_date"));
            String hint;
            if (due == null) {
                hint = "未设截止日期";
            } else if (due.isBefore(today)) {
                hint = "已逾期 " + (today.toEpochDay() - due.toEpochDay()) + " 天";
            } else if (due.isEqual(today)) {
                hint = "今天到期";
            } else if (due.isEqual(today.plusDays(1))) {
                hint = "明天到期";
            } else {
                hint = "截止 " + due.toString();
            }
            todayItems.add(briefItem("task", str(r.get("id")), str(r.get("title")), str(r.get("board_column")),
                    str(r.get("priority")), hint, str(r.get("project_id") == null ? r.get("req_id") : r.get("project_id")),
                    str(r.get("project_name")), "#/board?task=" + str(r.get("id")), boardNames));
        }

        List<Map<String, Object>> waiting = new ArrayList<Map<String, Object>>();
        List<Object> wtArgs = new ArrayList<Object>();
        wtArgs.add(workspaceId);
        wtArgs.add(userId);
        wtArgs.add(userId);
        String wtScope = visibleScopeSql(workspaceId, userId, "t", wtArgs);
        String wtWhere = " from task t where t.workspace_id = ? and t.created_by_user_id = ? and t.owner_user_id is not null "
                + "and t.owner_user_id <> ? and t.deleted_at is null and t.completed_at is null and t.canceled_at is null" + wtScope;
        int wtTotal = nzInt(count("select count(*)" + wtWhere, wtArgs.toArray()));
        rows = jdbc.queryForList(
                "select t.id, t.title, t.board_column, t.owner, t.owner_user_id, t.req_id, r.name as project_name "
                        + "from task t left join requirement r on r.id = t.req_id "
                        + "where t.workspace_id = ? and t.created_by_user_id = ? and t.owner_user_id is not null "
                        + "and t.owner_user_id <> ? and t.deleted_at is null and t.completed_at is null and t.canceled_at is null"
                        + wtScope + " order by t.updated_at desc limit 4", wtArgs.toArray());
        for (Map<String, Object> r : rows) {
            Map<String, Object> it = briefItem("task", str(r.get("id")), str(r.get("title")),
                    str(r.get("board_column")), null, "等 " + nz(str(r.get("owner"))) + " 处理",
                    str(r.get("req_id")), str(r.get("project_name")), "#/board?task=" + str(r.get("id")), boardNames);
            it.put("waitingFor", str(r.get("owner")));
            waiting.add(it);
        }
        List<Object> wdArgs = new ArrayList<Object>();
        wdArgs.add(workspaceId);
        wdArgs.add(userId);
        String wdScope = visibleScopeSql(workspaceId, userId, "d", wdArgs);
        String wdWhere = " from demand d where d.workspace_id = ? and d.created_by = ? and d.status = 'review' and d.deleted_at is null" + wdScope;
        int wdTotal = nzInt(count("select count(*)" + wdWhere, wdArgs.toArray()));
        rows = jdbc.queryForList(
                "select d.id, d.title, d.status, d.priority, d.req_id, r.name as project_name "
                        + "from demand d left join requirement r on r.id = d.req_id "
                        + "where d.workspace_id = ? and d.created_by = ? and d.status = 'review' and d.deleted_at is null"
                        + wdScope + " order by d.updated_at desc limit 3", wdArgs.toArray());
        for (Map<String, Object> r : rows) {
            Map<String, Object> it = briefItem("demand", str(r.get("id")), str(r.get("title")),
                    str(r.get("status")), str(r.get("priority")), "等评审结论",
                    str(r.get("req_id")), str(r.get("project_name")), "#/demands?demand=" + str(r.get("id")), boardNames);
            it.put("waitingFor", "评审人");
            waiting.add(it);
        }
        if (waiting.size() > 6) {
            waiting = new ArrayList<Map<String, Object>>(waiting.subList(0, 6));
        }
        int waitingTotal = wtTotal + wdTotal;

        List<Map<String, Object>> blocked = new ArrayList<Map<String, Object>>();
        List<Object> btArgs = new ArrayList<Object>();
        btArgs.add(workspaceId);
        btArgs.add(userId);
        String btScope = visibleScopeSql(workspaceId, userId, "t", btArgs);
        String btWhere = " from task t where t.workspace_id = ? and t.owner_user_id = ? and t.is_blocked = 1 "
                + "and t.deleted_at is null and t.completed_at is null and t.canceled_at is null" + btScope;
        int btTotal = nzInt(count("select count(*)" + btWhere, btArgs.toArray()));
        rows = jdbc.queryForList(
                "select t.id, t.title, t.board_column, t.blocked_reason, t.priority, t.req_id, r.name as project_name "
                        + "from task t left join requirement r on r.id = t.req_id "
                        + "where t.workspace_id = ? and t.owner_user_id = ? and t.is_blocked = 1 "
                        + "and t.deleted_at is null and t.completed_at is null and t.canceled_at is null"
                        + btScope + " order by t.updated_at desc limit 5", btArgs.toArray());
        for (Map<String, Object> r : rows) {
            String reason = trim(str(r.get("blocked_reason")));
            Map<String, Object> it = briefItem("task", str(r.get("id")), str(r.get("title")),
                    str(r.get("board_column")), str(r.get("priority")),
                    reason == null ? "被阻塞（未填原因）" : "卡在：" + reason,
                    str(r.get("req_id")), str(r.get("project_name")), "#/board?task=" + str(r.get("id")), boardNames);
            it.put("blockedReason", reason);
            blocked.add(it);
        }
        List<Object> bdArgs = new ArrayList<Object>();
        bdArgs.add(workspaceId);
        bdArgs.add(userId);
        bdArgs.add(userId);
        String bdScope = visibleScopeSql(workspaceId, userId, "d", bdArgs);
        String bdWhere = " from demand d where d.workspace_id = ? and d.held = 1 and d.deleted_at is null "
                + "and (d.created_by = ? or d.reviewer_user_id = ?)" + bdScope;
        int bdTotal = nzInt(count("select count(*)" + bdWhere, bdArgs.toArray()));
        rows = jdbc.queryForList(
                "select d.id, d.title, d.status, d.hold_reason, d.priority, d.req_id, r.name as project_name "
                        + "from demand d left join requirement r on r.id = d.req_id "
                        + "where d.workspace_id = ? and d.held = 1 and d.deleted_at is null "
                        + "and (d.created_by = ? or d.reviewer_user_id = ?)" + bdScope
                        + " order by d.updated_at desc limit 3", bdArgs.toArray());
        for (Map<String, Object> r : rows) {
            String reason = trim(str(r.get("hold_reason")));
            Map<String, Object> it = briefItem("demand", str(r.get("id")), str(r.get("title")),
                    str(r.get("status")), str(r.get("priority")),
                    reason == null ? "需求已冻结" : "冻结：" + reason,
                    str(r.get("req_id")), str(r.get("project_name")), "#/demands?demand=" + str(r.get("id")), boardNames);
            it.put("blockedReason", reason);
            if (blocked.size() < 6) {
                blocked.add(it);
            }
        }
        int blockedTotal = btTotal + bdTotal;

        List<Map<String, Object>> yesterday = new ArrayList<Map<String, Object>>();
        List<Object> ytArgs = new ArrayList<Object>();
        ytArgs.add(workspaceId);
        ytArgs.add(userId);
        ytArgs.add(userId);
        ytArgs.add(yStart);
        ytArgs.add(dayStart);
        String ytScope = visibleScopeSql(workspaceId, userId, "t", ytArgs);
        String ytWhere = " from task t where t.workspace_id = ? and t.deleted_at is null "
                + "and (t.owner_user_id = ? or t.created_by_user_id = ?) "
                + "and t.updated_at >= ? and t.updated_at < ?" + ytScope;
        int ytTotal = nzInt(count("select count(*)" + ytWhere, ytArgs.toArray()));
        rows = jdbc.queryForList(
                "select t.id, t.title, t.board_column, t.updated_at, t.req_id, r.name as project_name "
                        + "from task t left join requirement r on r.id = t.req_id "
                        + "where t.workspace_id = ? and t.deleted_at is null "
                        + "and (t.owner_user_id = ? or t.created_by_user_id = ?) "
                        + "and t.updated_at >= ? and t.updated_at < ?" + ytScope
                        + " order by t.updated_at desc limit 5", ytArgs.toArray());
        for (Map<String, Object> r : rows) {
            Map<String, Object> it = briefItem("task", str(r.get("id")), str(r.get("title")),
                    str(r.get("board_column")), null, "昨日有更新",
                    str(r.get("req_id")), str(r.get("project_name")), "#/board?task=" + str(r.get("id")), boardNames);
            it.put("changedAt", timeText(r.get("updated_at")));
            yesterday.add(it);
        }
        List<Object> ydArgs = new ArrayList<Object>();
        ydArgs.add(workspaceId);
        ydArgs.add(userId);
        ydArgs.add(userId);
        ydArgs.add(yStart);
        ydArgs.add(dayStart);
        String ydScope = visibleScopeSql(workspaceId, userId, "d", ydArgs);
        String ydWhere = " from demand d where d.workspace_id = ? and d.deleted_at is null "
                + "and (d.created_by = ? or d.reviewer_user_id = ?) "
                + "and d.updated_at >= ? and d.updated_at < ?" + ydScope;
        int ydTotal = nzInt(count("select count(*)" + ydWhere, ydArgs.toArray()));
        rows = jdbc.queryForList(
                "select d.id, d.title, d.status, d.updated_at, d.req_id, r.name as project_name "
                        + "from demand d left join requirement r on r.id = d.req_id "
                        + "where d.workspace_id = ? and d.deleted_at is null "
                        + "and (d.created_by = ? or d.reviewer_user_id = ?) "
                        + "and d.updated_at >= ? and d.updated_at < ?" + ydScope
                        + " order by d.updated_at desc limit 4", ydArgs.toArray());
        for (Map<String, Object> r : rows) {
            if (yesterday.size() >= 6) {
                break;
            }
            Map<String, Object> it = briefItem("demand", str(r.get("id")), str(r.get("title")),
                    str(r.get("status")), null, "昨日有更新",
                    str(r.get("req_id")), str(r.get("project_name")), "#/demands?demand=" + str(r.get("id")), boardNames);
            it.put("changedAt", timeText(r.get("updated_at")));
            yesterday.add(it);
        }
        int yesterdayTotal = ytTotal + ydTotal;

        Map<String, Object> sections = new LinkedHashMap<String, Object>();
        sections.put("today", todayItems);
        sections.put("waiting", waiting);
        sections.put("blocked", blocked);
        sections.put("yesterday", yesterday);
        Map<String, Object> counts = new LinkedHashMap<String, Object>();
        counts.put("today", todayTotal);
        counts.put("waiting", waitingTotal);
        counts.put("blocked", blockedTotal);
        counts.put("yesterday", yesterdayTotal);
        counts.put("overdue", overdueTotal);
        out.put("sections", sections);
        out.put("counts", counts);
        out.put("summaryText", buildBriefSummary(todayTotal, overdueTotal, waitingTotal,
                blockedTotal, yesterdayTotal));
        return out;
    }

    /** 普通成员只看自己可见项目下的事项；req_id 为空的事项不受项目限制 */
    private String visibleScopeSql(String workspaceId, String userId, String alias, List<Object> args) {
        if (projectAccess.viewerScope(workspaceId, userId) == null) {
            return "";
        }
        List<String> visible = new ArrayList<String>();
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select id from requirement where workspace_id = ?", workspaceId);
            for (Map<String, Object> r : rows) {
                String pid = str(r.get("id"));
                if (pid != null && projectAccess.canView(workspaceId, userId, pid)) {
                    visible.add(pid);
                }
            }
        } catch (Exception ignored) {
            /* 查询失败时按仅空间级事项处理，避免越权 */
        }
        StringBuilder sb = new StringBuilder(" and (").append(alias).append(".req_id is null");
        if (!visible.isEmpty()) {
            sb.append(" or ").append(alias).append(".req_id in (");
            for (int i = 0; i < visible.size(); i++) {
                if (i > 0) {
                    sb.append(",");
                }
                sb.append("?");
                args.add(visible.get(i));
            }
            sb.append(")");
        }
        sb.append(")");
        return sb.toString();
    }

    private Map<String, String> boardColumnNames(String workspaceId) {
        Map<String, String> m = new HashMap<String, String>();
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select id, name from board_column where workspace_id = ?", workspaceId);
            for (Map<String, Object> r : rows) {
                String id = str(r.get("id"));
                if (id != null) {
                    m.put(id, str(r.get("name")));
                }
            }
        } catch (Exception ignored) {
            /* 看板列名取不到时回退显示列 id */
        }
        return m;
    }

    private Map<String, Object> emptySections() {
        Map<String, Object> s = new LinkedHashMap<String, Object>();
        s.put("today", new ArrayList<Object>());
        s.put("waiting", new ArrayList<Object>());
        s.put("blocked", new ArrayList<Object>());
        s.put("yesterday", new ArrayList<Object>());
        return s;
    }

    private Map<String, Object> zeroCounts() {
        Map<String, Object> c = new LinkedHashMap<String, Object>();
        c.put("today", 0);
        c.put("waiting", 0);
        c.put("blocked", 0);
        c.put("yesterday", 0);
        c.put("overdue", 0);
        return c;
    }

    private String buildBriefSummary(int today, int overdue, int waiting, int blocked, int yesterday) {
        if (today == 0 && waiting == 0 && blocked == 0 && yesterday == 0) {
            return "今天没有待办与卡点，可以看看我发起或关注的事项。";
        }
        StringBuilder sb = new StringBuilder();
        sb.append("今天有 ").append(today).append(" 项待办");
        if (overdue > 0) {
            sb.append("（其中 ").append(overdue).append(" 项已逾期）");
        }
        sb.append("；").append(waiting).append(" 项在等别人");
        if (blocked > 0) {
            sb.append("，").append(blocked).append(" 项被卡住");
        }
        sb.append("；昨日有 ").append(yesterday).append(" 项变化。");
        return sb.toString();
    }

    private Map<String, Object> briefItem(String kind, String id, String title, String status, String priority,
                                          String hint, String projectId, String projectName, String href,
                                          Map<String, String> boardNames) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("kind", kind);
        m.put("id", id);
        m.put("title", title);
        m.put("status", status);
        String statusName = "demand".equals(kind) ? demandStatusName(status) : status;
        if ("task".equals(kind) && status != null && boardNames != null && boardNames.get(status) != null) {
            statusName = boardNames.get(status);
        }
        m.put("statusName", statusName);
        m.put("priority", priority);
        m.put("hint", hint);
        m.put("projectId", projectId);
        m.put("projectName", projectName);
        m.put("href", href);
        return m;
    }

    public Map<String, Object> briefPrefsSave(String userId, String workspaceId, Map<String, Object> body) {
        requireMember(workspaceId, userId);
        Map<String, Object> prefs = briefPrefs(userId, workspaceId);
        if (body != null) {
            if (body.containsKey("subscribed")) {
                prefs.put("subscribed", truthy(body.get("subscribed")));
            }
            if (body.containsKey("muted")) {
                prefs.put("muted", Boolean.TRUE.equals(body.get("muted"))
                        || "1".equals(String.valueOf(body.get("muted"))) || "true".equals(String.valueOf(body.get("muted"))));
            }
            if (body.containsKey("mutedUntil")) {
                prefs.put("mutedUntil", trim(str(body.get("mutedUntil"))));
            }
            if (body.containsKey("frequency")) {
                String f = trim(str(body.get("frequency")));
                if (f != null && !"daily".equals(f) && !"weekly".equals(f) && !"off".equals(f)) {
                    throw AppException.badRequest("简报频率不合法");
                }
                prefs.put("frequency", f == null ? "daily" : f);
            }
            if (body.get("channels") instanceof Map) {
                Map<?, ?> ch = (Map<?, ?>) body.get("channels");
                Map<String, Object> channels = new LinkedHashMap<String, Object>();
                channels.put("inApp", truthy(ch.get("inApp")));
                channels.put("email", truthy(ch.get("email")));
                channels.put("wecom", truthy(ch.get("wecom")));
                prefs.put("channels", channels);
            }
        }
        setPref(userId, workspaceId, PREF_BRIEF, jsonText(prefs));
        return briefPrefs(userId, workspaceId);
    }

    /** 一键退订定时推送：只关闭订阅投递，不影响「我的工作」里的简报卡片。 */
    public Map<String, Object> briefUnsubscribe(String userId, String workspaceId) {
        requireMember(workspaceId, userId);
        Map<String, Object> prefs = briefPrefs(userId, workspaceId);
        prefs.put("subscribed", Boolean.FALSE);
        prefs.put("muted", Boolean.FALSE);
        prefs.put("mutedUntil", null);
        if ("off".equals(str(prefs.get("frequency")))) {
            prefs.put("frequency", "daily");
        }
        setPref(userId, workspaceId, PREF_BRIEF, jsonText(prefs));
        return briefPrefs(userId, workspaceId);
    }

    private Map<String, Object> briefPrefs(String userId, String workspaceId) {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("subscribed", Boolean.FALSE);
        out.put("muted", Boolean.FALSE);
        out.put("mutedUntil", null);
        out.put("frequency", "daily");
        Map<String, Object> channels = new LinkedHashMap<String, Object>();
        channels.put("inApp", Boolean.TRUE);
        channels.put("email", Boolean.FALSE);
        channels.put("wecom", Boolean.FALSE);
        out.put("channels", channels);
        Map<String, Object> saved = parseJsonMap(getPref(userId, workspaceId, PREF_BRIEF));
        if (saved != null) {
            if (saved.containsKey("subscribed")) {
                out.put("subscribed", truthy(saved.get("subscribed")));
            }
            if (saved.containsKey("muted")) {
                out.put("muted", truthy(saved.get("muted")));
            }
            if (saved.containsKey("mutedUntil")) {
                out.put("mutedUntil", trim(str(saved.get("mutedUntil"))));
            }
            if (saved.containsKey("frequency") && saved.get("frequency") != null) {
                out.put("frequency", str(saved.get("frequency")));
            }
            if (saved.get("channels") instanceof Map) {
                Map<?, ?> ch = (Map<?, ?>) saved.get("channels");
                Map<String, Object> m = new LinkedHashMap<String, Object>();
                m.put("inApp", truthy(ch.get("inApp")));
                m.put("email", truthy(ch.get("email")));
                m.put("wecom", truthy(ch.get("wecom")));
                out.put("channels", m);
            }
        }
        return out;
    }

    // ==================== 需求提交前 AI 预审 ====================

    public Map<String, Object> demandPrecheck(String userId, String workspaceId, Map<String, Object> body) {
        requireMember(workspaceId, userId);
        if (body == null) {
            throw AppException.badRequest("缺少预审内容");
        }
        String reqId = trim(str(body.get("reqId")));
        if (reqId == null) {
            reqId = trim(str(body.get("projectId")));
        }
        String title = trim(str(body.get("title")));
        if (reqId == null) {
            throw AppException.badRequest("请选择所属项目");
        }
        if (title == null) {
            throw AppException.badRequest("请填写需求标题");
        }
        DemandCheckRequest checkReq = new DemandCheckRequest();
        checkReq.setReqId(reqId);
        checkReq.setTitle(cut(title, 80));
        checkReq.setDescription(trim(str(body.get("description"))));
        checkReq.setAcceptText(trim(str(body.get("acceptText"))));
        checkReq.setPriority(trim(str(body.get("priority"))));
        LocalDate expectDate = parseDate(body.get("expectDate"));
        checkReq.setExpectDate(expectDate);
        checkReq.setExcludeId(trim(str(body.get("excludeId"))));
        DemandCheckResponse quality = demandQualityService.check(workspaceId, userId, checkReq);

        SimilarCheckRequest sreq = new SimilarCheckRequest();
        sreq.setKind(SimilarItemService.KIND_DEMAND);
        sreq.setProjectId(reqId);
        sreq.setTitle(cut(title, 200));
        sreq.setDescription(trim(str(body.get("description"))));
        sreq.setExcludeId(checkReq.getExcludeId());
        SimilarCheckResponse similarRes;
        try {
            similarRes = similarItemService.check(userId, workspaceId, sreq);
        } catch (Exception e) {
            similarRes = new SimilarCheckResponse();
        }
        Map<String, SimilarCheckResponse.Item> byId = new LinkedHashMap<String, SimilarCheckResponse.Item>();
        if (similarRes.getItems() != null) {
            for (SimilarCheckResponse.Item it : similarRes.getItems()) {
                byId.put(it.getId(), it);
            }
        }
        List<Map<String, Object>> similar = new ArrayList<Map<String, Object>>();
        Set<String> seen = new HashSet<String>();
        Set<String> newKeys = titleKeys(title);
        if (quality.getSimilar() != null) {
            for (DemandCheckResponse.Similar s : quality.getSimilar()) {
                if (s.getId() == null || !seen.add(s.getId())) {
                    continue;
                }
                similar.add(similarRow(s.getId(), s.getTitle(), s.getDemandNo(), s.getStatus(),
                        demandStatusName(s.getStatus()), s.getPriority(), s.getScore(),
                        byId.get(s.getId()) == null ? null : byId.get(s.getId()).getSnippet(),
                        byId.get(s.getId()) == null ? null : byId.get(s.getId()).getProjectId(), newKeys));
            }
        }
        for (SimilarCheckResponse.Item it : byId.values()) {
            if (it.getId() == null || !seen.add(it.getId())) {
                continue;
            }
            int score = it.getScore() == null ? 0 : (int) Math.round(it.getScore() * 100);
            similar.add(similarRow(it.getId(), it.getTitle(), it.getItemNo(), it.getStatus(), it.getStatusName(),
                    null, score, it.getSnippet(), it.getProjectId(), newKeys));
        }
        if (similar.size() > 3) {
            similar = new ArrayList<Map<String, Object>>(similar.subList(0, 3));
        }

        List<Map<String, Object>> suggestions = new ArrayList<Map<String, Object>>();
        boolean hasWarn = false;
        if (quality.getIssues() != null) {
            for (DemandCheckResponse.Issue issue : quality.getIssues()) {
                if ("warn".equals(issue.getLevel())) {
                    hasWarn = true;
                }
                Map<String, Object> s = new LinkedHashMap<String, Object>();
                s.put("field", issue.getField());
                s.put("level", issue.getLevel());
                s.put("title", issue.getTitle());
                s.put("detail", issue.getDetail());
                s.put("label", issueTitle(issue));
                if ("acceptText".equals(issue.getField())) {
                    s.put("actionLabel", "填入验收标准模板");
                    s.put("applyMode", "replaceIfEmpty");
                    s.put("applyValue", "1. 正常流程：按需求描述完成操作，结果符合预期；\n"
                            + "2. 异常/边界：关键校验与提示明确，不出现崩溃或脏数据；\n"
                            + "3. 验收人按上述步骤确认通过。");
                } else if ("description".equals(issue.getField())) {
                    s.put("actionLabel", "填入描述结构");
                    s.put("applyMode", "replaceIfEmpty");
                    s.put("applyValue", "背景与目标：\n使用场景：\n核心流程：\n边界与异常：\n依赖与影响：");
                } else if ("expectDate".equals(issue.getField())) {
                    s.put("actionLabel", "设为 7 天后");
                    s.put("applyMode", "setField");
                    s.put("applyValue", LocalDate.now(ZONE).plusDays(7).toString());
                }
                suggestions.add(s);
            }
        }
        if (!similar.isEmpty()) {
            Map<String, Object> s = new LinkedHashMap<String, Object>();
            s.put("field", "similar");
            s.put("level", "info");
            s.put("title", "发现 " + similar.size() + " 条相似需求");
            s.put("detail", "建议先对比差异，决定关联已有需求或继续提交；不会阻止提交。");
            s.put("label", "查看相似需求差异");
            suggestions.add(s);
        }
        String verdict = hasWarn ? "needs_attention" : (suggestions.isEmpty() && similar.isEmpty() ? "clean" : "suggestions");
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("verdict", verdict);
        out.put("verdictText", "needs_attention".equals(verdict) ? "建议先补充再提交"
                : "clean".equals(verdict) ? "看起来完整" : "可以提交，有可选优化");
        out.put("suggestions", suggestions);
        out.put("similar", similar);
        out.put("blocking", Boolean.FALSE);
        out.put("basis", "提交前预审：规则检查（验收/描述/日期）+ 标题关键词相似度，不调用模型、不阻断提交");
        out.put("checkedAt", nowText());
        return out;
    }

    private Map<String, Object> similarRow(String id, String title, Integer no, String status, String statusName,
                                           String priority, int score, String snippet, String projectId,
                                           Set<String> newKeys) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", id);
        m.put("title", title);
        m.put("demandNo", no);
        m.put("status", status);
        m.put("statusName", statusName == null ? demandStatusName(status) : statusName);
        m.put("priority", priority);
        m.put("score", score);
        m.put("snippet", snippet);
        m.put("projectId", projectId);
        m.put("href", "#/demands?demand=" + id);
        Set<String> oldKeys = titleKeys(title);
        List<String> shared = new ArrayList<String>();
        for (String k : newKeys) {
            if (oldKeys.contains(k)) {
                shared.add(k);
            }
        }
        List<String> onlyNew = new ArrayList<String>();
        for (String k : newKeys) {
            if (!oldKeys.contains(k)) {
                onlyNew.add(k);
            }
        }
        List<String> onlyOld = new ArrayList<String>();
        for (String k : oldKeys) {
            if (!newKeys.contains(k)) {
                onlyOld.add(k);
            }
        }
        Map<String, Object> diff = new LinkedHashMap<String, Object>();
        diff.put("shared", limit(shared, 6));
        diff.put("onlyInNew", limit(onlyNew, 6));
        diff.put("onlyInExisting", limit(onlyOld, 6));
        m.put("diff", diff);
        String advice;
        if (score >= 70) {
            advice = "标题关键词高度重合，建议优先确认是否重复，可关联或合并到已有需求。";
        } else if (score >= 50) {
            advice = "存在较多共同关键词，可能是同一件事的不同表述，建议对比差异后决定关联。";
        } else {
            advice = "仅部分关键词相近，可先查看差异再决定是否忽略。";
        }
        m.put("advice", advice);
        List<Map<String, Object>> actions = new ArrayList<Map<String, Object>>();
        actions.add(action("link", "关联到已有需求", "在新需求保存后关联到该需求"));
        actions.add(action("merge", "合并补充到已有需求", "在已有需求上补充这次新增的差异点"));
        actions.add(action("ignore", "忽略", "继续提交新需求，不再提示这一条"));
        m.put("actions", actions);
        return m;
    }

    private Map<String, Object> action(String key, String label, String hint) {
        Map<String, Object> a = new LinkedHashMap<String, Object>();
        a.put("key", key);
        a.put("label", label);
        a.put("hint", hint);
        return a;
    }

    private String issueTitle(DemandCheckResponse.Issue issue) {
        switch (issue.getField()) {
            case "acceptText": return "补充验收标准";
            case "description": return "补充需求描述";
            case "expectDate": return "补充期望交付日期";
            default: return issue.getTitle() == null ? "优化需求内容" : issue.getTitle();
        }
    }

    // ==================== 测试失败 AI 分诊 ====================

    public Map<String, Object> failureTriage(String userId, String workspaceId, Map<String, Object> body) {
        requireMember(workspaceId, userId);
        if (body == null) {
            throw AppException.badRequest("缺少分诊参数");
        }
        String caseId = trim(str(body.get("caseId")));
        if (caseId == null) {
            throw AppException.badRequest("请选择要分诊的用例");
        }
        Map<String, Object> c = one("select * from test_case where id = ? and workspace_id = ?", caseId, workspaceId);
        if (c == null) {
            throw AppException.notFound("测试用例不存在或你没有访问权限");
        }
        String reqId = str(c.get("req_id"));
        if (reqId != null && !projectAccess.canView(workspaceId, userId, reqId)) {
            throw AppException.notFound("测试用例不存在或你没有访问权限");
        }
        String runId = trim(str(body.get("runId")));
        Map<String, Object> run = null;
        if (runId != null) {
            run = one("select * from test_case_run where id = ? and case_id = ? and workspace_id = ?",
                    runId, caseId, workspaceId);
            if (run == null) {
                throw AppException.notFound("执行记录不存在或不属于该用例");
            }
            if (!"failed".equals(str(run.get("status")))) {
                throw AppException.badRequest("该执行记录不是失败状态，无需分诊");
            }
        } else {
            run = one("select * from test_case_run where case_id = ? and workspace_id = ? and status = 'failed' "
                    + "order by created_at desc, id desc limit 1", caseId, workspaceId);
        }
        List<Map<String, Object>> caseSteps = parseList(str(c.get("steps")));
        List<Map<String, Object>> failedSteps = new ArrayList<Map<String, Object>>();
        List<String> evidence = new ArrayList<String>();
        if (run != null) {
            List<Map<String, Object>> srs = parseList(str(run.get("step_results")));
            for (Map<String, Object> sr : srs) {
                String st = str(sr.get("status"));
                if (!"failed".equals(st) && !"blocked".equals(st)) {
                    continue;
                }
                int idx = toInt(sr.get("idx")) == null ? 1 : toInt(sr.get("idx"));
                Map<String, Object> caseStep = idx >= 1 && idx <= caseSteps.size() ? caseSteps.get(idx - 1) : null;
                Map<String, Object> fs = new LinkedHashMap<String, Object>();
                fs.put("index", idx);
                fs.put("action", caseStep == null ? "步骤 " + idx : str(caseStep.get("action")));
                fs.put("expected", caseStep == null ? null : str(caseStep.get("expected")));
                fs.put("status", st);
                fs.put("note", trim(str(sr.get("note"))));
                failedSteps.add(fs);
                evidence.add("步骤 " + idx + " " + ("blocked".equals(st) ? "阻塞" : "失败") + "："
                        + nz(str(fs.get("action"))) + (fs.get("note") == null ? "" : "（" + fs.get("note") + "）"));
            }
            if (failedSteps.isEmpty()) {
                Map<String, Object> fs = new LinkedHashMap<String, Object>();
                fs.put("index", null);
                fs.put("action", "整体执行失败");
                fs.put("expected", null);
                fs.put("status", "failed");
                fs.put("note", trim(str(run.get("note"))));
                failedSteps.add(fs);
                evidence.add("执行失败：" + (run.get("note") == null ? "无备注" : str(run.get("note"))));
            }
        } else {
            evidence.add("未找到失败执行记录，将按用例步骤起草缺陷描述");
        }
        String title = buildDefectTitle(c, failedSteps, run, run != null);
        String severity = "major";
        if (failedSteps.size() > 1) {
            severity = "critical";
        }
        String environment = run == null ? null : trim(str(run.get("environment")));
        String foundVersionId = null;
        String planId = run == null ? null : trim(str(run.get("plan_id")));
        if (planId != null) {
            Map<String, Object> plan = one("select version_id from test_plan where id = ? and workspace_id = ?", planId, workspaceId);
            if (plan != null) {
                foundVersionId = trim(str(plan.get("version_id")));
            }
        }
        StringBuilder note = new StringBuilder();
        if (failedSteps.isEmpty()) {
            note.append("用例执行失败（未提供逐步结果）\n");
        } else {
            note.append("失败步骤：\n");
            for (Map<String, Object> fs : failedSteps) {
                note.append("- ").append(fs.get("index") == null ? "" : "第 " + fs.get("index") + " 步 ");
                note.append(nz(str(fs.get("action"))));
                if (fs.get("expected") != null) {
                    note.append("；预期：").append(fs.get("expected"));
                }
                if (fs.get("note") != null) {
                    note.append("；实际：").append(fs.get("note"));
                }
                note.append("\n");
            }
        }
        if (run != null && trim(str(run.get("note"))) != null) {
            note.append("执行备注：").append(str(run.get("note"))).append("\n");
        }
        if (run != null) {
            note.append("执行环境：").append(environment == null ? "未填写" : environment).append("\n");
            note.append("执行时间：").append(timeText(run.get("created_at")));
        }
        String excludeRunId = run == null ? null : str(run.get("id"));
        List<Map<String, Object>> similarFailures = similarFailures(workspaceId, reqId, caseId, str(c.get("title")), excludeRunId);
        List<Map<String, Object>> similarDefects = new ArrayList<Map<String, Object>>();
        try {
            SimilarCheckRequest sr = new SimilarCheckRequest();
            sr.setKind(SimilarItemService.KIND_DEFECT);
            sr.setProjectId(reqId);
            sr.setTitle(cut(str(c.get("title")), 200));
            sr.setDescription(excerptText(str(c.get("precondition")), 500));
            SimilarCheckResponse sres = similarItemService.check(userId, workspaceId, sr);
            if (sres != null && sres.getItems() != null) {
                for (SimilarCheckResponse.Item it : sres.getItems()) {
                    Map<String, Object> m = new LinkedHashMap<String, Object>();
                    m.put("id", it.getId());
                    m.put("title", it.getTitle());
                    m.put("itemNo", it.getItemNo());
                    m.put("status", it.getStatus());
                    m.put("statusName", it.getStatusName());
                    m.put("score", it.getScore());
                    m.put("href", "#/board?task=" + it.getId());
                    similarDefects.add(m);
                }
            }
        } catch (Exception ignored) {
            /* 相似缺陷提示失败不影响分诊 */
        }
        Map<String, Object> prefill = new LinkedHashMap<String, Object>();
        prefill.put("title", title);
        prefill.put("severity", severity);
        prefill.put("environment", environment);
        prefill.put("foundVersionId", foundVersionId);
        prefill.put("note", note.toString().trim());
        prefill.put("carryEvidence", Boolean.TRUE);
        prefill.put("suggestedCategoryId", null);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("found", run != null);
        out.put("caseId", caseId);
        out.put("caseTitle", str(c.get("title")));
        out.put("runId", run == null ? null : str(run.get("id")));
        out.put("reqId", reqId);
        out.put("prefill", prefill);
        out.put("failedSteps", failedSteps);
        out.put("evidence", evidence);
        out.put("similarFailures", similarFailures);
        out.put("similarDefects", similarDefects);
        out.put("confidence", run == null ? "低（缺少执行记录）" : (failedSteps.size() > 0 ? "中" : "中"));
        out.put("suggestion", "建议人工确认步骤证据与严重度后，在转缺陷对话框里创建缺陷；系统不会自动提交。");
        out.put("basis", "分诊依据：本次失败步骤结果 + 同项目历史失败记录 + 标题相似缺陷，不调用模型、不自动写库");
        out.put("generatedAt", nowText());
        return out;
    }

    private String buildDefectTitle(Map<String, Object> c, List<Map<String, Object>> failedSteps,
                                    Map<String, Object> run, boolean hasRun) {
        String base = cut(str(c.get("title")), 42);
        String suffix = "";
        if (!failedSteps.isEmpty()) {
            Map<String, Object> fs = failedSteps.get(0);
            if (fs.get("index") != null) {
                suffix = "第 " + fs.get("index") + " 步" + (fs.get("action") == null ? "" : " " + cut(String.valueOf(fs.get("action")), 16));
            } else if (fs.get("action") != null) {
                suffix = cut(String.valueOf(fs.get("action")), 16);
            }
        }
        if (suffix.isEmpty() && hasRun && run != null && trim(str(run.get("environment"))) != null) {
            suffix = cut(str(run.get("environment")), 18);
        }
        if (suffix.isEmpty()) {
            suffix = "执行失败";
        }
        return cut(base + " · " + suffix, 60);
    }

    private List<Map<String, Object>> similarFailures(String workspaceId, String reqId, String caseId,
                                                      String title, String excludeRunId) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        if (reqId == null) {
            return out;
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select r.id, r.case_id, r.note, r.created_at, c.title as case_title "
                        + "from test_case_run r join test_case c on c.id = r.case_id "
                        + "where r.workspace_id = ? and c.req_id = ? and r.status = 'failed' and r.case_id <> ? "
                        + "and (? is null or r.id <> ?) order by r.created_at desc limit 30",
                workspaceId, reqId, caseId, excludeRunId, excludeRunId);
        Set<String> baseKeys = titleKeys(title);
        List<Map<String, Object>> ranked = new ArrayList<Map<String, Object>>();
        for (Map<String, Object> r : rows) {
            Set<String> keys = titleKeys(str(r.get("case_title")));
            int shared = 0;
            for (String k : baseKeys) {
                if (keys.contains(k)) {
                    shared++;
                }
            }
            if (shared == 0) {
                continue;
            }
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            m.put("runId", str(r.get("id")));
            m.put("caseId", str(r.get("case_id")));
            m.put("caseTitle", str(r.get("case_title")));
            m.put("note", trim(str(r.get("note"))));
            m.put("createdAt", timeText(r.get("created_at")));
            m.put("sharedKeywords", shared);
            ranked.add(m);
        }
        Collections.sort(ranked, new Comparator<Map<String, Object>>() {
            @Override
            public int compare(Map<String, Object> a, Map<String, Object> b) {
                return Integer.compare(toInt(b.get("sharedKeywords")), toInt(a.get("sharedKeywords")));
            }
        });
        for (int i = 0; i < ranked.size() && i < 3; i++) {
            out.add(ranked.get(i));
        }
        return out;
    }

    // ==================== 版本提测单自动起草 ====================

    public Map<String, Object> testRequestDraftGet(String userId, String workspaceId, String versionId) {
        requireMember(workspaceId, userId);
        String vid = trim(versionId);
        if (vid == null) {
            throw AppException.badRequest("缺少版本ID");
        }
        return testRequestDraftResponse(userId, workspaceId, vid);
    }

    @Transactional
    public Map<String, Object> testRequestDraftSave(String userId, String workspaceId, Map<String, Object> body) {
        requireMember(workspaceId, userId);
        if (body == null) {
            throw AppException.badRequest("缺少提测起草内容");
        }
        String versionId = trim(str(body.get("versionId")));
        if (versionId == null) {
            throw AppException.badRequest("缺少版本ID");
        }
        Map<String, Object> v = one("select req_id from project_version where id = ? and workspace_id = ?",
                versionId, workspaceId);
        if (v == null) {
            throw AppException.notFound("版本不存在或你没有访问权限");
        }
        projectAccess.assertWrite(workspaceId, userId, str(v.get("req_id")));
        String source = norm(str(body.get("source")), "manual");
        if (!"ai".equals(source) && !"manual".equals(source)) {
            source = "manual";
        }
        String id = Ids.gen("td");
        jdbc.update("insert into version_test_draft (id, workspace_id, version_id, note, focus, regression, "
                        + "recipients_json, scope_json, source, created_by, created_by_name, created_at, updated_at) "
                        + "values (?,?,?,?,?,?,?,?,?,?,?,now(),now())",
                id, workspaceId, versionId, nullable(str(body.get("note"))), nullable(str(body.get("focus"))),
                nullable(str(body.get("regression"))), jsonText(body.get("recipients")),
                jsonText(body.get("scope")), source, userId, userName(userId));
        return testRequestDraftResponse(userId, workspaceId, versionId);
    }

    public Map<String, Object> testRequestDraftResponse(String userId, String workspaceId, String versionId) {
        Map<String, Object> generated = generateTestDraft(userId, workspaceId, versionId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("versionId", versionId);
        out.put("generated", generated);
        Map<String, Object> savedRow = one("select * from version_test_draft where workspace_id = ? and version_id = ? "
                + "order by updated_at desc, id desc limit 1", workspaceId, versionId);
        if (savedRow != null) {
            Map<String, Object> saved = new LinkedHashMap<String, Object>();
            saved.put("id", str(savedRow.get("id")));
            saved.put("versionId", versionId);
            saved.put("note", str(savedRow.get("note")));
            saved.put("focus", str(savedRow.get("focus")));
            saved.put("regression", str(savedRow.get("regression")));
            saved.put("recipients", parseList(str(savedRow.get("recipients_json"))));
            saved.put("scope", parseJsonMap(str(savedRow.get("scope_json"))));
            saved.put("source", str(savedRow.get("source")));
            saved.put("createdBy", str(savedRow.get("created_by")));
            saved.put("createdByName", str(savedRow.get("created_by_name")));
            saved.put("updatedAt", timeText(savedRow.get("updated_at")));
            out.put("saved", saved);
        } else {
            out.put("saved", null);
        }
        return out;
    }

    private Map<String, Object> generateTestDraft(String userId, String workspaceId, String versionId) {
        Map<String, Object> v = one("select v.*, r.name as project_name from project_version v "
                + "left join requirement r on r.id = v.req_id where v.id = ? and v.workspace_id = ?", versionId, workspaceId);
        if (v == null) {
            throw AppException.notFound("版本不存在或你没有访问权限");
        }
        String reqId = str(v.get("req_id"));
        if (reqId != null && !projectAccess.canView(workspaceId, userId, reqId)) {
            throw AppException.notFound("版本不存在或你没有访问权限");
        }
        List<Map<String, Object>> tasks = jdbc.queryForList(
                "select t.id, t.title, t.item_type, t.board_column, t.priority, t.owner_user_id, t.owner, "
                        + "t.test_owner_user_id, t.test_owner, t.category_id, c.name as category_name "
                        + "from version_task vt join task t on t.id = vt.task_id and t.workspace_id = vt.workspace_id "
                        + "left join category c on c.id = t.category_id "
                        + "where vt.workspace_id = ? and vt.version_id = ? and t.deleted_at is null "
                        + "order by field(t.item_type, 'bug','story','task','epic'), t.priority limit 120",
                workspaceId, versionId);
        List<String> modules = new ArrayList<String>();
        List<String> bugTitles = new ArrayList<String>();
        List<String> featureTitles = new ArrayList<String>();
        Map<String, String> recipientReasons = new LinkedHashMap<String, String>();
        String reqOwner = null;
        if (reqId != null) {
            Map<String, Object> req = one("select owner_user_id from requirement where id = ? and workspace_id = ?", reqId, workspaceId);
            if (req != null && trim(str(req.get("owner_user_id"))) != null) {
                reqOwner = trim(str(req.get("owner_user_id")));
                recipientReasons.put(reqOwner, "项目负责人");
            }
        }
        for (Map<String, Object> t : tasks) {
            String cat = trim(str(t.get("category_name")));
            if (cat != null && !modules.contains(cat)) {
                modules.add(cat);
            }
            if ("bug".equals(str(t.get("item_type")))) {
                if (bugTitles.size() < 6) {
                    bugTitles.add(str(t.get("title")));
                }
            } else if (featureTitles.size() < 8) {
                featureTitles.add(str(t.get("title")));
            }
            String owner = trim(str(t.get("owner_user_id")));
            if (owner != null && !recipientReasons.containsKey(owner)) {
                recipientReasons.put(owner, "工作项负责人");
            }
            String tester = trim(str(t.get("test_owner_user_id")));
            if (tester != null && !recipientReasons.containsKey(tester)) {
                recipientReasons.put(tester, "测试负责人");
            } else if (tester != null && "工作项负责人".equals(recipientReasons.get(tester))) {
                recipientReasons.put(tester, "工作项/测试负责人");
            }
        }
        List<Map<String, Object>> recipients = new ArrayList<Map<String, Object>>();
        for (Map.Entry<String, String> e : recipientReasons.entrySet()) {
            if (recipients.size() >= 8) {
                break;
            }
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            m.put("userId", e.getKey());
            m.put("name", userName(e.getKey()));
            m.put("reason", e.getValue());
            recipients.add(m);
        }
        List<Map<String, Object>> plans = jdbc.queryForList(
                "select id, name from test_plan where workspace_id = ? and version_id = ? order by updated_at desc limit 10",
                workspaceId, versionId);
        List<String> planNames = new ArrayList<String>();
        for (Map<String, Object> p : plans) {
            planNames.add(str(p.get("name")));
        }
        Integer submissionCount = count("select count(*) from version_test_submission where workspace_id = ? and version_id = ?",
                workspaceId, versionId);
        Integer planCaseCount = count("select count(*) from test_plan_case pc join test_plan p on p.id = pc.plan_id "
                + "where p.workspace_id = ? and p.version_id = ?", workspaceId, versionId);
        String versionName = nz(str(v.get("name")));
        String targetDate = dateText(v.get("target_date"));
        String projectName = str(v.get("project_name"));
        int listedBugs = 0;
        for (Map<String, Object> t : tasks) {
            if ("bug".equals(str(t.get("item_type")))) {
                listedBugs++;
            }
        }
        int exactTotal = Math.max(tasks.size(), nzInt(count(
                "select count(*) from version_task vt join task t on t.id = vt.task_id and t.workspace_id = vt.workspace_id "
                        + "where vt.workspace_id = ? and vt.version_id = ? and t.deleted_at is null",
                workspaceId, versionId)));
        int bugCount = Math.max(listedBugs, Math.min(exactTotal, nzInt(count(
                "select count(*) from version_task vt join task t on t.id = vt.task_id and t.workspace_id = vt.workspace_id "
                        + "where vt.workspace_id = ? and vt.version_id = ? and t.deleted_at is null and t.item_type = 'bug'",
                workspaceId, versionId))));
        int featureCount = Math.max(0, exactTotal - bugCount);

        StringBuilder note = new StringBuilder();
        note.append("版本「").append(versionName).append("」");
        if (projectName != null) {
            note.append("（").append(projectName).append("）");
        }
        note.append(targetDate == null ? "计划发布，" : "计划 " + targetDate + " 发布，");
        note.append("本轮范围共 ").append(exactTotal).append(" 个工作项（功能/任务 ").append(featureCount)
                .append(" 个、缺陷 ").append(bugCount).append(" 个）");
        if (!modules.isEmpty()) {
            note.append("，涉及模块：").append(joinLimit(modules, 6, "、"));
        }
        note.append("。");
        if (!planNames.isEmpty()) {
            note.append("关联测试计划 ").append(planNames.size()).append(" 个（用例 ").append(nzInt(planCaseCount)).append(" 条）：")
                    .append(joinLimit(planNames, 3, "、")).append("。");
        }
        if (nzInt(submissionCount) > 0) {
            note.append("本版本已有 ").append(submissionCount).append(" 轮提测记录，本次为第 ")
                    .append(submissionCount + 1).append(" 轮。");
        }
        note.append("请重点验证本次变更范围，并确认与上一轮相比没有回归。");

        StringBuilder focus = new StringBuilder();
        int n = 1;
        if (!bugTitles.isEmpty()) {
            focus.append(n++).append(". 缺陷修复验证：").append(joinLimit(bugTitles, 4, "；")).append("。\n");
        }
        if (!featureTitles.isEmpty()) {
            focus.append(n++).append(". 新增/变更功能验证：").append(joinLimit(featureTitles, 5, "；")).append("。\n");
        }
        if (!modules.isEmpty()) {
            focus.append(n++).append(". 涉及模块主流程与异常提示：").append(joinLimit(modules, 6, "、")).append("。\n");
        }
        if (focus.length() == 0) {
            focus.append("1. 当前版本范围暂无已关联工作项，请先补充版本范围后再发起提测。\n");
        } else {
            focus.append(n).append(". 接口/数据兼容：关注本轮改动对上下游与历史数据的影响。");
        }

        StringBuilder regression = new StringBuilder();
        regression.append("1. 本次涉及模块的核心回归：").append(modules.isEmpty() ? "当前项目主干流程" : joinLimit(modules, 6, "、")).append("。\n");
        if (!planNames.isEmpty()) {
            regression.append("2. 已有测试计划回归：").append(joinLimit(planNames, 3, "、")).append("。\n");
        } else {
            regression.append("2. 关联需求与接口的回归（当前版本尚未关联测试计划，建议补建）。\n");
        }
        regression.append("3. 与本次缺陷/变更相邻的历史高频问题模块，以及移动端与主流浏览器兼容。");

        Map<String, Object> scope = new LinkedHashMap<String, Object>();
        scope.put("taskCount", exactTotal);
        scope.put("bugCount", bugCount);
        scope.put("featureCount", featureCount);
        scope.put("sampleTaskCount", tasks.size());
        scope.put("modules", modules);
        scope.put("plans", planNames);
        scope.put("submissionCount", nzInt(submissionCount));
        scope.put("planCaseCount", nzInt(planCaseCount));

        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("versionId", versionId);
        out.put("versionName", versionName);
        out.put("reqId", reqId);
        out.put("projectName", projectName);
        out.put("note", note.toString());
        out.put("focus", focus.toString().trim());
        out.put("regression", regression.toString().trim());
        out.put("recipients", recipients);
        out.put("scope", scope);
        out.put("basis", "起草依据：版本范围工作项、模块分类、关联测试计划与已有提测轮次；内容可编辑后再发起提测");
        out.put("generatedAt", nowText());
        return out;
    }

    private void assertVersionView(String workspaceId, String userId, String versionId) {
        Map<String, Object> v = one("select req_id from project_version where id = ? and workspace_id = ?", versionId, workspaceId);
        if (v == null) {
            throw AppException.notFound("版本不存在或你没有访问权限");
        }
        String reqId = str(v.get("req_id"));
        if (reqId != null && !projectAccess.canView(workspaceId, userId, reqId)) {
            throw AppException.notFound("版本不存在或你没有访问权限");
        }
    }

    // ==================== 消息中心 · 未读 AI 摘要 ====================

    public Map<String, Object> messageDigest(String userId, String workspaceId) {
        requireMember(workspaceId, userId);
        LocalDate today = LocalDate.now(ZONE);
        String snooze = trim(getPref(userId, workspaceId, PREF_DIGEST));
        boolean muted = today.toString().equals(snooze);
        Integer unread = count("select count(*) from app_notification where user_id = ? and workspace_id = ? "
                + "and read_at is null and (snooze_until is null or snooze_until <= now())", userId, workspaceId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("muted", muted);
        out.put("snoozeDate", snooze);
        out.put("totalUnread", nzInt(unread));
        out.put("basis", "规则归类：按通知类型与对象合并未读，按紧急程度取前 3 件事；不调用模型、不新增通知");
        out.put("generatedAt", nowText());
        if (muted) {
            out.put("items", new ArrayList<Object>());
            out.put("remainingCount", 0);
            out.put("summaryText", "今天已不再显示未读摘要，消息列表仍可正常查看。");
            return out;
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select id, type, title, body, ref_task_id, ref_kind, ref_id, req_id, created_at, agg_count "
                        + "from app_notification where user_id = ? and workspace_id = ? and read_at is null "
                        + "and (snooze_until is null or snooze_until <= now()) order by created_at desc, id desc limit 100",
                userId, workspaceId);
        Map<String, Map<String, Object>> groups = new LinkedHashMap<String, Map<String, Object>>();
        for (Map<String, Object> r : rows) {
            String refTask = trim(str(r.get("ref_task_id")));
            String refKind = trim(str(r.get("ref_kind")));
            String refId = trim(str(r.get("ref_id")));
            String key;
            if (refTask != null) {
                key = "task:" + refTask;
            } else if (refKind != null && refId != null) {
                key = refKind + ":" + refId;
            } else {
                key = "type:" + nz(str(r.get("type")));
            }
            Map<String, Object> g = groups.get(key);
            if (g == null) {
                g = new LinkedHashMap<String, Object>();
                g.put("key", key);
                g.put("title", str(r.get("title")));
                g.put("summary", excerptText(str(r.get("body")), 90));
                g.put("type", str(r.get("type")));
                g.put("refKind", refKind);
                g.put("refId", refId);
                g.put("refTaskId", refTask);
                g.put("href", notificationHref(str(r.get("type")), refTask, refKind, refId));
                g.put("unreadCount", 0);
                g.put("notificationIds", new ArrayList<Object>());
                g.put("latestAt", timeText(r.get("created_at")));
                g.put("score", 0);
                groups.put(key, g);
            }
            int cnt = 1 + Math.max(0, nzInt(toInt(r.get("agg_count"))) - 1);
            g.put("unreadCount", toInt(g.get("unreadCount")) + 1);
            @SuppressWarnings("unchecked")
            List<Object> ids = (List<Object>) g.get("notificationIds");
            if (ids.size() < 20) {
                ids.add(r.get("id"));
            }
            int score = priorityScore(str(r.get("type")), str(r.get("title")) + " " + str(r.get("body")),
                    String.valueOf(r.get("created_at")), cnt);
            if (score > toInt(g.get("score"))) {
                g.put("score", score);
                g.put("title", str(r.get("title")));
                if (excerptText(str(r.get("body")), 90) != null) {
                    g.put("summary", excerptText(str(r.get("body")), 90));
                }
                g.put("latestAt", timeText(r.get("created_at")));
            }
        }
        List<Map<String, Object>> all = new ArrayList<Map<String, Object>>(groups.values());
        Collections.sort(all, new Comparator<Map<String, Object>>() {
            @Override
            public int compare(Map<String, Object> a, Map<String, Object> b) {
                int c = Integer.compare(toInt(b.get("score")), toInt(a.get("score")));
                if (c != 0) return c;
                return Integer.compare(toInt(b.get("unreadCount")), toInt(a.get("unreadCount")));
            }
        });
        List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
        int covered = 0;
        for (int i = 0; i < all.size() && i < 3; i++) {
            Map<String, Object> g = all.get(i);
            int score = toInt(g.get("score"));
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            m.put("key", g.get("key"));
            m.put("title", g.get("title"));
            m.put("summary", g.get("summary"));
            m.put("type", g.get("type"));
            m.put("reason", digestReason(str(g.get("type")), toInt(g.get("unreadCount"))));
            m.put("priority", score >= 50 ? "high" : score >= 30 ? "medium" : "low");
            m.put("unreadCount", toInt(g.get("unreadCount")));
            m.put("notificationIds", g.get("notificationIds"));
            m.put("href", g.get("href"));
            m.put("latestAt", g.get("latestAt"));
            items.add(m);
            covered += toInt(m.get("unreadCount"));
        }
        out.put("items", items);
        out.put("remainingCount", Math.max(0, nzInt(unread) - covered));
        out.put("summaryText", nzInt(unread) == 0 ? "没有未读消息，专心干活吧。"
                : "共 " + unread + " 条未读，先看这 " + items.size() + " 件事："
                + (items.isEmpty() ? "" : joinTitles(items, 3)));
        return out;
    }

    @Transactional
    public Map<String, Object> digestSnooze(String userId, String workspaceId, Map<String, Object> body) {
        requireMember(workspaceId, userId);
        String action = body == null ? "snooze" : trim(str(body.get("action")));
        if ("clear".equals(action)) {
            jdbc.update("delete from ai_agent_preference where workspace_id = ? and user_id = ? and pref_key = ?",
                    workspaceId, userId, PREF_DIGEST);
        } else {
            setPref(userId, workspaceId, PREF_DIGEST, LocalDate.now(ZONE).toString());
        }
        return messageDigest(userId, workspaceId);
    }

    private int priorityScore(String type, String text, String createdAt, int cnt) {
        String t = type == null ? "" : type.toLowerCase(Locale.ROOT);
        int score = 10;
        if (t.contains("comment") || t.contains("mention")) score += 35;
        if (t.contains("test_submission")) score += 32;
        if (t.contains("due") || t.contains("overdue") || t.contains("remind")) score += 24;
        if (t.contains("assigned")) score += 20;
        if (t.contains("review")) score += 18;
        String s = text == null ? "" : text;
        if (s.contains("驳回") || s.contains("失败") || s.contains("逾期") || s.contains("阻塞") || s.contains("截止")) {
            score += 15;
        }
        if (s.contains("@") || s.contains("提到")) {
            score += 8;
        }
        if (createdAt != null) {
            try {
                LocalDateTime ts = LocalDateTime.parse(createdAt.replace(' ', 'T'));
                if (ts.toLocalDate().isEqual(LocalDate.now(ZONE))) {
                    score += 10;
                } else if (ts.toLocalDate().isEqual(LocalDate.now(ZONE).minusDays(1))) {
                    score += 4;
                }
            } catch (Exception ignored) {
                /* 时间解析失败不影响排序 */
            }
        }
        score += Math.min(cnt, 5);
        return score;
    }

    private String digestReason(String type, int count) {
        String t = type == null ? "" : type.toLowerCase(Locale.ROOT);
        String base;
        if (t.contains("comment") || t.contains("mention")) base = "有人提到你或回复了你";
        else if (t.contains("test_submission")) base = "有待接收的提测单";
        else if (t.contains("due") || t.contains("overdue")) base = "事项临近或已过截止";
        else if (t.contains("remind")) base = "你设置的提醒到点了";
        else if (t.contains("assigned")) base = "有新事项指派给你";
        else if (t.contains("review")) base = "有评审等待处理";
        else base = "未读通知";
        if (count > 1) {
            base += "（" + count + " 条合并）";
        }
        return base;
    }

    private String joinTitles(List<Map<String, Object>> items, int max) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < items.size() && i < max; i++) {
            if (i > 0) sb.append("；");
            sb.append(i + 1).append(". ").append(cut(str(items.get(i).get("title")), 30));
        }
        return sb.toString();
    }

    private String notificationHref(String type, String taskId, String refKind, String refId) {
        if (taskId != null) {
            return "#/board?task=" + taskId;
        }
        if (refKind != null && refId != null) {
            switch (refKind) {
                case "demand": return "#/demands?demand=" + refId;
                case "doc": return "#/requirements?doc=" + refId + "&view=read";
                case "version": return "#/version?id=" + refId;
                case "version_test_submission": return "#/messages";
                case "release_plan": return "#/version";
                case "project": return "#/board?reqId=" + refId;
                default: break;
            }
        }
        return "#/messages";
    }

    // ==================== 结果卡 · 下一步动作 ====================

    public Map<String, Object> nextActions(String userId, String workspaceId, String objectType, String objectId) {
        return nextActions(userId, workspaceId, objectType, objectId, null);
    }

    public Map<String, Object> nextActions(String userId, String workspaceId, String objectType, String objectId,
                                           String after) {
        requireMember(workspaceId, userId);
        String type = norm(objectType, "");
        String id = trim(objectId);
        String afterCtx = trim(after);
        String reqId = null;
        String versionId = null;
        Map<String, Object> demandRow = null;
        if (id != null && type != null && !"none".equals(type)) {
            if ("version".equals(type)) {
                Map<String, Object> r = one("select id, req_id from project_version where id = ? and workspace_id = ?", id, workspaceId);
                if (r != null) {
                    versionId = id;
                    reqId = trim(str(r.get("req_id")));
                }
            } else if ("demand".equals(type)) {
                Map<String, Object> r = one("select id, req_id, version_id, candidate_version_id, title, status from demand "
                        + "where id = ? and workspace_id = ? and deleted_at is null", id, workspaceId);
                if (r != null) {
                    demandRow = r;
                    reqId = trim(str(r.get("req_id")));
                    versionId = trim(str(r.get("version_id")));
                    if (versionId == null) {
                        versionId = trim(str(r.get("candidate_version_id")));
                    }
                }
            } else if ("task".equals(type)) {
                Map<String, Object> r = one("select id, req_id from task where id = ? and workspace_id = ? and deleted_at is null",
                        id, workspaceId);
                if (r != null) {
                    reqId = trim(str(r.get("req_id")));
                    Map<String, Object> vt = one("select version_id from version_task where workspace_id = ? and task_id = ? "
                            + "order by created_at desc limit 1", workspaceId, id);
                    if (vt != null) {
                        versionId = trim(str(vt.get("version_id")));
                    }
                }
            } else if ("doc".equals(type)) {
                Map<String, Object> r = one("select id, req_id from requirement_doc where id = ? and workspace_id = ? and deleted_at is null",
                        id, workspaceId);
                if (r != null) {
                    reqId = trim(str(r.get("req_id")));
                }
            } else if ("testplan".equals(type)) {
                Map<String, Object> r = one("select id, req_id, version_id from test_plan where id = ? and workspace_id = ?", id, workspaceId);
                if (r != null) {
                    reqId = trim(str(r.get("req_id")));
                    versionId = trim(str(r.get("version_id")));
                }
            }
            if (reqId != null && !projectAccess.canView(workspaceId, userId, reqId)) {
                reqId = null;
                versionId = null;
                demandRow = null;
            }
            if (versionId != null) {
                Map<String, Object> v = one("select id, req_id from project_version where id = ? and workspace_id = ?",
                        versionId, workspaceId);
                if (v == null) {
                    versionId = null;
                } else {
                    String vReq = trim(str(v.get("req_id")));
                    if (vReq != null && !projectAccess.canView(workspaceId, userId, vReq)) {
                        versionId = null;
                    } else if (reqId == null) {
                        reqId = vReq;
                    }
                }
            }
        }
        List<Map<String, Object>> actions;
        if ("demand".equals(type) && demandRow != null) {
            actions = demandNextActions(workspaceId, id, demandRow, reqId, versionId, afterCtx);
        } else {
            actions = genericNextActions(reqId, versionId, afterCtx);
        }
        for (int i = 0; i < actions.size(); i++) {
            actions.get(i).put("primary", Boolean.valueOf(i < 2));
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("actions", actions);
        out.put("objectType", trim(objectType));
        out.put("objectId", trim(objectId));
        out.put("versionId", versionId);
        out.put("reqId", reqId);
        out.put("after", afterCtx == null ? "" : afterCtx);
        out.put("note", "下一步动作只生成草稿或预填入口，必须由人确认后才会写入");
        return out;
    }

    private List<Map<String, Object>> genericNextActions(String reqId, String versionId, String afterCtx) {
        List<Map<String, Object>> actions = new ArrayList<Map<String, Object>>();
        actions.add(nextAction("task", "转任务", "把这段结果转成一个工作项草稿", "#/board?newTask=1&from=ai",
                "生成草稿", true, null, afterCtx));
        actions.add(nextAction("case", "转用例", "把这段结果转成测试用例草稿", "#/testcases?newCase=1&from=ai",
                "生成草稿", true, null, afterCtx));
        actions.add(nextAction("defect", "转缺陷", "把失败信息转成缺陷草稿", "#/testcases?from=ai&action=defect",
                "生成草稿", true, null, afterCtx));
        actions.add(nextAction("reminder", "设提醒", "给相关对象或自己设一个提醒", "#/reminders?from=ai",
                "设置定时提醒", false, null, afterCtx));
        if (versionId != null) {
            String href = "#/version?id=" + versionId + (reqId == null ? "" : "&reqId=" + reqId)
                    + "&releaseNote=1&from=ai";
            actions.add(nextAction("release_note", "写发布说明", "把这段内容带入版本发布说明", href,
                    "带入发布说明", false, null, afterCtx));
        }
        return actions;
    }

    /**
     * 需求对象上的下一步：顺序随「刚完成的动作」变化；AI 拆解、排期、生成用例都只打开预填入口或草稿，
     * 前端确认后才写库。排序固定：拆解 → 排期/查看版本 → 生成用例 → 打开需求 → 打开关联文档。
     */
    private List<Map<String, Object>> demandNextActions(String workspaceId, String id, Map<String, Object> d,
                                                        String reqId, String versionId, String afterCtx) {
        String status = trim(str(d.get("status")));
        String title = trim(str(d.get("title")));
        String versionName = null;
        if (versionId != null) {
            Map<String, Object> v = one("select name from project_version where id = ? and workspace_id = ?",
                    versionId, workspaceId);
            if (v != null) {
                versionName = trim(str(v.get("name")));
            }
        }
        boolean terminal = "done".equals(status) || "closed".equals(status) || "rej".equals(status);
        String openHref = "#/demands?demand=" + id;

        Map<String, Object> split = nextAction("ai_split", "AI 拆解任务",
                "按需求标题、描述与验收标准拆成任务草稿，确认前不写入", openHref, "AI · 草稿", true,
                "demand.split", afterCtx);
        Map<String, Object> splitPrefill = new LinkedHashMap<String, Object>();
        splitPrefill.put("demandId", id);
        if (reqId != null) splitPrefill.put("reqId", reqId);
        if (title != null) splitPrefill.put("title", title);
        split.put("prefill", splitPrefill);

        Map<String, Object> plan = null;
        if ("pass".equals(status)) {
            String label = "加入版本" + (versionName == null ? "" : " " + versionName);
            plan = nextAction("plan_version", label, "打开排期弹窗并预选当前需求，确认前不写入", openHref,
                    "排期到版本", true, "demand.plan", afterCtx);
            Map<String, Object> pf = new LinkedHashMap<String, Object>();
            pf.put("demandId", id);
            if (reqId != null) pf.put("reqId", reqId);
            if (versionId != null) pf.put("versionId", versionId);
            plan.put("prefill", pf);
        } else if ("plan".equals(status) && versionId != null) {
            String href = "#/version?id=" + versionId + (reqId == null ? "" : "&reqId=" + reqId);
            plan = nextAction("view_version", "查看版本" + (versionName == null ? "" : " " + versionName),
                    "打开需求当前排期版本", href, "已排期", false, null, afterCtx);
        }

        Map<String, Object> genCases = nextAction("gen_cases", "生成测试用例初稿",
                "根据需求内容生成用例草稿，需人工确认", "#/testcases?newCase=1&from=ai", "AI · 草稿", true,
                null, afterCtx);
        Map<String, Object> gpf = new LinkedHashMap<String, Object>();
        gpf.put("demandId", id);
        if (reqId != null) gpf.put("reqId", reqId);
        genCases.put("prefill", gpf);

        Map<String, Object> open = nextAction("open_demand", "打开需求", "查看需求详情、关联对象与评审状态",
                openHref, "查看详情", false, null, afterCtx);

        Map<String, Object> docAct = null;
        List<Map<String, Object>> docs = rows("select d.id from demand_doc_link l join requirement_doc d "
                + "on d.id = l.doc_id and d.workspace_id = l.workspace_id "
                + "where l.workspace_id = ? and l.demand_id = ? and d.deleted_at is null "
                + "order by l.created_at desc limit 5", workspaceId, id);
        if (!docs.isEmpty()) {
            String docId = str(docs.get(0).get("id"));
            docAct = nextAction("open_doc", "打开关联文档", "打开需求关联的文档",
                    "#/requirements?doc=" + docId + "&view=read", docs.size() + " 份", false, null, afterCtx);
        }

        LinkedHashMap<String, Map<String, Object>> merged = new LinkedHashMap<String, Map<String, Object>>();
        if ("demand.tasks.created".equals(afterCtx)) {
            if (plan != null) merged.put("plan_version", plan);
            merged.put("gen_cases", genCases);
            merged.put("open_demand", open);
            if (docAct != null) merged.put("open_doc", docAct);
            if (!terminal) merged.put("ai_split", split);
        } else {
            if (!terminal) merged.put("ai_split", split);
            if (plan != null) {
                merged.put("plan_version".equals(plan.get("key")) ? "plan_version" : "view_version", plan);
            } else if (!terminal) {
                merged.put("open_demand", open);
            }
            if (!merged.containsKey("gen_cases")) merged.put("gen_cases", genCases);
            if (!merged.containsKey("open_demand")) merged.put("open_demand", open);
            if (docAct != null) merged.put("open_doc", docAct);
        }
        return new ArrayList<Map<String, Object>>(merged.values());
    }

    private Map<String, Object> nextAction(String key, String label, String hint, String href) {
        return nextAction(key, label, hint, href, "", false, null, null);
    }

    private Map<String, Object> nextAction(String key, String label, String hint, String href, String reason,
                                           boolean draft, String act, String afterCtx) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("key", key);
        m.put("label", label);
        m.put("hint", hint);
        m.put("href", href == null ? "" : href);
        m.put("reason", reason == null ? "" : reason);
        m.put("draft", Boolean.valueOf(draft));
        if (act != null) {
            m.put("act", act);
        }
        if (afterCtx != null) {
            m.put("after", afterCtx);
        }
        return m;
    }

    // ==================== 工具 ====================

    private void requireMember(String workspaceId, String userId) {
        if (workspaceId == null || userId == null) {
            throw AppException.badRequest("缺少空间或用户");
        }
        Integer n = count("select count(*) from workspace_member where workspace_id = ? and user_id = ?", workspaceId, userId);
        if (nzInt(n) == 0) {
            throw AppException.badRequest("你不在该空间，无法查看");
        }
    }

    private String getPref(String userId, String workspaceId, String key) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select pref_value from ai_agent_preference where workspace_id = ? and user_id = ? and pref_key = ?",
                workspaceId, userId, key);
        return rows.isEmpty() ? null : str(rows.get(0).get("pref_value"));
    }

    private void setPref(String userId, String workspaceId, String key, String value) {
        jdbc.update("insert into ai_agent_preference (workspace_id, user_id, pref_key, pref_value, updated_at) "
                        + "values (?,?,?,?,now()) on duplicate key update pref_value = values(pref_value), updated_at = now()",
                workspaceId, userId, key, value == null ? "" : cut(value, 1000));
    }

    private Integer count(String sql, Object... args) {
        try {
            return jdbc.queryForObject(sql, Integer.class, args);
        } catch (Exception e) {
            return 0;
        }
    }

    private Map<String, Object> one(String sql, Object... args) {
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(sql, args);
            return rows.isEmpty() ? null : rows.get(0);
        } catch (Exception e) {
            return null;
        }
    }

    private List<Map<String, Object>> rows(String sql, Object... args) {
        try {
            List<Map<String, Object>> list = jdbc.queryForList(sql, args);
            return list == null ? new ArrayList<Map<String, Object>>() : list;
        } catch (Exception e) {
            return new ArrayList<Map<String, Object>>();
        }
    }

    private String userName(String userId) {
        if (userId == null) return null;
        Map<String, Object> r = one("select display_name from app_user where id = ?", userId);
        return r == null ? null : str(r.get("display_name"));
    }

    private static String demandStatusName(String status) {
        if (status == null) return null;
        switch (status) {
            case "review": return "待评审";
            case "pass": return "已通过";
            case "plan": return "已排期";
            case "done": return "已完成";
            case "closed": return "已关闭";
            default: return status;
        }
    }

    private static Set<String> titleKeys(String title) {
        Set<String> keys = new LinkedHashSet<String>();
        if (title == null) {
            return keys;
        }
        String text = SimilarityText.normalize(title);
        if (text == null) {
            text = title.toLowerCase(Locale.ROOT);
        }
        Matcher m = ASCII_WORD.matcher(text);
        while (m.find()) {
            keys.add(m.group());
        }
        String cjk = text.replaceAll("[^\\u4e00-\\u9fa5]", "");
        for (int i = 0; i + 1 < cjk.length(); i++) {
            keys.add(cjk.substring(i, i + 2));
        }
        return keys;
    }

    private static List<String> limit(List<String> src, int max) {
        return src.size() <= max ? src : new ArrayList<String>(src.subList(0, max));
    }

    private static String joinLimit(List<String> items, int max, String sep) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < items.size() && i < max; i++) {
            if (i > 0) sb.append(sep);
            sb.append(items.get(i));
        }
        if (items.size() > max) {
            sb.append(" 等 ").append(items.size()).append(" 项");
        }
        return sb.toString();
    }

    private static boolean truthy(Object v) {
        return Boolean.TRUE.equals(v) || "1".equals(String.valueOf(v)) || "true".equals(String.valueOf(v));
    }

    private String jsonText(Object value) {
        if (value == null) return null;
        if (value instanceof String) return (String) value;
        try {
            return json.writeValueAsString(value);
        } catch (Exception e) {
            return null;
        }
    }

    private Map<String, Object> parseJsonMap(String text) {
        if (text == null || text.trim().isEmpty()) return null;
        try {
            return json.readValue(text, new TypeReference<Map<String, Object>>() { });
        } catch (Exception e) {
            return null;
        }
    }

    private List<Map<String, Object>> parseList(String text) {
        if (text == null || text.trim().isEmpty()) return new ArrayList<Map<String, Object>>();
        try {
            return json.readValue(text, new TypeReference<List<Map<String, Object>>>() { });
        } catch (Exception e) {
            return new ArrayList<Map<String, Object>>();
        }
    }

    private static LocalDate parseDate(Object v) {
        String s = trim(str(v));
        if (s == null) return null;
        try {
            return LocalDate.parse(s.length() > 10 ? s.substring(0, 10) : s);
        } catch (Exception e) {
            return null;
        }
    }

    private static LocalDate localDate(Object v) {
        if (v == null) return null;
        if (v instanceof LocalDate) return (LocalDate) v;
        if (v instanceof java.sql.Date) return ((java.sql.Date) v).toLocalDate();
        if (v instanceof LocalDateTime) return ((LocalDateTime) v).toLocalDate();
        if (v instanceof java.sql.Timestamp) return ((java.sql.Timestamp) v).toLocalDateTime().toLocalDate();
        String s = String.valueOf(v);
        if (s.length() > 10) s = s.substring(0, 10);
        try {
            return LocalDate.parse(s);
        } catch (Exception e) {
            return null;
        }
    }

    private static Integer toInt(Object v) {
        if (v == null) return null;
        if (v instanceof Number) return ((Number) v).intValue();
        try {
            return Integer.parseInt(String.valueOf(v).trim());
        } catch (Exception e) {
            return null;
        }
    }

    private static int nzInt(Integer v) {
        return v == null ? 0 : v;
    }

    private static String str(Object v) {
        return v == null ? null : String.valueOf(v);
    }

    private static String trim(String v) {
        if (v == null) return null;
        String t = v.trim();
        return t.isEmpty() ? null : t;
    }

    private static String nz(String v) {
        return v == null ? "" : v;
    }

    private static String nullable(String v) {
        return trim(v);
    }

    private static String norm(String v, String fallback) {
        String t = trim(v);
        return t == null ? fallback : t.toLowerCase(Locale.ROOT);
    }

    private static String cut(String v, int max) {
        if (v == null) return null;
        String s = v.trim();
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static String plain(String html) {
        if (html == null) return "";
        return WS.matcher(TAG.matcher(html).replaceAll(" ")).replaceAll(" ").trim();
    }

    private static String excerptText(String text, int max) {
        if (text == null) return null;
        String s = plain(text);
        if (s.isEmpty()) return null;
        return s.length() <= max ? s : s.substring(0, max) + "…";
    }

    private static String dateText(Object v) {
        LocalDate d = localDate(v);
        return d == null ? null : d.toString();
    }

    private static String timeText(Object v) {
        if (v == null) return null;
        if (v instanceof java.sql.Timestamp) return ((java.sql.Timestamp) v).toLocalDateTime().format(DT);
        if (v instanceof LocalDateTime) return ((LocalDateTime) v).format(DT);
        String s = String.valueOf(v);
        return s.length() > 16 ? s.substring(0, 16).replace('T', ' ') : s.replace('T', ' ');
    }

    private static String nowText() {
        return LocalDateTime.now(ZONE).format(DT);
    }

    private static int hourNow() {
        return LocalDateTime.now(ZONE).getHour();
    }
}

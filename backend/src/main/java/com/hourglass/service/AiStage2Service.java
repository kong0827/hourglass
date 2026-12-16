package com.hourglass.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.SimilarityText;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.entity.Task;
import com.hourglass.wecom.WeComNotifyService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.time.temporal.IsoFields;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * AI 阶段 2：主动发现洞察收件箱、防打扰偏好与定时简报订阅投递。
 *
 * <p>洞察全部由本地规则基于当前人可见项目计算，不调用外部模型、不静默写库；
 * 忽略/稍后/转任务都由人点击后记录，默认不直接推送通知。
 */
@Service
public class AiStage2Service {

    private static final Logger log = LoggerFactory.getLogger(AiStage2Service.class);
    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    private static final DateTimeFormatter DT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final DateTimeFormatter D = DateTimeFormatter.ofPattern("yyyy-MM-dd");
    private static final String PREF_BRIEF = "brief_prefs";
    private static final String PREF_INSIGHT = "insight_prefs";
    private static final Set<String> KINDS = new HashSet<String>(Arrays.asList(
            "version_readiness", "duplicate_defects", "risk_suggestion", "review_stale"));
    private static final Set<String> ACTIONS = new HashSet<String>(Arrays.asList(
            "ignore", "snooze", "convert", "restore"));
    private static final Set<String> PRIORITIES = new HashSet<String>(Arrays.asList("P0", "P1", "P2", "P3"));

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final ProjectAccessService projectAccess;
    private final TaskCommandService taskCommandService;
    private final AiStage1Service stage1;
    private final AiAgentGovernanceService governance;
    private final AppNotificationService appNotificationService;
    private final MailDeliveryService mailDeliveryService;
    private final WeComNotifyService weComNotifyService;

    public AiStage2Service(JdbcTemplate jdbc, ObjectMapper json, ProjectAccessService projectAccess,
                           TaskCommandService taskCommandService, AiStage1Service stage1,
                           AiAgentGovernanceService governance, AppNotificationService appNotificationService,
                           MailDeliveryService mailDeliveryService, WeComNotifyService weComNotifyService) {
        this.jdbc = jdbc;
        this.json = json;
        this.projectAccess = projectAccess;
        this.taskCommandService = taskCommandService;
        this.stage1 = stage1;
        this.governance = governance;
        this.appNotificationService = appNotificationService;
        this.mailDeliveryService = mailDeliveryService;
        this.weComNotifyService = weComNotifyService;
    }

    // ==================== 洞察收件箱 ====================

    public Map<String, Object> insights(String userId, String workspaceId, String kindFilter, int offset, int limit) {
        requireMember(workspaceId, userId);
        int lim = limit <= 0 ? 20 : Math.min(50, limit);
        int off = Math.max(0, offset);
        Map<String, Object> prefs = insightPrefs(userId, workspaceId);
        boolean enabled = truthy(prefs.get("enabled"));
        double minConf = num(prefs.get("minConfidence"), 0.55);
        LocalDate today = LocalDate.now(ZONE);
        List<Map<String, Object>> raw = generateInsights(userId, workspaceId, today);
        Map<String, Map<String, Object>> states = loadStates(userId, workspaceId);

        List<Map<String, Object>> active = new ArrayList<Map<String, Object>>();
        Map<String, Integer> hidden = new LinkedHashMap<String, Integer>();
        hidden.put("lowConfidence", 0);
        hidden.put("ignored", 0);
        hidden.put("snoozed", 0);
        hidden.put("converted", 0);
        Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
        for (String k : KINDS) {
            counts.put(k, 0);
        }
        for (Map<String, Object> item : raw) {
            String key = str(item.get("key"));
            Map<String, Object> st = states.get(key);
            if (st != null) {
                String status = str(st.get("status"));
                if ("converted".equals(status)) {
                    hidden.put("converted", hidden.get("converted") + 1);
                    continue;
                }
                if ("ignored".equals(status)) {
                    hidden.put("ignored", hidden.get("ignored") + 1);
                    continue;
                }
                if ("snoozed".equals(status)) {
                    LocalDate until = localDate(st.get("snooze_until"));
                    if (until != null && !until.isBefore(today)) {
                        hidden.put("snoozed", hidden.get("snoozed") + 1);
                        continue;
                    }
                }
            }
            double conf = num(item.get("confidence"), 0);
            if (conf < minConf) {
                hidden.put("lowConfidence", hidden.get("lowConfidence") + 1);
                continue;
            }
            String kind = str(item.get("kind"));
            counts.put(kind, (counts.containsKey(kind) ? counts.get(kind) : 0) + 1);
            active.add(item);
        }
        Collections.sort(active, new Comparator<Map<String, Object>>() {
            @Override
            public int compare(Map<String, Object> a, Map<String, Object> b) {
                int c = Double.compare(num(b.get("score"), 0), num(a.get("score"), 0));
                return c != 0 ? c : str(a.get("key")).compareTo(str(b.get("key")));
            }
        });
        List<Map<String, Object>> filtered = active;
        String kind = trim(kindFilter);
        if (kind != null && !kind.isEmpty()) {
            if (!KINDS.contains(kind)) {
                throw AppException.badRequest("洞察类型不合法");
            }
            filtered = new ArrayList<Map<String, Object>>();
            for (Map<String, Object> it : active) {
                if (kind.equals(str(it.get("kind")))) {
                    filtered.add(it);
                }
            }
        }
        int total = filtered.size();
        int from = Math.min(total, off);
        int to = Math.min(total, from + lim);
        List<Map<String, Object>> page = new ArrayList<Map<String, Object>>(filtered.subList(from, to));
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("date", today.toString());
        out.put("generatedAt", nowText());
        out.put("enabled", enabled);
        out.put("prefs", prefs);
        out.put("items", page);
        out.put("total", total);
        out.put("offset", off);
        out.put("limit", lim);
        out.put("hasMore", to < total);
        out.put("counts", counts);
        out.put("hidden", hidden);
        out.put("basis", "本地规则扫描当前空间内你可见项目的版本、缺陷、风险与评审停留，不调用外部模型；默认只进收件箱，不直接推送通知");
        if (!enabled) {
            out.put("paused", true);
            out.put("summaryText", "洞察收件箱已暂停，可在设置中重新开启。");
        } else {
            out.put("paused", false);
        }
        return out;
    }

    public Map<String, Object> insightPrefsSave(String userId, String workspaceId, Map<String, Object> body) {
        requireMember(workspaceId, userId);
        Map<String, Object> prefs = insightPrefs(userId, workspaceId);
        if (body != null) {
            if (body.containsKey("enabled")) {
                prefs.put("enabled", truthy(body.get("enabled")));
            }
            if (body.containsKey("minConfidence")) {
                double v = num(body.get("minConfidence"), 0.55);
                if (v < 0.3 || v > 0.95) {
                    throw AppException.badRequest("置信度门槛需在 0.30–0.95 之间");
                }
                prefs.put("minConfidence", round2(v));
            }
            if (body.containsKey("dailyLimit")) {
                int v = intVal(body.get("dailyLimit"), 5);
                if (v < 1 || v > 20) {
                    throw AppException.badRequest("每日提醒上限需在 1–20 之间");
                }
                prefs.put("dailyLimit", v);
            }
            if (body.containsKey("snoozeDays")) {
                int v = intVal(body.get("snoozeDays"), 3);
                if (v < 1 || v > 30) {
                    throw AppException.badRequest("稍后天数需在 1–30 之间");
                }
                prefs.put("snoozeDays", v);
            }
            if (body.containsKey("quietStart") || body.containsKey("quietEnd")) {
                String qs = trim(str(body.get("quietStart")));
                String qe = trim(str(body.get("quietEnd")));
                if ((qs == null) != (qe == null)) {
                    throw AppException.badRequest("静默时段需同时填写开始与结束时间，或都留空关闭");
                }
                if (qs != null) {
                    if (!validHm(qs) || !validHm(qe)) {
                        throw AppException.badRequest("静默时段格式需为 HH:mm");
                    }
                    if (qs.equals(qe)) {
                        throw AppException.badRequest("静默时段的开始与结束时间不能相同");
                    }
                }
                prefs.put("quietStart", qs == null ? "" : qs);
                prefs.put("quietEnd", qe == null ? "" : qe);
            }
        }
        setPref(userId, workspaceId, PREF_INSIGHT, jsonText(prefs));
        return insightPrefs(userId, workspaceId);
    }

    public Map<String, Object> insightAction(String userId, String workspaceId, String action, Map<String, Object> body) {
        requireMember(workspaceId, userId);
        String act = trim(action);
        if (act == null || !ACTIONS.contains(act)) {
            throw AppException.badRequest("洞察动作不合法");
        }
        String key = trim(str(body == null ? null : body.get("insightKey")));
        if (key == null) {
            throw AppException.badRequest("缺少洞察标识");
        }
        Map<String, Object> insight = findInsight(userId, workspaceId, key);
        if (insight == null) {
            throw AppException.notFound("洞察不存在或已不可见");
        }
        if ("restore".equals(act)) {
            jdbc.update("delete from ai_insight_state where workspace_id = ? and user_id = ? and insight_key = ?",
                    workspaceId, userId, key);
            Map<String, Object> out = new LinkedHashMap<String, Object>();
            out.put("ok", true);
            out.put("insightKey", key);
            return out;
        }
        String id = Ids.gen("is");
        if ("ignore".equals(act)) {
            upsertState(id, userId, workspaceId, insight, "ignored", null, null, cut(trim(str(body.get("note"))), 200));
            Map<String, Object> out = new LinkedHashMap<String, Object>();
            out.put("ok", true);
            out.put("insightKey", key);
            out.put("status", "ignored");
            return out;
        }
        if ("snooze".equals(act)) {
            int days = intVal(body.get("days"), intVal(insightPrefs(userId, workspaceId).get("snoozeDays"), 3));
            if (days < 1 || days > 30) {
                throw AppException.badRequest("稍后天数需在 1–30 之间");
            }
            LocalDate until = LocalDate.now(ZONE).plusDays(days);
            upsertState(id, userId, workspaceId, insight, "snoozed", until, null, null);
            Map<String, Object> out = new LinkedHashMap<String, Object>();
            out.put("ok", true);
            out.put("insightKey", key);
            out.put("status", "snoozed");
            out.put("snoozeUntil", until.toString());
            return out;
        }
        return convertInsight(userId, workspaceId, key, insight, body.get("task") instanceof Map ? (Map<?, ?>) body.get("task") : null);
    }

    private Map<String, Object> convertInsight(String userId, String workspaceId, String key,
                                                Map<String, Object> insight, Map<?, ?> override) {
        String projectId = trim(str(insight.get("projectId")));
        if (projectId == null) {
            throw AppException.badRequest("该洞察没有所属项目，无法转为工作项");
        }
        projectAccess.assertWriteForUpdate(workspaceId, userId, projectId);
        Map<?, ?> sug = insight.get("suggestion") instanceof Map ? (Map<?, ?>) insight.get("suggestion") : Collections.emptyMap();
        String title = trim(str(override != null ? override.get("title") : null));
        if (title == null) {
            title = trim(str(sug.get("title")));
        }
        if (title == null) {
            title = title(insight.get("title"));
        }
        String description = trim(str(override != null ? override.get("description") : null));
        if (description == null) {
            description = trim(str(sug.get("description")));
        }
        if (description == null) {
            description = str(insight.get("summary"));
        }
        String priority = trim(str(override != null ? override.get("priority") : null));
        if (priority == null || !PRIORITIES.contains(priority)) {
            priority = trim(str(sug.get("priority")));
        }
        if (priority == null || !PRIORITIES.contains(priority)) {
            priority = "P2";
        }
        LocalDate due = parseDate(trim(str(override != null ? override.get("dueDate") : null)));
        if (due == null) {
            due = parseDate(trim(str(sug.get("dueDate"))));
        }
        String ownerUserId = trim(str(override != null ? override.get("ownerUserId") : null));
        TaskSaveRequest req = new TaskSaveRequest();
        req.setTitle(cut(title, 60));
        req.setDescription(description == null ? null : cut(description, 2000));
        req.setPriority(priority);
        req.setReqId(projectId);
        req.setBoardColumn("backlog");
        req.setItemType("task");
        req.setDueDate(due);
        req.setOwnerUserId(ownerUserId);
        Task task = taskCommandService.create(userId, workspaceId, req);
        String taskId = task == null ? null : task.getId();
        upsertState(Ids.gen("is"), userId, workspaceId, insight, "converted", null, taskId, null);
        recordLedger(userId, workspaceId, projectId, taskId, req.getTitle(), insight);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("ok", true);
        out.put("insightKey", key);
        out.put("status", "converted");
        out.put("taskId", taskId);
        out.put("taskTitle", req.getTitle());
        out.put("href", "#/board?task=" + taskId);
        return out;
    }

    private void recordLedger(String userId, String workspaceId, String projectId, String taskId,
                              String title, Map<String, Object> insight) {
        try {
            String userName = null;
            List<Map<String, Object>> u = jdbc.queryForList("select display_name from app_user where id = ?", userId);
            if (!u.isEmpty()) {
                userName = str(u.get(0).get("display_name"));
            }
            jdbc.update("insert into ai_action_ledger (id, workspace_id, user_id, user_name, project_id, action, action_name, "
                            + "target_type, target_id, target_title, summary, status, undoable, undo_reason, source, created_at, updated_at) "
                            + "values (?,?,?,?,?,?,?,?,?,?,?,'applied',0,?,?,now(),now())",
                    Ids.gen("al"), workspaceId, userId, userName, projectId, "insight_convert_task", "洞察转任务",
                    "task", taskId, cut(title, 200), cut("由洞察「" + str(insight.get("title")) + "」转为工作项", 500),
                    "洞察转为新建工作项，如需回退请在任务中取消或删除", "stage2");
        } catch (Exception e) {
            log.warn("洞察转任务台账写入失败（不影响已创建任务）：task={}", taskId, e);
        }
    }

    private void upsertState(String id, String userId, String workspaceId, Map<String, Object> insight,
                             String status, LocalDate snoozeUntil, String taskId, String note) {
        jdbc.update("insert into ai_insight_state (id, workspace_id, user_id, insight_key, kind, target_type, target_id, "
                        + "project_id, title, status, snooze_until, task_id, note, created_at, updated_at) "
                        + "values (?,?,?,?,?,?,?,?,?,?,?,?,?,now(),now()) "
                        + "on duplicate key update kind = values(kind), target_type = values(target_type), "
                        + "target_id = values(target_id), project_id = values(project_id), title = values(title), "
                        + "status = values(status), snooze_until = values(snooze_until), task_id = values(task_id), "
                        + "note = values(note), updated_at = now()",
                id, workspaceId, userId, str(insight.get("key")), str(insight.get("kind")),
                str(insight.get("targetType")), str(insight.get("targetId")), trim(str(insight.get("projectId"))),
                cut(str(insight.get("title")), 200), status, snoozeUntil == null ? null : java.sql.Date.valueOf(snoozeUntil),
                taskId, note);
    }

    private Map<String, Object> findInsight(String userId, String workspaceId, String key) {
        List<Map<String, Object>> all = generateInsights(userId, workspaceId, LocalDate.now(ZONE));
        for (Map<String, Object> it : all) {
            if (key.equals(str(it.get("key")))) {
                return it;
            }
        }
        return null;
    }

    private Map<String, Map<String, Object>> loadStates(String userId, String workspaceId) {
        Map<String, Map<String, Object>> out = new HashMap<String, Map<String, Object>>();
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select insight_key, status, snooze_until, task_id from ai_insight_state "
                            + "where workspace_id = ? and user_id = ?", workspaceId, userId);
            for (Map<String, Object> r : rows) {
                out.put(str(r.get("insight_key")), r);
            }
        } catch (Exception e) {
            log.warn("读取洞察处理记录失败，按未处理展示：user={}", userId, e);
        }
        return out;
    }

    private List<Map<String, Object>> generateInsights(String userId, String workspaceId, LocalDate today) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        Map<String, String> projects = new LinkedHashMap<String, String>();
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select id, name from requirement where workspace_id = ? order by id", workspaceId);
            for (Map<String, Object> r : rows) {
                String pid = str(r.get("id"));
                if (pid != null && projectAccess.canView(workspaceId, userId, pid)) {
                    projects.put(pid, str(r.get("name")));
                }
            }
        } catch (Exception e) {
            log.warn("读取可见项目失败：workspace={} user={}", workspaceId, userId, e);
            return out;
        }
        if (projects.isEmpty()) {
            return out;
        }
        try {
            out.addAll(versionReadinessInsights(workspaceId, projects, today));
        } catch (Exception e) {
            log.warn("版本就绪洞察计算失败：workspace={}", workspaceId, e);
        }
        try {
            out.addAll(duplicateDefectInsights(workspaceId, projects));
        } catch (Exception e) {
            log.warn("重复缺陷洞察计算失败：workspace={}", workspaceId, e);
        }
        try {
            out.addAll(riskSuggestionInsights(workspaceId, projects, today));
        } catch (Exception e) {
            log.warn("风险登记建议计算失败：workspace={}", workspaceId, e);
        }
        try {
            out.addAll(reviewStaleInsights(workspaceId, projects, today, LocalDateTime.now(ZONE)));
        } catch (Exception e) {
            log.warn("评审停留洞察计算失败：workspace={}", workspaceId, e);
        }
        return out;
    }

    private List<Map<String, Object>> versionReadinessInsights(String workspaceId, Map<String, String> projects,
                                                               LocalDate today) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> versions = jdbc.queryForList(
                "select v.id, v.req_id, v.name, v.target_date, r.name as project_name "
                        + "from project_version v join requirement r on r.id = v.req_id "
                        + "where v.workspace_id = ? and v.status = 'active' and v.target_date is not null "
                        + "and v.target_date <= ? order by v.target_date asc",
                workspaceId, today.plusDays(14));
        for (Map<String, Object> v : versions) {
            String projectId = str(v.get("req_id"));
            if (!projects.containsKey(projectId)) {
                continue;
            }
            String vid = str(v.get("id"));
            String versionName = str(v.get("name"));
            LocalDate target = localDate(v.get("target_date"));
            if (target == null) {
                continue;
            }
            long daysLeft = ChronoUnit.DAYS.between(today, target);
            Map<String, Object> st = one("select count(*) total, "
                    + "sum(case when t.completed_at is null and t.canceled_at is null then 1 else 0 end) open_cnt, "
                    + "sum(case when t.completed_at is null and t.canceled_at is null and t.due_date is not null and t.due_date < ? then 1 else 0 end) overdue_cnt, "
                    + "sum(case when t.completed_at is null and t.canceled_at is null and t.is_blocked = 1 then 1 else 0 end) blocked_cnt, "
                    + "sum(case when t.completed_at is null and t.canceled_at is null and t.item_type = 'bug' and t.severity in ('blocker','critical') then 1 else 0 end) severe_bug_cnt "
                    + "from version_task vt join task t on t.id = vt.task_id and t.workspace_id = vt.workspace_id "
                    + "where vt.workspace_id = ? and vt.version_id = ? and t.deleted_at is null",
                    today, workspaceId, vid);
            int total = toInt(st == null ? null : st.get("total"));
            int open = toInt(st == null ? null : st.get("open_cnt"));
            int overdue = toInt(st == null ? null : st.get("overdue_cnt"));
            int blocked = toInt(st == null ? null : st.get("blocked_cnt"));
            int severe = toInt(st == null ? null : st.get("severe_bug_cnt"));
            int risks = nzInt(count("select count(*) from project_risk where workspace_id = ? and version_id = ? "
                    + "and status in ('open','monitoring')", workspaceId, vid));
            if (overdue == 0 && blocked == 0 && severe == 0 && daysLeft > 3) {
                continue;
            }
            String dueText = daysLeft < 0 ? ("已逾期 " + (-daysLeft) + " 天")
                    : (daysLeft == 0 ? "今天到期" : ("还剩 " + daysLeft + " 天"));
            List<String> evidence = new ArrayList<String>();
            evidence.add("计划发布日 " + target + "（" + dueText + "）");
            evidence.add("版本关联工作项 " + total + " 项，未完成 " + open + " 项");
            if (overdue > 0) {
                evidence.add("其中逾期 " + overdue + " 项");
            }
            if (blocked > 0) {
                evidence.add("处于阻塞 " + blocked + " 项");
            }
            if (severe > 0) {
                evidence.add("未关闭的致命/严重缺陷 " + severe + " 个");
            }
            if (risks > 0) {
                evidence.add("已登记未关闭风险 " + risks + " 条");
            }
            boolean high = daysLeft <= 3 || overdue > 0 || blocked > 0 || severe > 0;
            double conf = 0.88;
            double urgency = 1.0 + Math.min(0.5, Math.max(0, 14 - Math.max(0, daysLeft)) / 28.0 + (daysLeft < 0 ? 0.25 : 0));
            Map<String, Object> sug = new LinkedHashMap<String, Object>();
            sug.put("title", cut("发布前核查「" + versionName + "」就绪项", 60));
            sug.put("description", "版本就绪预检发现的问题：\n- " + join(evidence, "\n- ")
                    + "\n\n请逐项确认负责人、处理或调整发布计划。");
            sug.put("priority", high ? "P1" : "P2");
            sug.put("dueDate", target.toString());
            Map<String, Object> item = insight("version_readiness:" + vid, "version_readiness", "版本就绪预检",
                    "version", vid, projectId, projects.get(projectId),
                    "版本就绪预检：" + versionName,
                    "版本「" + versionName + "」" + ("今天到期".equals(dueText) ? "今天到期" : ("已逾期".equals(dueText.substring(0, 3)) ? dueText : "计划 " + target + " 发布"))
                            + "，仍有 " + open + " 项未完成" + (overdue > 0 ? "、" + overdue + " 项逾期" : "")
                            + (blocked > 0 ? "、" + blocked + " 项阻塞" : "") + "。",
                    evidence, conf, high ? "high" : "medium",
                    impactWeight(high ? "high" : "medium") * conf * urgency,
                    "#/version?id=" + vid + "&reqId=" + projectId, null, sug);
            out.add(item);
        }
        return out;
    }

    private List<Map<String, Object>> duplicateDefectInsights(String workspaceId, Map<String, String> projects) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        for (Map.Entry<String, String> pe : projects.entrySet()) {
            String projectId = pe.getKey();
            List<Map<String, Object>> bugs = jdbc.queryForList(
                    "select t.id, t.title, t.severity, t.priority, t.board_column, t.created_at "
                            + "from task t where t.workspace_id = ? and t.req_id = ? and t.item_type = 'bug' "
                            + "and t.deleted_at is null and t.canceled_at is null and t.completed_at is null "
                            + "order by t.created_at desc limit 150", workspaceId, projectId);
            if (bugs.size() < 2) {
                continue;
            }
            List<List<Map<String, Object>>> clusters = new ArrayList<List<Map<String, Object>>>();
            List<Double> clusterScore = new ArrayList<Double>();
            for (Map<String, Object> bug : bugs) {
                double best = -1;
                int bestIdx = -1;
                String title = str(bug.get("title"));
                for (int i = 0; i < clusters.size(); i++) {
                    Map<String, Object> rep = clusters.get(i).get(0);
                    double score = SimilarityText.titleScore(title, str(rep.get("title")));
                    if (score > best) {
                        best = score;
                        bestIdx = i;
                    }
                }
                if (bestIdx >= 0 && best >= 0.55) {
                    clusters.get(bestIdx).add(bug);
                    clusterScore.set(bestIdx, Math.max(clusterScore.get(bestIdx), best));
                } else {
                    List<Map<String, Object>> c = new ArrayList<Map<String, Object>>();
                    c.add(bug);
                    clusters.add(c);
                    clusterScore.add(0.0);
                }
            }
            List<Integer> idxs = new ArrayList<Integer>();
            for (int i = 0; i < clusters.size(); i++) {
                if (clusters.get(i).size() >= 2) {
                    idxs.add(i);
                }
            }
            Collections.sort(idxs, new Comparator<Integer>() {
                @Override
                public int compare(Integer a, Integer b) {
                    return Integer.compare(clusters.get(b).size(), clusters.get(a).size());
                }
            });
            int emitted = 0;
            for (Integer ci : idxs) {
                if (emitted >= 6) {
                    break;
                }
                List<Map<String, Object>> cluster = clusters.get(ci);
                Collections.sort(cluster, new Comparator<Map<String, Object>>() {
                    @Override
                    public int compare(Map<String, Object> a, Map<String, Object> b) {
                        return str(a.get("id")).compareTo(str(b.get("id")));
                    }
                });
                List<String> ids = new ArrayList<String>();
                List<String> evidence = new ArrayList<String>();
                boolean severe = false;
                for (Map<String, Object> b : cluster) {
                    ids.add(str(b.get("id")));
                    if ("blocker".equals(str(b.get("severity"))) || "critical".equals(str(b.get("severity")))) {
                        severe = true;
                    }
                    evidence.add("「" + cut(str(b.get("title")), 44) + "」(" + str(b.get("id")) + ")");
                }
                String firstTitle = str(cluster.get(0).get("title"));
                String hashIds = join(ids, ",");
                String key = "duplicate_defects:" + (hashIds.length() <= 130 ? hashIds : join(ids.subList(0, 3), ",") + "#" + ids.size());
                double maxScore = clusterScore.get(ci);
                double conf = round2(Math.min(0.92, 0.5 + 0.35 * maxScore));
                evidence.add("标题字面相似度约 " + Math.round(maxScore * 100) + "%，仅按标题匹配，需人工确认是否同一问题");
                boolean high = cluster.size() >= 3 || severe;
                Map<String, Object> sug = new LinkedHashMap<String, Object>();
                sug.put("title", cut("核查重复缺陷：" + firstTitle, 60));
                sug.put("description", "以下缺陷标题高度相似且均未关闭，建议确认是否合并或建立关联：\n- " + join(evidence, "\n- "));
                sug.put("priority", severe ? "P1" : "P2");
                out.add(insight(key, "duplicate_defects", "重复缺陷聚类", "task", ids.get(0), projectId,
                        pe.getValue(), "发现 " + cluster.size() + " 个疑似重复缺陷：" + cut(firstTitle, 32),
                        "同一项目下有 " + cluster.size() + " 个未关闭缺陷标题高度相似，建议确认是否合并处理。",
                        evidence, conf, high ? "high" : "medium",
                        impactWeight(high ? "high" : "medium") * conf * (1.0 + 0.1 * (cluster.size() - 2)),
                        "#/board?task=" + ids.get(0), null, sug));
                emitted++;
            }
        }
        return out;
    }

    private List<Map<String, Object>> riskSuggestionInsights(String workspaceId, Map<String, String> projects,
                                                              LocalDate today) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        for (Map.Entry<String, String> pe : projects.entrySet()) {
            String projectId = pe.getKey();
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select t.id, t.title, t.priority, t.is_blocked, t.blocked_reason, t.due_date, "
                            + "(select count(*) from project_risk pr where pr.workspace_id = t.workspace_id and pr.task_id = t.id "
                            + "and pr.status in ('open','monitoring')) risk_cnt "
                            + "from task t where t.workspace_id = ? and t.req_id = ? and t.deleted_at is null "
                            + "and t.completed_at is null and t.canceled_at is null "
                            + "and (t.is_blocked = 1 or (t.priority in ('P0','P1') and t.due_date is not null and t.due_date < ?)) "
                            + "order by field(t.priority,'P0','P1','P2','P3') asc, t.due_date asc limit 40",
                    workspaceId, projectId, today);
            int emitted = 0;
            for (Map<String, Object> r : rows) {
                if (emitted >= 6) {
                    break;
                }
                if (nzInt(r.get("risk_cnt") == null ? 0 : ((Number) r.get("risk_cnt")).intValue()) > 0) {
                    continue;
                }
                String taskId = str(r.get("id"));
                String title = str(r.get("title"));
                String priority = str(r.get("priority"));
                boolean blocked = Boolean.TRUE.equals(r.get("is_blocked")) || "1".equals(String.valueOf(r.get("is_blocked")))
                        || "true".equalsIgnoreCase(String.valueOf(r.get("is_blocked")));
                LocalDate due = localDate(r.get("due_date"));
                long over = due == null ? 0 : ChronoUnit.DAYS.between(due, today);
                List<String> evidence = new ArrayList<String>();
                evidence.add("项目：" + pe.getValue());
                evidence.add("优先级：" + (priority == null ? "未设置" : priority) + (blocked ? "，当前处于阻塞状态" : ""));
                if (blocked && trim(str(r.get("blocked_reason"))) != null) {
                    evidence.add("阻塞原因：" + cut(str(r.get("blocked_reason")), 80));
                }
                if (due != null) {
                    evidence.add("截止日期 " + due + (over > 0 ? "，已逾期 " + over + " 天" : ""));
                }
                evidence.add("尚未登记未关闭的风险登记（project_risk）");
                String summary = blocked ? "工作项处于阻塞状态且尚未登记风险，建议评估影响与应对。"
                        : "高优先级工作项已逾期 " + over + " 天且尚未登记风险，建议评估影响与应对。";
                boolean high = "P0".equals(priority) || blocked;
                Map<String, Object> sug = new LinkedHashMap<String, Object>();
                sug.put("title", cut("登记风险并跟进：" + title, 60));
                sug.put("description", "建议在项目风险登记中补充记录：\n- " + join(evidence, "\n- "));
                sug.put("priority", high ? "P1" : "P2");
                out.add(insight("risk_suggestion:task:" + taskId, "risk_suggestion", "风险登记建议", "task", taskId,
                        projectId, pe.getValue(), "建议登记风险：" + cut(title, 36), summary, evidence, 0.84,
                        high ? "high" : "medium", impactWeight(high ? "high" : "medium") * 0.84,
                        "#/board?task=" + taskId, null, sug));
                emitted++;
            }
        }
        return out;
    }

    private List<Map<String, Object>> reviewStaleInsights(String workspaceId, Map<String, String> projects,
                                                          LocalDate today, LocalDateTime now) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        LocalDateTime threshold = now.minusDays(2);
        int emitted = 0;
        for (Map.Entry<String, String> pe : projects.entrySet()) {
            if (emitted >= 12) {
                break;
            }
            String projectId = pe.getKey();
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select d.id, d.title, d.priority, d.item_kind, d.created_by, d.reviewer_user_id, d.updated_at, "
                            + "(select u.display_name from app_user u where u.id = d.reviewer_user_id) reviewer_name, "
                            + "(select u.display_name from app_user u where u.id = d.created_by) creator_name "
                            + "from demand d where d.workspace_id = ? and d.req_id = ? and d.deleted_at is null "
                            + "and d.status = 'review' and d.updated_at <= ? order by d.updated_at asc limit 12",
                    workspaceId, projectId, threshold);
            for (Map<String, Object> r : rows) {
                if (emitted >= 12) {
                    break;
                }
                String did = str(r.get("id"));
                String title = str(r.get("title"));
                LocalDateTime updatedAt = localDateTime(r.get("updated_at"));
                if (updatedAt == null) {
                    continue;
                }
                long days = Math.max(2, ChronoUnit.DAYS.between(updatedAt.toLocalDate(), today));
                String reviewer = trim(str(r.get("reviewer_name")));
                String creator = trim(str(r.get("creator_name")));
                List<String> evidence = new ArrayList<String>();
                evidence.add("项目：" + pe.getValue());
                evidence.add("状态：评审中，已停留 " + days + " 天（最近更新 " + updatedAt.format(DT) + "）");
                evidence.add("优先级：" + (str(r.get("priority")) == null ? "未设置" : str(r.get("priority")))
                        + "，需求类型：" + (str(r.get("item_kind")) == null ? "未设置" : str(r.get("item_kind"))));
                if (reviewer != null) {
                    evidence.add("评审人：" + reviewer);
                }
                if (creator != null) {
                    evidence.add("提出人：" + creator);
                }
                String script = (reviewer == null ? "" : "「" + reviewer + "」，")
                        + "需求《" + cut(title, 40) + "》已在评审中停留 " + days + " 天，方便今天给出评审意见吗？"
                        + "如需补充信息我可以再补充。";
                boolean high = days >= 5 || "P0".equals(str(r.get("priority"))) || "P1".equals(str(r.get("priority")));
                Map<String, Object> sug = new LinkedHashMap<String, Object>();
                sug.put("title", cut("催办评审：" + title, 60));
                sug.put("description", "评审催办话术：\n" + script + "\n\n依据：\n- " + join(evidence, "\n- "));
                sug.put("priority", high ? "P1" : "P2");
                out.add(insight("review_stale:" + did, "review_stale", "评审停留催办", "demand", did,
                        projectId, pe.getValue(), "评审停留 " + days + " 天：" + cut(title, 36),
                        "需求已在评审中停留 " + days + " 天" + (reviewer == null ? "" : "，评审人：" + reviewer) + "。",
                        evidence, 0.9, high ? "high" : "medium",
                        impactWeight(high ? "high" : "medium") * 0.9 * (1.0 + Math.min(0.4, days / 20.0)),
                        "#/demands?demand=" + did, script, sug));
                emitted++;
            }
        }
        return out;
    }

    private Map<String, Object> insight(String key, String kind, String kindName, String targetType, String targetId,
                                        String projectId, String projectName, String title, String summary,
                                        List<String> evidence, double confidence, String impact, double score,
                                        String href, String nudgeScript, Map<String, Object> suggestion) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("key", key);
        m.put("kind", kind);
        m.put("kindName", kindName);
        m.put("targetType", targetType);
        m.put("targetId", targetId);
        m.put("projectId", projectId);
        m.put("projectName", projectName);
        m.put("title", title);
        m.put("summary", summary);
        m.put("evidence", evidence);
        m.put("confidence", round2(confidence));
        m.put("impact", impact);
        m.put("impactLabel", "high".equals(impact) ? "高影响" : ("medium".equals(impact) ? "中影响" : "低影响"));
        m.put("score", round2(score));
        m.put("href", href);
        m.put("nudgeScript", nudgeScript);
        m.put("suggestion", suggestion);
        return m;
    }

    private static double impactWeight(String impact) {
        if ("high".equals(impact)) {
            return 3.0;
        }
        if ("medium".equals(impact)) {
            return 2.0;
        }
        return 1.0;
    }

    // ==================== 防打扰偏好 ====================

    public Map<String, Object> insightPrefs(String userId, String workspaceId) {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("enabled", Boolean.TRUE);
        out.put("minConfidence", 0.55);
        out.put("dailyLimit", 5);
        out.put("quietStart", "22:00");
        out.put("quietEnd", "08:00");
        out.put("snoozeDays", 3);
        Map<String, Object> saved = parseMap(getPref(userId, workspaceId, PREF_INSIGHT));
        if (saved != null) {
            if (saved.containsKey("enabled")) {
                out.put("enabled", truthy(saved.get("enabled")));
            }
            if (saved.containsKey("minConfidence")) {
                out.put("minConfidence", round2(num(saved.get("minConfidence"), 0.55)));
            }
            if (saved.containsKey("dailyLimit")) {
                out.put("dailyLimit", intVal(saved.get("dailyLimit"), 5));
            }
            if (saved.containsKey("quietStart")) {
                out.put("quietStart", saved.get("quietStart") == null ? "" : str(saved.get("quietStart")));
            }
            if (saved.containsKey("quietEnd")) {
                out.put("quietEnd", saved.get("quietEnd") == null ? "" : str(saved.get("quietEnd")));
            }
            if (saved.containsKey("snoozeDays")) {
                out.put("snoozeDays", intVal(saved.get("snoozeDays"), 3));
            }
        }
        return out;
    }

    // ==================== 定时简报订阅 ====================

    @Scheduled(cron = "${app.ai.brief-cron:0 5 * * * *}")
    public void briefScheduled() {
        try {
            Map<String, Object> res = runBriefDeliveries(LocalDateTime.now(ZONE));
            if (toInt(res.get("sent")) > 0 || toInt(res.get("skipped")) > 0) {
                log.info("AI 简报订阅扫描完成：订阅人 {}，发送 {}，跳过 {}", res.get("users"), res.get("sent"), res.get("skipped"));
            }
        } catch (Exception e) {
            log.warn("AI 简报订阅扫描异常", e);
        }
    }

    /** 按当前时间执行一轮订阅投递；供定时任务与测试调用。 */
    public Map<String, Object> runBriefDeliveries(LocalDateTime now) {
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        int users = 0;
        int sent = 0;
        int skipped = 0;
        int failed = 0;
        List<Map<String, Object>> rows;
        try {
            rows = jdbc.queryForList("select workspace_id, user_id, pref_value from ai_agent_preference "
                    + "where pref_key = ? order by workspace_id, user_id", PREF_BRIEF);
        } catch (Exception e) {
            log.warn("读取简报订阅偏好失败", e);
            rows = Collections.emptyList();
        }
        for (Map<String, Object> row : rows) {
            String wsId = str(row.get("workspace_id"));
            String userId = str(row.get("user_id"));
            Map<String, Object> saved = parseMap(str(row.get("pref_value")));
            if (saved == null || !truthy(saved.get("subscribed"))) {
                continue;
            }
            String frequency = trim(str(saved.get("frequency")));
            if (!"daily".equals(frequency) && !"weekly".equals(frequency)) {
                continue;
            }
            users++;
            try {
                Map<String, Object> r = deliverBriefForUser(wsId, userId, saved, frequency, now);
                sent += toInt(r.get("sent"));
                skipped += toInt(r.get("skipped"));
                failed += toInt(r.get("failed"));
            } catch (Exception e) {
                log.warn("简报订阅投递异常：workspace={} user={}", wsId, userId, e);
                failed++;
            }
        }
        res.put("users", users);
        res.put("sent", sent);
        res.put("skipped", skipped);
        res.put("failed", failed);
        return res;
    }

    private Map<String, Object> deliverBriefForUser(String wsId, String userId, Map<String, Object> saved,
                                                    String frequency, LocalDateTime now) {
        Map<String, Object> r = new LinkedHashMap<String, Object>();
        r.put("sent", 0);
        r.put("skipped", 0);
        r.put("failed", 0);
        LocalDate today = now.toLocalDate();
        int hour = now.getHour();
        if (hour < 8) {
            r.put("skipped", 1);
            return r;
        }
        if ("weekly".equals(frequency) && now.getDayOfWeek() != DayOfWeek.MONDAY) {
            r.put("skipped", 1);
            return r;
        }
        if (truthy(saved.get("muted"))) {
            String mu = trim(str(saved.get("mutedUntil")));
            if (mu == null || mu.compareTo(today.toString()) >= 0) {
                r.put("skipped", 1);
                return r;
            }
        }
        if (memberCount(wsId, userId) == 0) {
            r.put("skipped", 1);
            return r;
        }
        try {
            governance.assertRunnable(wsId);
            governance.assertBudget(wsId);
        } catch (AppException e) {
            r.put("skipped", 1);
            return r;
        }
        Map<String, Object> prefs = insightPrefs(userId, wsId);
        if (!truthy(prefs.get("enabled"))) {
            r.put("skipped", 1);
            return r;
        }
        if (inQuietHours(now, prefs)) {
            r.put("skipped", 1);
            return r;
        }
        int dailyLimit = intVal(prefs.get("dailyLimit"), 5);
        int todayDelivered = nzInt(count("select count(*) from ai_brief_delivery where workspace_id = ? and user_id = ? "
                + "and created_at >= ? and status in ('delivered','partial')", wsId, userId, today.atStartOfDay()));
        if (todayDelivered >= dailyLimit) {
            r.put("skipped", 1);
            return r;
        }
        Map<?, ?> chRaw = saved.get("channels") instanceof Map ? (Map<?, ?>) saved.get("channels") : Collections.emptyMap();
        List<String> channels = new ArrayList<String>();
        if (truthy(chRaw.get("inApp"))) {
            channels.add("inApp");
        }
        if (truthy(chRaw.get("email"))) {
            channels.add("email");
        }
        if (truthy(chRaw.get("wecom"))) {
            channels.add("wecom");
        }
        if (channels.isEmpty()) {
            r.put("skipped", 1);
            return r;
        }
        String periodKey = "daily".equals(frequency) ? "daily:" + today
                : "weekly:" + today.get(IsoFields.WEEK_BASED_YEAR) + "-W"
                + String.format("%02d", today.get(IsoFields.WEEK_OF_WEEK_BASED_YEAR));
        Map<String, Object> brief;
        try {
            brief = stage1.brief(userId, wsId);
        } catch (Exception e) {
            r.put("failed", 1);
            return r;
        }
        int itemCount = briefItemCount(brief);
        String title = "daily".equals(frequency)
                ? "[沙漏] 今日 AI 简报 · " + today.format(DateTimeFormatter.ofPattern("MM-dd"))
                : "[沙漏] 每周 AI 简报 · " + today.format(DateTimeFormatter.ofPattern("MM-dd"));
        String body = briefBody(brief);
        for (String channel : channels) {
            String deliveryId = Ids.gen("bd");
            if (!claimBriefDelivery(deliveryId, wsId, userId, channel, frequency, periodKey)) {
                continue;
            }
            if (itemCount == 0) {
                finishBriefDelivery(wsId, userId, channel, frequency, periodKey, "skipped", 0, "没有需要关注的事项");
                r.put("skipped", toInt(r.get("skipped")) + 1);
                continue;
            }
            if ("inApp".equals(channel)) {
                if (!workspaceInAppEnabled(wsId)) {
                    finishBriefDelivery(wsId, userId, channel, frequency, periodKey, "skipped", itemCount, "空间已关闭站内通知");
                    r.put("skipped", 1);
                    continue;
                }
                AppNotificationService.PushResult pr = appNotificationService.pushImmediate(
                        userId, wsId, "daily_digest", title, cut(body, 480), null, "mywork", wsId, null);
                if (pr == AppNotificationService.PushResult.INSERTED || pr == AppNotificationService.PushResult.DEDUPED) {
                    finishBriefDelivery(wsId, userId, channel, frequency, periodKey, "delivered", itemCount, null);
                    r.put("sent", toInt(r.get("sent")) + 1);
                } else {
                    finishBriefDelivery(wsId, userId, channel, frequency, periodKey, "failed", itemCount, "站内通知写入失败");
                    r.put("failed", toInt(r.get("failed")) + 1);
                }
            } else if ("email".equals(channel)) {
                List<Map<String, Object>> u = jdbc.queryForList("select email from app_user where id = ?", userId);
                String email = u.isEmpty() ? null : trim(str(u.get(0).get("email")));
                if (email == null) {
                    finishBriefDelivery(wsId, userId, channel, frequency, periodKey, "skipped", itemCount, "未配置邮箱");
                    r.put("skipped", toInt(r.get("skipped")) + 1);
                } else if (mailDeliveryService.enqueue(email, title, body, "daily_digest", wsId, wsId)) {
                    finishBriefDelivery(wsId, userId, channel, frequency, periodKey, "delivered", itemCount, null);
                    r.put("sent", toInt(r.get("sent")) + 1);
                } else {
                    finishBriefDelivery(wsId, userId, channel, frequency, periodKey, "skipped", itemCount, "邮件服务未启用或写入失败");
                    r.put("skipped", toInt(r.get("skipped")) + 1);
                }
            } else if ("wecom".equals(channel)) {
                int queued = weComNotifyService.enqueueForUser(wsId, userId, "daily_digest", title, cut(body, 380), "/#/mine");
                if (queued > 0) {
                    finishBriefDelivery(wsId, userId, channel, frequency, periodKey, "delivered", itemCount, null);
                    r.put("sent", toInt(r.get("sent")) + 1);
                } else {
                    finishBriefDelivery(wsId, userId, channel, frequency, periodKey, "skipped", itemCount,
                            "未绑定企业微信或企微推送未启用");
                    r.put("skipped", toInt(r.get("skipped")) + 1);
                }
            }
        }
        return r;
    }

    private boolean claimBriefDelivery(String id, String wsId, String userId, String channel, String frequency,
                                       String periodKey) {
        try {
            return jdbc.update("insert ignore into ai_brief_delivery (id, workspace_id, user_id, channel, frequency, "
                            + "period_key, status, item_count, created_at, updated_at) values (?,?,?,?,?,?,'pending',0,now(),now())",
                    id, wsId, userId, channel, frequency, periodKey) == 1;
        } catch (Exception e) {
            return false;
        }
    }

    private void finishBriefDelivery(String wsId, String userId, String channel, String frequency,
                                     String periodKey, String status, int itemCount, String detail) {
        try {
            jdbc.update("update ai_brief_delivery set status = ?, item_count = ?, detail = ?, updated_at = now() "
                            + "where workspace_id = ? and user_id = ? and channel = ? and frequency = ? and period_key = ?",
                    status, itemCount, cut(detail, 500), wsId, userId, channel, frequency, periodKey);
        } catch (Exception e) {
            log.warn("简报投递记录更新失败", e);
        }
    }

    private int briefItemCount(Map<String, Object> brief) {
        int n = 0;
        Object counts = brief == null ? null : brief.get("counts");
        if (counts instanceof Map) {
            Map<?, ?> m = (Map<?, ?>) counts;
            for (String k : Arrays.asList("today", "waiting", "blocked", "yesterday")) {
                n += toInt(m.get(k));
            }
        }
        return n;
    }

    @SuppressWarnings("unchecked")
    private String briefBody(Map<String, Object> brief) {
        StringBuilder sb = new StringBuilder();
        sb.append(str(brief.get("summaryText")));
        Object sections = brief.get("sections");
        if (sections instanceof Map) {
            Map<String, Object> sm = (Map<String, Object>) sections;
            String[][] defs = new String[][]{{"today", "今天做什么"}, {"blocked", "什么卡住"}, {"waiting", "在等谁"}, {"yesterday", "昨日变化"}};
            for (String[] def : defs) {
                Object list = sm.get(def[0]);
                if (!(list instanceof List) || ((List<?>) list).isEmpty()) {
                    continue;
                }
                sb.append("\n\n").append(def[1]).append("：");
                List<Object> items = (List<Object>) list;
                int n = 0;
                for (Object o : items) {
                    if (n >= 3) {
                        break;
                    }
                    if (!(o instanceof Map)) {
                        continue;
                    }
                    Map<String, Object> it = (Map<String, Object>) o;
                    sb.append("\n· ").append(cut(str(it.get("title")), 40));
                    String hint = trim(str(it.get("hint")));
                    if (hint != null) {
                        sb.append("（").append(hint).append("）");
                    }
                    n++;
                }
                if (items.size() > n) {
                    sb.append("\n· 等共 ").append(items.size()).append(" 项");
                }
            }
        }
        return sb.toString();
    }

    private boolean workspaceInAppEnabled(String wsId) {
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select notify_in_app_enabled from workspace where id = ?", wsId);
            if (rows.isEmpty()) {
                return true;
            }
            Object v = rows.get(0).get("notify_in_app_enabled");
            return v != null && !"0".equals(String.valueOf(v)) && !"false".equalsIgnoreCase(String.valueOf(v));
        } catch (Exception e) {
            return true;
        }
    }

    private static boolean inQuietHours(LocalDateTime now, Map<String, Object> prefs) {
        String qs = trim(str(prefs.get("quietStart")));
        String qe = trim(str(prefs.get("quietEnd")));
        if (qs == null || qe == null || !validHm(qs) || !validHm(qe) || qs.equals(qe)) {
            return false;
        }
        int start = hmMinutes(qs);
        int end = hmMinutes(qe);
        int cur = now.getHour() * 60 + now.getMinute();
        if (start < end) {
            return cur >= start && cur < end;
        }
        return cur >= start || cur < end;
    }

    private static boolean validHm(String s) {
        if (s == null || s.length() != 5 || s.charAt(2) != ':') {
            return false;
        }
        try {
            int h = Integer.parseInt(s.substring(0, 2));
            int m = Integer.parseInt(s.substring(3, 5));
            return h >= 0 && h <= 23 && m >= 0 && m <= 59;
        } catch (Exception e) {
            return false;
        }
    }

    private static int hmMinutes(String s) {
        return Integer.parseInt(s.substring(0, 2)) * 60 + Integer.parseInt(s.substring(3, 5));
    }

    private int memberCount(String wsId, String userId) {
        return nzInt(count("select count(*) from workspace_member where workspace_id = ? and user_id = ?", wsId, userId));
    }

    // ==================== 偏好存取与工具 ====================

    private void requireMember(String workspaceId, String userId) {
        if (workspaceId == null || userId == null) {
            throw AppException.badRequest("缺少空间或用户");
        }
        if (memberCount(workspaceId, userId) == 0) {
            throw AppException.badRequest("你不在该空间，无法查看");
        }
    }

    private String getPref(String userId, String workspaceId, String key) {
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select pref_value from ai_agent_preference where workspace_id = ? and user_id = ? and pref_key = ?",
                    workspaceId, userId, key);
            return rows.isEmpty() ? null : str(rows.get(0).get("pref_value"));
        } catch (Exception e) {
            return null;
        }
    }

    private void setPref(String userId, String workspaceId, String key, String value) {
        jdbc.update("insert into ai_agent_preference (workspace_id, user_id, pref_key, pref_value, updated_at) "
                        + "values (?,?,?,?,now()) on duplicate key update pref_value = values(pref_value), updated_at = now()",
                workspaceId, userId, key, value == null ? "" : cut(value, 1000));
    }

    private Map<String, Object> parseMap(String raw) {
        String t = trim(raw);
        if (t == null) {
            return null;
        }
        try {
            return json.readValue(t, new TypeReference<Map<String, Object>>() {
            });
        } catch (Exception e) {
            return null;
        }
    }

    private String jsonText(Object v) {
        try {
            return json.writeValueAsString(v);
        } catch (Exception e) {
            return "{}";
        }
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

    private static String nowText() {
        return LocalDateTime.now(ZONE).format(DT);
    }

    private static String join(List<String> list, String sep) {
        if (list == null || list.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < list.size(); i++) {
            if (i > 0) {
                sb.append(sep);
            }
            sb.append(list.get(i));
        }
        return sb.toString();
    }

    private static String str(Object v) {
        return v == null ? null : String.valueOf(v);
    }

    private static String trim(String v) {
        if (v == null) {
            return null;
        }
        String t = v.trim();
        return t.isEmpty() ? null : t;
    }

    private static String title(Object v) {
        String t = trim(str(v));
        return t == null ? "未命名洞察" : t;
    }

    private static String cut(String v, int max) {
        if (v == null) {
            return null;
        }
        return v.length() <= max ? v : v.substring(0, max);
    }

    private static boolean truthy(Object v) {
        if (v instanceof Boolean) {
            return (Boolean) v;
        }
        if (v instanceof Number) {
            return ((Number) v).doubleValue() != 0;
        }
        String s = v == null ? null : String.valueOf(v).trim().toLowerCase();
        return "true".equals(s) || "1".equals(s) || "yes".equals(s);
    }

    private static double num(Object v, double dft) {
        if (v instanceof Number) {
            return ((Number) v).doubleValue();
        }
        try {
            return v == null ? dft : Double.parseDouble(String.valueOf(v).trim());
        } catch (Exception e) {
            return dft;
        }
    }

    private static int intVal(Object v, int dft) {
        if (v instanceof Number) {
            return ((Number) v).intValue();
        }
        try {
            return v == null ? dft : Integer.parseInt(String.valueOf(v).trim());
        } catch (Exception e) {
            return dft;
        }
    }

    private static int toInt(Object v) {
        return intVal(v, 0);
    }

    private static int nzInt(Integer v) {
        return v == null ? 0 : v;
    }

    private static double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }

    private static LocalDate localDate(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof java.sql.Date) {
            return ((java.sql.Date) v).toLocalDate();
        }
        if (v instanceof LocalDate) {
            return (LocalDate) v;
        }
        String s = String.valueOf(v).trim();
        if (s.length() < 10) {
            return null;
        }
        try {
            return LocalDate.parse(s.substring(0, 10));
        } catch (Exception e) {
            return null;
        }
    }

    private static LocalDate parseDate(String v) {
        if (v == null) {
            return null;
        }
        try {
            return LocalDate.parse(v);
        } catch (Exception e) {
            throw AppException.badRequest("日期格式需为 yyyy-MM-dd");
        }
    }

    private static LocalDateTime localDateTime(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof java.sql.Timestamp) {
            return ((java.sql.Timestamp) v).toLocalDateTime();
        }
        if (v instanceof LocalDateTime) {
            return (LocalDateTime) v;
        }
        String s = String.valueOf(v).trim();
        if (s.length() < 10) {
            return null;
        }
        try {
            return LocalDateTime.parse(s.length() > 19 ? s.substring(0, 19).replace('T', ' ') : s.replace('T', ' '),
                    DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
        } catch (Exception e) {
            try {
                return LocalDate.parse(s.substring(0, 10)).atStartOfDay();
            } catch (Exception ex) {
                return null;
            }
        }
    }
}

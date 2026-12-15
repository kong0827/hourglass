package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.Texts;
import com.hourglass.dto.NotificationPreferenceItem;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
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
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 阶段 3：自然语言自动化规则。
 *
 * <p>不是让模型自由写代码，而是把常见的高频自动化场景固化成 5 个服务端模板：
 * 用户用一句话描述意图，服务端识别模板与参数（也可直接选模板调参数），保存后必须先试运行
 * 看到命中范围与接收人，再手动启用。启用后按小时检查，同一规则同一人同一天只提醒一次。
 * 所有匹配都是确定性查询，不调模型、不自动改业务对象，也不新增通知渠道，沿用每日汇总偏好。
 */
@Service
public class AiAutomationRuleService {

    private static final Logger log = LoggerFactory.getLogger(AiAutomationRuleService.class);
    private static final DateTimeFormatter DT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final int MAX_ITEMS_PREVIEW = 20;
    private static final int MAX_MATCH_ROWS = 500;

    public static final String T_OVERDUE = "overdue_nudge";
    public static final String T_REVIEW_STALE = "review_stale_nudge";
    public static final String T_BLOCKED = "blocked_notice";
    public static final String T_DEFECT_DENSITY = "defect_density_watch";
    public static final String T_VERSION_RISK = "version_risk_notice";

    private static final class ParamDef {
        final String key;
        final String label;
        final int def;
        final int min;
        final int max;
        final String unit;

        ParamDef(String key, String label, int def, int min, int max, String unit) {
            this.key = key;
            this.label = label;
            this.def = def;
            this.min = min;
            this.max = max;
            this.unit = unit;
        }
    }

    private static final class TemplateDef {
        final String key;
        final String name;
        final String description;
        final String example;
        final List<ParamDef> params;

        TemplateDef(String key, String name, String description, String example, ParamDef... params) {
            this.key = key;
            this.name = name;
            this.description = description;
            this.example = example;
            this.params = Arrays.asList(params);
        }
    }

    private static final List<TemplateDef> TEMPLATES = Arrays.asList(
            new TemplateDef(T_OVERDUE, "逾期升级提醒",
                    "工作项逾期达到设定天数仍未完成时，按负责人汇总提醒",
                    "当工作项逾期超过 3 天还没完成时，提醒负责人",
                    new ParamDef("days", "逾期达到天数", 3, 1, 60, "天")),
            new TemplateDef(T_REVIEW_STALE, "评审积压提醒",
                    "需求处于待评审超过设定天数未处理时，提醒评审人（无评审人则提醒创建人）",
                    "需求待评审超过 2 天还没处理时，提醒评审人",
                    new ParamDef("days", "待评审超过天数", 2, 1, 30, "天")),
            new TemplateDef(T_BLOCKED, "阻塞升级提醒",
                    "工作项被阻塞超过设定天数时，提醒负责人处理阻塞原因",
                    "工作项被阻塞超过 1 天时，提醒负责人",
                    new ParamDef("days", "阻塞超过天数", 1, 1, 30, "天")),
            new TemplateDef(T_DEFECT_DENSITY, "缺陷密度上升预警",
                    "项目近 7 天新增缺陷达到阈值且较前 7 天增长超过比例时，提醒项目负责人",
                    "近 7 天新增缺陷超过 3 个且比前 7 天增长 50% 时，提醒项目负责人",
                    new ParamDef("minCount", "近 7 天新增缺陷至少", 3, 3, 100, "个"),
                    new ParamDef("growthPct", "较前 7 天增长超过", 50, 10, 500, "%")),
            new TemplateDef(T_VERSION_RISK, "版本风险提醒",
                    "未发布版本在设定天数内到期且仍有高优或阻塞工作项未完成时，提醒项目负责人",
                    "版本 7 天内到期且还有高优或阻塞工作项时，提醒项目负责人",
                    new ParamDef("days", "到期前提醒天数", 7, 1, 30, "天")));

    private static final Map<String, TemplateDef> TEMPLATE_BY_KEY = new LinkedHashMap<String, TemplateDef>();

    static {
        for (TemplateDef t : TEMPLATES) {
            TEMPLATE_BY_KEY.put(t.key, t);
        }
    }

    private final JdbcTemplate jdbc;
    private final ObjectMapper om;
    private final WorkspaceService workspaceService;
    private final ProjectAccessService projectAccess;
    private final AutomationSettingsService automationSettings;
    private final NotificationEventService notificationEvents;
    private final UserNotificationPreferenceService preferences;
    private final Map<String, Object> locks = new ConcurrentHashMap<String, Object>();

    public AiAutomationRuleService(JdbcTemplate jdbc, ObjectMapper om, WorkspaceService workspaceService,
                                   ProjectAccessService projectAccess, AutomationSettingsService automationSettings,
                                   NotificationEventService notificationEvents,
                                   UserNotificationPreferenceService preferences) {
        this.jdbc = jdbc;
        this.om = om;
        this.workspaceService = workspaceService;
        this.projectAccess = projectAccess;
        this.automationSettings = automationSettings;
        this.notificationEvents = notificationEvents;
        this.preferences = preferences;
    }

    // ==================== 列表与模板 ====================

    public Map<String, Object> view(String userId, String workspaceId) {
        workspaceService.requireMember(userId, workspaceId);
        boolean canManage = projectAccess.canManage(workspaceId, userId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        List<Map<String, Object>> templates = new ArrayList<Map<String, Object>>();
        for (TemplateDef t : TEMPLATES) {
            templates.add(templateView(t));
        }
        out.put("templates", templates);
        out.put("rules", listRules(workspaceId));
        out.put("canManage", canManage);
        return out;
    }

    private Map<String, Object> templateView(TemplateDef t) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("key", t.key);
        m.put("name", t.name);
        m.put("description", t.description);
        m.put("example", t.example);
        List<Map<String, Object>> params = new ArrayList<Map<String, Object>>();
        for (ParamDef p : t.params) {
            Map<String, Object> pm = new LinkedHashMap<String, Object>();
            pm.put("key", p.key);
            pm.put("label", p.label);
            pm.put("type", "int");
            pm.put("default", p.def);
            pm.put("min", p.min);
            pm.put("max", p.max);
            pm.put("unit", p.unit);
            params.add(pm);
        }
        m.put("params", params);
        return m;
    }

    private List<Map<String, Object>> listRules(String workspaceId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select a.*, r.name as project_name from ai_automation_rule a left join requirement r on r.id = a.project_id "
                        + "where a.workspace_id = ? order by a.updated_at desc limit 200", workspaceId);
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        for (Map<String, Object> r : rows) {
            out.add(ruleView(r));
        }
        return out;
    }

    private Map<String, Object> ruleView(Map<String, Object> r) {
        String templateKey = str(r.get("template_key"), "");
        TemplateDef template = TEMPLATE_BY_KEY.get(templateKey);
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", str(r.get("id"), ""));
        m.put("name", str(r.get("name"), ""));
        m.put("templateKey", templateKey);
        m.put("templateName", template == null ? templateKey : template.name);
        m.put("projectId", str(r.get("project_id"), null));
        m.put("projectName", str(r.get("project_name"), null));
        m.put("nlText", str(r.get("nl_text"), null));
        m.put("params", template == null ? Collections.<String, Object>emptyMap()
                : readParams(template, str(r.get("params_json"), null)));
        m.put("enabled", truthy(r.get("enabled")));
        m.put("createdBy", str(r.get("created_by"), null));
        m.put("createdByName", str(r.get("created_by_name"), null));
        m.put("lastRunAt", dt(r.get("last_run_at")));
        m.put("lastStatus", str(r.get("last_status"), null));
        m.put("lastSummary", str(r.get("last_summary"), null));
        m.put("lastDryRunAt", dt(r.get("last_dry_run_at")));
        m.put("lastDryRunSummary", str(r.get("last_dry_run_summary"), null));
        m.put("createdAt", dt(r.get("created_at")));
        m.put("updatedAt", dt(r.get("updated_at")));
        return m;
    }

    private Map<String, Object> findRuleRow(String workspaceId, String id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select a.*, r.name as project_name from ai_automation_rule a left join requirement r on r.id = a.project_id "
                        + "where a.workspace_id = ? and a.id = ?", workspaceId, id);
        if (rows.isEmpty()) {
            throw AppException.notFound("自动化规则不存在：" + id);
        }
        return rows.get(0);
    }

    // ==================== 自然语言解析 ====================

    /** 把一句自然语言描述识别成模板 + 参数，只做关键词与数字提取，不调模型。 */
    public Map<String, Object> parse(String nlText) {
        String text = nlText == null ? "" : nlText.trim();
        if (text.isEmpty()) {
            throw AppException.badRequest("请输入要用一句话描述的自动化规则");
        }
        String lower = text.toLowerCase(Locale.ROOT);
        String templateKey = null;
        if (containsAny(lower, "缺陷", "bug", "密度")) {
            templateKey = T_DEFECT_DENSITY;
        } else if (containsAny(lower, "版本", "发布", "到期", "上线")) {
            templateKey = T_VERSION_RISK;
        } else if (containsAny(lower, "阻塞", "卡住", "blocked")) {
            templateKey = T_BLOCKED;
        } else if (containsAny(lower, "评审", "review")) {
            templateKey = T_REVIEW_STALE;
        } else if (containsAny(lower, "逾期", "超期", "过期", "overdue")) {
            templateKey = T_OVERDUE;
        }
        if (templateKey == null) {
            throw AppException.badRequest("没能从描述里识别出规则类型，请直接选择模板并在参数里设置");
        }
        TemplateDef template = TEMPLATE_BY_KEY.get(templateKey);
        Map<String, Object> inferred = new HashMap<String, Object>();
        Matcher days = Pattern.compile("(\\d+)\\s*天").matcher(text);
        if (days.find()) {
            inferred.put("days", Integer.valueOf(days.group(1)));
        }
        Matcher count = Pattern.compile("(\\d+)\\s*个").matcher(text);
        if (count.find()) {
            inferred.put("minCount", Integer.valueOf(count.group(1)));
        }
        Matcher pct = Pattern.compile("(\\d+)\\s*%|百分之(\\d+)").matcher(text);
        if (pct.find()) {
            String v = pct.group(1) != null ? pct.group(1) : pct.group(2);
            inferred.put("growthPct", Integer.valueOf(v));
        }
        Map<String, Object> params = sanitizeParams(template, null, inferred, false);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("templateKey", templateKey);
        out.put("templateName", template.name);
        out.put("params", params);
        out.put("suggestedName", suggestedName(template, params));
        out.put("nlText", cut(text, 1000));
        return out;
    }

    private static boolean containsAny(String text, String... keys) {
        for (String k : keys) {
            if (text.contains(k)) {
                return true;
            }
        }
        return false;
    }

    private static String suggestedName(TemplateDef template, Map<String, Object> params) {
        if (T_DEFECT_DENSITY.equals(template.key)) {
            return template.name + "（≥" + params.get("minCount") + " 个 / +" + params.get("growthPct") + "%）";
        }
        return template.name + "（" + params.get("days") + " 天）";
    }

    // ==================== 增删改与启用 ====================

    public Map<String, Object> create(String userId, String workspaceId, Map<String, Object> body) {
        workspaceService.requireManager(userId, workspaceId);
        Map<String, Object> b = body == null ? Collections.<String, Object>emptyMap() : body;
        String nlText = cut(trim(b.get("nlText")), 1000);
        String templateKey = trim(b.get("templateKey"));
        Map<String, Object> inferred = new HashMap<String, Object>();
        if (templateKey == null) {
            if (nlText == null) {
                throw AppException.badRequest("请选择规则模板或用一句话描述规则");
            }
            Map<String, Object> parsed = parse(nlText);
            templateKey = String.valueOf(parsed.get("templateKey"));
            @SuppressWarnings("unchecked")
            Map<String, Object> parsedParams = (Map<String, Object>) parsed.get("params");
            inferred.putAll(parsedParams);
        }
        TemplateDef template = TEMPLATE_BY_KEY.get(templateKey);
        if (template == null) {
            throw AppException.badRequest("未知的规则模板：" + templateKey);
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> rawParams = b.get("params") instanceof Map
                ? (Map<String, Object>) b.get("params") : null;
        Map<String, Object> params = sanitizeParams(template, rawParams, inferred, rawParams != null);
        String projectId = validateProjectId(workspaceId, trim(b.get("projectId")));
        String name = trim(b.get("name"));
        if (name == null) {
            name = suggestedName(template, params);
        }
        String id = Ids.gen("aar");
        LocalDateTime now = LocalDateTime.now();
        String username = usernameOf(userId);
        jdbc.update("insert into ai_automation_rule (id, workspace_id, name, template_key, project_id, nl_text, "
                        + "params_json, enabled, created_by, created_by_name, created_at, updated_at) "
                        + "values (?,?,?,?,?,?,?,?,?,?,?,?)",
                id, workspaceId, cut(name, 120), templateKey, projectId, nlText, jsonText(params), 0,
                userId, username, Timestamp.valueOf(now), Timestamp.valueOf(now));
        return ruleView(findRuleRow(workspaceId, id));
    }

    public Map<String, Object> update(String userId, String workspaceId, String id, Map<String, Object> body) {
        workspaceService.requireManager(userId, workspaceId);
        Map<String, Object> row = findRuleRow(workspaceId, id);
        Map<String, Object> b = body == null ? Collections.<String, Object>emptyMap() : body;
        String templateKey = trim(b.get("templateKey"));
        String nlText = b.containsKey("nlText") ? cut(trim(b.get("nlText")), 1000) : str(row.get("nl_text"), null);
        if (templateKey == null) {
            templateKey = str(row.get("template_key"), T_OVERDUE);
        }
        TemplateDef template = TEMPLATE_BY_KEY.get(templateKey);
        if (template == null) {
            throw AppException.badRequest("未知的规则模板：" + templateKey);
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> rawParams = b.get("params") instanceof Map
                ? (Map<String, Object>) b.get("params") : null;
        String currentKey = str(row.get("template_key"), null);
        Map<String, Object> params;
        if (rawParams != null) {
            params = sanitizeParams(template, rawParams, null, true);
        } else if (templateKey.equals(currentKey)) {
            params = readParams(template, str(row.get("params_json"), null));
        } else {
            params = sanitizeParams(template, null, null, false);
        }
        String projectId = b.containsKey("projectId")
                ? validateProjectId(workspaceId, trim(b.get("projectId"))) : str(row.get("project_id"), null);
        String name = trim(b.get("name"));
        if (name == null) {
            name = str(row.get("name"), suggestedName(template, params));
        }
        LocalDateTime now = LocalDateTime.now();
        /* 规则定义变了，之前的试运行结论作废，必须重新试运行才能确认启用 */
        jdbc.update("update ai_automation_rule set name = ?, template_key = ?, project_id = ?, nl_text = ?, "
                        + "params_json = ?, enabled = 0, last_dry_run_at = null, last_dry_run_summary = null, updated_at = ? "
                        + "where workspace_id = ? and id = ?",
                cut(name, 120), templateKey, projectId, nlText, jsonText(params), Timestamp.valueOf(now),
                workspaceId, id);
        return ruleView(findRuleRow(workspaceId, id));
    }

    public Map<String, Object> delete(String userId, String workspaceId, String id) {
        workspaceService.requireManager(userId, workspaceId);
        findRuleRow(workspaceId, id);
        jdbc.update("delete from ai_automation_rule where workspace_id = ? and id = ?", workspaceId, id);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("id", id);
        out.put("deleted", Boolean.TRUE);
        return out;
    }

    public Map<String, Object> enable(String userId, String workspaceId, String id) {
        workspaceService.requireManager(userId, workspaceId);
        Map<String, Object> row = findRuleRow(workspaceId, id);
        if (row.get("last_dry_run_at") == null) {
            throw AppException.badRequest("请先试运行确认命中范围与接收人，再启用规则");
        }
        jdbc.update("update ai_automation_rule set enabled = 1, updated_at = ? where workspace_id = ? and id = ?",
                Timestamp.valueOf(LocalDateTime.now()), workspaceId, id);
        return ruleView(findRuleRow(workspaceId, id));
    }

    public Map<String, Object> disable(String userId, String workspaceId, String id) {
        workspaceService.requireManager(userId, workspaceId);
        findRuleRow(workspaceId, id);
        jdbc.update("update ai_automation_rule set enabled = 0, updated_at = ? where workspace_id = ? and id = ?",
                Timestamp.valueOf(LocalDateTime.now()), workspaceId, id);
        return ruleView(findRuleRow(workspaceId, id));
    }

    private String validateProjectId(String workspaceId, String projectId) {
        if (projectId == null) {
            return null;
        }
        Integer count = jdbc.queryForObject(
                "select count(*) from requirement where id = ? and workspace_id = ?", Integer.class,
                projectId, workspaceId);
        if (count == null || count == 0) {
            throw AppException.badRequest("项目不存在或不属于当前空间");
        }
        return projectId;
    }

    // ==================== 试运行 ====================

    public Map<String, Object> dryRun(String userId, String workspaceId, String id) {
        workspaceService.requireManager(userId, workspaceId);
        Map<String, Object> row = findRuleRow(workspaceId, id);
        Rule rule = toRule(row);
        LocalDate today = LocalDate.now();
        List<Match> matches = collectMatches(workspaceId, rule, today);
        Map<String, Integer> byRecipient = new LinkedHashMap<String, Integer>();
        Map<String, String> names = usernameMap(matches);
        for (Match m : matches) {
            Integer prev = byRecipient.get(m.recipientUserId);
            byRecipient.put(m.recipientUserId, prev == null ? 1 : prev + 1);
        }
        List<Map<String, Object>> recipients = new ArrayList<Map<String, Object>>();
        for (Map.Entry<String, Integer> e : byRecipient.entrySet()) {
            Map<String, Object> rc = new LinkedHashMap<String, Object>();
            rc.put("userId", e.getKey());
            rc.put("name", names.get(e.getKey()));
            rc.put("count", e.getValue());
            recipients.add(rc);
        }
        List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
        for (int i = 0; i < matches.size() && i < MAX_ITEMS_PREVIEW; i++) {
            items.add(matchView(matches.get(i), names));
        }
        String summary = matches.isEmpty() ? "试运行：当前没有命中任何事项"
                : "试运行：命中 " + matches.size() + " 项，涉及 " + byRecipient.size() + " 人（不发送通知）";
        LocalDateTime now = LocalDateTime.now();
        jdbc.update("update ai_automation_rule set last_dry_run_at = ?, last_dry_run_summary = ? "
                        + "where workspace_id = ? and id = ?",
                Timestamp.valueOf(now), cut(summary, 480), workspaceId, id);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("ruleId", id);
        out.put("name", rule.name);
        out.put("templateKey", rule.templateKey);
        out.put("params", rule.params);
        out.put("preview", Boolean.TRUE);
        out.put("matchedCount", matches.size());
        out.put("recipientCount", byRecipient.size());
        out.put("recipients", recipients);
        out.put("items", items);
        out.put("hasMore", matches.size() > items.size());
        out.put("actionText", matches.isEmpty()
                ? "不会发送任何通知"
                : "将通过「我的工作」站内通知 / 邮件汇总提醒 " + byRecipient.size() + " 人，涉及 " + matches.size()
                + " 项；同一人同一天只通知一次，不改动任何业务对象");
        out.put("summary", summary);
        out.put("generatedAt", now.format(DT));
        return out;
    }

    // ==================== 执行 ====================

    public Map<String, Object> run(String userId, String workspaceId, String id) {
        workspaceService.requireManager(userId, workspaceId);
        Map<String, Object> row = findRuleRow(workspaceId, id);
        if (!truthy(row.get("enabled"))) {
            throw AppException.badRequest("规则未启用；请先试运行确认命中范围，再启用后执行");
        }
        return executeRule(workspaceId, toRule(row), LocalDate.now());
    }

    @Scheduled(cron = "${app.ai.automation-cron:0 30 * * * *}")
    public void scheduledRun() {
        List<String> workspaceIds;
        try {
            workspaceIds = jdbc.queryForList(
                    "select distinct workspace_id from ai_automation_rule where enabled = 1", String.class);
        } catch (RuntimeException e) {
            log.warn("AI 自动化规则：读取待执行规则失败", e);
            return;
        }
        for (String wsId : workspaceIds) {
            runWorkspace(wsId);
        }
    }

    /** 对某个空间执行全部已启用规则，供定时任务与验证调用。 */
    public int runWorkspace(String workspaceId) {
        if (workspaceId == null) {
            return 0;
        }
        List<Map<String, Object>> rows;
        try {
            rows = jdbc.queryForList(
                    "select a.*, r.name as project_name from ai_automation_rule a left join requirement r on r.id = a.project_id "
                            + "where a.workspace_id = ? and a.enabled = 1", workspaceId);
        } catch (RuntimeException e) {
            log.warn("AI 自动化规则：读取空间 {} 规则失败", workspaceId, e);
            return 0;
        }
        int ran = 0;
        for (Map<String, Object> row : rows) {
            try {
                Rule rule = toRule(row);
                synchronized (lockOf(workspaceId + ":" + rule.id)) {
                    executeRule(workspaceId, rule, LocalDate.now());
                }
                ran++;
            } catch (RuntimeException e) {
                log.warn("AI 自动化规则执行失败：workspace={} rule={}", workspaceId, row.get("id"), e);
                markRun(workspaceId, str(row.get("id"), ""), "failed", cut("执行异常：" + e.getMessage(), 480));
            }
        }
        return ran;
    }

    private Object lockOf(String key) {
        return locks.computeIfAbsent(key, k -> new Object());
    }

    private Map<String, Object> executeRule(String workspaceId, Rule rule, LocalDate today) {
        synchronized (lockOf(workspaceId + ":" + rule.id)) {
            List<Match> matches = collectMatches(workspaceId, rule, today);
            Map<String, Object> out = new LinkedHashMap<String, Object>();
            out.put("ruleId", rule.id);
            out.put("name", rule.name);
            out.put("matchedCount", matches.size());
            if (matches.isEmpty()) {
                String summary = "没有命中任何事项";
                markRun(workspaceId, rule.id, "no_match", summary);
                out.put("status", "no_match");
                out.put("summary", summary);
                out.put("notified", 0);
                out.put("skipped", 0);
                out.put("failed", 0);
                out.put("muted", 0);
                return out;
            }
            Map<String, List<Match>> byRecipient = new LinkedHashMap<String, List<Match>>();
            for (Match m : matches) {
                List<Match> list = byRecipient.get(m.recipientUserId);
                if (list == null) {
                    list = new ArrayList<Match>();
                    byRecipient.put(m.recipientUserId, list);
                }
                list.add(m);
            }
            Map<String, String> names = usernameMap(matches);
            boolean allowInApp = allowInApp(workspaceId);
            int notified = 0, skipped = 0, failed = 0, muted = 0;
            String dedupeKey = "ai_auto:" + rule.id;
            for (Map.Entry<String, List<Match>> e : byRecipient.entrySet()) {
                String uid = e.getKey();
                List<Match> mine = e.getValue();
                if (!reachable(uid)) {
                    muted++;
                    continue;
                }
                if (!automationSettings.claim(workspaceId, dedupeKey, "u:" + uid, today)) {
                    skipped++;
                    continue;
                }
                String name = names.get(uid);
                String title = rule.templateName + "：" + mine.size() + " 项待处理";
                boolean delivered = notificationEvents.notifySummary(uid, workspaceId,
                        UserNotificationPreferenceService.DAILY_DIGEST, "automation_rule", title,
                        notificationBody(rule, mine, name), "mywork", workspaceId, allowInApp);
                if (delivered) {
                    notified++;
                } else {
                    failed++;
                    automationSettings.release(workspaceId, dedupeKey, "u:" + uid, today);
                }
            }
            String summary = "命中 " + matches.size() + " 项，提醒 " + notified + " 人"
                    + (skipped > 0 ? "，" + skipped + " 人今日已提醒" : "")
                    + (muted > 0 ? "，" + muted + " 人已关闭汇总通知" : "")
                    + (failed > 0 ? "，" + failed + " 人投递失败待重试" : "");
            String status = notified > 0 ? "sent" : (failed > 0 ? "failed" : "skipped");
            markRun(workspaceId, rule.id, status, summary);
            out.put("status", status);
            out.put("summary", summary);
            out.put("notified", notified);
            out.put("skipped", skipped);
            out.put("failed", failed);
            out.put("muted", muted);
            out.put("recipientCount", byRecipient.size());
            return out;
        }
    }

    private String notificationBody(Rule rule, List<Match> mine, String recipientName) {
        StringBuilder sb = new StringBuilder();
        sb.append(rule.templateName).append("：");
        if (recipientName != null) {
            sb.append(recipientName).append(" ").append(mine.size()).append(" 项待处理：");
        } else {
            sb.append(mine.size()).append(" 项待处理：");
        }
        int n = Math.min(mine.size(), 5);
        for (int i = 0; i < n; i++) {
            Match m = mine.get(i);
            sb.append("\n· ").append(Texts.cut(m.itemTitle, 60)).append("（").append(m.detail).append("）");
        }
        if (mine.size() > n) {
            sb.append("\n…等共 ").append(mine.size()).append(" 项");
        }
        sb.append("\n到「我的工作」查看并处理。");
        return sb.toString();
    }

    private void markRun(String workspaceId, String ruleId, String status, String summary) {
        try {
            jdbc.update("update ai_automation_rule set last_run_at = ?, last_status = ?, last_summary = ?, updated_at = ? "
                            + "where workspace_id = ? and id = ?",
                    Timestamp.valueOf(LocalDateTime.now()), status, cut(summary, 480),
                    Timestamp.valueOf(LocalDateTime.now()), workspaceId, ruleId);
        } catch (RuntimeException ignored) {
            /* 执行结果只是诊断信息，写失败不影响规则本身 */
        }
    }

    // ==================== 规则求值 ====================

    private static final class Rule {
        String id;
        String name;
        String templateKey;
        String templateName;
        String projectId;
        Map<String, Object> params;
    }

    private static final class Match {
        String recipientUserId;
        String itemType;
        String itemId;
        String itemTitle;
        String projectId;
        String projectName;
        String detail;
        String href;
    }

    private Rule toRule(Map<String, Object> row) {
        Rule r = new Rule();
        r.id = str(row.get("id"), "");
        r.name = str(row.get("name"), "");
        r.templateKey = str(row.get("template_key"), "");
        TemplateDef t = TEMPLATE_BY_KEY.get(r.templateKey);
        r.templateName = t == null ? r.templateKey : t.name;
        r.projectId = str(row.get("project_id"), null);
        r.params = t == null ? Collections.<String, Object>emptyMap()
                : readParams(t, str(row.get("params_json"), null));
        return r;
    }

    private List<Match> collectMatches(String workspaceId, Rule rule, LocalDate today) {
        String key = rule.templateKey;
        if (T_OVERDUE.equals(key)) {
            return overdueMatches(workspaceId, rule, today);
        }
        if (T_REVIEW_STALE.equals(key)) {
            return reviewStaleMatches(workspaceId, rule);
        }
        if (T_BLOCKED.equals(key)) {
            return blockedMatches(workspaceId, rule);
        }
        if (T_DEFECT_DENSITY.equals(key)) {
            return defectDensityMatches(workspaceId, rule);
        }
        if (T_VERSION_RISK.equals(key)) {
            return versionRiskMatches(workspaceId, rule, today);
        }
        return Collections.emptyList();
    }

    private List<Match> overdueMatches(String workspaceId, Rule rule, LocalDate today) {
        int days = intParam(rule.params, "days", 3);
        LocalDate cutoff = today.minusDays(Math.max(0, days - 1));
        List<Object> args = new ArrayList<Object>();
        args.add(workspaceId);
        args.add(cutoff);
        String sql = "select t.id, t.title, t.req_id, t.due_date, t.owner_user_id, r.name as project_name "
                + "from task t left join requirement r on r.id = t.req_id "
                + "where t.workspace_id = ? and t.deleted_at is null and t.completed_at is null "
                + "and t.canceled_at is null and t.due_date is not null and t.due_date < ? "
                + "and t.owner_user_id is not null";
        if (rule.projectId != null) {
            sql += " and t.req_id = ?";
            args.add(rule.projectId);
        }
        sql += " order by t.due_date asc limit " + MAX_MATCH_ROWS;
        List<Map<String, Object>> rows = jdbc.queryForList(sql, args.toArray());
        List<Match> out = new ArrayList<Match>();
        for (Map<String, Object> r : rows) {
            String uid = str(r.get("owner_user_id"), null);
            String pid = str(r.get("req_id"), null);
            if (uid == null || !canView(workspaceId, uid, pid)) {
                continue;
            }
            LocalDate due = localDate(r.get("due_date"));
            long overdue = due == null ? days : Math.max(days, ChronoUnit.DAYS.between(due, today));
            Match m = new Match();
            m.recipientUserId = uid;
            m.itemType = "task";
            m.itemId = str(r.get("id"), "");
            m.itemTitle = str(r.get("title"), "未命名工作项");
            m.projectId = pid;
            m.projectName = str(r.get("project_name"), null);
            m.detail = "已逾期 " + overdue + " 天";
            m.href = "#/board?task=" + m.itemId;
            out.add(m);
        }
        return out;
    }

    private List<Match> reviewStaleMatches(String workspaceId, Rule rule) {
        int days = intParam(rule.params, "days", 2);
        LocalDateTime cutoff = LocalDateTime.now().minusDays(Math.max(1, days));
        List<Object> args = new ArrayList<Object>();
        args.add(workspaceId);
        args.add(Timestamp.valueOf(cutoff));
        String sql = "select d.id, d.title, d.req_id, d.updated_at, d.reviewer_user_id, d.created_by, r.name as project_name "
                + "from demand d left join requirement r on r.id = d.req_id "
                + "where d.workspace_id = ? and d.deleted_at is null and d.status = 'review' and d.updated_at < ?";
        if (rule.projectId != null) {
            sql += " and d.req_id = ?";
            args.add(rule.projectId);
        }
        sql += " order by d.updated_at asc limit " + MAX_MATCH_ROWS;
        List<Map<String, Object>> rows = jdbc.queryForList(sql, args.toArray());
        List<Match> out = new ArrayList<Match>();
        for (Map<String, Object> r : rows) {
            String uid = str(r.get("reviewer_user_id"), null);
            if (uid == null) {
                uid = str(r.get("created_by"), null);
            }
            String pid = str(r.get("req_id"), null);
            if (uid == null || !canView(workspaceId, uid, pid)) {
                continue;
            }
            LocalDateTime updated = localDateTime(r.get("updated_at"));
            long stale = updated == null ? days : Math.max(days, ChronoUnit.DAYS.between(updated, LocalDateTime.now()));
            Match m = new Match();
            m.recipientUserId = uid;
            m.itemType = "demand";
            m.itemId = str(r.get("id"), "");
            m.itemTitle = str(r.get("title"), "未命名需求");
            m.projectId = pid;
            m.projectName = str(r.get("project_name"), null);
            m.detail = "待评审已 " + stale + " 天";
            m.href = "#/demands?demand=" + m.itemId;
            out.add(m);
        }
        return out;
    }

    private List<Match> blockedMatches(String workspaceId, Rule rule) {
        int days = intParam(rule.params, "days", 1);
        LocalDateTime cutoff = LocalDateTime.now().minusDays(Math.max(1, days));
        List<Object> args = new ArrayList<Object>();
        args.add(workspaceId);
        args.add(Timestamp.valueOf(cutoff));
        String sql = "select t.id, t.title, t.req_id, t.updated_at, t.owner_user_id, t.blocked_reason, r.name as project_name "
                + "from task t left join requirement r on r.id = t.req_id "
                + "where t.workspace_id = ? and t.deleted_at is null and t.completed_at is null "
                + "and t.canceled_at is null and t.is_blocked = 1 and t.updated_at < ? and t.owner_user_id is not null";
        if (rule.projectId != null) {
            sql += " and t.req_id = ?";
            args.add(rule.projectId);
        }
        sql += " order by t.updated_at asc limit " + MAX_MATCH_ROWS;
        List<Map<String, Object>> rows = jdbc.queryForList(sql, args.toArray());
        List<Match> out = new ArrayList<Match>();
        for (Map<String, Object> r : rows) {
            String uid = str(r.get("owner_user_id"), null);
            String pid = str(r.get("req_id"), null);
            if (uid == null || !canView(workspaceId, uid, pid)) {
                continue;
            }
            LocalDateTime updated = localDateTime(r.get("updated_at"));
            long blocked = updated == null ? days : Math.max(days, ChronoUnit.DAYS.between(updated, LocalDateTime.now()));
            String reason = trim(r.get("blocked_reason"));
            Match m = new Match();
            m.recipientUserId = uid;
            m.itemType = "task";
            m.itemId = str(r.get("id"), "");
            m.itemTitle = str(r.get("title"), "未命名工作项");
            m.projectId = pid;
            m.projectName = str(r.get("project_name"), null);
            m.detail = "已阻塞 " + blocked + " 天" + (reason == null ? "" : "：" + Texts.cut(reason, 40));
            m.href = "#/board?task=" + m.itemId;
            out.add(m);
        }
        return out;
    }

    private List<Match> defectDensityMatches(String workspaceId, Rule rule) {
        int minCount = intParam(rule.params, "minCount", 3);
        int growthPct = intParam(rule.params, "growthPct", 50);
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime recentStart = now.minusDays(7);
        LocalDateTime prevStart = now.minusDays(14);
        List<Map<String, Object>> projects;
        if (rule.projectId != null) {
            projects = jdbc.queryForList(
                    "select id, name, owner_user_id from requirement where workspace_id = ? and id = ?",
                    workspaceId, rule.projectId);
        } else {
            projects = jdbc.queryForList(
                    "select id, name, owner_user_id from requirement where workspace_id = ? and owner_user_id is not null "
                            + "order by id", workspaceId);
        }
        List<Match> out = new ArrayList<Match>();
        for (Map<String, Object> p : projects) {
            String pid = str(p.get("id"), null);
            String uid = str(p.get("owner_user_id"), null);
            if (pid == null || uid == null || !canView(workspaceId, uid, pid)) {
                continue;
            }
            int recent = bugCount(workspaceId, pid, Timestamp.valueOf(recentStart), Timestamp.valueOf(now));
            if (recent < minCount) {
                continue;
            }
            int prev = bugCount(workspaceId, pid, Timestamp.valueOf(prevStart), Timestamp.valueOf(recentStart));
            int growth = prev == 0 ? 100 : (int) Math.round((recent - prev) * 100.0 / prev);
            if (growth < growthPct) {
                continue;
            }
            Match m = new Match();
            m.recipientUserId = uid;
            m.itemType = "project";
            m.itemId = pid;
            m.itemTitle = str(p.get("name"), "未命名项目");
            m.projectId = pid;
            m.projectName = m.itemTitle;
            m.detail = "近 7 天新增缺陷 " + recent + " 个，前 7 天 " + prev + " 个，增长 " + growth + "%";
            m.href = "#/risks";
            out.add(m);
        }
        return out;
    }

    private int bugCount(String workspaceId, String projectId, Timestamp from, Timestamp to) {
        Integer n = jdbc.queryForObject(
                "select count(*) from task where workspace_id = ? and req_id = ? and item_type = 'bug' "
                        + "and deleted_at is null and created_at >= ? and created_at < ?",
                Integer.class, workspaceId, projectId, from, to);
        return n == null ? 0 : n;
    }

    private List<Match> versionRiskMatches(String workspaceId, Rule rule, LocalDate today) {
        int days = intParam(rule.params, "days", 7);
        LocalDate upper = today.plusDays(Math.max(1, days));
        List<Object> args = new ArrayList<Object>();
        args.add(workspaceId);
        args.add(upper);
        String sql = "select v.id, v.name, v.req_id, v.target_date, v.status, v.workspace_id, r.name as project_name, "
                + "r.owner_user_id as owner_user_id, v.workspace_id as ws_id "
                + "from project_version v left join requirement r on r.id = v.req_id "
                + "where v.workspace_id = ? and v.status in ('planned', 'active') and v.target_date is not null "
                + "and v.target_date <= ?";
        if (rule.projectId != null) {
            sql += " and v.req_id = ?";
            args.add(rule.projectId);
        }
        sql += " order by v.target_date asc limit 200";
        List<Map<String, Object>> rows = jdbc.queryForList(sql, args.toArray());
        List<Match> out = new ArrayList<Match>();
        for (Map<String, Object> r : rows) {
            String pid = str(r.get("req_id"), null);
            String uid = str(r.get("owner_user_id"), null);
            if (uid == null || !canView(workspaceId, uid, pid)) {
                continue;
            }
            String vid = str(r.get("id"), "");
            int risky = riskyTaskCount(workspaceId, vid);
            if (risky <= 0) {
                continue;
            }
            LocalDate target = localDate(r.get("target_date"));
            long diff = target == null ? 0 : ChronoUnit.DAYS.between(today, target);
            String when = diff > 0 ? "还有 " + diff + " 天到期"
                    : diff == 0 ? "今天到期" : "已超过目标日期 " + (-diff) + " 天";
            Match m = new Match();
            m.recipientUserId = uid;
            m.itemType = "version";
            m.itemId = vid;
            m.itemTitle = str(r.get("name"), "未命名版本");
            m.projectId = pid;
            m.projectName = str(r.get("project_name"), null);
            m.detail = "版本" + when + "，仍有 " + risky + " 项高优 / 阻塞工作项未完成";
            m.href = "#/phase?versionId=" + vid;
            out.add(m);
        }
        return out;
    }

    private int riskyTaskCount(String workspaceId, String versionId) {
        Integer n = jdbc.queryForObject(
                "select count(*) from task t join version_task vt on vt.workspace_id = t.workspace_id and vt.task_id = t.id "
                        + "where vt.workspace_id = ? and vt.version_id = ? and t.deleted_at is null "
                        + "and t.completed_at is null and (t.board_column is null or t.board_column not in ('done', 'canceled')) "
                        + "and (t.priority in ('P0', 'P1') or t.is_blocked = 1 "
                        + "or (t.item_type = 'bug' and t.severity in ('blocker', 'critical')))",
                Integer.class, workspaceId, versionId);
        return n == null ? 0 : n;
    }

    // ==================== 通知与辅助 ====================

    private boolean canView(String workspaceId, String userId, String projectId) {
        try {
            return projectAccess.canView(workspaceId, userId, projectId);
        } catch (RuntimeException e) {
            return false;
        }
    }

    private boolean reachable(String userId) {
        try {
            NotificationPreferenceItem pref = preferences.get(userId, UserNotificationPreferenceService.DAILY_DIGEST);
            return Boolean.TRUE.equals(pref.getInApp()) || Boolean.TRUE.equals(pref.getEmail());
        } catch (Exception e) {
            return true;
        }
    }

    private boolean allowInApp(String workspaceId) {
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select notify_in_app_enabled from workspace where id = ?", workspaceId);
            if (!rows.isEmpty()) {
                Object v = rows.get(0).get("notify_in_app_enabled");
                if (v instanceof Boolean) {
                    return (Boolean) v;
                }
                if (v instanceof Number) {
                    return ((Number) v).intValue() != 0;
                }
            }
        } catch (RuntimeException ignored) {
            /* 取不到空间开关时沿用默认开启站内通知 */
        }
        return true;
    }

    private Map<String, String> usernameMap(List<Match> matches) {
        Map<String, String> out = new HashMap<String, String>();
        if (matches == null || matches.isEmpty()) {
            return out;
        }
        Set<String> ids = new LinkedHashSet<String>();
        for (Match m : matches) {
            ids.add(m.recipientUserId);
        }
        try {
            for (String uid : ids) {
                List<Map<String, Object>> rows = jdbc.queryForList(
                        "select username from app_user where id = ?", uid);
                if (!rows.isEmpty()) {
                    String name = str(rows.get(0).get("username"), null);
                    if (name != null) {
                        out.put(uid, name);
                    }
                }
            }
        } catch (RuntimeException ignored) {
            /* 用户名只用于展示与通知标题 */
        }
        return out;
    }

    private Map<String, Object> matchView(Match m, Map<String, String> names) {
        Map<String, Object> row = new LinkedHashMap<String, Object>();
        row.put("itemType", m.itemType);
        row.put("itemId", m.itemId);
        row.put("title", m.itemTitle);
        row.put("projectId", m.projectId);
        row.put("projectName", m.projectName);
        row.put("detail", m.detail);
        row.put("href", m.href);
        row.put("recipientUserId", m.recipientUserId);
        row.put("recipientName", names.get(m.recipientUserId));
        return row;
    }

    private String usernameOf(String userId) {
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select username from app_user where id = ?", userId);
            return rows.isEmpty() ? null : str(rows.get(0).get("username"), null);
        } catch (RuntimeException e) {
            return null;
        }
    }

    // ==================== 参数解析与校验 ====================

    private Map<String, Object> sanitizeParams(TemplateDef template, Map<String, Object> raw,
                                               Map<String, Object> inferred, boolean strict) {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        for (ParamDef p : template.params) {
            Object value = raw != null && raw.containsKey(p.key) ? raw.get(p.key)
                    : (inferred != null && inferred.containsKey(p.key) ? inferred.get(p.key) : null);
            int v;
            if (value == null) {
                v = p.def;
            } else if (value instanceof Number) {
                v = ((Number) value).intValue();
            } else {
                try {
                    v = Integer.parseInt(String.valueOf(value).trim());
                } catch (NumberFormatException e) {
                    if (strict) {
                        throw AppException.badRequest("参数「" + p.label + "」必须是整数");
                    }
                    v = p.def;
                }
            }
            if (v < p.min || v > p.max) {
                if (strict) {
                    throw AppException.badRequest("参数「" + p.label + "」需要在 " + p.min + "–" + p.max + " 之间");
                }
                v = Math.max(p.min, Math.min(p.max, v));
            }
            out.put(p.key, Integer.valueOf(v));
        }
        return out;
    }

    private Map<String, Object> readParams(TemplateDef template, String json) {
        Map<String, Object> raw = null;
        if (json != null && !json.trim().isEmpty()) {
            try {
                @SuppressWarnings("unchecked")
                Map<String, Object> parsed = om.readValue(json, Map.class);
                raw = parsed;
            } catch (Exception ignored) {
                raw = null;
            }
        }
        return sanitizeParams(template, raw, null, false);
    }

    private String jsonText(Object value) {
        try {
            return om.writeValueAsString(value);
        } catch (Exception e) {
            return "{}";
        }
    }

    private static int intParam(Map<String, Object> params, String key, int def) {
        if (params == null) {
            return def;
        }
        Object v = params.get(key);
        if (v instanceof Number) {
            return ((Number) v).intValue();
        }
        try {
            return v == null ? def : Integer.parseInt(String.valueOf(v));
        } catch (NumberFormatException e) {
            return def;
        }
    }

    // ==================== 通用工具 ====================

    private static boolean truthy(Object o) {
        if (o instanceof Boolean) {
            return (Boolean) o;
        }
        if (o instanceof Number) {
            return ((Number) o).intValue() != 0;
        }
        String s = o == null ? "" : String.valueOf(o).trim();
        return "1".equals(s) || "true".equalsIgnoreCase(s);
    }

    private static String trim(Object o) {
        if (o == null) {
            return null;
        }
        String s = String.valueOf(o).trim();
        return s.isEmpty() ? null : s;
    }

    private static String cut(String s, int max) {
        if (s == null) {
            return null;
        }
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static String str(Object o, String def) {
        return o == null ? def : String.valueOf(o);
    }

    private static LocalDate localDate(Object o) {
        if (o == null) {
            return null;
        }
        if (o instanceof java.sql.Date) {
            return ((java.sql.Date) o).toLocalDate();
        }
        if (o instanceof LocalDate) {
            return (LocalDate) o;
        }
        if (o instanceof Timestamp) {
            return ((Timestamp) o).toLocalDateTime().toLocalDate();
        }
        try {
            return LocalDate.parse(String.valueOf(o).length() >= 10
                    ? String.valueOf(o).substring(0, 10) : String.valueOf(o));
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static LocalDateTime localDateTime(Object o) {
        if (o == null) {
            return null;
        }
        if (o instanceof Timestamp) {
            return ((Timestamp) o).toLocalDateTime();
        }
        if (o instanceof LocalDateTime) {
            return (LocalDateTime) o;
        }
        try {
            String s = String.valueOf(o).replace(' ', 'T');
            return LocalDateTime.parse(s.length() > 19 ? s.substring(0, 19) : s);
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static String dt(Object o) {
        if (o == null) {
            return null;
        }
        LocalDateTime t = localDateTime(o);
        return t == null ? String.valueOf(o) : t.format(DT);
    }
}

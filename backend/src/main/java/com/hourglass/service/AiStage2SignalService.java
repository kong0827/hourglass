package com.hourglass.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.temporal.IsoFields;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * AI 阶段 2 派生事件扫描：把截止/逾期、阻塞依赖、评审停留、缺陷密度上升、版本就绪变化
 * 转成与业务事件同一口径的 AiAgentBusinessEvent，交给现有触发器处理。
 *
 * <p>每个项目每个事件每天（缺陷密度按自然周）最多投递一次，避免重复触发与告警风暴。
 */
@Service
public class AiStage2SignalService {

    private static final Logger log = LoggerFactory.getLogger(AiStage2SignalService.class);
    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    public static final String EV_TASK_OVERDUE = "task.overdue";
    public static final String EV_TASK_BLOCKED = "task.blocked";
    public static final String EV_DEMAND_REVIEW_STALE = "demand.review_stale";
    public static final String EV_DEFECT_DENSITY_UP = "defect.density_up";
    public static final String EV_VERSION_READINESS = "version.readiness_changed";

    private final JdbcTemplate jdbc;
    private final AutomationSettingsService automationSettings;
    private final ApplicationEventPublisher publisher;

    public AiStage2SignalService(JdbcTemplate jdbc, AutomationSettingsService automationSettings,
                                 ApplicationEventPublisher publisher) {
        this.jdbc = jdbc;
        this.automationSettings = automationSettings;
        this.publisher = publisher;
    }

    @Scheduled(cron = "${app.ai.signal-cron:0 20 * * * *}")
    public void scheduledScan() {
        try {
            Map<String, Object> res = scan(LocalDateTime.now(ZONE));
            if (intVal(res.get("published")) > 0) {
                log.info("AI 派生事件扫描：发布 {} 条，检查项目 {} 个", res.get("published"), res.get("projects"));
            }
        } catch (Exception e) {
            log.warn("AI 派生事件扫描异常", e);
        }
    }

    /** 扫描所有已配置对应事件触发器的项目；供定时任务与测试调用。 */
    public Map<String, Object> scan(LocalDateTime now) {
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        LocalDate today = now.toLocalDate();
        int projects = 0;
        int published = 0;
        int[] counts = new int[5];
        String[] types = new String[]{EV_TASK_OVERDUE, EV_TASK_BLOCKED, EV_DEMAND_REVIEW_STALE,
                EV_DEFECT_DENSITY_UP, EV_VERSION_READINESS};
        for (int i = 0; i < types.length; i++) {
            final String type = types[i];
            List<Map<String, Object>> targets;
            try {
                targets = jdbc.queryForList(
                        "select distinct workspace_id, project_id from ai_agent_trigger "
                                + "where enabled = 1 and trigger_type = 'event' and event_type = ? "
                                + "and project_id is not null and project_id <> ''", type);
            } catch (Exception e) {
                log.warn("读取派生事件触发器失败：type={}", type, e);
                continue;
            }
            if (targets.isEmpty()) {
                continue;
            }
            projects += targets.size();
            for (Map<String, Object> t : targets) {
                String ws = String.valueOf(t.get("workspace_id"));
                String pid = String.valueOf(t.get("project_id"));
                try {
                    if (fire(type, ws, pid, today, now)) {
                        published++;
                        counts[i]++;
                    }
                } catch (Exception e) {
                    log.warn("派生事件检查失败：type={} workspace={} project={}", type, ws, pid, e);
                }
            }
        }
        res.put("projects", projects);
        res.put("published", published);
        res.put("counts", counts);
        return res;
    }

    private boolean fire(String type, String workspaceId, String projectId, LocalDate today, LocalDateTime now) {
        if (EV_TASK_OVERDUE.equals(type)) {
            int n = count("select count(*) from task where workspace_id = ? and req_id = ? and deleted_at is null "
                    + "and completed_at is null and canceled_at is null and due_date is not null and due_date < ?",
                    workspaceId, projectId, today);
            if (n <= 0) {
                return false;
            }
            return publishOnce("ai_sig_overdue", workspaceId, projectId, "p:" + projectId, today, type);
        }
        if (EV_TASK_BLOCKED.equals(type)) {
            int n = count("select count(*) from task where workspace_id = ? and req_id = ? and deleted_at is null "
                    + "and completed_at is null and canceled_at is null and is_blocked = 1", workspaceId, projectId);
            if (n <= 0) {
                return false;
            }
            return publishOnce("ai_sig_blocked", workspaceId, projectId, "p:" + projectId, today, type);
        }
        if (EV_DEMAND_REVIEW_STALE.equals(type)) {
            int n = count("select count(*) from demand where workspace_id = ? and req_id = ? and deleted_at is null "
                    + "and status = 'review' and updated_at <= ?", workspaceId, projectId, now.minusDays(2));
            if (n <= 0) {
                return false;
            }
            return publishOnce("ai_sig_review", workspaceId, projectId, "p:" + projectId, today, type);
        }
        if (EV_DEFECT_DENSITY_UP.equals(type)) {
            LocalDate weekAgo = today.minusDays(7);
            LocalDate twoWeeksAgo = today.minusDays(14);
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select coalesce(sum(case when created_at >= ? then 1 else 0 end),0) recent, "
                            + "coalesce(sum(case when created_at >= ? and created_at < ? then 1 else 0 end),0) prev "
                            + "from task where workspace_id = ? and req_id = ? and item_type = 'bug' "
                            + "and deleted_at is null and created_at >= ?",
                    weekAgo.atStartOfDay(), twoWeeksAgo.atStartOfDay(), weekAgo.atStartOfDay(),
                    workspaceId, projectId, twoWeeksAgo.atStartOfDay());
            int recent = rows.isEmpty() ? 0 : intVal(rows.get(0).get("recent"));
            int prev = rows.isEmpty() ? 0 : intVal(rows.get(0).get("prev"));
            if (recent < 3 || recent <= prev) {
                return false;
            }
            LocalDate monday = today.with(DayOfWeek.MONDAY);
            String week = today.get(IsoFields.WEEK_BASED_YEAR) + "-W"
                    + String.format("%02d", today.get(IsoFields.WEEK_OF_WEEK_BASED_YEAR));
            return publishOnce("ai_sig_defect", workspaceId, projectId, "p:" + projectId + ":W" + week, monday, type);
        }
        if (EV_VERSION_READINESS.equals(type)) {
            int n = count("select count(*) from project_version v where v.workspace_id = ? and v.req_id = ? "
                    + "and v.status = 'active' and v.target_date is not null and v.target_date <= ? "
                    + "and exists (select 1 from version_task vt join task t on t.id = vt.task_id and t.workspace_id = vt.workspace_id "
                    + "where vt.workspace_id = v.workspace_id and vt.version_id = v.id and t.deleted_at is null "
                    + "and t.completed_at is null and t.canceled_at is null and (t.is_blocked = 1 "
                    + "or (t.due_date is not null and t.due_date < ?) "
                    + "or (t.item_type = 'bug' and t.severity in ('blocker','critical'))))",
                    workspaceId, projectId, today.plusDays(14), today);
            if (n <= 0) {
                return false;
            }
            return publishOnce("ai_sig_ready", workspaceId, projectId, "p:" + projectId, today, type);
        }
        return false;
    }

    private boolean publishOnce(String ruleKey, String workspaceId, String projectId,
                                String targetKey, LocalDate runDate, String eventType) {
        if (!automationSettings.claim(workspaceId, ruleKey, targetKey, runDate)) {
            return false;
        }
        try {
            publisher.publishEvent(new AiAgentBusinessEvent(workspaceId, eventType, projectId));
            return true;
        } catch (Exception e) {
            automationSettings.release(workspaceId, ruleKey, targetKey, runDate);
            throw new RuntimeException(e);
        }
    }

    private int count(String sql, Object... args) {
        try {
            Integer n = jdbc.queryForObject(sql, Integer.class, args);
            return n == null ? 0 : n;
        } catch (Exception e) {
            return 0;
        }
    }

    private static int intVal(Object v) {
        if (v instanceof Number) {
            return ((Number) v).intValue();
        }
        try {
            return v == null ? 0 : Integer.parseInt(String.valueOf(v).trim());
        } catch (Exception e) {
            return 0;
        }
    }
}

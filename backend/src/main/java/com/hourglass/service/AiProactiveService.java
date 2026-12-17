package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Nos;
import com.hourglass.common.SimilarityText;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * AI 主动推荐（第一批）：对象页建议条、统一推荐关联条候选、缺陷修复后回归建议、版本页预检建议卡。
 *
 * <p>全部为只读规则计算（字面相似度 + 现有业务字段），不调用模型、不写库、不发通知；
 * 采纳、关联、创建验证任务都由前端在用户确认后调用既有业务接口完成。
 */
@Service
public class AiProactiveService {

    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    private static final DateTimeFormatter DT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final double LOW_CONFIDENCE = 0.6;
    private static final double LINK_THRESHOLD = 0.3;
    private static final double DUPLICATE_THRESHOLD = 0.55;
    private static final int SCAN_LIMIT = 200;
    private static final int MAX_LINK_ITEMS = 6;
    private static final int MAX_REGRESSION_CASES = 4;

    private final JdbcTemplate jdbc;
    private final ProjectAccessService projectAccess;

    public AiProactiveService(JdbcTemplate jdbc, ProjectAccessService projectAccess) {
        this.jdbc = jdbc;
        this.projectAccess = projectAccess;
    }

    // ==================== 对象页建议条：需求 ====================

    public Map<String, Object> demandSuggestions(String userId, String workspaceId, String demandId) {
        requireMember(workspaceId, userId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("objectType", "demand");
        out.put("objectId", demandId);
        out.put("found", Boolean.FALSE);
        out.put("suggestions", new ArrayList<Map<String, Object>>());
        String id = trim(demandId);
        Map<String, Object> d = id == null ? null : one(
                "select id, req_id, title, description, accept_text, status from demand "
                        + "where id = ? and workspace_id = ? and deleted_at is null", id, workspaceId);
        if (d == null) {
            return out;
        }
        String reqId = trim(str(d.get("req_id")));
        if (reqId != null && !projectAccess.canView(workspaceId, userId, reqId)) {
            return out;
        }
        out.put("reqId", reqId);
        String title = nz(str(d.get("title")));
        String desc = plainText(str(d.get("description"))) + " " + plainText(str(d.get("accept_text")));
        String normTitle = SimilarityText.normalize(title);
        String normDesc = SimilarityText.normalize(desc);
        List<Map<String, Object>> suggestions = new ArrayList<Map<String, Object>>();

        List<Map<String, Object>> tasks = reqId == null ? Collections.<Map<String, Object>>emptyList() : rows(
                "select id, item_no, title, description, demand_id from task where workspace_id = ? and req_id = ? "
                        + "and deleted_at is null and board_column <> 'canceled' "
                        + "and (demand_id is null or demand_id <> ?) order by updated_at desc limit 200",
                workspaceId, reqId, id);
        List<Map<String, Object>> docs = reqId == null ? Collections.<Map<String, Object>>emptyList() : rows(
                "select d.id, d.title, d.content_brief, d.content, d.req_id, d.visibility, d.owner_user_id, d.published_at "
                        + "from requirement_doc d "
                        + "where d.workspace_id = ? and d.deleted_at is null and (d.req_id = ? or d.req_id is null) "
                        + "and not exists (select 1 from demand_doc_link l where l.workspace_id = d.workspace_id "
                        + "and l.demand_id = ? and l.doc_id = d.id) order by d.updated_at desc limit 200",
                workspaceId, reqId, id);
        docs = visibleDocs(workspaceId, userId, docs);

        List<Scored> taskAll = scoreRows(tasks, normTitle, normDesc, title, desc, "标题与描述字面相似", 50);
        List<Scored> docAll = scoreRows(docs, normTitle, normDesc, title, desc, "标题与摘要字面重合", 50);
        List<Scored> taskHits = taskAll.size() > 3 ? taskAll.subList(0, 3) : taskAll;
        List<Scored> docHits = docAll.size() > 2 ? docAll.subList(0, 2) : docAll;
        if (!taskHits.isEmpty() || !docHits.isEmpty()) {
            int tn = taskAll.size();
            int dn = docAll.size();
            List<Map<String, Object>> taskItems = new ArrayList<Map<String, Object>>();
            for (Scored s : taskHits) {
                taskItems.add(s.item);
            }
            List<Map<String, Object>> docItems = new ArrayList<Map<String, Object>>();
            for (Scored s : docHits) {
                docItems.add(s.item);
            }
            Map<String, Object> sug = new LinkedHashMap<String, Object>();
            sug.put("key", "link");
            sug.put("type", "link");
            StringBuilder t = new StringBuilder("关联 ");
            t.append(tn + dn).append(" 个相关对象：");
            List<String> parts = new ArrayList<String>();
            if (tn > 0) parts.add(tn + " 个工作项");
            if (dn > 0) parts.add(dn + " 份文档");
            t.append(join(parts, "、"));
            sug.put("title", t.toString());
            List<String> basis = new ArrayList<String>();
            double best = 0;
            for (Scored s : taskHits) best = Math.max(best, s.score);
            for (Scored s : docHits) best = Math.max(best, s.score);
            if (best > 0) {
                basis.add("标题与描述字面重合 " + Math.round(best * 100) + "%");
            }
            List<String> match = new ArrayList<String>();
            if (tn > 0) match.add(tn + " 个工作项");
            if (dn > 0) match.add(dn + " 份文档");
            basis.add("同项目匹配 " + join(match, " · "));
            sug.put("basis", basis);
            sug.put("actionLabel", "查看并关联");
            sug.put("act", "demand.link");
            Map<String, Object> cand = new LinkedHashMap<String, Object>();
            cand.put("tasks", taskItems);
            cand.put("docs", docItems);
            sug.put("candidates", cand);
            suggestions.add(sug);
        }

        List<Map<String, Object>> others = reqId == null ? Collections.<Map<String, Object>>emptyList() : rows(
                "select id, demand_no, title, description, status from demand where workspace_id = ? and req_id = ? "
                        + "and deleted_at is null and id <> ? and status in ('review','pass','plan') "
                        + "order by updated_at desc limit 200", workspaceId, reqId, id);
        Scored dup = null;
        for (Map<String, Object> o : others) {
            String oTitle = nz(str(o.get("title")));
            if (oTitle.isEmpty() || normTitle.length() < 3) continue;
            double score = SimilarItemService.score(normTitle, normDesc, oTitle, str(o.get("description")));
            if (score >= DUPLICATE_THRESHOLD && (dup == null || score > dup.score)) {
                Map<String, Object> sug = new LinkedHashMap<String, Object>();
                sug.put("key", "duplicate");
                sug.put("type", "duplicate");
                sug.put("title", "与需求「" + cut(oTitle, 24) + "」可能重复");
                List<String> basis = new ArrayList<String>();
                basis.add("标题相似 " + Math.round(score * 100) + "%");
                basis.add("同一项目");
                sug.put("basis", basis);
                sug.put("actionLabel", "查看对比");
                sug.put("href", "#/demands?demand=" + str(o.get("id")));
                sug.put("targetId", str(o.get("id")));
                dup = new Scored(score, sug);
            }
        }
        if (dup != null && suggestions.size() < 2) {
            suggestions.add(dup.item);
        }
        out.put("suggestions", suggestions);
        out.put("found", Boolean.valueOf(!suggestions.isEmpty()));
        out.put("note", "建议只读生成；采纳前不写入任何关联");
        return out;
    }

    // ==================== 缺陷修复后：回归建议 ====================

    public Map<String, Object> defectSuggestions(String userId, String workspaceId, String taskId) {
        requireMember(workspaceId, userId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("objectType", "task");
        out.put("objectId", taskId);
        out.put("found", Boolean.FALSE);
        out.put("generatedAt", DT.format(LocalDateTime.now(ZONE)));
        String id = trim(taskId);
        Map<String, Object> t = id == null ? null : one(
                "select id, req_id, title, description, item_type, board_column, regression_status, demand_id, category_id "
                        + "from task where id = ? and workspace_id = ? and deleted_at is null", id, workspaceId);
        if (t == null) {
            return out;
        }
        String reqId = trim(str(t.get("req_id")));
        if (reqId != null && !projectAccess.canView(workspaceId, userId, reqId)) {
            return out;
        }
        out.put("reqId", reqId);
        String itemType = nz(str(t.get("item_type")));
        String regression = trim(str(t.get("regression_status")));
        if (!"bug".equals(itemType) || regression == null
                || !("pending".equals(regression) || "failed".equals(regression))) {
            return out;
        }
        String title = nz(str(t.get("title")));
        String desc = plainText(str(t.get("description")));
        String normTitle = SimilarityText.normalize(title);
        String normDesc = SimilarityText.normalize(desc);
        String demandId = trim(str(t.get("demand_id")));
        String categoryId = trim(str(t.get("category_id")));
        out.put("taskTitle", title);
        out.put("demandId", demandId);
        out.put("categoryId", categoryId);

        LinkedHashSet<String> linkedIds = new LinkedHashSet<String>();
        List<Map<String, Object>> linked = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> byBug = rows(
                "select c.id, c.case_no, c.title, c.priority, c.latest_status, c.module, c.module_id, c.demand_id "
                        + "from test_bug_link l join test_case c on c.id = l.case_id and c.workspace_id = l.workspace_id "
                        + "where l.workspace_id = ? and l.bug_task_id = ?", workspaceId, id);
        List<Map<String, Object>> byTask = rows(
                "select c.id, c.case_no, c.title, c.priority, c.latest_status, c.module, c.module_id, c.demand_id "
                        + "from test_case_task ct join test_case c on c.id = ct.case_id and c.workspace_id = ct.workspace_id "
                        + "where ct.workspace_id = ? and ct.task_id = ?", workspaceId, id);
        for (Map<String, Object> c : byBug) addLinked(linked, linkedIds, c);
        for (Map<String, Object> c : byTask) addLinked(linked, linkedIds, c);

        List<Map<String, Object>> all = reqId == null ? Collections.<Map<String, Object>>emptyList() : rows(
                "select id, case_no, title, priority, latest_status, module, module_id, demand_id from test_case "
                        + "where workspace_id = ? and req_id = ? order by case_no limit 300",
                workspaceId, reqId);
        List<Scored> related = new ArrayList<Scored>();
        if (!all.isEmpty()) {
            for (Map<String, Object> c : all) {
                String cid = trim(str(c.get("id")));
                if (cid == null || linkedIds.contains(cid)) continue;
                String cTitle = nz(str(c.get("title")));
                double titleSim = SimilarityText.titleScore(title, cTitle);
                boolean sameDemand = demandId != null && demandId.equals(trim(str(c.get("demand_id"))));
                boolean sameModule = (categoryId != null && categoryId.equals(trim(str(c.get("module_id")))))
                        || (categoryId != null && categoryId.equals(trim(str(c.get("module")))));
                boolean failed = "failed".equals(trim(str(c.get("latest_status"))));
                if (!sameDemand && !sameModule && titleSim < 0.3) continue;
                double score = titleSim + (sameDemand ? 0.35 : 0) + (sameModule ? 0.25 : 0) + (failed ? 0.1 : 0);
                String reason;
                if (sameDemand) {
                    reason = "同需求 · 关联需求用例";
                } else if (sameModule) {
                    reason = "同模块 · 建议回归确认";
                } else {
                    reason = "标题字面相似 " + Math.round(titleSim * 100) + "%";
                }
                Map<String, Object> row = new LinkedHashMap<String, Object>(c);
                row.put("reason", reason);
                row.put("sameDemand", Boolean.valueOf(sameDemand));
                row.put("sameModule", Boolean.valueOf(sameModule));
                related.add(new Scored(score, row));
            }
            Collections.sort(related, new Comparator<Scored>() {
                @Override
                public int compare(Scored a, Scored b) {
                    return Double.compare(b.score, a.score);
                }
            });
        }
        List<Map<String, Object>> cases = new ArrayList<Map<String, Object>>();
        int linkedN = 0;
        for (Map<String, Object> c : linked) {
            if (cases.size() >= MAX_REGRESSION_CASES) break;
            cases.add(regressionCase(c, "缺陷关联用例"));
            linkedN++;
        }
        int sameDemandN = 0;
        int sameModuleN = 0;
        for (Scored s : related) {
            if (cases.size() >= MAX_REGRESSION_CASES) break;
            boolean sd = Boolean.TRUE.equals(s.item.get("sameDemand"));
            boolean sm = Boolean.TRUE.equals(s.item.get("sameModule"));
            if (sd) sameDemandN++;
            if (sm) sameModuleN++;
            cases.add(regressionCase(s.item, str(s.item.get("reason"))));
        }
        int failedN = 0;
        for (Map<String, Object> c : cases) {
            if ("failed".equals(str(c.get("lastStatus")))) failedN++;
        }
        if (!cases.isEmpty()) {
            Map<String, Object> reg = new LinkedHashMap<String, Object>();
            reg.put("title", "建议回归这 " + cases.size() + " 条用例");
            List<String> basis = new ArrayList<String>();
            if (linkedN > 0) basis.add("缺陷关联 " + linkedN + " 条");
            if (sameDemandN > 0) basis.add("同需求 " + sameDemandN + " 条");
            if (sameModuleN > 0) basis.add("同模块 " + sameModuleN + " 条");
            if (failedN > 0) basis.add("上次失败 " + failedN + " 条");
            if (basis.isEmpty()) basis.add("标题与描述字面匹配");
            reg.put("basis", basis);
            reg.put("cases", cases);
            reg.put("actionLabel", "验证任务并关联（" + cases.size() + "）");
            out.put("regression", reg);
        }

        List<Map<String, Object>> bugs = reqId == null ? Collections.<Map<String, Object>>emptyList() : rows(
                "select id, item_no, title, description from task where workspace_id = ? and req_id = ? "
                        + "and item_type = 'bug' and deleted_at is null and id <> ? order by updated_at desc limit 150",
                workspaceId, reqId, id);
        Scored dup = null;
        for (Map<String, Object> b : bugs) {
            String bTitle = nz(str(b.get("title")));
            if (bTitle.isEmpty()) continue;
            double score = SimilarItemService.score(normTitle, normDesc, bTitle, str(b.get("description")));
            if (score >= DUPLICATE_THRESHOLD && (dup == null || score > dup.score)) {
                Map<String, Object> d = new LinkedHashMap<String, Object>();
                d.put("key", "duplicate");
                d.put("type", "duplicate");
                String no = Nos.workItem(toIntOrNull(b.get("item_no")));
                d.put("title", "可能与 " + (no.isEmpty() ? "" : no + " ") + "「" + cut(bTitle, 26) + "」重复");
                List<String> basis = new ArrayList<String>();
                basis.add("标题相似 " + Math.round(score * 100) + "%");
                basis.add("同一项目");
                d.put("basis", basis);
                d.put("actionLabel", "查看对比");
                d.put("href", "#/board?task=" + str(b.get("id")));
                Map<String, Object> target = new LinkedHashMap<String, Object>();
                target.put("id", str(b.get("id")));
                target.put("itemNo", no);
                target.put("title", bTitle);
                d.put("target", target);
                dup = new Scored(score, d);
            }
        }
        if (dup != null) {
            out.put("duplicate", dup.item);
        }
        out.put("found", Boolean.valueOf(out.containsKey("regression") || out.containsKey("duplicate")));
        out.put("note", "建议只读生成；创建验证任务需要你确认，不会自动回写缺陷状态");
        return out;
    }

    private void addLinked(List<Map<String, Object>> linked, Set<String> seen, Map<String, Object> c) {
        String cid = trim(str(c == null ? null : c.get("id")));
        if (cid == null || !seen.add(cid)) return;
        linked.add(c);
    }

    private Map<String, Object> regressionCase(Map<String, Object> c, String reason) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", str(c.get("id")));
        m.put("itemNo", Nos.testCase(toIntOrNull(c.get("case_no"))));
        m.put("title", nz(str(c.get("title"))));
        m.put("priority", trim(str(c.get("priority"))));
        String last = trim(str(c.get("latest_status")));
        m.put("lastStatus", last == null ? "" : last);
        m.put("lastStatusName", lastResultName(last));
        m.put("reason", reason == null ? "" : reason);
        m.put("selected", Boolean.TRUE);
        return m;
    }

    private static String lastResultName(String status) {
        if (status == null) return "从未执行";
        switch (status) {
            case "passed": return "上次通过";
            case "failed": return "上次失败";
            case "blocked": return "上次阻塞";
            case "skipped": return "上次跳过";
            default: return "从未执行";
        }
    }

    // ==================== 版本页：提测 / 发布前预检 ====================

    public Map<String, Object> versionPrecheck(String userId, String workspaceId, String versionId) {
        requireMember(workspaceId, userId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("found", Boolean.FALSE);
        out.put("versionId", versionId);
        out.put("items", new ArrayList<Map<String, Object>>());
        out.put("passedItems", new ArrayList<String>());
        out.put("actionable", Integer.valueOf(0));
        out.put("passed", Integer.valueOf(0));
        out.put("generatedAt", DT.format(LocalDateTime.now(ZONE)));
        String vid = trim(versionId);
        Map<String, Object> v = vid == null ? null : one(
                "select id, req_id, name, status, target_date from project_version where id = ? and workspace_id = ?",
                vid, workspaceId);
        if (v == null) {
            return out;
        }
        String reqId = trim(str(v.get("req_id")));
        List<String> coverage = versionCoverage(workspaceId, vid, reqId);
        boolean versionVisible = coverage.isEmpty()
                ? projectAccess.canView(workspaceId, userId, reqId)
                : projectAccess.canViewAny(workspaceId, userId, coverage);
        if (!versionVisible) {
            return out;
        }
        List<String> visibleProjects = new ArrayList<String>();
        for (String pid : coverage) {
            if (pid != null && projectAccess.canView(workspaceId, userId, pid)) {
                visibleProjects.add(pid);
            }
        }
        String versionName = nz(str(v.get("name")));
        out.put("reqId", reqId);
        out.put("versionName", versionName);
        out.put("found", Boolean.TRUE);

        List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
        List<String> passed = new ArrayList<String>();

        /* 1. 阻塞项（阻塞） */
        List<Map<String, Object>> blocked = visibleTasks(visibleProjects, rows(
                "select t.id, t.item_no, t.title, t.blocked_reason, t.owner, t.req_id from version_task vt "
                        + "join task t on t.id = vt.task_id and t.workspace_id = vt.workspace_id "
                        + "where vt.workspace_id = ? and vt.version_id = ? and t.deleted_at is null "
                        + "and t.canceled_at is null and t.completed_at is null and t.is_blocked = 1 "
                        + "order by t.updated_at asc limit 10", workspaceId, vid));
        if (blocked.isEmpty()) {
            passed.add("阻塞项：无");
        } else {
            Map<String, Object> top = blocked.get(0);
            String no = Nos.workItem(toIntOrNull(top.get("item_no")));
            String reason = trim(str(top.get("blocked_reason")));
            String basis = (no.isEmpty() ? "" : no + " ") + nz(str(top.get("title"))) + " 处于阻塞"
                    + (reason == null ? "" : "（" + cut(reason, 36) + "）");
            Map<String, Object> item = precheckItem("blocked", "blocker", "阻塞 " + blocked.size() + " 项",
                    basis, "查看阻塞项", "#/board?task=" + str(top.get("id")));
            items.add(item);
        }

        /* 2. 未关闭严重缺陷（阻塞） */
        List<Map<String, Object>> severe = visibleTasks(visibleProjects, rows(
                "select t.id, t.item_no, t.title, t.severity, t.req_id from version_task vt "
                        + "join task t on t.id = vt.task_id and t.workspace_id = vt.workspace_id "
                        + "where vt.workspace_id = ? and vt.version_id = ? and t.deleted_at is null "
                        + "and t.canceled_at is null and t.completed_at is null and t.item_type = 'bug' "
                        + "and t.severity in ('blocker','critical') order by t.updated_at desc limit 10",
                workspaceId, vid));
        if (severe.isEmpty()) {
            passed.add("严重缺陷：无未关闭");
        } else {
            Map<String, Object> top = severe.get(0);
            String no = Nos.workItem(toIntOrNull(top.get("item_no")));
            String sev = "blocker".equals(str(top.get("severity"))) ? "致命" : "严重";
            String basis = (no.isEmpty() ? "" : no + " ") + nz(str(top.get("title")))
                    + " · " + sev + " · 仍处于未关闭状态";
            Map<String, Object> item = precheckItem("severe_bug", "blocker",
                    "未关闭严重缺陷 " + severe.size() + " 个", basis, "查看缺陷",
                    "#/board?task=" + str(top.get("id")));
            items.add(item);
        }

        /* 3. 相关用例未执行（警告） */
        List<Map<String, Object>> plans = rows(
                "select id, name from test_plan where workspace_id = ? and version_id = ? "
                        + "order by created_at desc limit 5", workspaceId, vid);
        Map<String, Object> caseStat = null;
        String planId = null;
        String planName = null;
        if (!plans.isEmpty()) {
            planId = str(plans.get(0).get("id"));
            planName = nz(str(plans.get(0).get("name")));
            caseStat = one("select count(*) total, sum(case when pc.result is null or pc.result = '' then 1 else 0 end) unexec "
                    + "from test_plan_case pc where pc.plan_id = ?", planId);
        } else {
            if (visibleProjects.isEmpty()) {
                caseStat = new LinkedHashMap<String, Object>();
                caseStat.put("total", Integer.valueOf(0));
                caseStat.put("unexec", Integer.valueOf(0));
            } else {
                StringBuilder ph = new StringBuilder();
                for (int i = 0; i < visibleProjects.size(); i++) {
                    if (i > 0) ph.append(",");
                    ph.append("?");
                }
                Object[] qargs = new Object[2 + visibleProjects.size()];
                qargs[0] = workspaceId;
                qargs[1] = vid;
                for (int i = 0; i < visibleProjects.size(); i++) {
                    qargs[2 + i] = visibleProjects.get(i);
                }
                caseStat = one("select count(distinct c.id) total, count(distinct case when c.latest_status is null then c.id end) unexec "
                        + "from test_case c join test_case_task ct on ct.case_id = c.id and ct.workspace_id = c.workspace_id "
                        + "join task t on t.id = ct.task_id and t.workspace_id = ct.workspace_id "
                        + "join version_task vt on vt.task_id = t.id and vt.workspace_id = t.workspace_id "
                        + "where vt.workspace_id = ? and vt.version_id = ? "
                        + "and t.deleted_at is null and t.board_column <> 'canceled' "
                        + "and (t.req_id is null or t.req_id in (" + ph + "))", qargs);
            }
        }
        int caseTotal = toInt(caseStat == null ? null : caseStat.get("total"));
        int caseUnexec = toInt(caseStat == null ? null : caseStat.get("unexec"));
        if (caseTotal > 0) {
            if (caseUnexec > 0) {
                String basis = planName != null
                        ? "测试计划「" + planName + "」共 " + caseTotal + " 条；其中 " + caseUnexec + " 条尚未执行。"
                        : "版本关联用例共 " + caseTotal + " 条；其中 " + caseUnexec + " 条尚未执行。";
                Map<String, Object> item = precheckItem("cases", "warning",
                        "相关用例 " + caseUnexec + " 条未执行", basis,
                        planId != null ? "查看回归建议" : "查看用例",
                        planId != null ? "#/testcases?plan=" + planId : "#/testcases");
                if (planId != null) {
                    item.put("act", "version.cases");
                    item.put("targetId", planId);
                }
                items.add(item);
            } else {
                passed.add(planName != null ? "用例执行：计划「" + planName + "」" + caseTotal + " 条已执行"
                        : "用例执行：" + caseTotal + " 条已执行");
            }
        }

        /* 4. 未关联工作项（警告）：与版本内工作项标题字面相近，尚未绑定版本 */
        if (reqId != null && !visibleProjects.isEmpty()) {
            List<Map<String, Object>> bound = visibleTasks(visibleProjects, rows(
                    "select t.id, t.item_no, t.title, t.req_id from version_task vt "
                            + "join task t on t.id = vt.task_id and t.workspace_id = vt.workspace_id "
                            + "where vt.workspace_id = ? and vt.version_id = ? and t.deleted_at is null "
                            + "and t.board_column <> 'canceled' limit 300", workspaceId, vid));
            Set<String> boundIds = new HashSet<String>();
            for (Map<String, Object> b : bound) boundIds.add(str(b.get("id")));
            if (!bound.isEmpty()) {
                StringBuilder ph = new StringBuilder();
                for (int i = 0; i < visibleProjects.size(); i++) {
                    if (i > 0) ph.append(",");
                    ph.append("?");
                }
                /* 占位顺序：workspace_id、not in (workspace_id, version_id)、req_id in (...) */
                Object[] args = new Object[3 + visibleProjects.size()];
                args[0] = workspaceId;
                args[1] = workspaceId;
                args[2] = vid;
                for (int i = 0; i < visibleProjects.size(); i++) {
                    args[3 + i] = visibleProjects.get(i);
                }
                List<Map<String, Object>> unbound = rows(
                        "select id, item_no, title, description from task where workspace_id = ? "
                                + "and id not in (select task_id from version_task where workspace_id = ? and version_id = ?) "
                                + "and req_id in (" + ph + ") "
                                + "and deleted_at is null and board_column <> 'canceled' "
                                + "order by updated_at desc limit 300", args);
                List<Scored> hits = new ArrayList<Scored>();
                for (Map<String, Object> u : unbound) {
                    String uid = str(u.get("id"));
                    if (uid == null || boundIds.contains(uid)) continue;
                    String uTitle = nz(str(u.get("title")));
                    if (uTitle.isEmpty()) continue;
                    double best = 0;
                    String bestTitle = null;
                    for (Map<String, Object> b : bound) {
                        double s = SimilarityText.titleScore(uTitle, nz(str(b.get("title"))));
                        if (s > best) {
                            best = s;
                            bestTitle = nz(str(b.get("title")));
                        }
                    }
                    if (best >= 0.55 && bestTitle != null) {
                        Map<String, Object> hit = new LinkedHashMap<String, Object>();
                        hit.put("id", uid);
                        hit.put("title", uTitle);
                        hit.put("matchedTitle", bestTitle);
                        hit.put("confidence", Double.valueOf(Math.round(best * 100) / 100.0));
                        hits.add(new Scored(best, hit));
                    }
                }
                Collections.sort(hits, new Comparator<Scored>() {
                    @Override
                    public int compare(Scored a, Scored b) {
                        return Double.compare(b.score, a.score);
                    }
                });
                if (!hits.isEmpty()) {
                    List<String> names = new ArrayList<String>();
                    for (int i = 0; i < hits.size() && i < 3; i++) {
                        names.add("「" + cut(str(hits.get(i).item.get("title")), 16) + "」");
                    }
                    String basis = join(names, "") + "与版本内工作项标题相近，尚未绑定版本。";
                    Map<String, Object> item = precheckItem("scope", "warning",
                            "未关联工作项 " + hits.size() + " 项", basis, "查看并关联",
                            "#/version?id=" + vid + (reqId == null ? "" : "&reqId=" + reqId));
                    item.put("act", "version.scope");
                    List<Map<String, Object>> cands = new ArrayList<Map<String, Object>>();
                    for (int i = 0; i < hits.size() && i < 5; i++) cands.add(hits.get(i).item);
                    item.put("candidates", cands);
                    items.add(item);
                }
            }
        }

        /* 5. 文档变更（信息）：版本关联文档最近 14 天有更新 */
        LocalDate today = LocalDate.now(ZONE);
        LocalDateTime cutoff = today.minusDays(14).atStartOfDay();
        if (reqId != null || !visibleProjects.isEmpty()) {
            List<Map<String, Object>> docs = rows(
                    "select d.id, d.title, date_format(d.updated_at, '%m-%d') as updated_md, "
                            + "d.req_id, d.visibility, d.owner_user_id, d.published_at from requirement_doc d "
                            + "where d.workspace_id = ? and d.deleted_at is null and d.updated_at >= ? "
                            + "and (d.id in (select doc_id from version_doc_link where workspace_id = ? and version_id = ?) "
                            + "or d.id in (select l.doc_id from demand_doc_link l join demand dm on dm.id = l.demand_id "
                            + "and dm.workspace_id = l.workspace_id where l.workspace_id = ? and dm.version_id = ? "
                            + "and dm.deleted_at is null)) order by d.updated_at desc limit 20",
                    workspaceId, cutoff, workspaceId, vid, workspaceId, vid);
            docs = visibleDocs(workspaceId, userId, docs);
            if (!docs.isEmpty()) {
                Map<String, Object> top = docs.get(0);
                String md = trim(str(top.get("updated_md")));
                String basis = "《" + cut(nz(str(top.get("title"))), 30) + "》"
                        + (md == null ? "" : md + " ") + "更新，请确认关联用例是否已同步。";
                Map<String, Object> item = precheckItem("doc_changed", "info",
                        "文档变更 " + docs.size() + " 份", basis, "查看变更",
                        "#/requirements?doc=" + str(top.get("id")) + "&view=read");
                items.add(item);
            }
        }

        Collections.sort(items, new Comparator<Map<String, Object>>() {
            @Override
            public int compare(Map<String, Object> a, Map<String, Object> b) {
                return Integer.compare(levelOrder(str(a.get("level"))), levelOrder(str(b.get("level"))));
            }
        });
        out.put("items", items);
        out.put("passedItems", passed);
        out.put("actionable", Integer.valueOf(items.size()));
        out.put("passed", Integer.valueOf(passed.size()));
        out.put("note", "预检不阻断提测与发布；忽略后 7 天内不再提示同类。与洞察收件箱「版本就绪预检」同源。");
        return out;
    }

    private static int levelOrder(String level) {
        if ("blocker".equals(level)) return 0;
        if ("warning".equals(level)) return 1;
        return 2;
    }

    private Map<String, Object> precheckItem(String kind, String level, String title, String basis,
                                             String actionLabel, String href) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", kind);
        m.put("kind", kind);
        m.put("level", level);
        m.put("title", title);
        m.put("basis", basis);
        m.put("actionLabel", actionLabel);
        m.put("href", href);
        return m;
    }

    // ==================== 统一推荐关联条：新建需求表单候选 ====================

    public Map<String, Object> linkCandidates(String userId, String workspaceId, String projectId,
                                              String title, String description, String excludeId) {
        requireMember(workspaceId, userId);
        List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("items", items);
        String pid = trim(projectId);
        String t = nz(title).trim();
        String normTitle = SimilarityText.normalize(t);
        if (pid == null || normTitle.length() < 3) {
            return out;
        }
        if (!projectAccess.canView(workspaceId, userId, pid)) {
            return out;
        }
        String d = nz(description).trim();
        String normDesc = SimilarityText.normalize(SimilarityText.plainSnippet(d, 4000));
        String ex = trim(excludeId);
        List<Scored> hits = new ArrayList<Scored>();

        List<Map<String, Object>> docs = rows(
                "select id, title, content_brief, content, req_id, visibility, owner_user_id, published_at "
                        + "from requirement_doc where workspace_id = ? and req_id = ? "
                        + "and deleted_at is null order by updated_at desc limit 200", workspaceId, pid);
        docs = visibleDocs(workspaceId, userId, docs);
        for (Map<String, Object> r : docs) {
            String rTitle = nz(str(r.get("title")));
            if (rTitle.isEmpty()) continue;
            String brief = trim(str(r.get("content_brief")));
            if (brief == null) brief = plainText(str(r.get("content")));
            double score = SimilarItemService.score(normTitle, normDesc, rTitle, brief);
            if (score < LINK_THRESHOLD) continue;
            Map<String, Object> item = candidate("doc", str(r.get("id")), "", rTitle, score,
                    "标题与摘要字面重合 " + Math.round(score * 100) + "% · 同项目");
            hits.add(new Scored(score, item));
        }

        List<Map<String, Object>> demands = rows(
                "select id, demand_no, title, description from demand where workspace_id = ? and req_id = ? "
                        + "and deleted_at is null and status in ('review','pass','plan') order by updated_at desc limit 200",
                workspaceId, pid);
        for (Map<String, Object> r : demands) {
            String rid = str(r.get("id"));
            if (rid == null || rid.equals(ex)) continue;
            String rTitle = nz(str(r.get("title")));
            if (rTitle.isEmpty()) continue;
            double score = SimilarItemService.score(normTitle, normDesc, rTitle, str(r.get("description")));
            if (score < LINK_THRESHOLD) continue;
            String no = Nos.demand(toIntOrNull(r.get("demand_no")));
            Map<String, Object> item = candidate("demand", rid, no, rTitle, score,
                    "标题与描述字面相似 " + Math.round(score * 100) + "% · 同项目");
            hits.add(new Scored(score, item));
        }

        List<Map<String, Object>> tasks = rows(
                "select id, item_no, title, description from task where workspace_id = ? and req_id = ? "
                        + "and deleted_at is null and board_column <> 'canceled' order by updated_at desc limit 200",
                workspaceId, pid);
        for (Map<String, Object> r : tasks) {
            String rTitle = nz(str(r.get("title")));
            if (rTitle.isEmpty()) continue;
            double score = SimilarItemService.score(normTitle, normDesc, rTitle, str(r.get("description")));
            if (score < LINK_THRESHOLD) continue;
            String no = Nos.workItem(toIntOrNull(r.get("item_no")));
            Map<String, Object> item = candidate("task", str(r.get("id")), no, rTitle, score,
                    "标题与描述字面相似 " + Math.round(score * 100) + "% · 同项目");
            hits.add(new Scored(score, item));
        }

        List<Map<String, Object>> cases = rows(
                "select id, case_no, title from test_case where workspace_id = ? and req_id = ? "
                        + "order by case_no limit 200", workspaceId, pid);
        for (Map<String, Object> r : cases) {
            String rTitle = nz(str(r.get("title")));
            if (rTitle.isEmpty()) continue;
            double score = SimilarityText.titleScore(t, rTitle);
            if (score < 0.35) continue;
            String no = Nos.testCase(toIntOrNull(r.get("case_no")));
            Map<String, Object> item = candidate("case", str(r.get("id")), no, rTitle, score,
                    "标题字面相似 " + Math.round(score * 100) + "% · 同项目");
            hits.add(new Scored(score, item));
        }

        Collections.sort(hits, new Comparator<Scored>() {
            @Override
            public int compare(Scored a, Scored b) {
                return Double.compare(b.score, a.score);
            }
        });
        Set<String> seenTitles = new HashSet<String>();
        for (Scored s : hits) {
            if (items.size() >= MAX_LINK_ITEMS) break;
            String key = str(s.item.get("type")) + "|" + str(s.item.get("title")).toLowerCase(Locale.ROOT);
            if (!seenTitles.add(key)) continue;
            items.add(s.item);
        }
        out.put("note", "候选只读生成；勾选并确认后才会建立关联，不勾选不会写入");
        return out;
    }

    private Map<String, Object> candidate(String type, String id, String itemNo, String title, double score,
                                          String reason) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("type", type);
        m.put("id", id);
        m.put("itemNo", itemNo == null ? "" : itemNo);
        m.put("title", title);
        m.put("confidence", Double.valueOf(Math.round(score * 100) / 100.0));
        m.put("reason", reason);
        m.put("lowConfidence", Boolean.valueOf(score < LOW_CONFIDENCE));
        return m;
    }

    // ==================== 工具 ====================

    private static final class Scored {
        final double score;
        final Map<String, Object> item;

        Scored(double score, Map<String, Object> item) {
            this.score = score;
            this.item = item;
        }
    }

    private List<Scored> scoreRows(List<Map<String, Object>> rows, String normTitle, String normDesc,
                                   String title, String desc, String reasonPrefix, int max) {
        List<Scored> hits = new ArrayList<Scored>();
        if (rows == null || rows.isEmpty() || normTitle.length() < 3) return hits;
        for (Map<String, Object> r : rows) {
            String rTitle = nz(str(r.get("title")));
            if (rTitle.isEmpty()) continue;
            String rText = str(r.get("description"));
            if (rText == null) {
                String brief = trim(str(r.get("content_brief")));
                rText = brief != null ? brief : plainText(str(r.get("content")));
            }
            double score = SimilarItemService.score(normTitle, normDesc, rTitle, rText);
            if (score < LINK_THRESHOLD) continue;
            String itemNo = str(r.get("item_no"));
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("id", str(r.get("id")));
            item.put("itemNo", itemNo == null ? "" : Nos.workItem(toIntOrNull(r.get("item_no"))));
            item.put("title", rTitle);
            item.put("confidence", Double.valueOf(Math.round(score * 100) / 100.0));
            item.put("reason", reasonPrefix + " " + Math.round(score * 100) + "%");
            item.put("lowConfidence", Boolean.valueOf(score < LOW_CONFIDENCE));
            hits.add(new Scored(score, item));
        }
        Collections.sort(hits, new Comparator<Scored>() {
            @Override
            public int compare(Scored a, Scored b) {
                return Double.compare(b.score, a.score);
            }
        });
        if (hits.size() > max) hits = new ArrayList<Scored>(hits.subList(0, max));
        return hits;
    }

    /** 集级版本经 version_project 覆盖多项目：没有显式覆盖行时回落 req_id。 */
    private List<String> versionCoverage(String workspaceId, String versionId, String reqId) {
        List<String> ids = new ArrayList<String>();
        for (Map<String, Object> r : rows(
                "select project_id from version_project where workspace_id = ? and version_id = ?",
                workspaceId, versionId)) {
            String pid = trim(str(r.get("project_id")));
            if (pid != null && !ids.contains(pid)) ids.add(pid);
        }
        if (ids.isEmpty() && reqId != null) ids.add(reqId);
        return ids;
    }

    private List<Map<String, Object>> visibleTasks(List<String> visibleProjects, List<Map<String, Object>> list) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        if (list != null) {
            for (Map<String, Object> r : list) {
                String pid = trim(str(r.get("req_id")));
                if (pid == null || visibleProjects.isEmpty() || visibleProjects.contains(pid)) out.add(r);
            }
        }
        return out;
    }

    /** 文档建议/候选只保留当前用户可见的文档（草稿仅作者与空间管理员；已发布按文档可见范围与所属项目）。 */
    private List<Map<String, Object>> visibleDocs(String workspaceId, String userId, List<Map<String, Object>> docs) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        if (docs == null || docs.isEmpty()) return out;
        String role = projectAccess.roleOf(workspaceId, userId);
        Map<String, Boolean> projects = new LinkedHashMap<String, Boolean>();
        for (Map<String, Object> d : docs) {
            if (!docVisible(workspaceId, userId, role, d)) continue;
            if (!docProjectVisible(workspaceId, userId, trim(str(d.get("req_id"))), projects)) continue;
            out.add(d);
        }
        return out;
    }

    private boolean docVisible(String workspaceId, String userId, String role, Map<String, Object> d) {
        if (d == null) return false;
        String vis = trim(str(d.get("visibility")));
        String owner = trim(str(d.get("owner_user_id")));
        LocalDateTime published = parseDateTime(d.get("published_at"));
        boolean member = false;
        if (published != null && RequirementDocService.VIS_MEMBERS.equals(vis) && userId != null) {
            String docId = trim(str(d.get("id")));
            if (docId != null) {
                Integer n = count("select count(*) from doc_visibility_member where doc_id = ? and user_id = ?",
                        docId, userId);
                member = n != null && n.intValue() > 0;
            }
        }
        return RequirementDocService.canSeeDoc(vis, owner, published, userId, role, member);
    }

    private boolean docProjectVisible(String workspaceId, String userId, String docReqId,
                                      Map<String, Boolean> cache) {
        if (docReqId == null) return true;
        Boolean hit = cache.get(docReqId);
        if (hit != null) return hit.booleanValue();
        boolean ok = projectAccess.canView(workspaceId, userId, docReqId);
        if (!ok) {
            Map<String, Object> p = one("select container_kind, set_id from requirement "
                    + "where id = ? and workspace_id = ?", docReqId, workspaceId);
            if (p != null && ProjectAccessService.CONTAINER_SPLIT.equals(trim(str(p.get("container_kind"))))) {
                String setId = trim(str(p.get("set_id")));
                if (setId != null) {
                    for (Map<String, Object> peer : rows("select id from requirement where workspace_id = ? "
                            + "and set_id = ? and id <> ?", workspaceId, setId, docReqId)) {
                        if (projectAccess.canView(workspaceId, userId, str(peer.get("id")))) {
                            ok = true;
                            break;
                        }
                    }
                }
            }
        }
        cache.put(docReqId, Boolean.valueOf(ok));
        return ok;
    }

    private static LocalDateTime parseDateTime(Object v) {
        if (v == null) return null;
        if (v instanceof LocalDateTime) return (LocalDateTime) v;
        if (v instanceof java.sql.Timestamp) return ((java.sql.Timestamp) v).toLocalDateTime();
        if (v instanceof java.util.Date) {
            return new java.sql.Timestamp(((java.util.Date) v).getTime()).toLocalDateTime();
        }
        if (v instanceof java.time.LocalDate) return ((java.time.LocalDate) v).atStartOfDay();
        String s = trim(String.valueOf(v));
        if (s == null) return null;
        try {
            return LocalDateTime.parse(s.replace(' ', 'T'));
        } catch (Exception e) {
            return null;
        }
    }

    private void requireMember(String workspaceId, String userId) {
        if (workspaceId == null || userId == null) {
            throw AppException.badRequest("缺少空间或用户");
        }
        Integer n = count("select count(*) from workspace_member where workspace_id = ? and user_id = ?",
                workspaceId, userId);
        if (n == null || n == 0) {
            throw AppException.badRequest("你不在该空间，无法查看");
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
            List<Map<String, Object>> list = jdbc.queryForList(sql, args);
            return list == null || list.isEmpty() ? null : list.get(0);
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

    private static String cut(String v, int max) {
        if (v == null) return "";
        String s = v.trim();
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static String plainText(String html) {
        if (html == null) return "";
        return html.replaceAll("(?is)<(script|style)[^>]*>.*?</\\1>", " ")
                .replaceAll("<[^>]+>", " ")
                .replaceAll("&nbsp;", " ")
                .replaceAll("\\s+", " ")
                .trim();
    }

    private static String join(List<String> parts, String sep) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.size(); i++) {
            if (i > 0) sb.append(sep);
            sb.append(parts.get(i));
        }
        return sb.toString();
    }

    private static Integer toIntOrNull(Object v) {
        if (v == null) return null;
        if (v instanceof Number) return Integer.valueOf(((Number) v).intValue());
        try {
            return Integer.valueOf(Integer.parseInt(String.valueOf(v).trim()));
        } catch (Exception e) {
            return null;
        }
    }

    private static int toInt(Object v) {
        Integer i = toIntOrNull(v);
        return i == null ? 0 : i.intValue();
    }
}

package com.hourglass.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.Texts;
import com.hourglass.dto.AiAssistantConfirmRequest;
import com.hourglass.dto.AiAssistantConfirmResponse;
import com.hourglass.dto.AiAssistantDraft;
import com.hourglass.dto.AiAssistantPreview;
import com.hourglass.dto.AiAssistantPreviewChange;
import com.hourglass.entity.Requirement;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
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
 * AI 信任层：对象上下文包、草稿架、服务端会话、写操作台账与撤销、最小指标。
 *
 * <p>所有查询按当前空间 + 登录人约束；列表接口统一分页（offset/limit，默认 20，上限 50）。
 * 上下文包只返回可关闭的依据摘要，不把整篇正文默认发送给模型。
 */
@Service
public class AiTrustService {

    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    private static final DateTimeFormatter DT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final DateTimeFormatter D = DateTimeFormatter.ofPattern("yyyy-MM-dd");
    private static final Pattern TAG = Pattern.compile("<[^>]+>");
    private static final Pattern WS = Pattern.compile("\\s+");
    private static final int DEFAULT_LIMIT = 20;
    private static final int MAX_LIMIT = 50;

    private static final Set<String> TASK_COLS = setOf(
            "title", "description", "owner_user_id", "priority", "start_date", "due_date", "severity",
            "category_id", "item_type", "demand_id", "estimate_minutes", "test_estimate_minutes");
    private static final Set<String> DEMAND_COLS = setOf(
            "title", "description", "accept_text", "source", "item_kind", "priority", "expect_date",
            "planned_start", "planned_end", "category_id", "proposed_date", "reviewer_user_id",
            "wsjf_business", "wsjf_urgency", "wsjf_risk", "wsjf_effort");
    private static final Set<String> DOC_COLS = setOf("title", "category_id", "parent_id", "visibility");
    private static final Set<String> CASE_COLS = setOf(
            "title", "precondition", "test_data", "priority", "case_type", "stage", "module_id", "steps");
    private static final Set<String> VERSION_COLS = setOf("name", "description", "start_date", "target_date");

    private static final Map<String, String> TABLE_BY_ACTION = new LinkedHashMap<String, String>();
    private static final Map<String, Set<String>> COLS_BY_ACTION = new HashMap<String, Set<String>>();
    private static final Map<String, String> ACTION_LABELS = new LinkedHashMap<String, String>();
    private static final Map<String, String> COL_LABELS = new LinkedHashMap<String, String>();

    static {
        TABLE_BY_ACTION.put("update_task", "task");
        TABLE_BY_ACTION.put("update_demand", "demand");
        TABLE_BY_ACTION.put("update_doc", "requirement_doc");
        TABLE_BY_ACTION.put("update_case", "test_case");
        TABLE_BY_ACTION.put("update_version", "project_version");
        COLS_BY_ACTION.put("update_task", TASK_COLS);
        COLS_BY_ACTION.put("update_demand", DEMAND_COLS);
        COLS_BY_ACTION.put("update_doc", DOC_COLS);
        COLS_BY_ACTION.put("update_case", CASE_COLS);
        COLS_BY_ACTION.put("update_version", VERSION_COLS);
        ACTION_LABELS.put("update_task", "更新工作项");
        ACTION_LABELS.put("update_demand", "更新需求");
        ACTION_LABELS.put("update_doc", "更新文档");
        ACTION_LABELS.put("update_case", "更新用例");
        ACTION_LABELS.put("update_version", "更新版本");
        actionLabel("update_task");
        COL_LABELS.put("title", "标题");
        COL_LABELS.put("name", "名称");
        COL_LABELS.put("description", "描述");
        COL_LABELS.put("owner_user_id", "负责人");
        COL_LABELS.put("priority", "优先级");
        COL_LABELS.put("start_date", "开始日期");
        COL_LABELS.put("due_date", "截止日期");
        COL_LABELS.put("target_date", "计划发布");
        COL_LABELS.put("severity", "严重度");
        COL_LABELS.put("category_id", "分类");
        COL_LABELS.put("item_type", "类型");
        COL_LABELS.put("item_kind", "需求类型");
        COL_LABELS.put("demand_id", "关联需求");
        COL_LABELS.put("estimate_minutes", "预估工时（分钟）");
        COL_LABELS.put("test_estimate_minutes", "测试预估（分钟）");
        COL_LABELS.put("accept_text", "验收标准");
        COL_LABELS.put("source", "需求来源");
        COL_LABELS.put("expect_date", "期望日期");
        COL_LABELS.put("planned_start", "计划开始");
        COL_LABELS.put("planned_end", "计划结束");
        COL_LABELS.put("proposed_date", "建议日期");
        COL_LABELS.put("reviewer_user_id", "评审人");
        COL_LABELS.put("wsjf_business", "WSJF 业务价值");
        COL_LABELS.put("wsjf_urgency", "WSJF 时间紧迫");
        COL_LABELS.put("wsjf_risk", "WSJF 风险降低");
        COL_LABELS.put("wsjf_effort", "WSJF 工作量");
        COL_LABELS.put("parent_id", "上级");
        COL_LABELS.put("visibility", "可见范围");
        COL_LABELS.put("precondition", "前置条件");
        COL_LABELS.put("test_data", "测试数据");
        COL_LABELS.put("case_type", "用例类型");
        COL_LABELS.put("stage", "阶段");
        COL_LABELS.put("module_id", "模块");
        COL_LABELS.put("steps", "步骤");
    }

    private static void actionLabel(String action) {
        if (action != null && !ACTION_LABELS.containsKey(action)) {
            ACTION_LABELS.put(action, action);
        }
    }

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final ProjectAccessService projectAccess;

    public AiTrustService(JdbcTemplate jdbc, ObjectMapper json, ProjectAccessService projectAccess) {
        this.jdbc = jdbc;
        this.json = json;
        this.projectAccess = projectAccess;
    }

    private static Set<String> setOf(String... values) {
        return Collections.unmodifiableSet(new LinkedHashSet<String>(Arrays.asList(values)));
    }

    // ==================== 上下文包 ====================

    public Map<String, Object> context(String userId, String workspaceId,
                                       String objectType, String objectId) {
        requireMember(workspaceId, userId);
        String type = norm(objectType, "demand");
        String id = trim(objectId);
        if (id == null) {
            throw AppException.badRequest("缺少对象ID");
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("objectType", type);
        out.put("generatedAt", nowText());
        List<Map<String, Object>> chips = new ArrayList<Map<String, Object>>();
        Map<String, Object> obj = new LinkedHashMap<String, Object>();
        switch (type) {
            case "demand":
                fillDemandContext(workspaceId, userId, id, obj, chips);
                break;
            case "task":
                fillTaskContext(workspaceId, userId, id, obj, chips);
                break;
            case "doc":
                fillDocContext(workspaceId, userId, id, obj, chips);
                break;
            case "testplan":
                fillTestPlanContext(workspaceId, userId, id, obj, chips);
                break;
            case "version":
                fillVersionContext(workspaceId, userId, id, obj, chips);
                break;
            default:
                throw AppException.badRequest("不支持的对象类型：" + type);
        }
        out.put("object", obj);
        out.put("chips", chips);
        out.put("sendingNote", "以上依据会随问题发送给模型；关掉的依据不会发送，且正文只发送摘要。");
        out.put("outboundText", outboundText(obj, chips));
        return out;
    }

    private void fillDemandContext(String wsId, String userId, String id,
                                   Map<String, Object> obj, List<Map<String, Object>> chips) {
        Map<String, Object> row = one("select d.*, r.name as project_name from demand d "
                + "left join requirement r on r.id = d.req_id "
                + "where d.id = ? and d.workspace_id = ? and d.deleted_at is null", id, wsId);
        if (row == null) {
            throw AppException.notFound("需求不存在或你没有访问权限");
        }
        assertProjectView(wsId, userId, str(row.get("req_id")));
        putObject(obj, "demand", id, str(row.get("title")), str(row.get("req_id")),
                str(row.get("project_name")), "#/demands?demand=" + id);
        chip(chips, "title", "标题", str(row.get("title")));
        chip(chips, "status", "状态", statusLabel(str(row.get("status"))));
        chip(chips, "priority", "优先级", str(row.get("priority")));
        chip(chips, "owner", "评审人", userName(str(row.get("reviewer_user_id"))));
        chip(chips, "expectDate", "期望交付", dateText(row.get("expect_date")));
        chip(chips, "description", "描述摘要", excerpt(str(row.get("description")), 120));
        chip(chips, "acceptText", "验收标准", excerpt(str(row.get("accept_text")), 120));
        Integer tasks = count("select count(*) from task where workspace_id = ? and demand_id = ? and deleted_at is null", wsId, id);
        Integer docs = count("select count(*) from demand_doc_link where workspace_id = ? and demand_id = ?", wsId, id);
        chip(chips, "links", "关联对象", "工作项 " + nzInt(tasks) + " 个 · 文档 " + nzInt(docs) + " 篇");
    }

    private void fillTaskContext(String wsId, String userId, String id,
                                 Map<String, Object> obj, List<Map<String, Object>> chips) {
        Map<String, Object> row = one("select t.*, r.name as project_name from task t "
                + "left join requirement r on r.id = t.req_id "
                + "where t.id = ? and t.workspace_id = ? and t.deleted_at is null", id, wsId);
        if (row == null) {
            throw AppException.notFound("工作项不存在或你没有访问权限");
        }
        assertProjectView(wsId, userId, str(row.get("req_id")));
        putObject(obj, "task", id, str(row.get("title")), str(row.get("req_id")),
                str(row.get("project_name")), "#/board?task=" + id);
        chip(chips, "title", "标题", str(row.get("title")));
        chip(chips, "status", "看板列", boardColumnName(wsId, str(row.get("board_column"))));
        chip(chips, "itemType", "类型", str(row.get("item_type")));
        chip(chips, "priority", "优先级", str(row.get("priority")));
        chip(chips, "owner", "负责人", str(row.get("owner")));
        chip(chips, "dueDate", "截止日期", dateText(row.get("due_date")));
        chip(chips, "description", "描述摘要", excerpt(str(row.get("description")), 120));
        if (Integer.valueOf(1).equals(toInt(row.get("is_blocked")))) {
            chip(chips, "blocked", "卡点", str(row.get("blocked_reason")));
        }
    }

    private void fillDocContext(String wsId, String userId, String id,
                                Map<String, Object> obj, List<Map<String, Object>> chips) {
        Map<String, Object> row = one("select * from requirement_doc where id = ? and workspace_id = ? and deleted_at is null", id, wsId);
        if (row == null) {
            throw AppException.notFound("文档不存在或你没有访问权限");
        }
        assertDocVisible(wsId, userId, row);
        String reqId = str(row.get("req_id"));
        String projectName = reqId == null ? "空间级文档" : projectName(reqId);
        putObject(obj, "doc", id, str(row.get("title")), reqId, projectName,
                "#/requirements?doc=" + id + "&view=read");
        chip(chips, "title", "标题", str(row.get("title")));
        chip(chips, "docType", "文档类型", str(row.get("doc_type")));
        chip(chips, "status", "状态", str(row.get("status")));
        chip(chips, "visibility", "可见范围", str(row.get("visibility")));
        chip(chips, "updatedAt", "最近更新", timeText(row.get("updated_at")));
        chip(chips, "brief", "正文摘要", excerpt(str(row.get("content_brief") != null ? row.get("content_brief") : row.get("content")), 140));
        Integer comments = count("select count(*) from req_doc_comment where workspace_id = ? and doc_id = ?", wsId, id);
        chip(chips, "comments", "评论", nzInt(comments) + " 条");
    }

    private void fillTestPlanContext(String wsId, String userId, String id,
                                     Map<String, Object> obj, List<Map<String, Object>> chips) {
        Map<String, Object> row = one("select p.*, r.name as project_name, v.name as version_name "
                + "from test_plan p left join requirement r on r.id = p.req_id "
                + "left join project_version v on v.id = p.version_id "
                + "where p.id = ? and p.workspace_id = ?", id, wsId);
        if (row == null) {
            throw AppException.notFound("测试计划不存在或你没有访问权限");
        }
        assertProjectView(wsId, userId, str(row.get("req_id")));
        putObject(obj, "testplan", id, str(row.get("name")), str(row.get("req_id")),
                str(row.get("project_name")), "#/testcases?plan=" + id);
        chip(chips, "title", "计划名称", str(row.get("name")));
        chip(chips, "status", "状态", str(row.get("status")));
        chip(chips, "version", "关联版本", str(row.get("version_name")));
        chip(chips, "period", "计划周期", (dateText(row.get("planned_start")) == null ? "未定" : dateText(row.get("planned_start")))
                + " ~ " + (dateText(row.get("planned_end")) == null ? "未定" : dateText(row.get("planned_end"))));
        chip(chips, "note", "说明", excerpt(str(row.get("note")), 120));
        Integer caseCount = count("select count(*) from test_plan_case where workspace_id = ? and plan_id = ?", wsId, id);
        Integer failed = count("select count(*) from test_plan_case pc join test_case c on c.id = pc.case_id "
                + "where pc.workspace_id = ? and pc.plan_id = ? and c.latest_status = 'failed'", wsId, id);
        chip(chips, "cases", "用例与结果", "用例 " + nzInt(caseCount) + " 条 · 最近失败 " + nzInt(failed) + " 条");
    }

    private void fillVersionContext(String wsId, String userId, String id,
                                    Map<String, Object> obj, List<Map<String, Object>> chips) {
        Map<String, Object> row = one("select v.*, r.name as project_name from project_version v "
                + "left join requirement r on r.id = v.req_id where v.id = ? and v.workspace_id = ?", id, wsId);
        if (row == null) {
            throw AppException.notFound("版本不存在或你没有访问权限");
        }
        assertProjectView(wsId, userId, str(row.get("req_id")));
        putObject(obj, "version", id, str(row.get("name")), str(row.get("req_id")),
                str(row.get("project_name")), "#/version?id=" + id + "&reqId=" + str(row.get("req_id")));
        chip(chips, "title", "版本名称", str(row.get("name")));
        chip(chips, "status", "状态", str(row.get("status")));
        chip(chips, "targetDate", "计划发布", dateText(row.get("target_date")));
        chip(chips, "description", "版本说明", excerpt(str(row.get("description")), 120));
        Integer tasks = count("select count(*) from version_task where workspace_id = ? and version_id = ?", wsId, id);
        Integer demands = count("select count(*) from demand where workspace_id = ? and version_id = ? and deleted_at is null", wsId, id);
        Integer plans = count("select count(*) from test_plan where workspace_id = ? and version_id = ?", wsId, id);
        chip(chips, "scope", "范围", "工作项 " + nzInt(tasks) + " 个 · 需求 " + nzInt(demands) + " 个 · 测试计划 " + nzInt(plans) + " 个");
    }

    private void putObject(Map<String, Object> obj, String type, String id, String title,
                           String projectId, String projectName, String href) {
        obj.put("type", type);
        obj.put("id", id);
        obj.put("title", title);
        obj.put("projectId", projectId);
        obj.put("projectName", projectName);
        obj.put("href", href);
    }

    private void chip(List<Map<String, Object>> chips, String key, String label, String value) {
        if (value == null || value.trim().isEmpty()) {
            return;
        }
        Map<String, Object> c = new LinkedHashMap<String, Object>();
        c.put("key", key);
        c.put("label", label);
        c.put("value", value);
        c.put("included", Boolean.TRUE);
        chips.add(c);
    }

    private String outboundText(Map<String, Object> obj, List<Map<String, Object>> chips) {
        /* 与前端「发送内容」预览、requestChat 的 packet 同一口径：只拼接开启的依据行，最多 12 行 */
        StringBuilder sb = new StringBuilder();
        int n = 0;
        for (Map<String, Object> c : chips) {
            if (!Boolean.TRUE.equals(c.get("included")) || n >= 12) {
                continue;
            }
            if (sb.length() > 0) {
                sb.append("\n");
            }
            sb.append(str(c.get("label"))).append("：").append(str(c.get("value")));
            n++;
        }
        return sb.toString();
    }

    // ==================== 草稿架 ====================

    @Transactional
    public Map<String, Object> saveDraft(String userId, String workspaceId, Map<String, Object> body) {
        requireMember(workspaceId, userId);
        if (body == null) {
            throw AppException.badRequest("缺少草稿内容");
        }
        String content = body.get("content") == null ? "" : String.valueOf(body.get("content"));
        if (content.trim().isEmpty()) {
            throw AppException.badRequest("草稿内容不能为空");
        }
        String objectType = norm(str(body.get("objectType")), "general");
        String objectId = nz(str(body.get("objectId")));
        String field = nz(str(body.get("field")));
        String projectId = trim(str(body.get("projectId")));
        if (projectId != null) {
            assertProjectView(workspaceId, userId, projectId);
        }
        String groupKey = cut(objectType + ":" + objectId + ":" + field, 160);
        String itemId = Ids.gen("ad");
        Integer maxVersion = count("select coalesce(max(version), 0) from ai_draft_item "
                + "where workspace_id = ? and user_id = ? and group_key = ?", workspaceId, userId, groupKey);
        int version = nzInt(maxVersion) + 1;
        jdbc.update("update ai_draft_item set is_latest = 0 where workspace_id = ? and user_id = ? and group_key = ? and is_latest = 1",
                workspaceId, userId, groupKey);
        String title = trim(str(body.get("title")));
        if (title == null) {
            title = cut(plain(content), 40);
        }
        jdbc.update("insert into ai_draft_item (id, workspace_id, user_id, group_key, object_type, object_id, project_id, "
                        + "field, title, content, meta_json, source, model, duration_ms, prompt_tokens, completion_tokens, "
                        + "version, is_latest, status, adopted, created_at, updated_at) "
                        + "values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,'active',0,now(),now())",
                itemId, workspaceId, userId, groupKey, objectType, objectId, projectId, field, cut(title, 200), content,
                jsonText(body.get("meta")), norm(str(body.get("source")), "assistant"),
                trim(str(body.get("model"))), toInt(body.get("durationMs")), toInt(body.get("promptTokens")),
                toInt(body.get("completionTokens")), version);
        Map<String, Object> item = shelfDetail(userId, workspaceId, itemId);
        item.put("groupKey", groupKey);
        item.put("version", version);
        return item;
    }

    public Map<String, Object> shelfList(String userId, String workspaceId, String objectType, String objectId,
                                         String status, int offset, int limit) {
        requireMember(workspaceId, userId);
        int lim = clampLimit(limit);
        int off = Math.max(0, offset);
        StringBuilder where = new StringBuilder(" where workspace_id = ? and user_id = ?");
        List<Object> args = new ArrayList<Object>();
        args.add(workspaceId);
        args.add(userId);
        String st = norm(status, "active");
        if ("deleted".equals(st)) {
            /* 删除会把 is_latest 归零；「已删除」按状态列，不按当前版本过滤 */
            where.append(" and status = 'deleted'");
        } else {
            where.append(" and is_latest = 1");
            if (!"all".equals(st)) {
                where.append(" and status = ?");
                args.add(st);
            }
        }
        if (trim(objectType) != null) {
            where.append(" and object_type = ?");
            args.add(trim(objectType));
        }
        if (trim(objectId) != null) {
            where.append(" and object_id = ?");
            args.add(trim(objectId));
        }
        Integer total = count("select count(*) from ai_draft_item" + where, args.toArray());
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select id, group_key, object_type, object_id, project_id, field, title, content, source, model, "
                        + "version, status, adopted, feedback, feedback_reason, created_at, updated_at from ai_draft_item"
                        + where + " order by updated_at desc, id desc limit ? offset ?",
                append(args, lim, off));
        List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            m.put("id", str(r.get("id")));
            m.put("groupKey", str(r.get("group_key")));
            m.put("objectType", str(r.get("object_type")));
            m.put("objectId", str(r.get("object_id")));
            m.put("projectId", str(r.get("project_id")));
            m.put("field", str(r.get("field")));
            m.put("title", str(r.get("title")));
            m.put("excerpt", excerpt(str(r.get("content")), 160));
            m.put("source", str(r.get("source")));
            m.put("model", str(r.get("model")));
            m.put("version", toInt(r.get("version")));
            m.put("versionCount", count("select count(*) from ai_draft_item where workspace_id = ? and user_id = ? and group_key = ? and status <> 'deleted'",
                    workspaceId, userId, str(r.get("group_key"))));
            m.put("status", str(r.get("status")));
            m.put("adopted", toInt(r.get("adopted")) != null && toInt(r.get("adopted")) == 1);
            m.put("feedback", str(r.get("feedback")));
            m.put("feedbackReason", str(r.get("feedback_reason")));
            m.put("createdAt", timeText(r.get("created_at")));
            m.put("updatedAt", timeText(r.get("updated_at")));
            items.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("items", items);
        out.put("total", nzInt(total));
        out.put("offset", off);
        out.put("limit", lim);
        return out;
    }

    public Map<String, Object> shelfGet(String userId, String workspaceId, String id) {
        requireMember(workspaceId, userId);
        return shelfDetail(userId, workspaceId, id);
    }

    private Map<String, Object> shelfDetail(String userId, String workspaceId, String id) {
        Map<String, Object> row = one("select * from ai_draft_item where id = ? and workspace_id = ? and user_id = ?",
                id, workspaceId, userId);
        if (row == null) {
            throw AppException.notFound("草稿不存在或已删除");
        }
        Map<String, Object> m = shelfItem(row);
        List<Map<String, Object>> versions = jdbc.queryForList(
                "select id, version, status, adopted, source, created_at, content from ai_draft_item "
                        + "where workspace_id = ? and user_id = ? and group_key = ? order by version desc limit 30",
                workspaceId, userId, str(row.get("group_key")));
        List<Map<String, Object>> vs = new ArrayList<Map<String, Object>>();
        for (Map<String, Object> v : versions) {
            Map<String, Object> x = new LinkedHashMap<String, Object>();
            x.put("id", str(v.get("id")));
            x.put("version", toInt(v.get("version")));
            x.put("status", str(v.get("status")));
            x.put("adopted", toInt(v.get("adopted")) != null && toInt(v.get("adopted")) == 1);
            x.put("source", str(v.get("source")));
            x.put("createdAt", timeText(v.get("created_at")));
            x.put("excerpt", excerpt(str(v.get("content")), 80));
            vs.add(x);
        }
        m.put("versions", vs);
        return m;
    }

    private Map<String, Object> shelfItem(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", str(r.get("id")));
        m.put("groupKey", str(r.get("group_key")));
        m.put("objectType", str(r.get("object_type")));
        m.put("objectId", str(r.get("object_id")));
        m.put("projectId", str(r.get("project_id")));
        m.put("field", str(r.get("field")));
        m.put("title", str(r.get("title")));
        m.put("content", str(r.get("content")));
        m.put("source", str(r.get("source")));
        m.put("model", str(r.get("model")));
        m.put("version", toInt(r.get("version")));
        m.put("status", str(r.get("status")));
        m.put("adopted", toInt(r.get("adopted")) != null && toInt(r.get("adopted")) == 1);
        m.put("feedback", str(r.get("feedback")));
        m.put("feedbackReason", str(r.get("feedback_reason")));
        m.put("meta", parseJsonMap(str(r.get("meta_json"))));
        m.put("durationMs", toInt(r.get("duration_ms")));
        m.put("promptTokens", toInt(r.get("prompt_tokens")));
        m.put("completionTokens", toInt(r.get("completion_tokens")));
        m.put("createdAt", timeText(r.get("created_at")));
        m.put("updatedAt", timeText(r.get("updated_at")));
        return m;
    }

    @Transactional
    public Map<String, Object> shelfDelete(String userId, String workspaceId, String id, boolean all) {
        requireMember(workspaceId, userId);
        Map<String, Object> row = one("select * from ai_draft_item where id = ? and workspace_id = ? and user_id = ?",
                id, workspaceId, userId);
        if (row == null) {
            throw AppException.notFound("草稿不存在或已删除");
        }
        String groupKey = str(row.get("group_key"));
        if (all) {
            jdbc.update("update ai_draft_item set status = 'deleted', is_latest = 0 where workspace_id = ? and user_id = ? and group_key = ?",
                    workspaceId, userId, groupKey);
            return Collections.<String, Object>singletonMap("deleted", Boolean.TRUE);
        }
        jdbc.update("update ai_draft_item set status = 'deleted', is_latest = 0 where id = ? and workspace_id = ? and user_id = ?",
                id, workspaceId, userId);
        if (toInt(row.get("is_latest")) != null && toInt(row.get("is_latest")) == 1) {
            Map<String, Object> prev = one("select id from ai_draft_item where workspace_id = ? and user_id = ? and group_key = ? "
                    + "and status <> 'deleted' order by version desc limit 1", workspaceId, userId, groupKey);
            if (prev != null) {
                jdbc.update("update ai_draft_item set is_latest = 1 where id = ?", str(prev.get("id")));
            }
        }
        return Collections.<String, Object>singletonMap("deleted", Boolean.TRUE);
    }

    @Transactional
    public Map<String, Object> shelfRestore(String userId, String workspaceId, String id) {
        requireMember(workspaceId, userId);
        Map<String, Object> row = one("select * from ai_draft_item where id = ? and workspace_id = ? and user_id = ?",
                id, workspaceId, userId);
        if (row == null) {
            throw AppException.notFound("草稿不存在");
        }
        String groupKey = str(row.get("group_key"));
        Integer maxVersion = count("select coalesce(max(version), 0) from ai_draft_item where workspace_id = ? and user_id = ? and group_key = ?",
                workspaceId, userId, groupKey);
        jdbc.update("update ai_draft_item set is_latest = 0 where workspace_id = ? and user_id = ? and group_key = ? and is_latest = 1",
                workspaceId, userId, groupKey);
        int version = nzInt(maxVersion) + 1;
        jdbc.update("update ai_draft_item set status = 'active', is_latest = 1, version = ?, updated_at = now() where id = ?",
                version, id);
        return shelfDetail(userId, workspaceId, id);
    }

    public Map<String, Object> shelfFeedback(String userId, String workspaceId, String id, Map<String, Object> body) {
        requireMember(workspaceId, userId);
        Map<String, Object> row = one("select id from ai_draft_item where id = ? and workspace_id = ? and user_id = ?",
                id, workspaceId, userId);
        if (row == null) {
            throw AppException.notFound("草稿不存在");
        }
        Object adopted = body == null ? null : body.get("adopted");
        String feedback = body == null ? null : trim(str(body.get("feedback")));
        String reason = body == null ? null : trim(str(body.get("reason")));
        if (reason == null && body != null) {
            reason = trim(str(body.get("feedbackReason")));
        }
        reason = reason == null ? null : (reason.length() > 200 ? reason.substring(0, 200) : reason);
        if (adopted != null) {
            jdbc.update("update ai_draft_item set adopted = ?, updated_at = now() where id = ?",
                    Boolean.TRUE.equals(adopted) || "1".equals(String.valueOf(adopted)) || "true".equals(String.valueOf(adopted)) ? 1 : 0, id);
        }
        if (feedback != null) {
            if (!"helpful".equals(feedback) && !"unhelpful".equals(feedback)) {
                throw AppException.badRequest("反馈取值不合法");
            }
            jdbc.update("update ai_draft_item set feedback = ?, feedback_reason = ?, updated_at = now() where id = ?",
                    feedback, reason, id);
        } else if (reason != null) {
            jdbc.update("update ai_draft_item set feedback_reason = ?, updated_at = now() where id = ?", reason, id);
        }
        return shelfDetail(userId, workspaceId, id);
    }

    // ==================== 服务端会话 ====================

    public Map<String, Object> sessionList(String userId, String workspaceId, int offset, int limit) {
        requireMember(workspaceId, userId);
        int lim = clampLimit(limit);
        int off = Math.max(0, offset);
        Integer total = count("select count(*) from ai_assistant_session where workspace_id = ? and user_id = ?", workspaceId, userId);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select id, title, message_count, created_at, updated_at from ai_assistant_session "
                        + "where workspace_id = ? and user_id = ? order by updated_at desc, id desc limit ? offset ?",
                workspaceId, userId, lim, off);
        List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            m.put("id", str(r.get("id")));
            m.put("title", str(r.get("title")));
            m.put("messageCount", toInt(r.get("message_count")));
            m.put("createdAt", timeText(r.get("created_at")));
            m.put("updatedAt", timeText(r.get("updated_at")));
            items.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("items", items);
        out.put("total", nzInt(total));
        out.put("offset", off);
        out.put("limit", lim);
        return out;
    }

    public Map<String, Object> sessionGet(String userId, String workspaceId, String id) {
        requireMember(workspaceId, userId);
        Map<String, Object> row = one("select * from ai_assistant_session where id = ? and workspace_id = ? and user_id = ?",
                id, workspaceId, userId);
        if (row == null) {
            throw AppException.notFound("会话不存在");
        }
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", str(row.get("id")));
        m.put("title", str(row.get("title")));
        m.put("messageCount", toInt(row.get("message_count")));
        m.put("messages", parseJsonList(str(row.get("messages"))));
        m.put("createdAt", timeText(row.get("created_at")));
        m.put("updatedAt", timeText(row.get("updated_at")));
        return m;
    }

    @Transactional
    public Map<String, Object> sessionSave(String userId, String workspaceId, String id, Map<String, Object> body) {
        requireMember(workspaceId, userId);
        if (body == null) {
            throw AppException.badRequest("缺少会话内容");
        }
        List<Map<String, Object>> messages = body.get("messages") instanceof List
                ? (List<Map<String, Object>>) body.get("messages") : new ArrayList<Map<String, Object>>();
        if (messages.size() > 200) {
            messages = new ArrayList<Map<String, Object>>(messages.subList(messages.size() - 200, messages.size()));
        }
        String messagesJson;
        try {
            messagesJson = json.writeValueAsString(messages);
        } catch (Exception e) {
            throw AppException.badRequest("会话消息格式不合法");
        }
        String title = trim(str(body.get("title")));
        if (title == null) {
            String first = null;
            for (Map<String, Object> msg : messages) {
                if ("user".equals(str(msg.get("role"))) && trim(str(msg.get("content"))) != null) {
                    first = str(msg.get("content"));
                    break;
                }
            }
            title = first == null ? "新对话" : cut(plain(first), 40);
        }
        if (id == null || id.trim().isEmpty()) {
            String newId = Ids.gen("as");
            jdbc.update("insert into ai_assistant_session (id, workspace_id, user_id, title, messages, message_count, created_at, updated_at) "
                            + "values (?,?,?,?,?,?,now(),now())",
                    newId, workspaceId, userId, cut(title, 200), messagesJson, messages.size());
            return sessionGet(userId, workspaceId, newId);
        }
        Map<String, Object> row = one("select id from ai_assistant_session where id = ? and workspace_id = ? and user_id = ?",
                id, workspaceId, userId);
        if (row == null) {
            throw AppException.notFound("会话不存在");
        }
        jdbc.update("update ai_assistant_session set title = ?, messages = ?, message_count = ?, updated_at = now() "
                + "where id = ? and workspace_id = ? and user_id = ?",
                cut(title, 200), messagesJson, messages.size(), id, workspaceId, userId);
        return sessionGet(userId, workspaceId, id);
    }

    @Transactional
    public void sessionDelete(String userId, String workspaceId, String id) {
        requireMember(workspaceId, userId);
        int n = jdbc.update("delete from ai_assistant_session where id = ? and workspace_id = ? and user_id = ?",
                id, workspaceId, userId);
        if (n == 0) {
            throw AppException.notFound("会话不存在");
        }
    }

    // ==================== 台账：写入挂钩 ====================

    /** 确认前抓取受影响对象的完整字段并作为撤销基线；不支持的动作为 null */
    public LedgerCapture captureBefore(String userId, String workspaceId, String action,
                                       AiAssistantDraft draft, AiAssistantConfirmRequest req) {
        if (action == null || !TABLE_BY_ACTION.containsKey(action)) {
            return null;
        }
        LedgerCapture cap = new LedgerCapture();
        cap.action = action;
        cap.table = TABLE_BY_ACTION.get(action);
        cap.cols = COLS_BY_ACTION.get(action);
        cap.targetId = targetIdOf(action, draft, req);
        if (cap.targetId == null) {
            return null;
        }
        cap.before = snapshot(cap.table, cap.cols, workspaceId, cap.targetId);
        if (cap.before == null) {
            return null;
        }
        if ("task".equals(cap.table) || "demand".equals(cap.table)) {
            Map<String, Object> meta = one("select req_id from " + cap.table + " where id = ? and workspace_id = ?",
                    cap.targetId, workspaceId);
            cap.projectId = meta == null ? null : str(meta.get("req_id"));
        } else if ("requirement_doc".equals(cap.table)) {
            Map<String, Object> meta = one("select req_id from requirement_doc where id = ? and workspace_id = ?",
                    cap.targetId, workspaceId);
            cap.projectId = meta == null ? null : str(meta.get("req_id"));
        } else if ("test_case".equals(cap.table)) {
            Map<String, Object> meta = one("select req_id from test_case where id = ? and workspace_id = ?",
                    cap.targetId, workspaceId);
            cap.projectId = meta == null ? null : str(meta.get("req_id"));
        } else if ("project_version".equals(cap.table)) {
            Map<String, Object> meta = one("select req_id from project_version where id = ? and workspace_id = ?",
                    cap.targetId, workspaceId);
            cap.projectId = meta == null ? null : str(meta.get("req_id"));
        }
        return cap;
    }

    private String targetIdOf(String action, AiAssistantDraft draft, AiAssistantConfirmRequest req) {
        if (draft == null) {
            return null;
        }
        switch (action) {
            case "update_task":
                return trim(req == null ? null : req.getTaskId()) != null ? trim(req.getTaskId()) : trim(draft.getTaskId());
            case "update_demand":
                return trim(req == null ? null : req.getDemandId()) != null ? trim(req.getDemandId()) : trim(draft.getDemandId());
            case "update_doc":
                return trim(req == null ? null : req.getDocId()) != null ? trim(req.getDocId()) : trim(draft.getDocId());
            case "update_case":
                return trim(req == null ? null : req.getCaseId()) != null ? trim(req.getCaseId()) : trim(draft.getCaseId());
            case "update_version":
                return trim(req == null ? null : req.getVersionId()) != null ? trim(req.getVersionId()) : trim(draft.getVersionId());
            default:
                return null;
        }
    }

    private Map<String, Object> snapshot(String table, Set<String> cols, String workspaceId, String id) {
        StringBuilder sb = new StringBuilder("select ");
        int i = 0;
        for (String c : cols) {
            if (i++ > 0) {
                sb.append(", ");
            }
            sb.append('`').append(c).append('`');
        }
        sb.append(" from `").append(table).append("` where id = ? and workspace_id = ?");
        List<Map<String, Object>> rows = jdbc.queryForList(sb.toString(), id, workspaceId);
        if (rows.isEmpty()) {
            return null;
        }
        Map<String, Object> raw = rows.get(0);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        for (String c : cols) {
            out.put(c, normalizeSnapshotValue(raw.get(c)));
        }
        return out;
    }

    @Transactional
    public String recordConfirmSuccess(String userId, String workspaceId, String requestId,
                                       AiAssistantPreview preview, AiAssistantDraft draft,
                                       AiAssistantConfirmRequest req, AiAssistantConfirmResponse out,
                                       LedgerCapture cap, String source) {
        try {
            Map<String, Object> existingRow = one("select id from ai_action_ledger where workspace_id = ? and request_id = ? and user_id = ? and status = 'applied' order by created_at desc limit 1",
                    workspaceId, requestId, userId);
            if (existingRow != null) {
                return str(existingRow.get("id"));
            }
            String action = preview != null ? preview.getAction() : (draft == null ? null : draft.getAction());
            String actionName = preview != null ? preview.getActionName()
                    : (draft == null ? null : draft.getActionName());
            if (trim(actionName) == null && action != null) {
                actionName = ACTION_LABELS.containsKey(action) ? ACTION_LABELS.get(action) : action;
            }
            String targetType = out.getKind() == null ? "unknown" : out.getKind();
            String targetId = "demand".equals(out.getKind()) ? out.getDemandId()
                    : "version".equals(out.getKind()) ? out.getVersionId()
                    : "doc".equals(out.getKind()) ? out.getDocId()
                    : "case".equals(out.getKind()) ? out.getCaseId()
                    : out.getTaskId();
            String projectId = out.getReqId();
            Map<String, Object> before = null;
            Map<String, Object> after = null;
            boolean undoable = false;
            String undoReason = null;
            if (cap != null && cap.before != null) {
                after = snapshot(cap.table, cap.cols, workspaceId, cap.targetId);
                before = cap.before;
                if (after != null && !before.equals(after)) {
                    undoable = true;
                } else {
                    undoReason = "本次未改动可撤销字段";
                }
                if (projectId == null) {
                    projectId = cap.projectId;
                }
                if (targetId == null) {
                    targetId = cap.targetId;
                }
            } else if (action != null && (action.startsWith("create") || action.startsWith("add_")
                    || action.startsWith("save_") || action.endsWith("_action"))) {
                undoReason = "新建或流程类操作请在对象详情里调整；系统不自动删除已创建内容";
            } else {
                undoReason = "该动作涉及多个对象或流程，暂不支持一键撤销";
            }
            List<Map<String, Object>> diff = new ArrayList<Map<String, Object>>();
            if (preview != null && preview.getChanges() != null) {
                for (AiAssistantPreviewChange c : preview.getChanges()) {
                    Map<String, Object> row = new LinkedHashMap<String, Object>();
                    row.put("field", c.getField());
                    row.put("label", c.getLabel());
                    row.put("before", c.getBefore());
                    row.put("after", c.getAfter());
                    diff.add(row);
                }
            }
            if (diff.isEmpty() && before != null && after != null && cap.cols != null) {
                for (String col : cap.cols) {
                    if (eqVal(before.get(col), after.get(col))) {
                        continue;
                    }
                    Map<String, Object> row = new LinkedHashMap<String, Object>();
                    row.put("field", col);
                    row.put("label", COL_LABELS.containsKey(col) ? COL_LABELS.get(col) : col);
                    row.put("before", before.get(col));
                    row.put("after", after.get(col));
                    diff.add(row);
                }
            }
            String userName = userName(userId);
            String ledgerId = Ids.gen("al");
            jdbc.update("insert into ai_action_ledger (id, workspace_id, user_id, user_name, project_id, action, action_name, "
                            + "target_type, target_id, target_title, summary, before_json, after_json, diff_json, status, undoable, "
                            + "undo_reason, request_id, source, created_at, updated_at) "
                            + "values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'applied',?,?,?,?,now(),now())",
                    ledgerId, workspaceId, userId, userName, projectId,
                    action, actionName, targetType, targetId, cut(out.getTitle(), 200), cut(out.getMessage(), 500),
                    before == null ? null : jsonText(before), after == null ? null : jsonText(after), jsonText(diff),
                    undoable ? 1 : 0, undoReason, requestId, norm(source, "assistant"));
            return ledgerId;
        } catch (Exception ignored) {
            /* 台账写入失败不影响已成功的业务写入 */
            return null;
        }
    }

    @Transactional
    public void recordConfirmFailure(String userId, String workspaceId, String requestId,
                                     AiAssistantPreview preview, AiAssistantDraft draft,
                                     AiAssistantConfirmRequest req, LedgerCapture cap,
                                     String errorMessage) {
        try {
            String action = preview != null ? preview.getAction() : (draft == null ? null : draft.getAction());
            String actionName = preview != null ? preview.getActionName()
                    : (draft == null ? null : draft.getActionName());
            if (trim(actionName) == null && action != null) {
                actionName = ACTION_LABELS.containsKey(action) ? ACTION_LABELS.get(action) : action;
            }
            String targetType = "unknown";
            String targetId = cap == null ? null : cap.targetId;
            if (action != null) {
                if (action.contains("task")) targetType = "task";
                else if (action.contains("demand")) targetType = "demand";
                else if (action.contains("doc")) targetType = "doc";
                else if (action.contains("case")) targetType = "case";
                else if (action.contains("version")) targetType = "version";
            }
            List<Map<String, Object>> diff = new ArrayList<Map<String, Object>>();
            if (preview != null && preview.getChanges() != null) {
                for (AiAssistantPreviewChange c : preview.getChanges()) {
                    Map<String, Object> row = new LinkedHashMap<String, Object>();
                    row.put("field", c.getField());
                    row.put("label", c.getLabel());
                    row.put("before", c.getBefore());
                    row.put("after", c.getAfter());
                    diff.add(row);
                }
            }
            jdbc.update("insert into ai_action_ledger (id, workspace_id, user_id, user_name, project_id, action, action_name, "
                            + "target_type, target_id, target_title, summary, diff_json, status, undoable, undo_reason, "
                            + "request_id, source, error_message, created_at, updated_at) "
                            + "values (?,?,?,?,?,?,?,?,?,?,?,?,'failed',0,'执行未成功，无需撤销',?,?,?,now(),now())",
                    Ids.gen("al"), workspaceId, userId, userName(userId),
                    cap == null ? null : cap.projectId, action, actionName, targetType, targetId,
                    preview == null ? (draft == null ? null : cut(draft.getTitle(), 200)) : cut(preview.getTitle(), 200),
                    cut(errorMessage, 500), jsonText(diff), requestId,
                    draft == null ? "assistant" : "assistant", cut(errorMessage, 500));
        } catch (Exception ignored) {
            /* 失败留痕尽力而为 */
        }
    }

    public Map<String, Object> ledgerList(String userId, String workspaceId, String filterUserId,
                                          String projectId, String action, String status,
                                          int offset, int limit) {
        requireMember(workspaceId, userId);
        boolean all = canManage(workspaceId, userId);
        int lim = clampLimit(limit);
        int off = Math.max(0, offset);
        StringBuilder where = new StringBuilder(" where workspace_id = ?");
        List<Object> args = new ArrayList<Object>();
        args.add(workspaceId);
        if (!all) {
            where.append(" and user_id = ?");
            args.add(userId);
        } else if (trim(filterUserId) != null) {
            where.append(" and user_id = ?");
            args.add(trim(filterUserId));
        }
        if (trim(projectId) != null) {
            where.append(" and project_id = ?");
            args.add(trim(projectId));
        }
        if (trim(action) != null) {
            where.append(" and action = ?");
            args.add(trim(action));
        }
        if (trim(status) != null) {
            where.append(" and status = ?");
            args.add(trim(status));
        }
        Integer total = count("select count(*) from ai_action_ledger" + where, args.toArray());
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select id, workspace_id, user_id, user_name, project_id, action, action_name, target_type, target_id, "
                        + "target_title, summary, diff_json, status, undoable, undo_reason, request_id, source, "
                        + "error_message, undone_at, created_at from ai_action_ledger" + where
                        + " order by created_at desc, id desc limit ? offset ?", append(args, lim, off));
        List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
        for (Map<String, Object> r : rows) {
            items.add(ledgerItem(r));
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("items", items);
        out.put("total", nzInt(total));
        out.put("offset", off);
        out.put("limit", lim);
        out.put("canViewAll", all);
        if (all) {
            Map<String, Object> options = new LinkedHashMap<String, Object>();
            List<Map<String, Object>> users = new ArrayList<Map<String, Object>>();
            List<Map<String, Object>> userRows = jdbc.queryForList(
                    "select distinct u.id, u.display_name from workspace_member m join app_user u on u.id = m.user_id "
                            + "where m.workspace_id = ? order by u.display_name", workspaceId);
            for (Map<String, Object> u : userRows) {
                Map<String, Object> x = new LinkedHashMap<String, Object>();
                x.put("id", str(u.get("id")));
                x.put("name", str(u.get("display_name")));
                users.add(x);
            }
            List<Map<String, Object>> projects = new ArrayList<Map<String, Object>>();
            List<Map<String, Object>> projectRows = jdbc.queryForList(
                    "select id, name from requirement where workspace_id = ? and archived_at is null order by sort_order, name",
                    workspaceId);
            for (Map<String, Object> p : projectRows) {
                Map<String, Object> x = new LinkedHashMap<String, Object>();
                x.put("id", str(p.get("id")));
                x.put("name", str(p.get("name")));
                projects.add(x);
            }
            options.put("users", users);
            options.put("projects", projects);
            out.put("options", options);
        }
        return out;
    }

    public Map<String, Object> ledgerGet(String userId, String workspaceId, String id) {
        requireMember(workspaceId, userId);
        Map<String, Object> r = one("select * from ai_action_ledger where id = ? and workspace_id = ?", id, workspaceId);
        if (r == null) {
            throw AppException.notFound("台账记录不存在");
        }
        if (!canManage(workspaceId, userId) && !userId.equals(str(r.get("user_id")))) {
            throw AppException.notFound("台账记录不存在");
        }
        Map<String, Object> m = ledgerItem(r);
        m.put("before", parseJsonMap(str(r.get("before_json"))));
        m.put("after", parseJsonMap(str(r.get("after_json"))));
        m.put("requestId", str(r.get("request_id")));
        return m;
    }

    private Map<String, Object> ledgerItem(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", str(r.get("id")));
        m.put("workspaceId", str(r.get("workspace_id")));
        m.put("userId", str(r.get("user_id")));
        m.put("userName", str(r.get("user_name")));
        m.put("projectId", str(r.get("project_id")));
        m.put("action", str(r.get("action")));
        m.put("actionName", str(r.get("action_name")));
        m.put("targetType", str(r.get("target_type")));
        m.put("targetId", str(r.get("target_id")));
        m.put("targetTitle", str(r.get("target_title")));
        m.put("summary", str(r.get("summary")));
        m.put("diff", parseJsonList(str(r.get("diff_json"))));
        m.put("status", str(r.get("status")));
        m.put("undoable", toInt(r.get("undoable")) != null && toInt(r.get("undoable")) == 1);
        m.put("undoReason", str(r.get("undo_reason")));
        m.put("source", str(r.get("source")));
        m.put("errorMessage", str(r.get("error_message")));
        m.put("undoneAt", timeText(r.get("undone_at")));
        m.put("createdAt", timeText(r.get("created_at")));
        return m;
    }

    @Transactional
    public Map<String, Object> ledgerUndo(String userId, String workspaceId, String id, String source) {
        requireMember(workspaceId, userId);
        Map<String, Object> r = one("select * from ai_action_ledger where id = ? and workspace_id = ?", id, workspaceId);
        if (r == null) {
            throw AppException.notFound("台账记录不存在");
        }
        if (!userId.equals(str(r.get("user_id"))) && !canManage(workspaceId, userId)) {
            throw AppException.notFound("台账记录不存在");
        }
        if (!"applied".equals(str(r.get("status")))) {
            throw AppException.badRequest("当前状态不可撤销");
        }
        if (toInt(r.get("undoable")) == null || toInt(r.get("undoable")) != 1) {
            throw AppException.badRequest(str(r.get("undo_reason")) == null ? "该操作不支持一键撤销" : str(r.get("undo_reason")));
        }
        String action = str(r.get("action"));
        String table = TABLE_BY_ACTION.get(action);
        Set<String> allowed = COLS_BY_ACTION.get(action);
        if (table == null || allowed == null) {
            throw AppException.badRequest("该动作不支持一键撤销");
        }
        String targetId = str(r.get("target_id"));
        Map<String, Object> before = parseJsonMap(str(r.get("before_json")));
        Map<String, Object> after = parseJsonMap(str(r.get("after_json")));
        if (before == null || after == null || targetId == null) {
            throw AppException.badRequest("缺少撤销所需的变更快照");
        }
        assertTargetWritable(workspaceId, userId, table, targetId);
        Map<String, Object> current = snapshot(table, allowed, workspaceId, targetId);
        if (current == null) {
            throw AppException.badRequest("目标对象已不存在，无法自动撤销");
        }
        List<String> changedCols = new ArrayList<String>();
        for (String col : allowed) {
            if (!eqVal(before.get(col), after.get(col))) {
                changedCols.add(col);
            }
        }
        if (changedCols.isEmpty()) {
            throw AppException.badRequest("没有可恢复的字段变化");
        }
        for (String col : changedCols) {
            if (!eqVal(current.get(col), after.get(col))) {
                throw AppException.badRequest("对象在 AI 写入后已被修改，无法安全撤销，请到对象详情手动调整");
            }
        }
        StringBuilder sql = new StringBuilder("update `").append(table).append("` set ");
        List<Object> args = new ArrayList<Object>();
        for (int i = 0; i < changedCols.size(); i++) {
            String col = changedCols.get(i);
            if (i > 0) {
                sql.append(", ");
            }
            sql.append('`').append(col).append("` = ?");
            args.add(before.get(col));
        }
        sql.append(" where id = ? and workspace_id = ?");
        args.add(targetId);
        args.add(workspaceId);
        jdbc.update(sql.toString(), args.toArray());
        jdbc.update("update ai_action_ledger set status = 'undone', undone_at = now(), updated_at = now() where id = ?", id);
        auditUndo(userId, workspaceId, action, targetId, source);
        Map<String, Object> res = ledgerGet(userId, workspaceId, id);
        res.put("restoredFields", changedCols);
        return res;
    }

    private void auditUndo(String userId, String workspaceId, String action, String targetId, String source) {
        try {
            jdbc.update("insert into audit_log (workspace_id, actor_id, actor_name, action, target_type, target_id, target_name, "
                            + "result, detail, created_at) values (?,?,?,?,?,?,?,?,?,now())",
                    workspaceId, userId, userName(userId), "ai_action_undo", "ai_action_ledger", targetId,
                    cut(action, 100), "success", "撤销 AI 写入：" + action + (source == null ? "" : "（" + source + "）"));
        } catch (Exception ignored) {
            /* 审计表字段若有差异不影响撤销结果 */
        }
    }

    // ==================== 指标 ====================

    public Map<String, Object> metrics(String userId, String workspaceId, int days) {
        requireMember(workspaceId, userId);
        int d = Math.max(1, Math.min(90, days));
        LocalDateTime since = LocalDateTime.now(ZONE).minusDays(d - 1).toLocalDate().atStartOfDay();
        Integer draftTotal = count("select count(*) from ai_draft_item where workspace_id = ? and is_latest = 1 and status = 'active' and created_at >= ?", workspaceId, since);
        Integer draftAdopted = count("select count(*) from ai_draft_item where workspace_id = ? and is_latest = 1 and status = 'active' and adopted = 1 and created_at >= ?", workspaceId, since);
        Integer ledgerTotal = count("select count(*) from ai_action_ledger where workspace_id = ? and created_at >= ?", workspaceId, since);
        Integer ledgerFailed = count("select count(*) from ai_action_ledger where workspace_id = ? and status = 'failed' and created_at >= ?", workspaceId, since);
        Integer ledgerUndone = count("select count(*) from ai_action_ledger where workspace_id = ? and status = 'undone' and created_at >= ?", workspaceId, since);
        Map<String, Object> usage = one("select coalesce(sum(calls),0) as calls, coalesce(sum(failures),0) as failures "
                + "from ai_usage_daily where workspace_id = ? and day >= ?", workspaceId, since.toLocalDate());
        int calls = usage == null ? 0 : nzInt(toInt(usage.get("calls")));
        int failures = usage == null ? 0 : nzInt(toInt(usage.get("failures")));
        int totalWrites = nzInt(ledgerTotal) + calls;
        int totalFailures = nzInt(ledgerFailed) + failures;
        double failureRate = totalWrites == 0 ? 0.0 : Math.round(totalFailures * 10000.0 / totalWrites) / 10000.0;
        double adoptRate = nzInt(draftTotal) == 0 ? 0.0 : Math.round(nzInt(draftAdopted) * 10000.0 / nzInt(draftTotal)) / 10000.0;
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("windowDays", d);
        out.put("since", since.toLocalDate().toString());
        Map<String, Object> drafts = new LinkedHashMap<String, Object>();
        drafts.put("total", nzInt(draftTotal));
        drafts.put("adopted", nzInt(draftAdopted));
        drafts.put("adoptionRate", adoptRate);
        out.put("drafts", drafts);
        Map<String, Object> ledger = new LinkedHashMap<String, Object>();
        ledger.put("total", nzInt(ledgerTotal));
        ledger.put("failed", nzInt(ledgerFailed));
        ledger.put("undone", nzInt(ledgerUndone));
        ledger.put("applied", Math.max(0, nzInt(ledgerTotal) - nzInt(ledgerFailed) - nzInt(ledgerUndone)));
        out.put("ledger", ledger);
        Map<String, Object> repeat = new LinkedHashMap<String, Object>();
        repeat.put("unitMinutes", 3);
        repeat.put("estimatedMinutesSaved", nzInt(draftAdopted) * 3);
        repeat.put("basis", "按每条被采纳的 AI 草稿估算节省 3 分钟重复录入（字段补全/正文初稿）");
        out.put("repeatEntry", repeat);
        Map<String, Object> failure = new LinkedHashMap<String, Object>();
        failure.put("aiCalls", calls);
        failure.put("aiCallFailures", failures);
        failure.put("writeFailures", totalFailures);
        failure.put("failureRate", failureRate);
        failure.put("basis", "失败率 = (AI 调用失败 + AI 写入失败) / (AI 调用 + AI 写入总数)");
        out.put("failure", failure);
        out.put("generatedAt", nowText());
        return out;
    }

    // ==================== 工具 ====================

    public static final class LedgerCapture {
        public String action;
        public String table;
        public Set<String> cols;
        public String targetId;
        public String projectId;
        public Map<String, Object> before;
    }

    private void requireMember(String workspaceId, String userId) {
        if (workspaceId == null || userId == null) {
            throw AppException.badRequest("缺少空间或用户");
        }
        Integer n = count("select count(*) from workspace_member where workspace_id = ? and user_id = ?", workspaceId, userId);
        if (nzInt(n) == 0) {
            throw AppException.badRequest("你不在该空间，无法查看");
        }
    }

    private boolean canManage(String workspaceId, String userId) {
        Map<String, Object> user = one("select role from app_user where id = ?", userId);
        if (user != null && "admin".equals(str(user.get("role")))) {
            return true;
        }
        Map<String, Object> m = one("select role from workspace_member where workspace_id = ? and user_id = ?", workspaceId, userId);
        String role = m == null ? null : str(m.get("role"));
        return "owner".equals(role) || "admin".equals(role);
    }

    private void assertProjectView(String workspaceId, String userId, String projectId) {
        if (projectId == null || projectId.trim().isEmpty()) {
            return;
        }
        if (!projectAccess.canView(workspaceId, userId, projectId)) {
            throw AppException.notFound("对象不存在或你没有访问权限");
        }
    }

    private String projectName(String projectId) {
        Map<String, Object> r = one("select name from requirement where id = ? and workspace_id is not null", projectId);
        if (r == null) {
            r = one("select name from requirement where id = ?", projectId);
        }
        return r == null ? null : str(r.get("name"));
    }

    private String boardColumnName(String workspaceId, String col) {
        if (col == null) {
            return null;
        }
        Map<String, Object> r = one("select name from board_column where workspace_id = ? and id = ?", workspaceId, col);
        return r == null ? col : str(r.get("name"));
    }

    /** 文档上下文与撤销共用的读取门控：项目/公共区容器 + 文档草稿/可见范围，口径同 RequirementDocService.getVisible */
    private void assertDocVisible(String workspaceId, String userId, Map<String, Object> docRow) {
        String reqId = str(docRow.get("req_id"));
        Requirement project = null;
        if (reqId != null) {
            Map<String, Object> p = one("select id, workspace_id, name, container_kind, set_id from requirement where id = ? and workspace_id = ?",
                    reqId, workspaceId);
            if (p == null) {
                throw AppException.notFound("文档不存在或你没有访问权限");
            }
            project = new Requirement();
            project.setId(str(p.get("id")));
            project.setWorkspaceId(str(p.get("workspace_id")));
            project.setName(str(p.get("name")));
            project.setContainerKind(str(p.get("container_kind")));
            project.setSetId(str(p.get("set_id")));
        }
        projectAccess.assertViewDocProject(workspaceId, userId, project);
        String visibility = str(docRow.get("visibility"));
        String owner = str(docRow.get("owner_user_id"));
        LocalDateTime publishedAt = toLocalDateTime(docRow.get("published_at"));
        String role = projectAccess.roleOf(workspaceId, userId);
        boolean member = false;
        if (publishedAt != null && RequirementDocService.VIS_MEMBERS.equals(visibility) && userId != null) {
            member = nzInt(count("select count(*) from doc_visibility_member where doc_id = ? and user_id = ?",
                    str(docRow.get("id")), userId)) > 0;
        }
        if (!RequirementDocService.canSeeDoc(visibility, owner, publishedAt, userId, role, member)) {
            throw AppException.notFound("文档不存在或你没有访问权限");
        }
    }

    /** 撤销前复核目标仍在当前用户可写范围内，避免用旧台账恢复已失权/已删除对象 */
    private void assertTargetWritable(String workspaceId, String userId, String table, String targetId) {
        if ("requirement_doc".equals(table)) {
            Map<String, Object> doc = one("select id, workspace_id, req_id, owner, owner_user_id, published_at, visibility, deleted_at "
                    + "from requirement_doc where id = ? and workspace_id = ?", targetId, workspaceId);
            if (doc == null || doc.get("deleted_at") != null) {
                throw AppException.badRequest("目标文档已不存在或已删除，无法自动撤销");
            }
            assertDocVisible(workspaceId, userId, doc);
            projectAccess.assertWrite(workspaceId, userId, str(doc.get("req_id")));
            return;
        }
        Map<String, Object> meta = one("select req_id from " + table + " where id = ? and workspace_id = ?", targetId, workspaceId);
        projectAccess.assertWrite(workspaceId, userId, meta == null ? null : str(meta.get("req_id")));
    }

    private static LocalDateTime toLocalDateTime(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof LocalDateTime) {
            return (LocalDateTime) v;
        }
        if (v instanceof Timestamp) {
            return ((Timestamp) v).toLocalDateTime();
        }
        String s = String.valueOf(v).trim();
        if (s.isEmpty()) {
            return null;
        }
        try {
            return LocalDateTime.parse(s.replace(' ', 'T'));
        } catch (Exception e) {
            try {
                return LocalDate.parse(s.length() >= 10 ? s.substring(0, 10) : s).atStartOfDay();
            } catch (Exception ignored) {
                return null;
            }
        }
    }

    private String statusLabel(String status) {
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

    private String userName(String userId) {
        if (userId == null) {
            return null;
        }
        Map<String, Object> r = one("select display_name from app_user where id = ?", userId);
        return r == null ? null : str(r.get("display_name"));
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

    private static Object[] append(List<Object> args, Object... extra) {
        List<Object> all = new ArrayList<Object>(args);
        Collections.addAll(all, extra);
        return all.toArray();
    }

    private int clampLimit(int limit) {
        if (limit <= 0) {
            return DEFAULT_LIMIT;
        }
        return Math.min(limit, MAX_LIMIT);
    }

    private String jsonText(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof String) {
            return (String) value;
        }
        try {
            return json.writeValueAsString(value);
        } catch (Exception e) {
            return null;
        }
    }

    private Map<String, Object> parseJsonMap(String text) {
        if (text == null || text.trim().isEmpty()) {
            return null;
        }
        try {
            return json.readValue(text, new TypeReference<Map<String, Object>>() { });
        } catch (Exception e) {
            return null;
        }
    }

    private List<Map<String, Object>> parseJsonList(String text) {
        if (text == null || text.trim().isEmpty()) {
            return new ArrayList<Map<String, Object>>();
        }
        try {
            return json.readValue(text, new TypeReference<List<Map<String, Object>>>() { });
        } catch (Exception e) {
            return new ArrayList<Map<String, Object>>();
        }
    }

    private static Object normalizeSnapshotValue(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof Timestamp) {
            return ((Timestamp) v).toLocalDateTime().toString();
        }
        if (v instanceof LocalDateTime) {
            return v.toString();
        }
        if (v instanceof LocalDate) {
            return v.toString();
        }
        if (v instanceof byte[]) {
            try {
                return new String((byte[]) v, "UTF-8");
            } catch (Exception e) {
                return null;
            }
        }
        if (v instanceof java.sql.Date) {
            return v.toString();
        }
        if (v instanceof Number || v instanceof Boolean) {
            return v;
        }
        return String.valueOf(v);
    }

    private static boolean eqVal(Object a, Object b) {
        if (a == null && b == null) {
            return true;
        }
        if (a == null || b == null) {
            return false;
        }
        return String.valueOf(a).equals(String.valueOf(b));
    }

    private static Integer toInt(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof Number) {
            return ((Number) v).intValue();
        }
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
        if (v == null) {
            return null;
        }
        String t = v.trim();
        return t.isEmpty() ? null : t;
    }

    private static String nz(String v) {
        return v == null ? "" : v;
    }

    private static String norm(String v, String fallback) {
        String t = trim(v);
        return t == null ? fallback : t.toLowerCase(Locale.ROOT);
    }

    private static String cut(String v, int max) {
        if (v == null) {
            return null;
        }
        String s = v.trim();
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static String plain(String html) {
        if (html == null) {
            return "";
        }
        return WS.matcher(TAG.matcher(html).replaceAll(" ")).replaceAll(" ").trim();
    }

    private static String excerpt(String text, int max) {
        if (text == null) {
            return null;
        }
        String s = plain(text);
        if (s.isEmpty()) {
            return null;
        }
        return s.length() <= max ? s : s.substring(0, max) + "…";
    }

    private static String dateText(Object v) {
        Object n = normalizeSnapshotValue(v);
        if (n == null) {
            return null;
        }
        String s = String.valueOf(n);
        return s.length() >= 10 ? s.substring(0, 10) : s;
    }

    private static String timeText(Object v) {
        Object n = normalizeSnapshotValue(v);
        if (n == null) {
            return null;
        }
        String s = String.valueOf(n);
        return s.length() > 16 ? s.substring(0, 16).replace('T', ' ') : s.replace('T', ' ');
    }

    private static String nowText() {
        return LocalDateTime.now(ZONE).format(DT);
    }
}

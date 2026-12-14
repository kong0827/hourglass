package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiAssistantConfirmRequest;
import com.hourglass.dto.AiAssistantConfirmResponse;
import com.hourglass.dto.AiAssistantDraft;
import com.hourglass.dto.AiAssistantPreview;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** AI 信任层：台账写入/撤销/查询与草稿架列表口径（不依赖数据库） */
class AiTrustServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String ADMIN = "A1";
    private static final String TASK = "T1";
    private static final String REQ = "REQ-1";
    private static final String DOC = "D1";

    private final ObjectMapper json = new ObjectMapper();

    @Test
    void captureSuccessWritesDiffAndUndoRestoresOriginalFields() {
        FakeDb db = new FakeDb();
        db.seedTask();
        AiTrustService service = new AiTrustService(db.jdbc, json, mock(ProjectAccessService.class));

        AiAssistantDraft draft = new AiAssistantDraft();
        draft.setAction("update_task");
        draft.setTaskId(TASK);
        AiAssistantConfirmRequest req = new AiAssistantConfirmRequest();
        req.setTaskId(TASK);

        AiTrustService.LedgerCapture cap = service.captureBefore(USER, WS, "update_task", draft, req);
        assertNotNull(cap);
        assertEquals("P1", cap.projectId);
        assertEquals("旧标题", cap.before.get("title"));
        assertEquals("旧描述", cap.before.get("description"));

        // 模拟业务写入发生
        db.task.put("title", "新标题");
        db.task.put("description", "新描述");

        AiAssistantPreview preview = new AiAssistantPreview();
        preview.setAction("update_task");
        preview.setActionName("更新工作项");
        preview.setChanges(Collections.emptyList()); // 没有显式 changes 时由前后快照兜底生成 diff
        AiAssistantConfirmResponse out = new AiAssistantConfirmResponse();
        out.setKind("task");
        out.setTaskId(TASK);
        out.setReqId("P1");
        out.setTitle("新标题");
        out.setMessage("已更新工作项");

        String ledgerId = service.recordConfirmSuccess(USER, WS, REQ, preview, draft, req, out, cap, "assistant");
        assertNotNull(ledgerId);
        Map<String, Object> row = db.ledger;
        assertEquals("applied", row.get("status"));
        assertEquals(1, row.get("undoable"));
        assertEquals("P1", row.get("project_id"));
        assertEquals("task", row.get("target_type"));
        assertEquals(TASK, row.get("target_id"));
        String diffJson = String.valueOf(row.get("diff_json"));
        assertTrue(diffJson.contains("title") && diffJson.contains("旧标题") && diffJson.contains("新标题"));
        assertTrue(diffJson.contains("description") && diffJson.contains("旧描述") && diffJson.contains("新描述"));

        Map<String, Object> undone = service.ledgerUndo(USER, WS, ledgerId, "test");
        assertEquals("undone", db.ledger.get("status"));
        assertEquals("旧标题", db.task.get("title"));
        assertEquals("旧描述", db.task.get("description"));
        assertTrue(((List<?>) undone.get("restoredFields")).containsAll(Arrays.asList("title", "description")));
        assertTrue(db.updates.stream().anyMatch(s -> s.startsWith("update `task` set")));
        assertTrue(db.updates.stream().anyMatch(s -> s.contains("insert into audit_log")));
    }

    @Test
    void repeatedConfirmReturnsExistingLedgerWithoutDuplicateInsert() {
        FakeDb db = new FakeDb();
        db.seedTask();
        db.existingApplied = 1;
        AiTrustService service = new AiTrustService(db.jdbc, json, mock(ProjectAccessService.class));
        AiAssistantDraft draft = new AiAssistantDraft();
        draft.setAction("update_task");
        draft.setTaskId(TASK);
        AiAssistantPreview preview = new AiAssistantPreview();
        preview.setAction("update_task");
        preview.setActionName("更新工作项");
        AiAssistantConfirmResponse out = new AiAssistantConfirmResponse();
        out.setKind("task");
        out.setTaskId(TASK);

        String id = service.recordConfirmSuccess(USER, WS, REQ, preview, draft, new AiAssistantConfirmRequest(), out, null, "assistant");
        assertEquals("al-existing", id);
        assertTrue(db.ledger.isEmpty());
        assertFalse(db.updates.stream().anyMatch(s -> s.startsWith("insert into ai_action_ledger")));
    }

    @Test
    void failureLedgerIsBestEffortAndNeverBreaksConfirm() {
        FakeDb db = new FakeDb();
        AiTrustService service = new AiTrustService(db.jdbc, json, mock(ProjectAccessService.class));
        AiAssistantDraft draft = new AiAssistantDraft();
        draft.setAction("update_task");
        draft.setTitle("改标题");
        AiAssistantPreview preview = new AiAssistantPreview();
        preview.setAction("update_task");
        preview.setActionName("更新工作项");
        service.recordConfirmFailure(USER, WS, REQ, preview, draft, new AiAssistantConfirmRequest(), null, "没有权限");
        assertEquals("failed", db.ledger.get("status"));
        assertEquals(0, db.ledger.get("undoable"));
        assertEquals("没有权限", db.ledger.get("error_message"));
        assertEquals("task", db.ledger.get("target_type"));

        db.throwOnLedgerInsert = true;
        service.recordConfirmFailure(USER, WS, REQ, preview, draft, new AiAssistantConfirmRequest(), null, "失败");
        // 即使台账写入异常也不向调用方抛出
        assertNull(service.recordConfirmSuccess(USER, WS, REQ, preview, draft, new AiAssistantConfirmRequest(), new AiAssistantConfirmResponse(), null, "assistant"));
    }

    @Test
    void undoRejectsNonUndoableOrModifiedTarget() {
        FakeDb db = new FakeDb();
        db.seedTask();
        AiTrustService service = new AiTrustService(db.jdbc, json, mock(ProjectAccessService.class));

        db.ledger = ledgerRow("al-1", USER, "applied", 0, "新建或流程类操作暂不支持一键撤销");
        AppException notUndoable = assertThrows(AppException.class, () -> service.ledgerUndo(USER, WS, "al-1", "test"));
        assertTrue(notUndoable.getMessage().contains("暂不支持一键撤销"));

        db.ledger = ledgerRow("al-2", USER, "applied", 1, null);
        db.task.put("title", "已被别人改过");
        AppException modified = assertThrows(AppException.class, () -> service.ledgerUndo(USER, WS, "al-2", "test"));
        assertTrue(modified.getMessage().contains("已被修改"));
        assertEquals("已被别人改过", db.task.get("title"));

        db.ledger = ledgerRow("al-3", "OTHER", "applied", 1, null);
        AppException notFound = assertThrows(AppException.class, () -> service.ledgerUndo(USER, WS, "al-3", "test"));
        assertEquals(404, notFound.getCode());
    }

    @Test
    void ledgerListScopesMemberToOwnRowsAndClampsPaging() {
        FakeDb db = new FakeDb();
        db.memberRole = "member";
        AiTrustService service = new AiTrustService(db.jdbc, json, mock(ProjectAccessService.class));

        Map<String, Object> own = service.ledgerList(USER, WS, "OTHER", "P1", "update_task", "applied", 0, 0);
        assertFalse((Boolean) own.get("canViewAll"));
        assertEquals(20, own.get("limit"));
        assertEquals(0, own.get("offset"));
        assertTrue(db.queries.stream().anyMatch(s -> s.contains("count(*) from ai_action_ledger where workspace_id = ? and user_id = ?")
                && s.contains("and project_id = ?")));

        db.admin = true;
        Map<String, Object> all = service.ledgerList(ADMIN, WS, USER, "P1", "update_task", "applied", 20, 100);
        assertTrue((Boolean) all.get("canViewAll"));
        assertEquals(50, all.get("limit"));
        assertEquals(20, all.get("offset"));
        assertTrue(all.containsKey("options"));
        @SuppressWarnings("unchecked")
        Map<String, Object> options = (Map<String, Object>) all.get("options");
        assertEquals(1, ((List<?>) options.get("users")).size());
        assertEquals(1, ((List<?>) options.get("projects")).size());
    }

    @Test
    void shelfDeletedTabQueriesByStatusNotLatestFlag() {
        FakeDb db = new FakeDb();
        db.memberRole = "admin";
        AiTrustService service = new AiTrustService(db.jdbc, json, mock(ProjectAccessService.class));

        service.shelfList(USER, WS, null, null, "deleted", 0, 20);
        String deletedSql = db.queries.stream().filter(s -> s.contains("from ai_draft_item") && s.contains("order by updated_at desc"))
                .findFirst().orElse("");
        assertTrue(deletedSql.contains("status = 'deleted'"), "已删除页签按状态列过滤: " + deletedSql);
        assertFalse(deletedSql.contains("is_latest = 1"), "已删除项 is_latest 已归零，不能再按当前版本过滤: " + deletedSql);

        db.queries.clear();
        service.shelfList(USER, WS, null, null, "active", 0, 20);
        String activeSql = db.queries.stream().filter(s -> s.contains("from ai_draft_item") && s.contains("order by updated_at desc"))
                .findFirst().orElse("");
        assertTrue(activeSql.contains("is_latest = 1") && activeSql.contains("status = ?"), "可用页签仍只看当前版本: " + activeSql);
    }

    @Test
    void metricsComputeAdoptionAndFailureRates() {
        FakeDb db = new FakeDb();
        db.draftTotal = 4;
        db.draftAdopted = 1;
        db.ledgerTotal = 4;
        db.ledgerFailed = 1;
        db.ledgerUndone = 1;
        db.calls = 10;
        db.failures = 2;
        AiTrustService service = new AiTrustService(db.jdbc, json, mock(ProjectAccessService.class));

        Map<String, Object> m = service.metrics(USER, WS, 7);
        assertEquals(7, m.get("windowDays"));
        @SuppressWarnings("unchecked")
        Map<String, Object> drafts = (Map<String, Object>) m.get("drafts");
        assertEquals(4, drafts.get("total"));
        assertEquals(1, drafts.get("adopted"));
        assertEquals(0.25, drafts.get("adoptionRate"));
        @SuppressWarnings("unchecked")
        Map<String, Object> ledger = (Map<String, Object>) m.get("ledger");
        assertEquals(4, ledger.get("total"));
        assertEquals(1, ledger.get("failed"));
        assertEquals(1, ledger.get("undone"));
        assertEquals(2, ledger.get("applied"));
        @SuppressWarnings("unchecked")
        Map<String, Object> repeat = (Map<String, Object>) m.get("repeatEntry");
        assertEquals(3, repeat.get("estimatedMinutesSaved"));
        @SuppressWarnings("unchecked")
        Map<String, Object> failure = (Map<String, Object>) m.get("failure");
        assertEquals(10, failure.get("aiCalls"));
        assertEquals(2, failure.get("aiCallFailures"));
        assertEquals(3, failure.get("writeFailures"));
        assertEquals(0.2143, failure.get("failureRate"));
    }

    @Test
    void docContextEnforcesDocumentVisibilityAndMembership() {
        FakeDb db = new FakeDb();
        db.doc = docRow(null, "OTHER", "team");
        db.docProject = docProjectRow("P1");
        ProjectAccessService pa = mock(ProjectAccessService.class);
        when(pa.roleOf(WS, USER)).thenReturn("member");
        AiTrustService service = new AiTrustService(db.jdbc, json, pa);

        AppException draft = assertThrows(AppException.class, () -> service.context(USER, WS, "doc", DOC));
        assertEquals(404, draft.getCode(), "未发布草稿仅作者与管理员可见");

        db.doc = docRow("2026-12-15 01:00:00", "OTHER", "personal");
        AppException personal = assertThrows(AppException.class, () -> service.context(USER, WS, "doc", DOC));
        assertEquals(404, personal.getCode(), "仅自己可见的文档对他人不可见");

        db.doc = docRow("2026-12-15 01:00:00", "OTHER", "members");
        db.docMember = 0;
        AppException notMember = assertThrows(AppException.class, () -> service.context(USER, WS, "doc", DOC));
        assertEquals(404, notMember.getCode(), "指定成员文档不在名单内不可见");

        db.docMember = 1;
        Map<String, Object> ok = service.context(USER, WS, "doc", DOC);
        assertEquals("doc", ok.get("objectType"));
        @SuppressWarnings("unchecked")
        Map<String, Object> obj = (Map<String, Object>) ok.get("object");
        assertEquals("文档标题", obj.get("title"));

        db.doc = docRow(null, USER, "team");
        Map<String, Object> own = service.context(USER, WS, "doc", DOC);
        assertNotNull(own.get("outboundText"), "作者本人可读取自己的草稿");
    }

    @Test
    void docContextUsesContainerProjectDocAccess() {
        FakeDb db = new FakeDb();
        db.doc = docRow("2026-12-15 01:00:00", "OTHER", "team");
        db.docProject = docProjectRow("P1");
        ProjectAccessService pa = mock(ProjectAccessService.class);
        when(pa.roleOf(WS, USER)).thenReturn("member");
        doThrow(AppException.notFound("文档不存在或你没有访问权限"))
                .when(pa).assertViewDocProject(eq(WS), eq(USER), any(com.hourglass.entity.Requirement.class));
        AiTrustService service = new AiTrustService(db.jdbc, json, pa);
        AppException denied = assertThrows(AppException.class, () -> service.context(USER, WS, "doc", DOC));
        assertEquals(404, denied.getCode());
    }

    @Test
    void contextOutboundTextOnlyContainsIncludedChips() {
        FakeDb db = new FakeDb();
        db.seedTask();
        db.task.put("board_column", "doing");
        db.task.put("req_id", "P1");
        db.task.put("owner", "张三");
        db.task.put("description", "描述正文");
        db.task.put("is_blocked", 0);
        ProjectAccessService pa = mock(ProjectAccessService.class);
        when(pa.canView(WS, USER, "P1")).thenReturn(true);
        AiTrustService service = new AiTrustService(db.jdbc, json, pa);

        Map<String, Object> ctx = service.context(USER, WS, "task", TASK);
        String outbound = String.valueOf(ctx.get("outboundText"));
        assertFalse(outbound.startsWith("对象："), "不再额外拼接未受 chip 控制的对象标题: " + outbound);
        assertTrue(outbound.contains("标题：旧标题"), outbound);
        assertTrue(outbound.contains("看板列：进行中"), outbound);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> chips = (List<Map<String, Object>>) ctx.get("chips");
        StringBuilder expect = new StringBuilder();
        for (int i = 0; i < chips.size() && i < 12; i++) {
            if (expect.length() > 0) expect.append("\n");
            Map<String, Object> ch = chips.get(i);
            expect.append(ch.get("label")).append("：").append(ch.get("value"));
        }
        assertEquals(expect.toString(), outbound);
        assertTrue(db.queries.stream().anyMatch(q -> q.contains("from board_column where workspace_id = ? and id = ?")),
                "看板列名称按当前空间查询");
    }

    @Test
    void ledgerUndoRechecksTargetProjectWritePermission() {
        FakeDb db = new FakeDb();
        db.seedTask();
        db.task.put("title", "新标题");
        db.ledger = ledgerRow("al-9", USER, "applied", 1, null);
        ProjectAccessService pa = mock(ProjectAccessService.class);
        doThrow(new AppException(403, "你对该项目只有查看权限"))
                .when(pa).assertWrite(WS, USER, "P1");
        AiTrustService service = new AiTrustService(db.jdbc, json, pa);

        AppException denied = assertThrows(AppException.class, () -> service.ledgerUndo(USER, WS, "al-9", "test"));
        assertEquals(403, denied.getCode());
        assertEquals("新标题", db.task.get("title"));
        assertEquals("applied", db.ledger.get("status"));
    }

    @Test
    void metricsDraftCountsOnlyLatestActiveVersions() {
        FakeDb db = new FakeDb();
        AiTrustService service = new AiTrustService(db.jdbc, json, mock(ProjectAccessService.class));
        service.metrics(USER, WS, 7);
        assertTrue(db.queries.stream().anyMatch(q -> q.startsWith("select count(*) from ai_draft_item")
                && q.contains("is_latest = 1 and status = 'active'")));
    }

    private Map<String, Object> docRow(String publishedAt, String owner, String visibility) {
        Map<String, Object> row = new LinkedHashMap<String, Object>();
        row.put("id", DOC);
        row.put("workspace_id", WS);
        row.put("req_id", "P1");
        row.put("title", "文档标题");
        row.put("doc_type", "requirement");
        row.put("status", "active");
        row.put("visibility", visibility);
        row.put("owner", "负责人");
        row.put("owner_user_id", owner);
        row.put("published_at", publishedAt);
        row.put("content_brief", "文档摘要");
        row.put("updated_at", "2026-12-15 01:00:00");
        return row;
    }

    private Map<String, Object> docProjectRow(String id) {
        Map<String, Object> p = new LinkedHashMap<String, Object>();
        p.put("id", id);
        p.put("workspace_id", WS);
        p.put("name", "项目一");
        p.put("container_kind", null);
        p.put("set_id", null);
        return p;
    }

    private Map<String, Object> ledgerRow(String id, String userId, String status, int undoable, String undoReason) {
        Map<String, Object> row = new LinkedHashMap<String, Object>();
        row.put("id", id);
        row.put("workspace_id", WS);
        row.put("user_id", userId);
        row.put("user_name", "测试用户");
        row.put("project_id", "P1");
        row.put("action", "update_task");
        row.put("action_name", "更新工作项");
        row.put("target_type", "task");
        row.put("target_id", TASK);
        row.put("target_title", "任务");
        row.put("summary", "更新任务");
        row.put("before_json", "{\"title\":\"旧标题\"}");
        row.put("after_json", "{\"title\":\"新标题\"}");
        row.put("diff_json", "[{\"field\":\"title\",\"label\":\"标题\",\"before\":\"旧标题\",\"after\":\"新标题\"}]");
        row.put("status", status);
        row.put("undoable", undoable);
        row.put("undo_reason", undoReason);
        row.put("request_id", REQ);
        row.put("source", "assistant");
        row.put("created_at", "2026-12-15 01:00:00");
        return row;
    }

    /** 用默认 Answer 模拟 JdbcTemplate，按 SQL 语义返回可预测数据 */
    private static final class FakeDb {
        Map<String, Object> task = new LinkedHashMap<String, Object>();
        Map<String, Object> ledger = new LinkedHashMap<String, Object>();
        final List<String> updates = new ArrayList<String>();
        final List<String> queries = new ArrayList<String>();
        boolean admin = false;
        boolean member = true;
        String memberRole = "member";
        boolean throwOnLedgerInsert = false;
        int existingApplied = 0;
        int draftTotal = 0;
        int draftAdopted = 0;
        int ledgerTotal = 0;
        int ledgerFailed = 0;
        int ledgerUndone = 0;
        int listTotal = 0;
        int calls = 0;
        int failures = 0;
        Map<String, Object> doc = new LinkedHashMap<String, Object>();
        Map<String, Object> docProject = new LinkedHashMap<String, Object>();
        int docMember = 0;

        final JdbcTemplate jdbc = mock(JdbcTemplate.class, inv -> {
            String method = inv.getMethod().getName();
            Object[] raw = inv.getArguments();
            if ("queryForObject".equals(method)) {
                String sql = (String) raw[0];
                queries.add(sql);
                return countFor(sql);
            }
            if ("queryForList".equals(method)) {
                String sql = (String) raw[0];
                Object[] args = varargs(raw, 1);
                queries.add(sql);
                return rowsFor(sql, args);
            }
            if ("update".equals(method)) {
                String sql = (String) raw[0];
                Object[] args = varargs(raw, 1);
                updates.add(sql);
                return apply(sql, args);
            }
            return null;
        });

        void seedTask() {
            task.put("id", TASK);
            task.put("title", "旧标题");
            task.put("description", "旧描述");
            task.put("owner_user_id", null);
            task.put("priority", "P2");
            task.put("start_date", null);
            task.put("due_date", null);
            task.put("severity", null);
            task.put("category_id", null);
            task.put("item_type", "task");
            task.put("demand_id", null);
            task.put("estimate_minutes", null);
            task.put("test_estimate_minutes", null);
        }

        private Object countFor(String sql) {
            if (sql.startsWith("select count(*) from workspace_member where workspace_id = ? and user_id = ?")) {
                return member ? 1 : 0;
            }
            if (sql.startsWith("select count(*) from ai_action_ledger where workspace_id = ? and created_at >= ?")) return ledgerTotal;
            if (sql.startsWith("select count(*) from ai_action_ledger where workspace_id = ? and status = 'failed'")) return ledgerFailed;
            if (sql.startsWith("select count(*) from ai_action_ledger where workspace_id = ? and status = 'undone'")) return ledgerUndone;
            if (sql.startsWith("select count(*) from ai_action_ledger")) return listTotal;
            if (sql.startsWith("select count(*) from ai_draft_item where workspace_id = ? and is_latest = 1 and status = 'active' and adopted = 1 and created_at >= ?")) return draftAdopted;
            if (sql.startsWith("select count(*) from ai_draft_item where workspace_id = ? and is_latest = 1 and status = 'active' and created_at >= ?")) return draftTotal;
            if (sql.startsWith("select count(*) from doc_visibility_member where doc_id = ? and user_id = ?")) return docMember;
            if (sql.startsWith("select count(*) from ai_draft_item")) return 1;
            if (sql.startsWith("select coalesce(max(version), 0) from ai_draft_item")) return 0;
            return 0;
        }

        private List<Map<String, Object>> rowsFor(String sql, Object[] args) {
            if (sql.startsWith("select t.*, r.name as project_name from task t")) {
                if (task.isEmpty()) {
                    return Collections.emptyList();
                }
                Map<String, Object> row = new LinkedHashMap<String, Object>(task);
                row.put("project_name", "项目一");
                return Collections.singletonList(row);
            }
            if (sql.startsWith("select name from board_column where workspace_id = ? and id = ?")) {
                return Collections.singletonList(Collections.<String, Object>singletonMap("name", "进行中"));
            }
            if (sql.startsWith("select * from requirement_doc where id = ? and workspace_id = ? and deleted_at is null")
                    || sql.startsWith("select id, workspace_id, req_id, owner, owner_user_id, published_at, visibility, deleted_at from requirement_doc")) {
                return doc.isEmpty() ? Collections.<Map<String, Object>>emptyList()
                        : Collections.singletonList(new LinkedHashMap<String, Object>(doc));
            }
            if (sql.startsWith("select id, workspace_id, name, container_kind, set_id from requirement where id = ? and workspace_id = ?")) {
                return docProject.isEmpty() ? Collections.<Map<String, Object>>emptyList()
                        : Collections.singletonList(new LinkedHashMap<String, Object>(docProject));
            }
            if (sql.startsWith("select name from requirement where id = ?")) {
                return Collections.singletonList(Collections.<String, Object>singletonMap("name", "项目一"));
            }
            if (sql.contains("from `task` where id = ? and workspace_id = ?")) {
                return task.isEmpty() ? Collections.emptyList() : Collections.singletonList(new LinkedHashMap<String, Object>(task));
            }
            if (sql.startsWith("select req_id from task where id = ?")) {
                return Collections.singletonList(Collections.<String, Object>singletonMap("req_id", "P1"));
            }
            if (sql.startsWith("select display_name from app_user where id = ?")) {
                return Collections.singletonList(Collections.<String, Object>singletonMap("display_name", "测试用户"));
            }
            if (sql.startsWith("select role from app_user where id = ?")) {
                return admin ? Collections.singletonList(Collections.<String, Object>singletonMap("role", "admin"))
                        : Collections.<Map<String, Object>>emptyList();
            }
            if (sql.startsWith("select role from workspace_member where workspace_id = ? and user_id = ?")) {
                return Collections.singletonList(Collections.<String, Object>singletonMap("role", memberRole));
            }
            if (sql.contains("from workspace_member m join app_user u")) {
                return Collections.singletonList(Collections.<String, Object>singletonMap("display_name", "成员"));
            }
            if (sql.startsWith("select id, name from requirement where workspace_id = ? and archived_at is null")) {
                return Collections.singletonList(Collections.<String, Object>singletonMap("name", "项目一"));
            }
            if (sql.contains("from ai_action_ledger where workspace_id = ? and request_id = ?")) {
                return existingApplied > 0 ? Collections.singletonList(Collections.<String, Object>singletonMap("id", "al-existing"))
                        : Collections.<Map<String, Object>>emptyList();
            }
            if (sql.contains("from ai_action_ledger where id = ? and workspace_id = ?")) {
                return ledger.isEmpty() ? Collections.<Map<String, Object>>emptyList()
                        : Collections.singletonList(new LinkedHashMap<String, Object>(ledger));
            }
            if (sql.contains("from ai_action_ledger") && sql.contains("order by created_at desc")) {
                return Collections.<Map<String, Object>>emptyList();
            }
            if (sql.contains("from ai_usage_daily")) {
                Map<String, Object> u = new LinkedHashMap<String, Object>();
                u.put("calls", calls);
                u.put("failures", failures);
                return Collections.singletonList(u);
            }
            if (sql.contains("from ai_draft_item") && sql.contains("order by updated_at desc")) {
                return Collections.<Map<String, Object>>emptyList();
            }
            if (sql.contains("from ai_draft_item") && sql.contains("where id = ?")) {
                return Collections.<Map<String, Object>>emptyList();
            }
            return Collections.emptyList();
        }

        private int apply(String sql, Object[] args) {
            if (sql.startsWith("insert into ai_action_ledger")) {
                if (throwOnLedgerInsert) throw new IllegalStateException("ledger unavailable");
                ledger = new LinkedHashMap<String, Object>();
                if (sql.contains("'applied'")) {
                    ledger.put("id", args[0]);
                    ledger.put("workspace_id", args[1]);
                    ledger.put("user_id", args[2]);
                    ledger.put("user_name", args[3]);
                    ledger.put("project_id", args[4]);
                    ledger.put("action", args[5]);
                    ledger.put("action_name", args[6]);
                    ledger.put("target_type", args[7]);
                    ledger.put("target_id", args[8]);
                    ledger.put("target_title", args[9]);
                    ledger.put("summary", args[10]);
                    ledger.put("before_json", args[11]);
                    ledger.put("after_json", args[12]);
                    ledger.put("diff_json", args[13]);
                    ledger.put("status", "applied");
                    ledger.put("undoable", args[14]);
                    ledger.put("undo_reason", args[15]);
                    ledger.put("request_id", args[16]);
                    ledger.put("source", args[17]);
                    ledger.put("created_at", "2026-12-15 01:00:00");
                } else {
                    ledger.put("id", args[0]);
                    ledger.put("workspace_id", args[1]);
                    ledger.put("user_id", args[2]);
                    ledger.put("user_name", args[3]);
                    ledger.put("project_id", args[4]);
                    ledger.put("action", args[5]);
                    ledger.put("action_name", args[6]);
                    ledger.put("target_type", args[7]);
                    ledger.put("target_id", args[8]);
                    ledger.put("target_title", args[9]);
                    ledger.put("summary", args[10]);
                    ledger.put("diff_json", args[11]);
                    ledger.put("status", "failed");
                    ledger.put("undoable", 0);
                    ledger.put("undo_reason", "执行未成功，无需撤销");
                    ledger.put("request_id", args[12]);
                    ledger.put("source", args[13]);
                    ledger.put("error_message", args[14]);
                    ledger.put("created_at", "2026-12-15 01:00:00");
                }
                return 1;
            }
            if (sql.startsWith("update `task` set ")) {
                String setPart = sql.substring(sql.indexOf("set ") + 4, sql.indexOf(" where "));
                String[] parts = setPart.split(",");
                for (int i = 0; i < parts.length; i++) {
                    String part = parts[i].replace("`", "").trim();
                    String col = part.contains("=") ? part.substring(0, part.indexOf('=')).trim() : part;
                    task.put(col, args[i]);
                }
                return 1;
            }
            if (sql.contains("update ai_action_ledger set status = 'undone'")) {
                ledger.put("status", "undone");
                ledger.put("undone_at", "2026-12-15 01:00:00");
                return 1;
            }
            return 1;
        }

        private static Object[] varargs(Object[] raw, int idx) {
            if (raw.length <= idx) return new Object[0];
            if (raw.length == idx + 1 && raw[idx] instanceof Object[]) {
                return (Object[]) raw[idx];
            }
            List<Object> out = new ArrayList<Object>();
            for (int i = idx; i < raw.length; i++) {
                if (i == raw.length - 1 && raw[i] instanceof Object[]) {
                    out.addAll(Arrays.asList((Object[]) raw[i]));
                } else {
                    out.add(raw[i]);
                }
            }
            return out.toArray();
        }
    }
}

package com.hourglass.service;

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
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** AI 主动推荐只读接口：下一步排序、对象页建议条、缺陷回归建议、版本预检与关联候选（不依赖数据库） */
class AiProactiveServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String REQ = "P1";

    private final FakeDb db = new FakeDb();
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final AiProactiveService proactive = new AiProactiveService(db.jdbc, access);
    private final AiStage1Service stage1 = new AiStage1Service(db.jdbc, new com.fasterxml.jackson.databind.ObjectMapper(),
            access, mock(DemandQualityService.class), mock(SimilarItemService.class));

    AiProactiveServiceTest() {
        when(access.canView(anyString(), anyString(), anyString())).thenReturn(true);
        when(access.canViewAny(anyString(), anyString(),
                org.mockito.ArgumentMatchers.<String>anyList())).thenReturn(true);
    }

    // ==================== next-actions ====================

    @Test
    void demandNextActionsOrderFollowsAfterContext() {
        Map<String, Object> d = row("id", "D1", "req_id", REQ, "title", "审批通过后订单同步",
                "status", "pass", "version_id", null, "candidate_version_id", "V1");
        db.demand = d;
        db.versionRow = row("name", "V2.4", "req_id", REQ);
        db.docs = new ArrayList<Map<String, Object>>(Arrays.asList(row("id", "DOC1")));

        Map<String, Object> res = stage1.nextActions(USER, WS, "demand", "D1", "demand.saved");
        List<Map<String, Object>> acts = acts(res);
        assertEquals("ai_split", acts.get(0).get("key"));
        assertEquals(Boolean.TRUE, acts.get(0).get("primary"));
        assertEquals(Boolean.TRUE, acts.get(0).get("draft"));
        assertEquals("demand.split", acts.get(0).get("act"));
        Map<?, ?> prefill = (Map<?, ?>) acts.get(0).get("prefill");
        assertEquals("D1", prefill.get("demandId"));
        assertEquals(REQ, prefill.get("reqId"));
        assertEquals("plan_version", acts.get(1).get("key"));
        assertEquals("加入版本 V2.4", acts.get(1).get("label"));
        assertEquals(Boolean.TRUE, acts.get(1).get("primary"));
        assertEquals("demand.plan", acts.get(1).get("act"));
        assertEquals(Boolean.FALSE, acts.get(2).get("primary"));
        assertEquals("gen_cases", acts.get(2).get("key"));
        assertEquals("demand.saved", acts.get(0).get("after"));
        assertTrue(acts.size() >= 4);
        boolean hasDoc = false;
        for (Map<String, Object> a : acts) {
            if ("open_doc".equals(a.get("key"))) {
                hasDoc = true;
                assertEquals("1 份", a.get("reason"));
                assertTrue(String.valueOf(a.get("href")).startsWith("#/requirements?doc=DOC1"));
            }
        }
        assertTrue(hasDoc);
    }

    @Test
    void demandNextActionsAfterTasksCreatedPutsPlanAndCasesFirst() {
        db.demand = row("id", "D1", "req_id", REQ, "title", "T", "status", "pass",
                "version_id", null, "candidate_version_id", "V1");
        db.versionRow = row("name", "V2.4", "req_id", REQ);
        Map<String, Object> res = stage1.nextActions(USER, WS, "demand", "D1", "demand.tasks.created");
        List<Map<String, Object>> acts = acts(res);
        assertEquals("plan_version", acts.get(0).get("key"));
        assertEquals("gen_cases", acts.get(1).get("key"));
        assertEquals(Boolean.TRUE, acts.get(0).get("primary"));
        assertEquals(Boolean.TRUE, acts.get(1).get("primary"));
        for (int i = 2; i < acts.size(); i++) {
            assertEquals(Boolean.FALSE, acts.get(i).get("primary"));
        }
    }

    @Test
    void demandReviewStatusWithoutVersionFallsBackToOpenDemandAsSecondPrimary() {
        db.demand = row("id", "D1", "req_id", REQ, "title", "T", "status", "review",
                "version_id", null, "candidate_version_id", null);
        Map<String, Object> res = stage1.nextActions(USER, WS, "demand", "D1", null);
        List<Map<String, Object>> acts = acts(res);
        assertEquals("ai_split", acts.get(0).get("key"));
        assertEquals("open_demand", acts.get(1).get("key"));
        for (Map<String, Object> a : acts) {
            assertFalse("plan_version".equals(a.get("key")));
        }
    }

    @Test
    void genericObjectsStillReturnLegacyActionsWithPrimaryFlags() {
        db.demand = null;
        Map<String, Object> res = stage1.nextActions(USER, WS, "task", "T1", null);
        List<Map<String, Object>> acts = acts(res);
        assertEquals("task", acts.get(0).get("key"));
        assertEquals(Boolean.TRUE, acts.get(0).get("primary"));
        assertEquals(Boolean.TRUE, acts.get(1).get("primary"));
        assertEquals(Boolean.FALSE, acts.get(2).get("primary"));
    }

    // ==================== 需求对象页建议条 ====================

    @Test
    void demandSuggestionsAggregateTasksDocsAndDuplicate() {
        db.demand = row("id", "D1", "req_id", REQ, "title", "审批通过后订单状态同步失败",
                "description", "<p>企业微信审批回调后订单状态未同步</p>", "accept_text", "", "status", "pass");
        db.unlinkedTasks = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "T1", "item_no", 118, "title", "审批通过后订单状态同步失败处理", "description", "订单状态同步",
                        "demand_id", null),
                row("id", "T2", "item_no", 119, "title", "审批通过后订单状态未同步重试", "description", "重试",
                        "demand_id", null)));
        db.docs = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "DOC1", "title", "审批通过后订单状态同步失败说明", "content_brief", "订单状态同步", "content", "",
                        "req_id", REQ, "visibility", "team", "owner_user_id", "U2",
                        "published_at", "2026-12-01 00:00:00")));
        db.otherDemands = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "D2", "demand_no", 12, "title", "审批通过后订单状态同步失败", "description", "重复需求",
                        "status", "pass")));

        Map<String, Object> res = proactive.demandSuggestions(USER, WS, "D1");
        assertEquals(Boolean.TRUE, res.get("found"));
        List<Map<String, Object>> sugs = list(res.get("suggestions"));
        assertEquals(2, sugs.size());
        Map<String, Object> link = sugs.get(0);
        assertEquals("link", link.get("key"));
        assertTrue(String.valueOf(link.get("title")).contains("关联 3 个相关对象"));
        assertTrue(String.valueOf(link.get("title")).contains("2 个工作项"));
        assertTrue(String.valueOf(link.get("title")).contains("1 份文档"));
        assertEquals("demand.link", link.get("act"));
        assertFalse(list(link.get("basis")).isEmpty());
        Map<?, ?> cands = (Map<?, ?>) link.get("candidates");
        assertEquals(2, ((List<?>) cands.get("tasks")).size());
        assertEquals(1, ((List<?>) cands.get("docs")).size());
        Map<String, Object> dup = sugs.get(1);
        assertEquals("duplicate", dup.get("key"));
        assertTrue(String.valueOf(dup.get("title")).contains("可能重复"));
        assertNotNull(dup.get("href"));
    }

    @Test
    void demandSuggestionsReturnNotFoundWhenNoEvidence() {
        db.demand = row("id", "D1", "req_id", REQ, "title", "完全不同主题的需求",
                "description", "内容", "accept_text", "", "status", "pass");
        db.unlinkedTasks = new ArrayList<Map<String, Object>>();
        db.docs = new ArrayList<Map<String, Object>>();
        db.otherDemands = new ArrayList<Map<String, Object>>();
        Map<String, Object> res = proactive.demandSuggestions(USER, WS, "D1");
        assertEquals(Boolean.FALSE, res.get("found"));
        assertTrue(list(res.get("suggestions")).isEmpty());
    }

    @Test
    void demandSuggestionsHideWhenProjectNotViewable() {
        when(access.canView(anyString(), anyString(), anyString())).thenReturn(false);
        db.demand = row("id", "D1", "req_id", REQ, "title", "审批", "description", "", "accept_text", "", "status", "pass");
        Map<String, Object> res = proactive.demandSuggestions(USER, WS, "D1");
        assertEquals(Boolean.FALSE, res.get("found"));
        assertNull(res.get("reqId"));
        when(access.canView(anyString(), anyString(), anyString())).thenReturn(true);
    }

    @Test
    void demandSuggestionsSkipInvisibleDocs() {
        db.demand = row("id", "D1", "req_id", REQ, "title", "审批通过后订单状态同步失败",
                "description", "订单状态同步", "accept_text", "", "status", "pass");
        db.unlinkedTasks = new ArrayList<Map<String, Object>>();
        db.otherDemands = new ArrayList<Map<String, Object>>();
        db.docs = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "DOC1", "title", "审批通过后订单状态同步失败说明", "content_brief", "订单状态同步", "content", "",
                        "req_id", REQ, "visibility", "team", "owner_user_id", "U2",
                        "published_at", "2026-12-01 00:00:00"),
                row("id", "DOC2", "title", "审批通过后订单状态同步失败私有说明", "content_brief", "订单状态同步", "content", "",
                        "req_id", REQ, "visibility", "personal", "owner_user_id", "U2",
                        "published_at", "2026-12-01 00:00:00"),
                row("id", "DOC3", "title", "审批通过后订单状态同步失败草稿", "content_brief", "订单状态同步", "content", "",
                        "req_id", REQ, "visibility", "team", "owner_user_id", "U2",
                        "published_at", null)));
        Map<String, Object> res = proactive.demandSuggestions(USER, WS, "D1");
        List<Map<String, Object>> sugs = list(res.get("suggestions"));
        assertEquals(1, sugs.size());
        Map<?, ?> cands = (Map<?, ?>) sugs.get(0).get("candidates");
        List<?> docs = (List<?>) cands.get("docs");
        assertEquals(1, docs.size());
        assertEquals("DOC1", ((Map<?, ?>) docs.get(0)).get("id"));
    }

    // ==================== 缺陷修复后建议 ====================

    @Test
    void defectSuggestionsOnlyForPendingOrFailedBug() {
        db.task = row("id", "B1", "req_id", REQ, "title", "审批回调偶发 500", "description", "timeout",
                "item_type", "bug", "board_column", "testing", "regression_status", "passed",
                "demand_id", "D1", "category_id", "C1");
        Map<String, Object> res = proactive.defectSuggestions(USER, WS, "B1");
        assertEquals(Boolean.FALSE, res.get("found"));
        assertNull(res.get("regression"));

        db.task = row("id", "B1", "req_id", REQ, "title", "审批回调偶发 500", "description", "审批回调超时 timeout",
                "item_type", "task", "board_column", "testing", "regression_status", "pending",
                "demand_id", "D1", "category_id", "C1");
        res = proactive.defectSuggestions(USER, WS, "B1");
        assertEquals(Boolean.FALSE, res.get("found"));
    }

    @Test
    void defectSuggestionsBuildRegressionCasesWithReasonsAndDuplicate() {
        db.task = row("id", "B1", "req_id", REQ, "title", "审批回调偶发 500", "description", "审批回调超时 timeout",
                "item_type", "bug", "board_column", "testing", "regression_status", "pending",
                "demand_id", "D1", "category_id", "C1");
        db.bugLinks = new ArrayList<Map<String, Object>>(Arrays.asList(
                caseRow("CASE1", 301, "审批通过后订单状态同步", "P0", "failed", "C1", "D1")));
        db.taskLinks = new ArrayList<Map<String, Object>>();
        db.allCases = new ArrayList<Map<String, Object>>(Arrays.asList(
                caseRow("CASE1", 301, "审批通过后订单状态同步", "P0", "failed", "C1", "D1"),
                caseRow("CASE2", 302, "审批回调延迟处理", "P1", "passed", "C1", "D1"),
                caseRow("CASE3", 303, "审批回调偶发 500 重试", "P2", null, "C2", "D2"),
                caseRow("CASE4", 304, "无关用例", "P2", "passed", "C9", "D9")));
        db.bugs = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "B2", "item_no", 1023, "title", "审批回调偶发 500", "description", "审批回调超时 timeout")));

        Map<String, Object> res = proactive.defectSuggestions(USER, WS, "B1");
        assertEquals(Boolean.TRUE, res.get("found"));
        Map<?, ?> reg = (Map<?, ?>) res.get("regression");
        assertNotNull(reg);
        List<Map<String, Object>> cases = list(reg.get("cases"));
        assertEquals(3, cases.size());
        assertEquals("缺陷关联用例", cases.get(0).get("reason"));
        assertEquals("TC-301", cases.get(0).get("itemNo"));
        assertEquals("上次失败", cases.get(0).get("lastStatusName"));
        assertEquals(Boolean.TRUE, cases.get(0).get("selected"));
        boolean sawNeverRun = false;
        boolean sawNeverExec = false;
        for (Map<String, Object> c : cases) {
            assertFalse("CASE4".equals(c.get("id")), "不相关用例不应入选");
            if ("TC-304".equals(c.get("itemNo"))) sawNeverRun = true;
            if ("从未执行".equals(c.get("lastStatusName"))) sawNeverExec = true;
        }
        assertTrue(sawNeverExec);
        assertFalse(sawNeverRun);
        assertTrue(list(reg.get("basis")).size() >= 2);
        assertEquals("验证任务并关联（3）", reg.get("actionLabel"));
        Map<?, ?> dup = (Map<?, ?>) res.get("duplicate");
        assertNotNull(dup);
        assertTrue(String.valueOf(dup.get("title")).contains("WI-1023"));
        assertEquals("#/board?task=B2", dup.get("href"));
    }

    // ==================== 版本页预检 ====================

    @Test
    void versionPrecheckCollectsItemsAndPassedChecks() {
        db.versionRow = row("id", "V1", "req_id", REQ, "name", "V2.4", "status", "active", "target_date", "2026-12-31");
        db.boundTasks = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "T1", "item_no", 100, "title", "订单对账功能实现")));
        db.versionBlocked = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "T2", "item_no", 118, "title", "审批流对接-企微侧回调", "blocked_reason", "企微审批模板未配置",
                        "owner", "王强")));
        db.versionSevere = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "B9", "item_no", 2041, "title", "审批回调偶发 500", "severity", "critical")));
        db.plans = new ArrayList<Map<String, Object>>(Arrays.asList(row("id", "PL1", "name", "V2.4 回归")));
        db.caseStat = row("total", 12, "unexec", 6);
        db.unboundTasks = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "T3", "item_no", 120, "title", "订单对账功能实现", "description", "")));
        db.changedDocs = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "DOC1", "title", "订单审批接口说明", "updated_md", "12-16",
                        "req_id", REQ, "visibility", "team", "owner_user_id", "U2",
                        "published_at", "2026-12-01 00:00:00")));

        Map<String, Object> res = proactive.versionPrecheck(USER, WS, "V1");
        assertEquals(Boolean.TRUE, res.get("found"));
        List<Map<String, Object>> items = list(res.get("items"));
        assertEquals(5, items.size());
        assertEquals(Integer.valueOf(5), res.get("actionable"));
        // 阻塞优先，且都排在最前
        assertEquals("blocker", items.get(0).get("level"));
        assertEquals("blocker", items.get(1).get("level"));
        Map<String, String> byKind = new LinkedHashMap<String, String>();
        for (Map<String, Object> it : items) {
            byKind.put(String.valueOf(it.get("kind")), String.valueOf(it.get("title")));
            assertFalse(String.valueOf(it.get("basis")).trim().isEmpty(), "每项都必须有依据");
        }
        assertEquals("阻塞 1 项", byKind.get("blocked"));
        assertEquals("未关闭严重缺陷 1 个", byKind.get("severe_bug"));
        assertEquals("相关用例 6 条未执行", byKind.get("cases"));
        assertEquals("未关联工作项 1 项", byKind.get("scope"));
        assertEquals("文档变更 1 份", byKind.get("doc_changed"));
        for (Map<String, Object> it : items) {
            if ("cases".equals(it.get("kind"))) {
                assertEquals("version.cases", it.get("act"));
                assertEquals("PL1", it.get("targetId"));
            }
            if ("scope".equals(it.get("kind"))) {
                assertEquals("version.scope", it.get("act"));
            }
        }
        assertEquals(0, list(res.get("passedItems")).size());
        assertEquals(Integer.valueOf(0), res.get("passed"));
    }

    @Test
    void versionPrecheckPassedWhenNoBlockersAndAllCasesExecuted() {
        db.versionRow = row("id", "V1", "req_id", REQ, "name", "V2.4", "status", "active", "target_date", "2026-12-31");
        db.boundTasks = new ArrayList<Map<String, Object>>();
        db.versionBlocked = new ArrayList<Map<String, Object>>();
        db.versionSevere = new ArrayList<Map<String, Object>>();
        db.plans = new ArrayList<Map<String, Object>>(Arrays.asList(row("id", "PL1", "name", "V2.4 回归")));
        db.caseStat = row("total", 8, "unexec", 0);
        db.unboundTasks = new ArrayList<Map<String, Object>>();
        db.changedDocs = new ArrayList<Map<String, Object>>();
        Map<String, Object> res = proactive.versionPrecheck(USER, WS, "V1");
        assertEquals(Integer.valueOf(0), res.get("actionable"));
        List<String> passed = list(res.get("passedItems"));
        assertEquals(3, passed.size());
        assertEquals(Integer.valueOf(3), res.get("passed"));
    }

    @Test
    void versionPrecheckRespectsCoverageAndDocVisibility() {
        db.versionRow = row("id", "V1", "req_id", "P1", "name", "V2.4", "status", "active", "target_date", "2026-12-31");
        db.versionProjects = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("project_id", "P1"), row("project_id", "P2")));
        when(access.canView(anyString(), anyString(), org.mockito.ArgumentMatchers.eq("P1"))).thenReturn(false);
        try {
            db.boundTasks = new ArrayList<Map<String, Object>>(Arrays.asList(
                    row("id", "T1", "item_no", 100, "title", "订单对账功能实现", "req_id", "P2"),
                    row("id", "T2", "item_no", 101, "title", "订单对账功能实现B", "req_id", "P1")));
            db.versionBlocked = new ArrayList<Map<String, Object>>(Arrays.asList(
                    row("id", "B1", "item_no", 118, "title", "被隐藏的阻塞项", "blocked_reason", "隐藏",
                            "owner", "甲", "req_id", "P1")));
            db.versionSevere = new ArrayList<Map<String, Object>>();
            db.plans = new ArrayList<Map<String, Object>>();
            db.caseStat = null;
            db.unboundTasks = new ArrayList<Map<String, Object>>();
            db.changedDocs = new ArrayList<Map<String, Object>>(Arrays.asList(
                    row("id", "DOC1", "title", "订单审批接口说明", "updated_md", "12-16",
                            "req_id", "P2", "visibility", "team", "owner_user_id", "U2",
                            "published_at", "2026-12-01 00:00:00"),
                    row("id", "DOC2", "title", "私密文档", "updated_md", "12-16",
                            "req_id", "P2", "visibility", "personal", "owner_user_id", "U2",
                            "published_at", "2026-12-01 00:00:00")));
            Map<String, Object> res = proactive.versionPrecheck(USER, WS, "V1");
            assertEquals(Boolean.TRUE, res.get("found"));
            List<Map<String, Object>> items = list(res.get("items"));
            boolean hasBlocked = false;
            boolean hasDocs = false;
            for (Map<String, Object> it : items) {
                if ("blocked".equals(it.get("kind"))) hasBlocked = true;
                if ("doc_changed".equals(it.get("kind"))) {
                    hasDocs = true;
                    assertEquals("文档变更 1 份", it.get("title"));
                }
            }
            assertFalse(hasBlocked, "不可见项目的阻塞项不应出现");
            assertTrue(hasDocs);
            assertTrue(list(res.get("passedItems")).contains("阻塞项：无"));
        } finally {
            when(access.canView(anyString(), anyString(), org.mockito.ArgumentMatchers.eq("P1"))).thenReturn(true);
        }
    }

    @Test
    void versionPrecheckHiddenWhenVersionNotViewable() {
        db.versionRow = row("id", "V1", "req_id", REQ, "name", "V2.4", "status", "active", "target_date", "2026-12-31");
        when(access.canViewAny(anyString(), anyString(),
                org.mockito.ArgumentMatchers.<String>anyList())).thenReturn(false);
        try {
            Map<String, Object> res = proactive.versionPrecheck(USER, WS, "V1");
            assertEquals(Boolean.FALSE, res.get("found"));
        } finally {
            when(access.canViewAny(anyString(), anyString(),
                    org.mockito.ArgumentMatchers.<String>anyList())).thenReturn(true);
        }
    }

    // ==================== 推荐关联候选 ====================

    @Test
    void linkCandidatesRequireTitleAndProject() {
        Map<String, Object> res = proactive.linkCandidates(USER, WS, "P1", "订单", "", null);
        assertTrue(list(res.get("items")).isEmpty());
        res = proactive.linkCandidates(USER, WS, "", "订单审批回调失败", "", null);
        assertTrue(list(res.get("items")).isEmpty());
    }

    @Test
    void linkCandidatesScoreAndFlagLowConfidence() {
        db.projectDocs = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "DOC1", "title", "订单回调失败处理说明", "content_brief", "订单回调失败", "content", "",
                        "req_id", REQ, "visibility", "team", "owner_user_id", "U2",
                        "published_at", "2026-12-01 00:00:00")));
        db.projectDemands = new ArrayList<Map<String, Object>>();
        db.projectTasks = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "T1", "item_no", 7, "title", "订单回调流程说明", "description", "")));
        db.projectCases = new ArrayList<Map<String, Object>>();
        Map<String, Object> res = proactive.linkCandidates(USER, WS, "P1", "订单回调失败", "订单回调失败", null);
        List<Map<String, Object>> items = list(res.get("items"));
        assertEquals(2, items.size());
        assertEquals("doc", items.get(0).get("type"));
        assertTrue(((Number) items.get(0).get("confidence")).doubleValue() >= 0.6);
        assertEquals(Boolean.FALSE, items.get(0).get("lowConfidence"));
        assertEquals("task", items.get(1).get("type"));
        assertEquals("WI-007", items.get(1).get("itemNo"));
        assertEquals(Boolean.TRUE, items.get(1).get("lowConfidence"));
        assertTrue(String.valueOf(items.get(1).get("reason")).contains("同项目"));
    }

    @Test
    void linkCandidatesSkipInvisibleDocs() {
        db.projectDocs = new ArrayList<Map<String, Object>>(Arrays.asList(
                row("id", "DOC1", "title", "订单回调失败处理说明", "content_brief", "订单回调失败", "content", "",
                        "req_id", REQ, "visibility", "team", "owner_user_id", "U2",
                        "published_at", "2026-12-01 00:00:00"),
                row("id", "DOC2", "title", "订单回调失败处理说明私密", "content_brief", "订单回调失败", "content", "",
                        "req_id", REQ, "visibility", "personal", "owner_user_id", "U2",
                        "published_at", "2026-12-01 00:00:00")));
        db.projectDemands = new ArrayList<Map<String, Object>>();
        db.projectTasks = new ArrayList<Map<String, Object>>();
        db.projectCases = new ArrayList<Map<String, Object>>();
        Map<String, Object> res = proactive.linkCandidates(USER, WS, "P1", "订单回调失败", "", null);
        List<Map<String, Object>> items = list(res.get("items"));
        assertEquals(1, items.size());
        assertEquals("DOC1", items.get(0).get("id"));
    }

    // ==================== 工具 ====================

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> acts(Map<String, Object> res) {
        return (List<Map<String, Object>>) res.get("actions");
    }

    @SuppressWarnings("unchecked")
    private static <T> List<T> list(Object v) {
        return v == null ? new ArrayList<T>() : (List<T>) v;
    }

    private static Map<String, Object> row(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        for (int i = 0; i + 1 < kv.length; i += 2) {
            m.put(String.valueOf(kv[i]), kv[i + 1]);
        }
        return m;
    }

    private static Map<String, Object> caseRow(String id, int no, String title, String priority,
                                              String status, String moduleId, String demandId) {
        return row("id", id, "case_no", no, "title", title, "priority", priority, "latest_status", status,
                "module", moduleId, "module_id", moduleId, "demand_id", demandId);
    }

    private static final class FakeDb {
        boolean member = true;
        Map<String, Object> demand;
        Map<String, Object> task;
        Map<String, Object> versionRow;
        Map<String, Object> caseStat;
        List<Map<String, Object>> docs = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> unlinkedTasks = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> otherDemands = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> bugLinks = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> taskLinks = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> allCases = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> bugs = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> boundTasks = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> versionBlocked = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> versionSevere = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> plans = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> unboundTasks = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> changedDocs = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> projectDocs = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> projectDemands = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> projectTasks = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> projectCases = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> versionProjects = new ArrayList<Map<String, Object>>();

        final JdbcTemplate jdbc = mock(JdbcTemplate.class, inv -> {
            String method = inv.getMethod().getName();
            Object[] raw = inv.getArguments();
            if (raw.length == 0 || !(raw[0] instanceof String)) {
                return null;
            }
            String sql = ((String) raw[0]).replaceAll("\\s+", " ").trim();
            if ("queryForObject".equals(method)) {
                if (sql.contains("from workspace_member")) {
                    return member ? 1 : 0;
                }
                if (sql.contains("from test_plan_case pc")) {
                    return caseStat == null ? 0 : caseStat;
                }
                return 0;
            }
            if (!"queryForList".equals(method)) {
                return null;
            }
            if (sql.contains("from workspace_member")) {
                return member ? Collections.singletonList(row("n", 1)) : Collections.emptyList();
            }
            if (sql.contains("from test_plan_case pc")) {
                return caseStat == null ? Collections.emptyList() : Collections.singletonList(caseStat);
            }
            if (sql.contains("from project_version where id = ? and workspace_id = ?")) {
                if (sql.startsWith("select name")) {
                    return versionRow == null ? Collections.emptyList() : Collections.singletonList(versionRow);
                }
                return versionRow == null ? Collections.emptyList() : Collections.singletonList(versionRow);
            }
            if (sql.startsWith("select id, req_id, version_id, candidate_version_id, title, status from demand")) {
                return demand == null ? Collections.emptyList() : Collections.singletonList(demand);
            }
            if (sql.startsWith("select id, req_id, title, description, accept_text, status from demand")) {
                return demand == null ? Collections.emptyList() : Collections.singletonList(demand);
            }
            if (sql.startsWith("select id, req_id, title, description, item_type")) {
                return task == null ? Collections.emptyList() : Collections.singletonList(task);
            }
            if (sql.startsWith("select id, req_id, name, status, target_date from project_version")) {
                return versionRow == null ? Collections.emptyList() : Collections.singletonList(versionRow);
            }
            if (sql.startsWith("select d.id from demand_doc_link l join requirement_doc d")) {
                return docs;
            }
            if (sql.startsWith("select id, item_no, title, description, demand_id from task")) {
                return unlinkedTasks;
            }
            if (sql.startsWith("select project_id from version_project")) {
                return versionProjects;
            }
            if (sql.startsWith("select d.id, d.title, d.content_brief, d.content") && sql.contains("from requirement_doc d")) {
                return docs;
            }
            if (sql.startsWith("select id, demand_no, title, description, status from demand")) {
                return otherDemands;
            }
            if (sql.contains("from test_bug_link l join test_case c")) {
                return bugLinks;
            }
            if (sql.contains("from test_case_task ct join test_case c")) {
                return taskLinks;
            }
            if (sql.startsWith("select id, case_no, title, priority, latest_status, module, module_id, demand_id from test_case")) {
                return allCases;
            }
            if (sql.startsWith("select id, item_no, title, description from task where workspace_id = ? and req_id = ? and item_type = 'bug'")) {
                return bugs;
            }
            if (sql.startsWith("select t.id, t.item_no, t.title, t.req_id from version_task vt")) {
                return boundTasks;
            }
            if (sql.startsWith("select t.id, t.item_no, t.title, t.blocked_reason")) {
                return versionBlocked;
            }
            if (sql.contains("t.severity in ('blocker','critical')")) {
                return versionSevere;
            }
            if (sql.startsWith("select id, name from test_plan")) {
                return plans;
            }
            if (sql.contains("from task where workspace_id = ?") && sql.contains("id not in (select task_id from version_task")) {
                return unboundTasks;
            }
            if (sql.startsWith("select d.id, d.title, date_format(d.updated_at")) {
                return changedDocs;
            }
            if (sql.startsWith("select id, title, content_brief, content") && sql.contains("from requirement_doc where workspace_id = ? and req_id = ?")) {
                return projectDocs;
            }
            if (sql.startsWith("select id, demand_no, title, description from demand where workspace_id = ? and req_id = ? and deleted_at is null and status in")) {
                return projectDemands;
            }
            if (sql.contains("from task where workspace_id = ? and req_id = ? and deleted_at is null and board_column <> 'canceled' order by updated_at desc limit 200")) {
                return projectTasks;
            }
            if (sql.startsWith("select id, case_no, title from test_case")) {
                return projectCases;
            }
            return Collections.emptyList();
        });
    }
}

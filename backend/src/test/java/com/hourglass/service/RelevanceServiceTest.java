package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.DemandMergeSuggestResponse;
import com.hourglass.dto.DocLinkSuggestResponse;
import com.hourglass.dto.RelevanceSuggestResponse;
import com.hourglass.dto.RelevanceTaskRow;
import com.hourglass.dto.SimilarSourceRow;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Task;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.TestBugLink;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.TestBugLinkMapper;
import com.hourglass.mapper.VersionTaskMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** 关联推荐：阈值、排序、可见性过滤、版本跨项目交集与缺陷关联幂等 */
class RelevanceServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String P1 = "P1";

    private final TaskMapper tasks = mock(TaskMapper.class);
    private final TestCaseMapper cases = mock(TestCaseMapper.class);
    private final DemandMapper demands = mock(DemandMapper.class);
    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final RequirementDocService docService = mock(RequirementDocService.class);
    private final BranchService branches = mock(BranchService.class);
    private final ProjectVersionMapper versions = mock(ProjectVersionMapper.class);
    private final ProjectVersionService versionService = mock(ProjectVersionService.class);
    private final VersionTaskMapper versionTasks = mock(VersionTaskMapper.class);
    private final TestBugLinkMapper bugLinks = mock(TestBugLinkMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final RelevanceService service = new RelevanceService(
            tasks, cases, demands, docs, docService, branches, versions,
            versionService, versionTasks, bugLinks, access);

    @BeforeEach
    void quietMappers() {
        when(cases.selectSimilarCases(anyString(), anyString(), any(), anyInt()))
                .thenReturn(new ArrayList<SimilarSourceRow>());
        when(demands.selectSimilarSources(anyString(), anyString(), any(), anyInt()))
                .thenReturn(new ArrayList<SimilarSourceRow>());
        when(tasks.selectRelevanceCandidates(anyString(), any(), any(), any(), anyInt()))
                .thenReturn(new ArrayList<RelevanceTaskRow>());
        when(tasks.selectIdsByReqDoc(anyString(), anyString()))
                .thenReturn(new ArrayList<String>());
        when(docs.selectDemandsByDoc(anyString(), anyString(), anyInt(), anyInt()))
                .thenReturn(new ArrayList<Map<String, Object>>());
        when(branches.listVisibleCore(anyString(), anyString(), any()))
                .thenReturn(new ArrayList<DevBranch>());
        when(versionTasks.selectTaskIdsByVersion(anyString(), anyString()))
                .thenReturn(new ArrayList<String>());
        when(demands.selectIdsByVersion(anyString(), anyString()))
                .thenReturn(new ArrayList<String>());
        when(demands.selectByIds(anyString(), anyList()))
                .thenReturn(new ArrayList<Demand>());
        when(tasks.selectByIdsInWorkspace(anyString(), anyList()))
                .thenReturn(new ArrayList<Task>());
    }

    private static SimilarSourceRow sourceRow(String id, String title, String status, String statusName,
                                              String projectId, String projectName, String desc) {
        SimilarSourceRow r = new SimilarSourceRow();
        r.setId(id);
        r.setItemNo(1);
        r.setTitle(title);
        r.setStatus(status);
        r.setStatusName(statusName);
        r.setProjectId(projectId);
        r.setProjectName(projectName);
        r.setDescription(desc);
        return r;
    }

    private static RelevanceTaskRow taskRow(String id, String title, String projectId, String demandId,
                                            LocalDate dueDate) {
        RelevanceTaskRow r = new RelevanceTaskRow();
        r.setId(id);
        r.setItemNo(2);
        r.setTitle(title);
        r.setProjectId(projectId);
        r.setProjectName("项目甲");
        r.setStatus("doing");
        r.setStatusName("进行中");
        r.setDemandId(demandId);
        r.setDueDate(dueDate);
        return r;
    }

    private static ProjectVersion version(String id, String reqId, String name, String status,
                                          LocalDate start, LocalDate target) {
        ProjectVersion v = new ProjectVersion();
        v.setId(id);
        v.setWorkspaceId(WS);
        v.setReqId(reqId);
        v.setName(name);
        v.setStatus(status);
        v.setStartDate(start);
        v.setTargetDate(target);
        return v;
    }

    private static Task task(String id, String reqId, String demandId, LocalDate due) {
        Task t = new Task();
        t.setId(id);
        t.setWorkspaceId(WS);
        t.setReqId(reqId);
        t.setDemandId(demandId);
        t.setDueDate(due);
        return t;
    }

    private static RequirementDoc doc(String id, String reqId, String title, String brief) {
        RequirementDoc d = new RequirementDoc();
        d.setId(id);
        d.setWorkspaceId(WS);
        d.setReqId(reqId);
        d.setTitle(title);
        d.setContentBrief(brief);
        return d;
    }

    private static DevBranch branch(String id, String reqId, String name, String status, String target) {
        DevBranch b = new DevBranch();
        b.setId(id);
        b.setReqId(reqId);
        b.setName(name);
        b.setStatus(status);
        b.setTargetBranch(target);
        return b;
    }

    /* ---------- 缺陷 → 用例 ---------- */

    @Test
    void caseSuggestionsRankedWithReasonAndLowFlag() {
        when(cases.selectSimilarCases(eq(WS), eq(USER), isNull(), anyInt())).thenReturn(Arrays.asList(
                sourceRow("C1", "对账单按月导出", "pass", "通过", P1, "项目甲", "选择项目与日期导出"),
                sourceRow("C2", "导出对账单", "fail", "失败", P1, "项目甲", null),
                sourceRow("C3", "登录白屏", "pass", "通过", P1, "项目甲", "扫码后白屏"),
                sourceRow("C4", "对账单导出与下载", "pass", "通过", P1, "项目甲", null)
        ));

        RelevanceSuggestResponse res = service.suggestCasesForDefect(
                WS, USER, "导出对账单", "按月导出 xlsx 给财务", P1, null);

        assertEquals(3, res.getItems().size(), "最多 3 条，无关条目被阈值过滤");
        assertEquals("C2", res.getItems().get(0).getId(), "完全一致排第一");
        assertTrue(res.getItems().get(0).getReason().contains("字面重合"));
        assertEquals("TC-001", res.getItems().get(0).getItemNo());
        assertEquals("失败", res.getItems().get(0).getStatusName());
        verify(access).assertView(WS, USER, P1);
    }

    @Test
    void caseSuggestionsExcludeLinkedAndShortTitle() {
        assertTrue(service.suggestCasesForDefect(WS, USER, "导出", null, P1, null).getItems().isEmpty());
        verifyNoInteractions(cases);

        when(cases.selectSimilarCases(eq(WS), eq(USER), isNull(), anyInt())).thenReturn(Arrays.asList(
                sourceRow("C1", "导出对账单", "pass", "通过", P1, "项目甲", null)
        ));
        RelevanceSuggestResponse res = service.suggestCasesForDefect(
                WS, USER, "导出对账单", null, null, "C1");

        assertTrue(res.getItems().isEmpty(), "已关联的来源用例不再推荐");
        verify(access, never()).assertView(anyString(), anyString(), anyString());
    }

    /* ---------- 缺陷关联来源用例 ---------- */

    @Test
    void linkCaseToBugInsertsOnceAndFallsBackToBugProject() {
        Task bug = task("B1", P1, null, null);
        bug.setItemType("bug");
        when(tasks.selectById("B1")).thenReturn(bug);
        TestCase c = new TestCase();
        c.setId("C1");
        c.setWorkspaceId(WS);
        when(cases.selectById("C1")).thenReturn(c);
        when(bugLinks.countByBugAndCase(WS, "B1", "C1")).thenReturn(0);

        service.linkCaseToBug(WS, USER, "B1", "C1");

        ArgumentCaptor<TestBugLink> captor = ArgumentCaptor.forClass(TestBugLink.class);
        verify(bugLinks).insert(captor.capture());
        TestBugLink link = captor.getValue();
        assertEquals(P1, link.getReqId(), "用例无项目时回退到缺陷项目");
        assertEquals("B1", link.getBugTaskId());
        assertEquals("C1", link.getCaseId());
        assertEquals(USER, link.getCreatedByUserId());
        assertNotNull(link.getId());
        verify(access).assertWrite(WS, USER, P1);
    }

    @Test
    void linkCaseToBugIsIdempotent() {
        Task bug = task("B1", P1, null, null);
        bug.setItemType("bug");
        when(tasks.selectById("B1")).thenReturn(bug);
        TestCase c = new TestCase();
        c.setId("C1");
        c.setWorkspaceId(WS);
        when(cases.selectById("C1")).thenReturn(c);
        when(bugLinks.countByBugAndCase(WS, "B1", "C1")).thenReturn(1);

        service.linkCaseToBug(WS, USER, "B1", "C1");

        verify(bugLinks, never()).insert(any(TestBugLink.class));
    }

    @Test
    void linkCaseToBugRejectsNonBugAndMissingCase() {
        Task story = task("T1", P1, null, null);
        story.setItemType("story");
        when(tasks.selectById("T1")).thenReturn(story);
        AppException e1 = assertThrows(AppException.class,
                () -> service.linkCaseToBug(WS, USER, "T1", "C1"));
        assertEquals(404, e1.getCode());

        Task bug = task("B1", P1, null, null);
        bug.setItemType("bug");
        when(tasks.selectById("B1")).thenReturn(bug);
        AppException e2 = assertThrows(AppException.class,
                () -> service.linkCaseToBug(WS, USER, "B1", "C9"));
        assertEquals(404, e2.getCode());
        AppException e3 = assertThrows(AppException.class,
                () -> service.linkCaseToBug(WS, USER, null, null));
        assertEquals(400, e3.getCode());
        verify(bugLinks, never()).insert(any(TestBugLink.class));
    }

    /* ---------- 文档 → 需求 / 工作项 ---------- */

    @Test
    void docSuggestionsSkipLinkedAndInactiveAndSameProjectOnly() {
        when(docService.getVisible(WS, USER, "D1")).thenReturn(doc("D1", P1, "导出对账单", "按月导出 xlsx"));
        when(demands.selectSimilarSources(eq(WS), eq(USER), isNull(), anyInt())).thenReturn(Arrays.asList(
                sourceRow("DM1", "导出对账单", "pass", "已通过", P1, "项目甲", null),
                sourceRow("DM2", "导出对账单", "done", "已完成", P1, "项目甲", null),
                sourceRow("DM3", "导出对账单", "pass", "已通过", "P2", "项目乙", null),
                sourceRow("DM4", "导出对账单凭证", "review", "待评审", P1, "项目甲", null)
        ));
        Map<String, Object> linked = new HashMap<String, Object>();
        linked.put("id", "DM1");
        when(docs.selectDemandsByDoc(eq(WS), eq("D1"), eq(0), anyInt()))
                .thenReturn(Collections.singletonList(linked));
        RelevanceTaskRow free = taskRow("T1", "导出对账单", P1, null, null);
        free.setReqDocId("D3");
        when(tasks.selectRelevanceCandidates(eq(WS), isNull(), eq(P1), isNull(), anyInt())).thenReturn(Arrays.asList(
                free,
                taskRow("T2", "导出对账单分页", P1, null, null)
        ));
        when(tasks.selectIdsByReqDoc(WS, "D1")).thenReturn(Collections.singletonList("T2"));

        DocLinkSuggestResponse res = service.suggestForDoc(WS, USER, "D1");

        assertEquals(1, res.getDemands().size(), "已关联/已完成/跨项目都被排除");
        assertEquals("DM4", res.getDemands().get(0).getId());
        assertEquals("DM-001", res.getDemands().get(0).getItemNo());
        assertTrue(res.getDemands().get(0).getReason().contains("标题与摘要字面重合"));
        assertEquals(1, res.getTasks().size());
        assertEquals("T1", res.getTasks().get(0).getId());
        assertEquals("D3", res.getTasks().get(0).getReqDocId(), "已挂到其他文档的工作项也要把原文档带出，前端才能提示");
    }

    /* ---------- 依赖 / 关联选择器 ---------- */

    @Test
    void taskSuggestionsBoostSameDemandAndMarkLowConfidence() {
        when(tasks.selectRelevanceCandidates(eq(WS), isNull(), eq(P1), eq("CUR"), anyInt())).thenReturn(Arrays.asList(
                taskRow("T1", "支付回调处理", P1, "DM9", null),
                taskRow("T2", "支付回调超时重试", P1, null, null),
                taskRow("T3", "登录白屏", P1, null, null)
        ));

        RelevanceSuggestResponse res = service.suggestTasksForLink(
                WS, USER, "支付回调", "超时后重试", P1, "DM9", "CUR");

        assertEquals(2, res.getItems().size());
        assertEquals("T1", res.getItems().get(0).getId(), "同需求下优先");
        assertTrue(res.getItems().get(0).getReason().startsWith("同需求下"));
        assertFalse(res.getItems().get(0).isLowConfidence());
        assertEquals("T2", res.getItems().get(1).getId());
        assertTrue(res.getItems().get(1).getReason().startsWith("同项目"));
        assertTrue(res.getItems().get(1).getReason().contains("字面重合"));
    }

    @Test
    void taskSuggestionsAllowShortTitleWhenDemandKnown() {
        assertTrue(service.suggestTasksForLink(WS, USER, "支付", null, P1, null, null).getItems().isEmpty());
        verify(tasks, never()).selectRelevanceCandidates(anyString(), any(), any(), any(), anyInt());

        when(tasks.selectRelevanceCandidates(eq(WS), isNull(), eq(P1), isNull(), anyInt())).thenReturn(
                Collections.singletonList(taskRow("T1", "支付回调处理", P1, "DM9", null)));
        RelevanceSuggestResponse res = service.suggestTasksForLink(
                WS, USER, "支付", null, P1, "DM9", null);

        assertEquals(1, res.getItems().size());
        assertEquals("同需求下", res.getItems().get(0).getReason());
    }

    /* ---------- 分支绑定 ---------- */

    @Test
    void branchSuggestionsStripPrefixAndExcludeCurrent() {
        when(branches.listVisibleCore(WS, USER, P1)).thenReturn(Arrays.asList(
                branch("B1", P1, "feature/导出对账单", "dev", "main"),
                branch("B2", P1, "fix/登录白屏", "testing", null),
                branch("B3", P1, "feature/导出对账单明细", "dev", "main")
        ));

        RelevanceSuggestResponse res = service.suggestBranches(WS, USER, "导出对账单", P1, null);

        assertEquals(2, res.getItems().size());
        assertEquals("B1", res.getItems().get(0).getId());
        assertEquals("开发中", res.getItems().get(0).getStatusName());
        assertEquals("→ main", res.getItems().get(0).getProjectName());
        assertTrue(res.getItems().get(0).getReason().contains("分支名与标题字面重合"));
    }

    /* ---------- 版本纳入范围 ---------- */

    @Test
    void versionScopeScoresDemandDueAndTitle() {
        ProjectVersion v = version("V1", P1, "支付升级", "active",
                LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 20));
        when(versions.selectById("V1")).thenReturn(v);
        when(versionService.coverageProjectIds(WS, v)).thenReturn(Collections.singletonList(P1));
        when(versionTasks.selectTaskIdsByVersion(WS, "V1")).thenReturn(Collections.singletonList("T0"));
        when(demands.selectIdsByVersion(WS, "V1")).thenReturn(Collections.singletonList("DM1"));
        when(tasks.selectRelevanceCandidates(eq(WS), isNull(), isNull(), isNull(), anyInt())).thenAnswer(inv -> {
            List<RelevanceTaskRow> out = new ArrayList<RelevanceTaskRow>();
            out.add(taskRow("T1", "无关标题", P1, "DM1", null));
            out.add(taskRow("T2", "另一个", P1, null, LocalDate.of(2026, 12, 10)));
            out.add(taskRow("T3", "支付升级说明", P1, null, null));
            out.add(taskRow("T4", "支付升级", P1, null, null));
            out.add(taskRow("T0", "已纳入", P1, "DM1", null));
            RelevanceTaskRow canceled = taskRow("T6", "已取消", P1, "DM1", null);
            canceled.setStatus("canceled");
            out.add(canceled);
            RelevanceTaskRow other = taskRow("T7", "其他项目", "P2", "DM1", null);
            out.add(other);
            return out;
        });

        RelevanceSuggestResponse res = service.suggestVersionScope(WS, USER, "V1");

        assertEquals(4, res.getItems().size());
        assertEquals("T1", res.getItems().get(0).getId());
        assertEquals("所属需求已排入本版本", res.getItems().get(0).getReason());
        assertEquals("T2", res.getItems().get(1).getId());
        assertEquals("截止日期在版本窗口内", res.getItems().get(1).getReason());
        for (RelevanceSuggestResponse.Item item : res.getItems()) {
            assertFalse("T0".equals(item.getId()), "已纳入的不再推荐");
            assertFalse("T6".equals(item.getId()), "已取消的不推荐");
            assertFalse("T7".equals(item.getId()), "覆盖范围外项目不推荐");
        }
    }

    @Test
    void versionScopeRejectsOtherWorkspaceVersion() {
        ProjectVersion v = version("V1", P1, "x", "planned", null, null);
        v.setWorkspaceId("W9");
        when(versions.selectById("V1")).thenReturn(v);

        AppException e = assertThrows(AppException.class,
                () -> service.suggestVersionScope(WS, USER, "V1"));
        assertEquals(404, e.getCode());
    }

    /* ---------- 批量改版本 → 推荐版本 ---------- */

    @Test
    void bulkVersionsIntersectProjectsAndScore() {
        when(tasks.selectByIdsInWorkspace(eq(WS), anyList())).thenReturn(Arrays.asList(
                task("T1", P1, "DM1", LocalDate.of(2026, 12, 18)),
                task("T2", P1, null, LocalDate.of(2026, 12, 19))
        ));
        when(access.canView(WS, USER, P1)).thenReturn(true);
        ProjectVersion v1 = version("V1", P1, "12月版本", "active",
                LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 20));
        ProjectVersion v2 = version("V2", P1, "旧版本", "closed", null, null);
        ProjectVersion v3 = version("V3", P1, "计划版本", "planned",
                LocalDate.of(2027, 2, 1), LocalDate.of(2027, 2, 28));
        when(versionService.list(WS, P1, USER, true)).thenReturn(Arrays.asList(v1, v2, v3));
        Demand d = new Demand();
        d.setId("DM1");
        d.setVersionId("V1");
        when(demands.selectByIds(eq(WS), anyList())).thenReturn(Collections.singletonList(d));

        RelevanceSuggestResponse res = service.suggestVersionsForTasks(WS, USER, "T1,T2");

        assertEquals(1, res.getItems().size(), "已关闭版本不推荐，远目标版本不相关");
        assertEquals("V1", res.getItems().get(0).getId());
        assertEquals("所选工作项的所属需求排在这个版本", res.getItems().get(0).getReason());
        assertEquals("进行中", res.getItems().get(0).getStatusName());
    }

    @Test
    void bulkVersionsCrossProjectUsesIntersection() {
        when(tasks.selectByIdsInWorkspace(eq(WS), anyList())).thenReturn(Arrays.asList(
                task("T1", P1, null, null),
                task("T2", "P2", null, null)
        ));
        when(access.canView(WS, USER, P1)).thenReturn(true);
        when(access.canView(WS, USER, "P2")).thenReturn(true);
        ProjectVersion common = version("V1", P1, "跨项目版本", "active", null, null);
        ProjectVersion onlyP1 = version("V2", P1, "仅P1", "active", null, null);
        ProjectVersion onlyP2 = version("V3", "P2", "仅P2", "active", null, null);
        when(versionService.list(WS, P1, USER, true)).thenReturn(Arrays.asList(common, onlyP1));
        when(versionService.list(WS, "P2", USER, true)).thenReturn(Arrays.asList(common, onlyP2));

        RelevanceSuggestResponse res = service.suggestVersionsForTasks(WS, USER, "T1,T2");

        assertEquals(1, res.getItems().size());
        assertEquals("V1", res.getItems().get(0).getId());
        assertTrue(res.getItems().get(0).isLowConfidence(), "仅因进行中而推荐标为弱匹配");
    }

    @Test
    void bulkVersionsEmptyAndUnviewableTasksYieldNothing() {
        assertTrue(service.suggestVersionsForTasks(WS, USER, " , ").getItems().isEmpty());
        when(tasks.selectByIdsInWorkspace(eq(WS), anyList())).thenReturn(
                Collections.singletonList(task("T1", P1, null, null)));
        when(access.canView(WS, USER, P1)).thenReturn(false);

        assertTrue(service.suggestVersionsForTasks(WS, USER, "T1").getItems().isEmpty());
        verify(versionService, never()).list(anyString(), anyString(), anyString(), org.mockito.ArgumentMatchers.anyBoolean());
    }

    /* ---------- 需求池 → 可合并需求 ---------- */

    @Test
    void mergeSuggestionsPairActiveSameProjectOnly() {
        SimilarSourceRow d1 = sourceRow("D1", "导出对账单", "plan", null, P1, "项目甲", "选择项目与日期后导出 xlsx");
        SimilarSourceRow d2 = sourceRow("D2", "导出 对账单", "review", null, P1, "项目甲", "选择项目与日期后导出 xlsx");
        SimilarSourceRow done = sourceRow("D3", "导出对账单", "done", null, P1, "项目甲", null);
        SimilarSourceRow otherProject = sourceRow("D4", "导出对账单", "plan", null, "P2", "项目乙", null);
        SimilarSourceRow noProject = sourceRow("D5", "导出对账单", "plan", null, null, null, null);
        when(demands.selectMergeCandidates(eq(WS), eq(USER), isNull(), anyInt()))
                .thenReturn(Arrays.asList(d1, d2, done, otherProject, noProject));

        DemandMergeSuggestResponse res = service.suggestMergeableDemands(WS, USER, null);

        assertEquals(1, res.getItems().size());
        assertEquals(1, res.getTotal());
        assertFalse(res.isTruncated());
        DemandMergeSuggestResponse.Pair pair = res.getItems().get(0);
        assertEquals("D1_D2", pair.getKey());
        assertEquals("D1", pair.getA().getId());
        assertEquals("DM-001", pair.getA().getItemNo());
        assertEquals("导出对账单", pair.getA().getTitle());
        assertEquals("已排期", pair.getA().getStatusName());
        assertEquals("项目甲", pair.getA().getProjectName());
        assertTrue(pair.getA().getSnippet().contains("选择项目与日期"));
        assertEquals("D2", pair.getB().getId());
        assertEquals("待评审", pair.getB().getStatusName());
        assertEquals(1.0, pair.getConfidence(), 0.001);
        assertEquals("标题完全一致（同项目）", pair.getReason());
        assertFalse(pair.isLowConfidence());
    }

    @Test
    void mergeSuggestionsFilterByProjectAndCheckViewAccess() {
        SimilarSourceRow a1 = sourceRow("A1", "登录埋点改造", "plan", null, P1, "项目甲", null);
        SimilarSourceRow a2 = sourceRow("A2", "登录埋点改造", "plan", null, P1, "项目甲", null);
        SimilarSourceRow b1 = sourceRow("B1", "登录埋点改造", "plan", null, "P2", "项目乙", null);
        SimilarSourceRow b2 = sourceRow("B2", "登录 埋点改造", "review", null, "P2", "项目乙", null);
        when(demands.selectMergeCandidates(eq(WS), eq(USER), eq("P2"), anyInt()))
                .thenReturn(Arrays.asList(a1, a2, b1, b2));

        DemandMergeSuggestResponse res = service.suggestMergeableDemands(WS, USER, "P2");

        verify(access).assertView(WS, USER, "P2");
        verify(demands).selectMergeCandidates(eq(WS), eq(USER), eq("P2"), anyInt());
        assertEquals(1, res.getItems().size());
        assertEquals("B1_B2", res.getItems().get(0).getKey());

        doThrow(new AppException(403, "只读")).when(access).assertView(WS, USER, "P9");
        AppException e = assertThrows(AppException.class,
                () -> service.suggestMergeableDemands(WS, USER, "P9"));
        assertEquals(403, e.getCode());
    }

    @Test
    void mergeSuggestionsStripHtmlBeforeComparingDescriptions() {
        SimilarSourceRow a = sourceRow("H1", "导出对账单", "plan", null, P1, "项目甲",
                "<p class=\"x\">支持按项目与日期筛选后导出对账明细文件</p>");
        SimilarSourceRow b = sourceRow("H2", "导出对账明细", "plan", null, P1, "项目甲",
                "<div><strong>支持按项目与日期筛选后导出对账明细文件</strong></div>");
        when(demands.selectMergeCandidates(eq(WS), eq(USER), isNull(), anyInt()))
                .thenReturn(Arrays.asList(a, b));

        DemandMergeSuggestResponse res = service.suggestMergeableDemands(WS, USER, null);

        assertEquals(1, res.getItems().size());
        DemandMergeSuggestResponse.Pair pair = res.getItems().get(0);
        assertEquals(0.73, pair.getConfidence(), 0.005, "两边描述去掉 HTML 后应完全一致");
        assertEquals("标题与描述字面重合 73%", pair.getReason());
        assertFalse(pair.getA().getSnippet().contains("<"));
    }

    @Test
    void mergeSuggestionsFlagWeakPairsAndCapAtTwenty() {
        SimilarSourceRow c1 = sourceRow("C1", "导出对账单", "plan", null, P1, "项目甲", null);
        SimilarSourceRow c2 = sourceRow("C2", "导出对账明细", "plan", null, P1, "项目甲", null);
        when(demands.selectMergeCandidates(eq(WS), eq(USER), isNull(), anyInt()))
                .thenReturn(Arrays.asList(c1, c2));

        DemandMergeSuggestResponse res = service.suggestMergeableDemands(WS, USER, null);

        assertEquals(1, res.getItems().size());
        DemandMergeSuggestResponse.Pair pair = res.getItems().get(0);
        assertEquals("C1_C2", pair.getKey());
        assertEquals(0.67, pair.getConfidence(), 0.01);
        assertTrue(pair.isLowConfidence(), "0.67 低于 0.75 标为弱匹配");
        assertEquals("标题与描述字面重合 67%", pair.getReason());

        List<SimilarSourceRow> many = new ArrayList<SimilarSourceRow>();
        for (int i = 1; i <= 8; i++) {
            many.add(sourceRow("M" + i, "月度对账单导出", "plan", null, P1, "项目甲", null));
        }
        when(demands.selectMergeCandidates(eq(WS), eq(USER), isNull(), anyInt())).thenReturn(many);
        DemandMergeSuggestResponse capped = service.suggestMergeableDemands(WS, USER, null);
        assertEquals(20, capped.getItems().size(), "最多返回 20 对");
        assertEquals(28, capped.getTotal(), "截断前应返回匹配总数");
        assertTrue(capped.isTruncated());
    }
}

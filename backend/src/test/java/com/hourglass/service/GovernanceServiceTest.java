package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.DemandCandidateRow;
import com.hourglass.dto.GovernanceApplyRequest;
import com.hourglass.dto.GovernanceApplyResponse;
import com.hourglass.dto.GovernanceBatchRow;
import com.hourglass.dto.GovernanceDemandView;
import com.hourglass.dto.GovernanceIgnoreBatchRequest;
import com.hourglass.dto.GovernanceIgnoreBatchResponse;
import com.hourglass.dto.GovernanceOverview;
import com.hourglass.dto.GovernanceSuggestRequest;
import com.hourglass.dto.GovernanceSuggestResponse;
import com.hourglass.dto.GovernanceTaskRow;
import com.hourglass.dto.GovernanceUndoResponse;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Demand;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.GovernanceMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.UserMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 关联治理：规则候选、同项目与关闭需求守卫、批量写入撤销、忽略名单与需求详情建议 */
class GovernanceServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String PROJECT = "P1";

    private final GovernanceMapper governance = mock(GovernanceMapper.class);
    private final DemandMapper demands = mock(DemandMapper.class);
    private final RequirementMapper requirements = mock(RequirementMapper.class);
    private final UserMapper users = mock(UserMapper.class);
    private final TaskQueryService taskQuery = mock(TaskQueryService.class);
    private final TaskCommandService taskService = mock(TaskCommandService.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final AiConfigService configs = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);

    private final GovernanceService service = new GovernanceService(governance, demands, requirements,
            users, taskQuery, taskService, access, configs, client);

    @BeforeEach
    void visibleScope() {
        when(access.viewerScope(WS, USER)).thenReturn(USER);
        when(access.canView(anyString(), anyString(), anyString())).thenReturn(true);
    }

    private static GovernanceTaskRow task(String id, String title, String desc) {
        GovernanceTaskRow t = new GovernanceTaskRow();
        t.setId(id);
        t.setTitle(title);
        t.setDescription(desc);
        t.setItemType("task");
        t.setStatus("doing");
        t.setProjectId(PROJECT);
        t.setProjectName("项目一");
        return t;
    }

    private static DemandCandidateRow candidate(String id, String title, String desc, String reviewer) {
        DemandCandidateRow d = new DemandCandidateRow();
        d.setId(id);
        d.setDemandNo("DM-" + id);
        d.setTitle(title);
        d.setDescription(desc);
        d.setProjectId(PROJECT);
        d.setProjectName("项目一");
        d.setStatus("plan");
        d.setReviewerUserId(reviewer);
        d.setReviewerName(reviewer == null ? null : "评审" + reviewer);
        return d;
    }

    private static Demand demand(String id, String reqId, String status) {
        Demand d = new Demand();
        d.setId(id);
        d.setWorkspaceId(WS);
        d.setReqId(reqId);
        d.setTitle("出金申请");
        d.setStatus(status);
        return d;
    }

    private static Task taskEntity(String id, String reqId, String demandId, String ownerUserId) {
        Task t = new Task();
        t.setId(id);
        t.setWorkspaceId(WS);
        t.setReqId(reqId);
        t.setDemandId(demandId);
        t.setOwnerUserId(ownerUserId);
        t.setOwner(ownerUserId == null ? null : "旧负责人");
        t.setTitle("工作项 " + id);
        t.setUpdatedAt(LocalDateTime.of(2026, 12, 1, 9, 0));
        return t;
    }

    private GovernanceSuggestRequest suggestReq(String... ids) {
        GovernanceSuggestRequest req = new GovernanceSuggestRequest();
        req.setTaskIds(Arrays.asList(ids));
        return req;
    }

    /* ==================== 清单 ==================== */

    @Test
    void overviewUsesVisibleScopeAndDefaultsToUnlinkedTasks() {
        when(access.viewerScope(WS, USER)).thenReturn(USER);
        when(governance.countUnlinkedTasks(WS, USER, null, null, false)).thenReturn(4);
        when(governance.countDemandsWithoutTask(WS, USER, null, null, false)).thenReturn(0);
        when(governance.countDemandsWithoutDoc(WS, USER, null, null, false)).thenReturn(1);
        when(governance.selectUnlinkedTasks(WS, USER, null, null, false, 30, 0))
                .thenReturn(new ArrayList<GovernanceOverview.GovernanceRow>());

        GovernanceOverview out = service.overview(USER, WS, "unknown", null, false);

        assertEquals(4, out.getCounts().get(GovernanceService.KIND_TASK_UNLINKED));
        assertEquals(0, out.getCounts().get(GovernanceService.KIND_DEMAND_NO_TASK));
        assertEquals(1, out.getCounts().get(GovernanceService.KIND_DEMAND_NO_DOC));
        assertEquals(4, out.getTotal());
        assertEquals(1, out.getPage());
        assertEquals(30, out.getPageSize());
        assertNotNull(out.getRows());
        verify(governance).selectUnlinkedTasks(WS, USER, null, null, false, 30, 0);
    }

    @Test
    void overviewPassesOwnerFilterAndReturnsOwnerOptions() {
        GovernanceOverview.OwnerCount owner = new GovernanceOverview.OwnerCount();
        owner.setUserId("R1");
        owner.setName("张三");
        when(governance.countUnlinkedTasks(WS, USER, null, "R1", false)).thenReturn(2);
        when(governance.selectUnlinkedTasks(WS, USER, null, "R1", false, 30, 0))
                .thenReturn(new ArrayList<GovernanceOverview.GovernanceRow>());
        when(governance.selectUnlinkedTaskOwners(WS, USER, null, null))
                .thenReturn(Collections.singletonList(owner));

        GovernanceOverview out = service.overview(USER, WS, GovernanceService.KIND_TASK_UNLINKED, null, "R1",
                false, 1, 30);

        assertEquals(2, out.getTotal());
        assertEquals(1, out.getOwners().size());
        assertEquals("张三", out.getOwners().get(0).getName());
        verify(governance).selectUnlinkedTasks(WS, USER, null, "R1", false, 30, 0);
    }

    @Test
    void overviewSelectsDemandKinds() {
        when(governance.selectDemandsWithoutDoc(WS, USER, PROJECT, null, true, 30, 0))
                .thenReturn(new ArrayList<GovernanceOverview.GovernanceRow>());

        service.overview(USER, WS, GovernanceService.KIND_DEMAND_NO_DOC, PROJECT, true);

        verify(governance).selectDemandsWithoutDoc(WS, USER, PROJECT, null, true, 30, 0);
        verify(governance, never()).selectUnlinkedTasks(anyString(), any(), any(), any(), eq(true), eq(30), eq(0));
    }

    @Test
    void overviewClampsPageToLastPageAndCapsPageSize() {
        when(governance.countUnlinkedTasks(WS, USER, null, null, false)).thenReturn(61);
        when(governance.selectUnlinkedTasks(WS, USER, null, null, false, 30, 60))
                .thenReturn(new ArrayList<GovernanceOverview.GovernanceRow>());

        GovernanceOverview out = service.overview(USER, WS, GovernanceService.KIND_TASK_UNLINKED, null, false, 99, 30);
        assertEquals(61, out.getTotal());
        assertEquals(3, out.getPage());
        assertEquals(30, out.getPageSize());
        verify(governance).selectUnlinkedTasks(WS, USER, null, null, false, 30, 60);

        GovernanceOverview capped = service.overview(USER, WS, GovernanceService.KIND_TASK_UNLINKED, null, false, 1, 500);
        assertEquals(100, capped.getPageSize());
    }

    @Test
    void exportCsvEscapesCellsAndBlocksFormulaInjection() {
        GovernanceOverview.GovernanceRow row = new GovernanceOverview.GovernanceRow();
        row.setTitle("=HYPERLINK(\"x\")");
        row.setDemandNo("DM-1,2");
        row.setProjectName("项目\"甲\"");
        row.setStatus("doing");
        row.setOwner("张三");
        row.setUpdatedAt("2026-12-01 09:00");
        when(governance.selectUnlinkedTasks(WS, USER, null, null, false, 10000, 0))
                .thenReturn(Collections.singletonList(row));

        String csv = service.exportCsv(USER, WS, GovernanceService.KIND_TASK_UNLINKED, null, false);

        assertTrue(csv.startsWith("类型,标题,需求编号,项目,状态,负责人,更新时间,已忽略\r\n"));
        assertTrue(csv.contains("\"'=HYPERLINK(\"\"x\"\")\""));
        assertTrue(csv.contains("\"DM-1,2\""));
        assertTrue(csv.contains("\"项目\"\"甲\"\"\""));
        verify(governance).selectUnlinkedTasks(WS, USER, null, null, false, 10000, 0);
    }

    /* ==================== 建议 ==================== */

    @Test
    void suggestFallsBackToRulesWhenModelUnavailable() {
        when(governance.selectTaskRows(WS, Collections.singletonList("T1"), USER))
                .thenReturn(Collections.singletonList(task("T1", "出金申请金额校验", "金额不能超过可用余额")));
        when(governance.selectDemandCandidates(WS, PROJECT, USER, 200))
                .thenReturn(Arrays.asList(
                        candidate("D1", "出金申请金额校验", "金额不能超过余额", "R1"),
                        candidate("D2", "登录页改版", "", null)));
        when(configs.resolve(USER, WS)).thenThrow(AppException.badRequest("团队 AI 未配置"));

        GovernanceSuggestResponse out = service.suggest(USER, WS, suggestReq("T1"));

        assertTrue(out.isDegraded());
        assertEquals("团队 AI 未配置", out.getDegradedReason());
        assertFalse(out.isModelUsed());
        assertEquals(1, out.getItems().size());
        GovernanceSuggestResponse.Item item = out.getItems().get(0);
        assertEquals("T1", item.getTaskId());
        assertFalse(item.getCandidates().isEmpty());
        GovernanceSuggestResponse.Candidate top = item.getCandidates().get(0);
        assertEquals("D1", top.getDemandId());
        assertFalse(top.isLowConfidence());
        assertNotNull(item.getOwner());
        assertEquals("R1", item.getOwner().getUserId());
        assertEquals("该需求评审人", item.getOwner().getReason());
    }

    @Test
    void suggestMarksWeakMatchesLowConfidenceAndNeverFallsBackToActor() {
        when(governance.selectTaskRows(WS, Collections.singletonList("T1"), USER))
                .thenReturn(Collections.singletonList(task("T1", "登录超时处理", "")));
        when(governance.selectDemandCandidates(WS, PROJECT, USER, 200))
                .thenReturn(Collections.singletonList(candidate("D1", "登录超载提示", "", null)));
        when(requirements.selectById(PROJECT)).thenReturn(null);
        when(configs.resolve(USER, WS)).thenThrow(AppException.badRequest("团队 AI 未配置"));

        GovernanceSuggestResponse out = service.suggest(USER, WS, suggestReq("T1"));

        GovernanceSuggestResponse.Item item = out.getItems().get(0);
        GovernanceSuggestResponse.Candidate top = item.getCandidates().get(0);
        assertTrue(top.isLowConfidence());
        assertNull(item.getOwner());
    }

    @Test
    void suggestAcceptsOnlyModelPicksThatExistInRuleCandidates() {
        when(governance.selectTaskRows(WS, Collections.singletonList("T1"), USER))
                .thenReturn(Collections.singletonList(task("T1", "出金申请金额校验", "")));
        when(governance.selectDemandCandidates(WS, PROJECT, USER, 200))
                .thenReturn(Arrays.asList(
                        candidate("D1", "出金申请金额校验", "", "R1"),
                        candidate("D2", "出金申请审批", "", null)));
        AiConfig cfg = mock(AiConfig.class);
        when(configs.resolve(USER, WS)).thenReturn(cfg);
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "{\"items\":[{\"taskId\":\"T1\",\"picks\":[{\"demandId\":\"D1\",\"confidence\":0.92,"
                + "\"reason\":\"同一笔出金校验\"},{\"demandId\":\"DX\",\"confidence\":0.99}],"
                + "\"owner\":{\"userId\":\"R1\",\"confidence\":0.8,\"reason\":\"熟悉该需求\"}}]}";
        when(client.chat(eq(cfg), anyString(), anyString(), eq(true))).thenReturn(reply);

        GovernanceSuggestResponse out = service.suggest(USER, WS, suggestReq("T1"));

        assertTrue(out.isModelUsed());
        assertFalse(out.isDegraded());
        assertEquals(0.92, out.getItems().get(0).getCandidates().get(0).getConfidence(), 0.001);
        assertEquals("同一笔出金校验", out.getItems().get(0).getCandidates().get(0).getReason());
        assertEquals(0.8, out.getItems().get(0).getOwner().getConfidence(), 0.001);
        for (GovernanceSuggestResponse.Candidate c : out.getItems().get(0).getCandidates()) {
            assertFalse("DX".equals(c.getDemandId()));
        }
    }

    @Test
    void suggestRateLimitBlocksEleventhCall() {
        String user = "RATE-GOV-1";
        when(governance.selectTaskRows(eq(WS), eq(Collections.singletonList("T1")), eq(user)))
                .thenReturn(new ArrayList<GovernanceTaskRow>());
        for (int i = 0; i < 10; i++) {
            service.suggest(user, WS, suggestReq("T1"));
        }
        AppException e = assertThrows(AppException.class,
                () -> service.suggest(user, WS, suggestReq("T1")));
        assertEquals(429, e.getCode());
    }

    /* ==================== 批量写入 ==================== */

    @Test
    void applyRejectsDemandFromAnotherProject() {
        when(taskQuery.forDeepLink(USER, "T1")).thenReturn(taskEntity("T1", PROJECT, null, null));
        when(demands.selectById("D2")).thenReturn(demand("D2", "P2", "plan"));

        GovernanceApplyResponse out = service.apply(USER, WS, applyReq("T1", "D2", null));

        assertEquals(0, out.getUpdated());
        assertEquals(1, out.getFailed().size());
        assertEquals("所选需求不属于该项目", out.getFailed().get(0).getMessage());
        verify(taskService, never()).update(anyString(), anyString(), anyString(), any(TaskSaveRequest.class));
    }

    @Test
    void applyRejectsClosedDemand() {
        when(taskQuery.forDeepLink(USER, "T1")).thenReturn(taskEntity("T1", PROJECT, null, null));
        when(demands.selectById("D1")).thenReturn(demand("D1", PROJECT, "closed"));

        GovernanceApplyResponse out = service.apply(USER, WS, applyReq("T1", "D1", null));

        assertEquals(0, out.getUpdated());
        assertEquals("已关闭或已完成的需求不能新建关联任务", out.getFailed().get(0).getMessage());
    }

    @Test
    void applyCopiesFullTaskAndRecordsBatchWithOwner() {
        Task old = taskEntity("T1", PROJECT, null, null);
        when(taskQuery.forDeepLink(USER, "T1")).thenReturn(old);
        when(demands.selectById("D1")).thenReturn(demand("D1", PROJECT, "plan"));
        AppUser owner = new AppUser();
        owner.setId("R1");
        owner.setUsername("zhangsan");
        owner.setDisplayName("张三");
        when(users.selectById("R1")).thenReturn(owner);

        GovernanceApplyResponse out = service.apply(USER, WS, applyReq("T1", "D1", "R1"));

        assertEquals(1, out.getUpdated());
        assertNotNull(out.getBatchId());
        assertNotNull(out.getBatchNo());
        assertEquals("张三", out.getApplied().get(0).getOwnerName());
        ArgumentCaptor<TaskSaveRequest> save = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).update(eq(USER), eq(WS), eq("T1"), save.capture());
        assertEquals("D1", save.getValue().getDemandId());
        assertEquals("R1", save.getValue().getOwnerUserId());
        assertEquals(old.getUpdatedAt(), save.getValue().getOldUpdatedAt());
        verify(governance).insertBatch(eq(out.getBatchId()), eq(WS), eq(USER), eq(out.getBatchNo()), eq(1));
        verify(governance, times(2)).insertBatchItem(eq(out.getBatchId()), eq("task"), eq("T1"),
                anyString(), any(), any(), any(), any());
    }

    @Test
    void applySkipsAlreadyLinkedTask() {
        when(taskQuery.forDeepLink(USER, "T1")).thenReturn(taskEntity("T1", PROJECT, "D9", null));
        when(demands.selectById("D1")).thenReturn(demand("D1", PROJECT, "plan"));

        GovernanceApplyResponse out = service.apply(USER, WS, applyReq("T1", "D1", null));

        assertEquals(0, out.getUpdated());
        assertEquals("工作项已关联需求，请刷新清单", out.getFailed().get(0).getMessage());
        verify(governance, never()).insertBatch(anyString(), anyString(), anyString(), anyString(), eq(1));
    }

    /* ==================== 撤销 ==================== */

    @Test
    void undoRestoresCleanItemsAndSkipsDriftedOnes() {
        GovernanceBatchRow batch = new GovernanceBatchRow();
        batch.setId("GV1");
        batch.setUserId(USER);
        when(governance.selectBatch(WS, "GV1")).thenReturn(batch);
        when(governance.selectBatchItems("GV1")).thenReturn(Arrays.asList(
                batchItem("T1", "D1"),
                batchItem("T2", "D1")));
        when(taskQuery.forDeepLink(USER, "T1")).thenReturn(taskEntity("T1", PROJECT, "D1", null));
        when(taskQuery.forDeepLink(USER, "T2")).thenReturn(taskEntity("T2", PROJECT, "D9", null));

        GovernanceUndoResponse out = service.undo(USER, WS, "GV1");

        assertEquals(1, out.getRestored());
        assertEquals(1, out.getSkipped().size());
        assertEquals("T2", out.getSkipped().get(0).getTaskId());
        verify(taskService).restoreGovernance(USER, WS, "T1", null, null, null);
        verify(taskService, never()).restoreGovernance(anyString(), anyString(), eq("T2"),
                any(), any(), any());
        verify(governance).markBatchUndone(WS, "GV1");
    }

    @Test
    void undoRejectsBatchOfAnotherUser() {
        GovernanceBatchRow batch = new GovernanceBatchRow();
        batch.setId("GV1");
        batch.setUserId("OTHER");
        when(governance.selectBatch(WS, "GV1")).thenReturn(batch);

        AppException e = assertThrows(AppException.class, () -> service.undo(USER, WS, "GV1"));

        assertEquals(403, e.getCode());
        verify(governance, never()).markBatchUndone(anyString(), anyString());
    }

    private static GovernanceBatchRow batchItem(String taskId, String afterDemand) {
        GovernanceBatchRow row = new GovernanceBatchRow();
        row.setTargetType("task");
        row.setTargetId(taskId);
        row.setField("demand");
        row.setBeforeValue(null);
        row.setAfterValue(afterDemand);
        return row;
    }

    private static GovernanceApplyRequest applyReq(String taskId, String demandId, String ownerUserId) {
        GovernanceApplyRequest.Item item = new GovernanceApplyRequest.Item();
        item.setTaskId(taskId);
        item.setDemandId(demandId);
        item.setOwnerUserId(ownerUserId);
        GovernanceApplyRequest req = new GovernanceApplyRequest();
        req.setItems(Collections.singletonList(item));
        return req;
    }

    /* ==================== 忽略名单 ==================== */

    @Test
    void ignoreValidatesKindAndWritesOrDeletes() {
        AppException e = assertThrows(AppException.class,
                () -> service.ignore(USER, WS, "unknown", "X1", true, "不重要"));
        assertEquals(400, e.getCode());

        Task task = taskEntity("T1", PROJECT, null, null);
        when(taskQuery.forDeepLink(USER, "T1")).thenReturn(task);
        service.ignore(USER, WS, GovernanceService.KIND_TASK_UNLINKED, "T1", true, "暂不处理");
        verify(governance).upsertIgnore(WS, GovernanceService.KIND_TASK_UNLINKED, "T1", "暂不处理", USER);

        service.ignore(USER, WS, GovernanceService.KIND_TASK_UNLINKED, "T1", false, null);
        verify(governance).deleteIgnore(WS, GovernanceService.KIND_TASK_UNLINKED, "T1");
    }

    @Test
    void ignoreBatchWritesVisibleItemsAndReportsFailures() {
        when(taskQuery.forDeepLink(USER, "T1")).thenReturn(taskEntity("T1", PROJECT, null, null));
        when(taskQuery.forDeepLink(USER, "T2")).thenReturn(null);

        GovernanceIgnoreBatchRequest req = new GovernanceIgnoreBatchRequest();
        req.setKind(GovernanceService.KIND_TASK_UNLINKED);
        req.setTargetIds(Arrays.asList("T1", "T2"));
        req.setIgnored(true);
        req.setReason("历史数据");
        GovernanceIgnoreBatchResponse res = service.ignoreBatch(USER, WS, req);

        assertEquals(1, res.getUpdated());
        assertEquals(1, res.getFailed().size());
        assertEquals("T2", res.getFailed().get(0).getTargetId());
        verify(governance).upsertIgnore(WS, GovernanceService.KIND_TASK_UNLINKED, "T1", "历史数据", USER);
        verify(governance, never()).upsertIgnore(eq(WS), anyString(), eq("T2"), anyString(), anyString());
    }

    @Test
    void ignoreBatchRejectsOversizeAndUnknownKind() {
        GovernanceIgnoreBatchRequest req = new GovernanceIgnoreBatchRequest();
        req.setKind(GovernanceService.KIND_TASK_UNLINKED);
        List<String> ids = new ArrayList<String>();
        for (int i = 0; i < 501; i++) {
            ids.add("T" + i);
        }
        req.setTargetIds(ids);
        AppException oversize = assertThrows(AppException.class, () -> service.ignoreBatch(USER, WS, req));
        assertEquals(400, oversize.getCode());

        req.setKind("unknown");
        req.setTargetIds(Collections.singletonList("T1"));
        AppException kind = assertThrows(AppException.class, () -> service.ignoreBatch(USER, WS, req));
        assertEquals(400, kind.getCode());
    }

    /* ==================== 需求详情 ==================== */

    @Test
    void demandViewReturnsTopFiveRuleSuggestionsForOpenDemand() {
        Demand d = demand("D1", PROJECT, "plan");
        d.setDescription("出金申请需要校验金额");
        when(demands.selectById("D1")).thenReturn(d);
        Requirement project = new Requirement();
        project.setId(PROJECT);
        project.setWorkspaceId(WS);
        project.setName("项目一");
        when(requirements.selectById(PROJECT)).thenReturn(project);
        when(governance.countDemandTasks(WS, "D1")).thenReturn(2);
        when(governance.countDemandDocs(WS, "D1")).thenReturn(0);
        List<GovernanceTaskRow> tasks = new ArrayList<GovernanceTaskRow>();
        for (int i = 1; i <= 6; i++) {
            tasks.add(task("T" + i, "出金申请校验 " + i, ""));
        }
        when(governance.selectProjectUnlinkedTasks(WS, PROJECT, USER, 100)).thenReturn(tasks);

        GovernanceDemandView out = service.demandView(USER, WS, "D1");

        assertEquals("D1", out.getDemandId());
        assertEquals("项目一", out.getProjectName());
        assertEquals(2, out.getTaskCount());
        assertEquals(0, out.getDocCount());
        assertEquals(5, out.getSuggestions().size());
    }

    @Test
    void demandViewSkipsSuggestionsForClosedDemand() {
        when(demands.selectById("D1")).thenReturn(demand("D1", PROJECT, "done"));
        when(governance.countDemandTasks(WS, "D1")).thenReturn(1);
        when(governance.countDemandDocs(WS, "D1")).thenReturn(1);

        GovernanceDemandView out = service.demandView(USER, WS, "D1");

        assertTrue(out.getSuggestions().isEmpty());
        verify(governance, never()).selectProjectUnlinkedTasks(anyString(), anyString(), any(), eq(100));
    }
}

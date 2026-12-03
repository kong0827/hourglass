package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiConfigView;
import com.hourglass.dto.AiDocComposeApplyRequest;
import com.hourglass.dto.AiDocComposeApplyResponse;
import com.hourglass.dto.AiDocComposeRequest;
import com.hourglass.dto.AiDocComposeResponse;
import com.hourglass.dto.ReqDocSaveRequest;
import com.hourglass.entity.Category;
import com.hourglass.entity.Demand;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Task;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** 工作项整理成文档：按模块聚章、模型可选、确认后建文档与反推需求。 */
class AiDocComposeServiceTest {

    private final TaskMapper taskMapper = mock(TaskMapper.class);
    private final CategoryService categoryService = mock(CategoryService.class);
    private final RequirementMapper requirementMapper = mock(RequirementMapper.class);
    private final ProjectAccessService projectAccess = mock(ProjectAccessService.class);
    private final RequirementDocService docService = mock(RequirementDocService.class);
    private final DemandService demandService = mock(DemandService.class);
    private final TaskCommandService taskService = mock(TaskCommandService.class);
    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);

    private final AiDocComposeService service = new AiDocComposeService(taskMapper, categoryService,
            requirementMapper, projectAccess, docService, demandService, taskService, configService, client);

    @Test
    void groupsByCategoryOrderAndUnassignedLast() {
        List<Task> tasks = Arrays.asList(
                task("T1", "登录页", "C1", "R1"),
                task("T2", "支付", "C2", "R1"),
                task("T3", "杂项", null, "R1"));
        when(taskMapper.selectByIdsInWorkspace(eq("W1"), anyList())).thenReturn(tasks);
        when(requirementMapper.selectById("R1")).thenReturn(project("R1", "账务中心"));
        when(categoryService.list("W1", "R1")).thenReturn(Arrays.asList(cat("C1", "登录"), cat("C2", "支付")));
        when(configService.view("U1", "W1")).thenReturn(null);

        AiDocComposeResponse res = service.propose("U1", "W1", composeReq("T1", "T2", "T3"));

        assertEquals(3, res.getGroups().size());
        assertEquals("登录", res.getGroups().get(0).getName());
        assertEquals("支付", res.getGroups().get(1).getName());
        assertEquals("未归类工作项", res.getGroups().get(2).getName());
        assertEquals("账务中心 · 工作项整理", res.getTitle());
        assertEquals("rules", res.getSource());
        assertEquals(3, res.getFacts().getTaskCount());
        assertTrue(res.getContent().contains("## 1 登录"));
        assertTrue(res.getContent().contains("## 3 未归类工作项"));
        assertTrue(res.getDemandDraft().getTitle().contains("登录"));
        verify(projectAccess).assertWrite("W1", "U1", "R1");
        verifyNoInteractions(client);
    }

    @Test
    void modelPolishesTitleLeadsAndDemandDraft() {
        stubSingleProject();
        AiConfigView view = new AiConfigView();
        view.setEnabled(true);
        view.setSource("team");
        when(configService.view("U1", "W1")).thenReturn(view);
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(client.chat(any(), anyString(), anyString(), anyBoolean())).thenReturn(reply(
                "{\"title\":\"账务对账\",\"chapters\":[{\"categoryId\":\"C1\",\"lead\":\"先把登录做通\"}],"
                        + "\"demandTitle\":\"账务对账需求\",\"demandSummary\":\"范围来自三个工作项\"}"));

        AiDocComposeResponse res = service.propose("U1", "W1", composeReq("T1", "T2", "T3"));

        assertEquals("model", res.getSource());
        assertEquals("账务中心 · 账务对账", res.getTitle());
        assertEquals("先把登录做通", res.getGroups().get(0).getLead());
        assertEquals("账务对账需求", res.getDemandDraft().getTitle());
        assertTrue(res.getDemandDraft().getDescription().startsWith("范围来自三个工作项"));
        assertNotNull(res.getUsage());
    }

    @Test
    void modelFailureFallsBackToRules() {
        stubSingleProject();
        AiConfigView view = new AiConfigView();
        view.setEnabled(true);
        view.setSource("team");
        when(configService.view("U1", "W1")).thenReturn(view);
        when(configService.resolve("U1", "W1")).thenReturn(new AiConfig());
        when(client.chat(any(), anyString(), anyString(), anyBoolean())).thenThrow(new RuntimeException("boom"));

        AiDocComposeResponse res = service.propose("U1", "W1", composeReq("T1", "T2", "T3"));

        assertEquals("rules", res.getSource());
        assertEquals("账务中心 · 工作项整理", res.getTitle());
    }

    @Test
    void rejectsCrossProjectTasks() {
        when(taskMapper.selectByIdsInWorkspace(eq("W1"), anyList())).thenReturn(Arrays.asList(
                task("T1", "甲", "C1", "R1"), task("T2", "乙", "C1", "R2")));

        AppException e = assertThrows(AppException.class,
                () -> service.propose("U1", "W1", composeReq("T1", "T2")));
        assertEquals(400, e.getCode());
        assertTrue(e.getMessage().contains("同一项目"));
    }

    @Test
    void rejectsTasksWithoutProject() {
        when(taskMapper.selectByIdsInWorkspace(eq("W1"), anyList())).thenReturn(Collections.singletonList(
                task("T1", "甲", "C1", null)));

        AppException e = assertThrows(AppException.class,
                () -> service.propose("U1", "W1", composeReq("T1")));
        assertEquals(400, e.getCode());
        assertTrue(e.getMessage().contains("所属项目"));
    }

    @Test
    void rejectsUnknownTask() {
        when(taskMapper.selectByIdsInWorkspace(eq("W1"), anyList())).thenReturn(Collections.singletonList(
                task("T1", "甲", "C1", "R1")));

        AppException e = assertThrows(AppException.class,
                () -> service.propose("U1", "W1", composeReq("T1", "T2")));
        assertEquals(404, e.getCode());
    }

    @Test
    void rejectsMoreThanTwentyTasks() {
        List<String> ids = new ArrayList<String>();
        for (int i = 0; i < 21; i++) ids.add("T" + i);
        AiDocComposeRequest req = new AiDocComposeRequest();
        req.setTaskIds(ids);

        AppException e = assertThrows(AppException.class, () -> service.propose("U1", "W1", req));
        assertEquals(400, e.getCode());
        assertTrue(e.getMessage().contains("20"));
        verifyNoInteractions(taskMapper);
    }

    @Test
    void applyCreatesDocDemandAndCollectsBindFailures() {
        when(taskMapper.selectByIdsInWorkspace(eq("W1"), anyList())).thenReturn(Arrays.asList(
                task("T1", "甲", "C1", "R1"), task("T2", "乙", "C1", "R1")));
        when(requirementMapper.selectById("R1")).thenReturn(project("R1", "账务中心"));
        RequirementDoc doc = new RequirementDoc();
        doc.setId("D1");
        doc.setTitle("账务草稿");
        doc.setReqId("R1");
        doc.setStatus("draft");
        when(docService.create(eq("U1"), eq("W1"), any(ReqDocSaveRequest.class))).thenReturn(doc);
        Demand demand = new Demand();
        demand.setId("M1");
        demand.setTitle("账务需求");
        demand.setDemandNo(7);
        when(demandService.create(eq("U1"), eq("W1"), any())).thenReturn(demand);
        doThrow(new RuntimeException("无权限")).when(taskService).bindDemand("U1", "W1", "T2", "M1");

        AiDocComposeApplyResponse out = service.apply("U1", "W1", applyReq("T1", "T2", "账务需求"));

        assertEquals("D1", out.getDoc().getId());
        assertEquals("M1", out.getDemand().getId());
        assertEquals(7, out.getDemand().getDemandNo());
        assertEquals(1, out.getLinked());
        assertEquals(1, out.getFailed().size());
        assertEquals("T2", out.getFailed().get(0).getTaskId());
        verify(docService).linkDemand("W1", "M1", "D1", "U1");
        verify(taskService).bindDemand("U1", "W1", "T1", "M1");
    }

    @Test
    void applyWithoutDemandTitleSkipsDemand() {
        when(taskMapper.selectByIdsInWorkspace(eq("W1"), anyList())).thenReturn(Collections.singletonList(
                task("T1", "甲", "C1", "R1")));
        when(requirementMapper.selectById("R1")).thenReturn(project("R1", "账务中心"));
        RequirementDoc doc = new RequirementDoc();
        doc.setId("D1");
        doc.setTitle("账务草稿");
        when(docService.create(eq("U1"), eq("W1"), any(ReqDocSaveRequest.class))).thenReturn(doc);

        AiDocComposeApplyResponse out = service.apply("U1", "W1", applyReq("T1", null, null));

        assertEquals("D1", out.getDoc().getId());
        assertEquals(null, out.getDemand());
        assertEquals(0, out.getLinked());
        assertTrue(out.getFailed().isEmpty());
        verify(demandService, never()).create(anyString(), anyString(), any());
        verify(docService, never()).linkDemand(anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void applyRejectsBlankTitle() {
        when(taskMapper.selectByIdsInWorkspace(eq("W1"), anyList())).thenReturn(Collections.singletonList(
                task("T1", "甲", "C1", "R1")));
        when(requirementMapper.selectById("R1")).thenReturn(project("R1", "账务中心"));

        AppException e = assertThrows(AppException.class,
                () -> service.apply("U1", "W1", applyReq("T1", null, null, "  ")));
        assertEquals(400, e.getCode());
        verify(docService, never()).create(anyString(), anyString(), any());
    }

    // ---------- helpers ----------

    private void stubSingleProject() {
        when(taskMapper.selectByIdsInWorkspace(eq("W1"), anyList())).thenReturn(Arrays.asList(
                task("T1", "登录页", "C1", "R1"),
                task("T2", "支付", "C2", "R1"),
                task("T3", "杂项", null, "R1")));
        when(requirementMapper.selectById("R1")).thenReturn(project("R1", "账务中心"));
        when(categoryService.list("W1", "R1")).thenReturn(Arrays.asList(cat("C1", "登录"), cat("C2", "支付")));
    }

    private static AiDocComposeRequest composeReq(String... ids) {
        AiDocComposeRequest req = new AiDocComposeRequest();
        req.setTaskIds(Arrays.asList(ids));
        return req;
    }

    private static AiDocComposeApplyRequest applyReq(String id1, String id2, String demandTitle) {
        return applyReq(id1, id2, demandTitle, "账务草稿");
    }

    private static AiDocComposeApplyRequest applyReq(String id1, String id2, String demandTitle, String title) {
        AiDocComposeApplyRequest req = new AiDocComposeApplyRequest();
        List<String> ids = new ArrayList<String>();
        ids.add(id1);
        if (id2 != null) ids.add(id2);
        req.setTaskIds(ids);
        req.setReqId("R1");
        req.setTitle(title);
        req.setContent("# 账务草稿\n\n- **甲**（待办 · 未指派）\n");
        req.setDocType("requirement");
        req.setDemandTitle(demandTitle);
        req.setDemandDescription(demandTitle == null ? null : "## 来源\n由工作项整理");
        return req;
    }

    private static Task task(String id, String title, String categoryId, String reqId) {
        Task t = new Task();
        t.setId(id);
        t.setTitle(title);
        t.setCategoryId(categoryId);
        t.setReqId(reqId);
        t.setBoardColumn("backlog");
        return t;
    }

    private static Requirement project(String id, String name) {
        Requirement r = new Requirement();
        r.setId(id);
        r.setWorkspaceId("W1");
        r.setName(name);
        return r;
    }

    private static Category cat(String id, String name) {
        Category c = new Category();
        c.setId(id);
        c.setName(name);
        return c;
    }

    private static AiClient.Reply reply(String content) {
        AiClient.Reply r = new AiClient.Reply();
        r.content = content;
        r.model = "m";
        r.promptTokens = 5;
        r.completionTokens = 6;
        return r;
    }
}

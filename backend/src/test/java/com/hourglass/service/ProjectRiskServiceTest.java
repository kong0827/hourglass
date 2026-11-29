package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.ProjectRiskSaveRequest;
import com.hourglass.dto.ProjectRiskView;
import com.hourglass.entity.Demand;
import com.hourglass.entity.ProjectRisk;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ProjectRiskMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ProjectRiskServiceTest {

    private static final String WS = "W1";
    private static final String REQ = "R1";
    private static final String USER = "U1";

    private final ProjectRiskMapper risks = mock(ProjectRiskMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final ProjectVersionMapper versions = mock(ProjectVersionMapper.class);
    private final DemandMapper demands = mock(DemandMapper.class);
    private final TaskMapper tasks = mock(TaskMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final ProjectRiskService service = new ProjectRiskService(
            risks, reqs, versions, demands, tasks, access);

    @Test
    void listDerivesFlagsCountsAndSkipsHiddenProjects() {
        ProjectRiskView high = view("K1", "high", "high", LocalDate.now().minusDays(1),
                LocalDateTime.now().minusDays(30));
        high.setReviewDate(LocalDate.now().minusDays(1));
        high.setUpdatedAt(LocalDateTime.now().minusDays(30));
        high.setReqId(REQ);
        ProjectRiskView soon = view("K2", "medium", "high", LocalDate.now().plusDays(3), LocalDateTime.now());
        soon.setReqId(REQ);
        ProjectRiskView closed = view("K3", "high", "high", LocalDate.now().plusDays(1), LocalDateTime.now());
        closed.setStatus("closed");
        closed.setReqId("R2");
        when(access.hiddenProjectIds(WS, USER)).thenReturn(Collections.singleton("R2"));
        when(risks.selectList(WS, null, null, null)).thenReturn(Arrays.asList(high, soon, closed));

        Map<String, Object> result = service.list(WS, USER, null, "active", null);

        List<ProjectRiskView> items = (List<ProjectRiskView>) result.get("items");
        assertEquals(2, items.size(), "隐藏项目与已关闭风险不进入未关闭列表");
        Map<String, Object> counts = (Map<String, Object>) result.get("counts");
        assertEquals(2, counts.get("active"));
        assertEquals(2, counts.get("open"));
        assertEquals(1, counts.get("high"));
        assertEquals(1, counts.get("reviewOverdue"));
        assertEquals(1, counts.get("dueSoon"));
        assertEquals(1, counts.get("stale"));
        assertTrue(high.isHigh());
        assertTrue(soon.isDueSoon());
        assertFalse(soon.isReviewOverdue());

        /* 只看已关闭时，未关闭 KPI 仍要按同一范围给出，不能因为筛选清零 */
        Map<String, Object> closedOnly = service.list(WS, USER, null, "closed", null);
        assertEquals(0, ((List<ProjectRiskView>) closedOnly.get("items")).size(), "已关闭行属于隐藏项目");
        assertEquals(2, ((Map<String, Object>) closedOnly.get("counts")).get("active"));
    }

    @Test
    void createDefaultsOpenAndRequiresProjectWrite() {
        when(reqs.selectById(REQ)).thenReturn(requirement());
        ProjectRisk[] saved = new ProjectRisk[1];
        when(risks.insert(any(ProjectRisk.class))).thenAnswer(inv -> {
            saved[0] = inv.getArgument(0);
            return 1;
        });
        when(risks.selectById(eq(WS), anyString())).thenAnswer(inv -> saved[0]);

        ProjectRiskView view = service.create(USER, WS, request());

        verify(access).assertWrite(WS, USER, REQ);
        assertNotNull(saved[0].getId());
        assertEquals("open", view.getStatus());
        assertEquals("high", view.getProbability());
        assertEquals("medium", view.getImpact());
        assertEquals("manual", saved[0].getSource());
        assertNull(view.getCloseNote());
    }

    @Test
    void createClosedWithoutNoteIsRejected() {
        when(reqs.selectById(REQ)).thenReturn(requirement());
        ProjectRiskSaveRequest request = request();
        request.setStatus("closed");
        assertThrows(AppException.class, () -> service.create(USER, WS, request));
        verify(risks, never()).insert(any(ProjectRisk.class));
    }

    @Test
    void updateChecksRevisionAndRequiresCloseNoteWhenClosing() {
        ProjectRisk existing = risk("K9");
        existing.setRevision(3L);
        when(risks.selectByIdForUpdate(WS, "K9")).thenReturn(existing);
        when(reqs.selectById(REQ)).thenReturn(requirement());
        ProjectRiskSaveRequest request = request();
        request.setRevision(2L);
        assertThrows(AppException.class, () -> service.update(USER, WS, "K9", request));

        request.setRevision(3L);
        request.setStatus("closed");
        AppException error = assertThrows(AppException.class, () -> service.update(USER, WS, "K9", request));
        assertEquals(400, error.getCode());

        request.setCloseNote("已通过降级方案消化，不再跟进");
        when(risks.update(any(ProjectRisk.class))).thenReturn(1);
        when(risks.selectById(WS, "K9")).thenReturn(existing);
        ProjectRiskView saved = service.update(USER, WS, "K9", request);
        assertEquals("closed", saved.getStatus());
        assertNotNull(saved.getClosedAt());
    }

    @Test
    void fromTaskReusesOpenRiskAndMapsOverdueToHigh() {
        Task task = new Task();
        task.setId("T1");
        task.setWorkspaceId(WS);
        task.setReqId(REQ);
        task.setTitle("修复登录");
        task.setOwnerUserId("U2");
        task.setDueDate(LocalDate.now().minusDays(5));
        when(tasks.selectById("T1")).thenReturn(task);
        ProjectRisk open = risk("K5");
        open.setTaskId("T1");
        when(risks.selectOpenByTask(WS, "T1")).thenReturn(open);
        when(risks.selectById(WS, "K5")).thenReturn(open);

        Map<String, Object> reused = service.fromTask(USER, WS, "T1", "overdue");

        assertEquals(false, reused.get("created"));
        verify(access).assertWrite(WS, USER, REQ);
        verify(risks, never()).insert(any(ProjectRisk.class));

        when(risks.selectOpenByTask(WS, "T1")).thenReturn(null);
        ProjectRisk[] saved = new ProjectRisk[1];
        when(risks.insert(any(ProjectRisk.class))).thenAnswer(inv -> {
            saved[0] = inv.getArgument(0);
            return 1;
        });
        when(risks.selectById(eq(WS), anyString())).thenAnswer(inv -> saved[0]);

        Map<String, Object> created = service.fromTask(USER, WS, "T1", "overdue");

        assertEquals(true, created.get("created"));
        assertEquals("overdue", saved[0].getSource());
        assertEquals("high", saved[0].getProbability());
        assertEquals("high", saved[0].getImpact());
        assertEquals("U2", saved[0].getOwnerUserId());
    }

    @Test
    void fromTaskRejectsTaskWithoutProject() {
        Task task = new Task();
        task.setId("T9");
        task.setWorkspaceId(WS);
        task.setTitle("没有项目的工作项");
        when(tasks.selectById("T9")).thenReturn(task);
        AppException error = assertThrows(AppException.class,
                () -> service.fromTask(USER, WS, "T9", "stagnant"));
        assertEquals(400, error.getCode());
        verify(risks, never()).insert(any(ProjectRisk.class));
    }

    @Test
    void relatedVersionMustBelongToProject() {
        when(reqs.selectById(REQ)).thenReturn(requirement());
        ProjectRiskSaveRequest request = request();
        request.setVersionId("V9");
        assertThrows(AppException.class, () -> service.create(USER, WS, request));
    }

    private ProjectRiskSaveRequest request() {
        ProjectRiskSaveRequest request = new ProjectRiskSaveRequest();
        request.setReqId(REQ);
        request.setTitle("结算服务扩容风险");
        request.setProbability("high");
        request.setImpact("medium");
        return request;
    }

    private ProjectRiskView view(String id, String probability, String impact, LocalDate reviewDate, LocalDateTime updatedAt) {
        ProjectRiskView v = new ProjectRiskView();
        v.setId(id);
        v.setStatus("open");
        v.setProbability(probability);
        v.setImpact(impact);
        v.setReviewDate(reviewDate);
        v.setUpdatedAt(updatedAt);
        return v;
    }

    private ProjectRisk risk(String id) {
        ProjectRisk r = new ProjectRisk();
        r.setId(id);
        r.setWorkspaceId(WS);
        r.setReqId(REQ);
        r.setTitle("风险");
        r.setProbability("medium");
        r.setImpact("medium");
        r.setStatus("open");
        r.setSource("manual");
        r.setRevision(0L);
        return r;
    }

    private Requirement requirement() {
        Requirement req = new Requirement();
        req.setId(REQ);
        req.setWorkspaceId(WS);
        req.setName("项目一");
        return req;
    }
}
package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Task;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.DevBranchMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.SubtaskMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.VersionTaskMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 文档阅读页推荐关联：把工作项挂到当前文档时的权限、项目集边界与不覆盖原关联 */
class TaskCommandServiceBindReqDocTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final TaskMapper tasks = mock(TaskMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final DeliveryScopeLock scopeLock = mock(DeliveryScopeLock.class);
    private final TaskAuditLogger audit = mock(TaskAuditLogger.class);
    private final TaskCommandService service = new TaskCommandService(tasks, reqs,
            mock(SubtaskMapper.class), mock(com.hourglass.mapper.CategoryMapper.class), mock(UserMapper.class), docs,
            mock(DevBranchMapper.class), mock(WorkspaceMemberMapper.class), mock(ProjectVersionMapper.class),
            mock(VersionTaskMapper.class), mock(DemandMapper.class), mock(WorkspaceMetaCache.class),
            mock(TaskSupport.class), mock(TaskCompletionService.class), mock(TaskWorkflowService.class),
            audit, mock(NotificationEventService.class), access,
            mock(TimeLogService.class), scopeLock, mock(ReleasePermissionService.class),
            mock(DemandCompletionService.class));

    @BeforeEach
    void setup() {
        ReflectionTestUtils.setField(service, "publications", mock(TaskPublicationService.class));
    }

    @Test
    void linksTaskAndAudits() {
        when(docs.selectById("D1")).thenReturn(doc("D1", WS, "P1", "支付网关 v2.2 交付"));
        Task old = task("T1", "P1", null);
        when(scopeLock.lockTask(WS, "T1")).thenReturn(old);
        when(reqs.selectById("P1")).thenReturn(project("P1", "S1"));
        when(access.canReferenceDoc(eq(WS), eq(USER), any(Requirement.class), any(Requirement.class))).thenReturn(true);
        when(tasks.bindReqDoc(WS, "T1", "D1")).thenReturn(1);
        Task bound = task("T1", "P1", "D1");
        when(tasks.selectById("T1")).thenReturn(bound);

        Task res = service.bindReqDoc(USER, WS, "D1", "T1");

        verify(tasks).bindReqDoc(WS, "T1", "D1");
        verify(audit).log(eq(USER), eq(WS), eq("T1"), eq("update"), contains("关联文档「支付网关 v2.2 交付」"));
        assertEquals("D1", res.getReqDocId());
    }

    @Test
    void sameDocIsIdempotentWithoutWrite() {
        when(docs.selectById("D1")).thenReturn(doc("D1", WS, "P1", "支付网关 v2.2 交付"));
        when(scopeLock.lockTask(WS, "T1")).thenReturn(task("T1", "P1", "D1"));
        when(tasks.selectById("T1")).thenReturn(task("T1", "P1", "D1"));

        Task res = service.bindReqDoc(USER, WS, "D1", "T1");

        verify(tasks, never()).bindReqDoc(anyString(), anyString(), anyString());
        verify(audit, never()).log(anyString(), anyString(), anyString(), anyString(), anyString());
        assertEquals("D1", res.getReqDocId());
    }

    @Test
    void otherDocLinkIsConflictInsteadOfSilentOverwrite() {
        when(docs.selectById("D1")).thenReturn(doc("D1", WS, "P1", "支付网关 v2.2 交付"));
        when(scopeLock.lockTask(WS, "T1")).thenReturn(task("T1", "P1", "D0"));
        when(reqs.selectById("P1")).thenReturn(project("P1", "S1"));
        when(access.canReferenceDoc(eq(WS), eq(USER), any(Requirement.class), any(Requirement.class))).thenReturn(true);

        AppException e = assertThrows(AppException.class, () -> service.bindReqDoc(USER, WS, "D1", "T1"));

        assertEquals(409, e.getCode());
        verify(tasks, never()).bindReqDoc(anyString(), anyString(), anyString());
    }

    @Test
    void docOutsideProjectSetRejected() {
        when(docs.selectById("D1")).thenReturn(doc("D1", WS, "P2", "别家文档"));
        when(scopeLock.lockTask(WS, "T1")).thenReturn(task("T1", "P1", null));
        when(reqs.selectById("P1")).thenReturn(project("P1", "S1"));
        when(reqs.selectById("P2")).thenReturn(project("P2", "S2"));
        when(access.canReferenceDoc(eq(WS), eq(USER), any(Requirement.class), any(Requirement.class))).thenReturn(false);

        AppException e = assertThrows(AppException.class, () -> service.bindReqDoc(USER, WS, "D1", "T1"));

        assertEquals(400, e.getCode());
        verify(tasks, never()).bindReqDoc(anyString(), anyString(), anyString());
    }

    @Test
    void missingOrForeignDocReturns404() {
        when(docs.selectById("D9")).thenReturn(null);
        AppException missing = assertThrows(AppException.class, () -> service.bindReqDoc(USER, WS, "D9", "T1"));
        assertEquals(404, missing.getCode());

        when(docs.selectById("D8")).thenReturn(doc("D8", "W2", "P1", "别的空间"));
        AppException foreign = assertThrows(AppException.class, () -> service.bindReqDoc(USER, WS, "D8", "T1"));
        assertEquals(404, foreign.getCode());
        verify(tasks, never()).bindReqDoc(anyString(), anyString(), anyString());
    }

    @Test
    void taskWithoutProjectRejected() {
        when(docs.selectById("D1")).thenReturn(doc("D1", WS, "P1", "支付网关 v2.2 交付"));
        when(scopeLock.lockTask(WS, "T1")).thenReturn(task("T1", null, null));

        AppException e = assertThrows(AppException.class, () -> service.bindReqDoc(USER, WS, "D1", "T1"));

        assertEquals(400, e.getCode());
        verify(tasks, never()).bindReqDoc(anyString(), anyString(), anyString());
    }

    @Test
    void missingTaskReturns404() {
        when(docs.selectById("D1")).thenReturn(doc("D1", WS, "P1", "支付网关 v2.2 交付"));
        when(scopeLock.lockTask(WS, "T9")).thenReturn(null);

        AppException e = assertThrows(AppException.class, () -> service.bindReqDoc(USER, WS, "D1", "T9"));

        assertEquals(404, e.getCode());
    }

    private static RequirementDoc doc(String id, String workspaceId, String reqId, String title) {
        RequirementDoc d = new RequirementDoc();
        d.setId(id);
        d.setWorkspaceId(workspaceId);
        d.setReqId(reqId);
        d.setTitle(title);
        return d;
    }

    private static Requirement project(String id, String setId) {
        Requirement r = new Requirement();
        r.setId(id);
        r.setWorkspaceId(WS);
        r.setSetId(setId);
        return r;
    }

    private static Task task(String id, String reqId, String reqDocId) {
        Task t = new Task();
        t.setId(id);
        t.setWorkspaceId(WS);
        t.setTitle("导出工作项");
        t.setReqId(reqId);
        t.setReqDocId(reqDocId);
        return t;
    }
}

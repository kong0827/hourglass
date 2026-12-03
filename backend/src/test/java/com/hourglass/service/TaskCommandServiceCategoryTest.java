package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.entity.Category;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.mapper.CategoryMapper;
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
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.TreeSet;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 工作项模块：缺省取项目第一个模块，明确空串表示「未指定」，跨项目模块拒绝。 */
class TaskCommandServiceCategoryTest {

    private static final String WS = "W1";

    private final TaskMapper tasks = mock(TaskMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final CategoryMapper categories = mock(CategoryMapper.class);
    private final RequirementDocMapper reqDocs = mock(RequirementDocMapper.class);
    private final WorkspaceMetaCache meta = mock(WorkspaceMetaCache.class);
    private final VersionTaskMapper versionTasks = mock(VersionTaskMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final TaskSupport support = mock(TaskSupport.class);
    private final DeliveryScopeLock scopeLock = mock(DeliveryScopeLock.class);
    private final TaskAuditLogger audit = mock(TaskAuditLogger.class);
    private final TaskCommandService service = new TaskCommandService(tasks, reqs,
            mock(SubtaskMapper.class), categories, mock(UserMapper.class), reqDocs,
            mock(DevBranchMapper.class), mock(WorkspaceMemberMapper.class), mock(ProjectVersionMapper.class),
            versionTasks, mock(DemandMapper.class), meta,
            support, mock(TaskCompletionService.class), mock(TaskWorkflowService.class),
            audit, mock(NotificationEventService.class), access,
            mock(TimeLogService.class), scopeLock, mock(ReleasePermissionService.class),
            mock(DemandCompletionService.class));

    @Test
    void explicitEmptyCategoryMeansUnspecified() {
        stubProject("R1");
        TaskSaveRequest req = request();
        req.setCategoryId("");

        service.create("U1", WS, req);

        assertEquals("", savedTask().getCategoryId());
    }

    @Test
    void omittedCategoryFallsBackToFirstProjectModule() {
        stubProject("R1");
        Category first = category("G1", "R1");
        when(meta.categories(WS)).thenReturn(Arrays.asList(first, category("G2", "R2")));
        TaskSaveRequest req = request();
        req.setCategoryId(null);

        service.create("U1", WS, req);

        assertEquals("G1", savedTask().getCategoryId());
    }

    @Test
    void categoryFromAnotherProjectIsRejected() {
        stubProject("R1");
        when(categories.selectById(WS, "G2")).thenReturn(category("G2", "R2"));
        TaskSaveRequest req = request();
        req.setCategoryId("G2");

        AppException ex = assertThrows(AppException.class, () -> service.create("U1", WS, req));

        assertTrue(ex.getMessage().contains("分类不属于该项目"), ex.getMessage());
    }

    @Test
    void sameSetDocumentReferenceKeepsTaskProject() {
        stubProject("R1");
        com.hourglass.entity.RequirementDoc doc = doc("D1", "R2");
        when(reqDocs.selectById("D1")).thenReturn(doc);
        stubProject("R2");
        when(access.canReferenceDoc(org.mockito.ArgumentMatchers.eq(WS), org.mockito.ArgumentMatchers.eq("U1"),
                org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any())).thenReturn(true);
        TaskSaveRequest req = request();
        req.setReqDocId("D1");

        service.create("U1", WS, req);

        Task saved = savedTask();
        assertEquals("D1", saved.getReqDocId());
        assertEquals("R1", saved.getReqId(), "集内引用不改变工作项所属项目");
    }

    @Test
    void documentOutsideProjectSetIsRejected() {
        stubProject("R1");
        when(reqDocs.selectById("D9")).thenReturn(doc("D9", "R9"));
        stubProject("R9");
        when(access.canReferenceDoc(org.mockito.ArgumentMatchers.eq(WS), org.mockito.ArgumentMatchers.eq("U1"),
                org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any())).thenReturn(false);
        TaskSaveRequest req = request();
        req.setReqDocId("D9");

        AppException ex = assertThrows(AppException.class, () -> service.create("U1", WS, req));

        assertTrue(ex.getMessage().contains("不在本项目集内"), ex.getMessage());
    }

    @Test
    void unchangedCrossProjectDocRefKeptOnSaveWithoutReadAccess() {
        stubProject("R1");
        /* 文档已不在正常可见集合（例如在回收站）：关联未变且项目未变时原样保留，不查存在性 */
        when(reqDocs.selectById("D1")).thenReturn(null);
        Task old = oldTask("R1", "D1");
        stubUpdate(old);
        TaskSaveRequest req = request();
        req.setReqDocId("D1");

        service.update("U1", WS, "T1", req);

        assertEquals("D1", updatedTask().getReqDocId(), "关联未变时按原样保留，不按查看者读权限重校验");
        verify(access, never()).canReferenceDoc(any(), any(), any(), any());
        verify(reqDocs, never()).selectById(anyString());
        verify(reqDocs, never()).selectByIdAny(anyString());
    }

    @Test
    void unchangedDocRefClearedWhenProjectRemoved() {
        when(reqDocs.selectByIdAny("D1")).thenReturn(doc("D1", "R2"));
        Task old = oldTask("R1", "D1");
        stubUpdate(old);
        TaskSaveRequest req = request();
        req.setReqId(null);
        req.setCategoryId("");
        req.setReqDocId("D1");

        service.update("U1", WS, "T1", req);

        assertNull(updatedTask().getReqDocId(), "失去所属项目后原引用不再合法，应自动解除");
    }

    @Test
    void unchangedDocRefClearedWhenProjectChangeBreaksSet() {
        stubProject("R1");
        stubProject("R2");
        stubProject("R9");
        /* 换项目时要判定原引用是否仍合法：文档在回收站里也按原项目集判断 */
        when(reqDocs.selectByIdAny("D1")).thenReturn(doc("D1", "R9"));
        when(access.canReferenceDoc(org.mockito.ArgumentMatchers.eq(WS), org.mockito.ArgumentMatchers.eq("U1"),
                org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any())).thenReturn(false);
        Task old = oldTask("R1", "D1");
        stubUpdate(old);
        TaskSaveRequest req = request();
        req.setReqId("R2");
        req.setReqDocId("D1");

        service.update("U1", WS, "T1", req);

        assertNull(updatedTask().getReqDocId(), "换项目后旧引用落入集外，应自动解除而不是阻断保存");
    }

    @Test
    void unchangedDocRefKeptWhenProjectChangeStaysInSameSet() {
        stubProject("R1");
        stubProject("R2");
        stubProject("R9");
        when(reqDocs.selectByIdAny("D1")).thenReturn(doc("D1", "R9"));
        when(access.canReferenceDoc(org.mockito.ArgumentMatchers.eq(WS), org.mockito.ArgumentMatchers.eq("U1"),
                org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any())).thenReturn(true);
        Task old = oldTask("R1", "D1");
        stubUpdate(old);
        TaskSaveRequest req = request();
        req.setReqId("R2");
        req.setReqDocId("D1");

        service.update("U1", WS, "T1", req);

        assertEquals("D1", updatedTask().getReqDocId(), "同集换项目仍保留原引用");
    }

    private void stubUpdate(Task old) {
        when(support.require(WS, old.getId())).thenReturn(old);
        when(scopeLock.lockTask(WS, old.getId())).thenReturn(old);
        when(versionTasks.selectVersionIdsByTask(WS, old.getId())).thenReturn(new ArrayList<String>());
        when(tasks.selectTaskVersionsForScope(WS, old.getId())).thenReturn(new ArrayList<String>());
        when(tasks.selectTaskRecordIdsForScope(WS, old.getId())).thenReturn(new ArrayList<String>());
        when(support.tagNames(WS, old.getId())).thenReturn(new ArrayList<String>());
        when(meta.categories(WS)).thenReturn(new ArrayList<Category>());
        when(audit.diffParts(any(), any(), any(), any(), any())).thenReturn(new ArrayList<String>());
        when(tasks.update(any(Task.class))).thenReturn(1);
    }

    private Task oldTask(String reqId, String reqDocId) {
        Task t = new Task();
        t.setId("T1");
        t.setWorkspaceId(WS);
        t.setReqId(reqId);
        t.setReqDocId(reqDocId);
        t.setItemNo(1);
        t.setItemType("task");
        t.setBoardColumn("backlog");
        t.setSortOrder(1);
        return t;
    }

    private Task updatedTask() {
        ArgumentCaptor<Task> saved = ArgumentCaptor.forClass(Task.class);
        verify(tasks).update(saved.capture());
        return saved.getValue();
    }

    private com.hourglass.entity.RequirementDoc doc(String id, String reqId) {
        com.hourglass.entity.RequirementDoc d = new com.hourglass.entity.RequirementDoc();
        d.setId(id);
        d.setWorkspaceId(WS);
        d.setReqId(reqId);
        d.setTitle("文档" + id);
        return d;
    }

    private Task savedTask() {
        ArgumentCaptor<Task> saved = ArgumentCaptor.forClass(Task.class);
        verify(tasks).insert(saved.capture());
        return saved.getValue();
    }

    private TaskSaveRequest request() {
        TaskSaveRequest req = new TaskSaveRequest();
        req.setTitle("工作项标题");
        req.setReqId("R1");
        req.setBoardColumn("backlog");
        req.setPriority("P2");
        req.setProgress(0);
        req.setOwner("owner");
        return req;
    }

    private void stubProject(String reqId) {
        Requirement r = new Requirement();
        r.setId(reqId);
        r.setWorkspaceId(WS);
        r.setName("项目");
        when(reqs.selectById(reqId)).thenReturn(r);
    }

    private Category category(String id, String projectId) {
        Category c = new Category();
        c.setId(id);
        c.setWorkspaceId(WS);
        c.setProjectId(projectId);
        c.setName(id);
        return c;
    }
}

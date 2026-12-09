package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.ReqDocSaveRequest;
import com.hourglass.dto.ReqSaveRequest;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DocumentType;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Task;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementDocHistoryMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskLogMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;

import javax.validation.Validation;
import javax.validation.ValidatorFactory;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class WorkActivityRecordingTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private RequirementMapper reqMapper;
    private RequirementDocMapper docMapper;
    private TaskMapper taskMapper;
    private DemandMapper demandMapper;
    private WorkActivityService workActivityService;
    private DeletionTraceService deletionTrace;
    private ProjectAccessService projectAccess;
    private RequirementService requirementService;
    private RequirementDocService docService;

    @BeforeEach
    void setUp() {
        reqMapper = mock(RequirementMapper.class);
        docMapper = mock(RequirementDocMapper.class);
        taskMapper = mock(TaskMapper.class);
        demandMapper = mock(DemandMapper.class);
        UserMapper userMapper = mock(UserMapper.class);
        workActivityService = mock(WorkActivityService.class);
        deletionTrace = mock(DeletionTraceService.class);
        /* 乐观锁：这些用例只关心活动记录，默认按更新成功返回 */
        when(docMapper.update(any(RequirementDoc.class), any())).thenReturn(1);
        when(reqMapper.update(any(Requirement.class))).thenReturn(1);
        docService = new RequirementDocService(docMapper, mock(RequirementDocHistoryMapper.class),
                mock(com.hourglass.mapper.RequirementDocCommentMapper.class),
                reqMapper, userMapper, taskMapper,
                workActivityService, demandMapper, projectAccess = mock(ProjectAccessService.class),
                mock(NotificationEventService.class),
                mock(com.hourglass.mapper.ReqDocShareMapper.class),
                mock(com.hourglass.mapper.WorkspaceMapper.class), mock(DocPreviewService.class),
                deletionTrace);
        org.springframework.test.util.ReflectionTestUtils.setField(docService, "taskQueries", mock(TaskQueryService.class));
        org.springframework.test.util.ReflectionTestUtils.setField(docService, "attachmentService", mock(AttachmentService.class));
        requirementService = new RequirementService(reqMapper, mock(TaskMapper.class), mock(TaskLogMapper.class),
                mock(ActivityService.class), workActivityService, docService,
                mock(ProjectVersionService.class), mock(ProjectMilestoneService.class),
                mock(com.hourglass.mapper.ProjectVersionMapper.class),
                mock(DemandMapper.class), mock(com.hourglass.mapper.DevBranchMapper.class),
                mock(ProjectAccessService.class), mock(AttachmentService.class),
                mock(com.hourglass.mapper.MailDeliveryMapper.class), mock(TestCaseService.class),
                mock(ProjectTemplateService.class), mock(com.hourglass.mapper.WorkspaceMemberMapper.class),
                mock(CategoryService.class), mock(ProjectSetService.class));
    }

    @Test
    void projectCreateUpdateAndFirstReleaseWriteExpectedDetails() {
        ReqSaveRequest create = projectRequest("新项目", "初始描述", "active");
        create.setId("R1");
        requirementService.create(WS, USER, create);
        verify(workActivityService).recordCurrent(WS, WorkActivityService.PROJECT, "R1",
                "create", "创建了项目「新项目」");

        Requirement old = project("R1", WS, "旧项目", "旧描述", "active");
        when(reqMapper.selectById("R1")).thenReturn(old);
        requirementService.update(WS, USER, "R1", projectRequest("新项目", "新描述", "done"));

        ArgumentCaptor<String> updates = ArgumentCaptor.forClass(String.class);
        verify(workActivityService, times(3)).recordCurrent(eq(WS), eq(WorkActivityService.PROJECT), eq("R1"),
                eq("update"), updates.capture());
        assertEquals(Arrays.asList("名称：旧项目 → 新项目", "描述：旧描述 → 新描述", "状态：active → done"),
                updates.getAllValues());

        old.setFirstReleasedAt(LocalDate.of(2026, 10, 1));
        requirementService.markFirstRelease(WS, "R1", LocalDate.of(2026, 11, 3));
        verify(workActivityService).recordCurrent(WS, WorkActivityService.PROJECT, "R1", "first_release",
                "首版上线日期：2026-10-01 → 2026-11-03");
    }

    private RequirementDoc doc(String id, String parentId) {
        RequirementDoc d = new RequirementDoc();
        d.setId(id);
        d.setWorkspaceId(WS);
        d.setReqId("R1");
        d.setTitle("文档" + id);
        d.setParentId(parentId);
        d.setPublishedAt(java.time.LocalDateTime.now());   // 排序先校验可见性：已发布文档对项目写者可见
        when(docMapper.selectById(id)).thenReturn(d);
        return d;
    }

    private static com.hourglass.dto.ReqDocReorderRequest.Item item(String id, String parentId) {
        com.hourglass.dto.ReqDocReorderRequest.Item it = new com.hourglass.dto.ReqDocReorderRequest.Item();
        it.setId(id);
        it.setParentId(parentId);
        it.setSortOrder(0);
        return it;
    }

    @Test
    void reorderRejectsCycleFormedWithinTheSameBatchAndWritesNothing() {
        doc("A", null);
        doc("B", null);
        com.hourglass.dto.ReqDocReorderRequest req = new com.hourglass.dto.ReqDocReorderRequest();
        req.setItems(Arrays.asList(item("A", "B"), item("B", "A")));
        assertThrows(AppException.class, () -> docService.reorder(USER, WS, req));
        verify(docMapper, never()).updateSortOrder(anyString(), anyString(), any(), any(), any(), anyBoolean());

        /* 与库内既有链成环：C 现挂在 A 下，再把 A 挂到 C 下 */
        doc("C", "A");
        req.setItems(Collections.singletonList(item("A", "C")));
        assertThrows(AppException.class, () -> docService.reorder(USER, WS, req));

        /* 正常移动仍可落库 */
        req.setItems(Arrays.asList(item("B", "A"), item("C", null)));
        docService.reorder(USER, WS, req);
        verify(docMapper).updateSortOrder(WS, "B", 0, "A", null, false);
        verify(docMapper).updateSortOrder(WS, "C", 0, null, null, false);
    }

    @Test
    void reorderIntoCategoryWritesCategoryForMovedDoc() {
        DocCategoryService cats = mock(DocCategoryService.class);
        org.springframework.test.util.ReflectionTestUtils.setField(docService, "docCategories", cats);
        com.hourglass.entity.DocCategory cat = new com.hourglass.entity.DocCategory();
        cat.setId("C1");
        cat.setWorkspaceId(WS);
        cat.setReqId("R1");
        when(cats.findForDoc(WS, "C1")).thenReturn(cat);
        doc("A", null);
        doc("B", "A");

        com.hourglass.dto.ReqDocReorderRequest req = new com.hourglass.dto.ReqDocReorderRequest();
        com.hourglass.dto.ReqDocReorderRequest.Item item = item("A", null);
        item.setCategoryId("C1");
        /* 同分类的子文档跟着一起改分类，父子关系保持不变 */
        com.hourglass.dto.ReqDocReorderRequest.Item child = item("B", "A");
        child.setSortOrder(10);
        child.setCategoryId("C1");
        req.setItems(Arrays.asList(item, child));

        docService.reorder(USER, WS, req);

        verify(docMapper).updateSortOrder(WS, "A", 0, null, "C1", true);
        verify(docMapper).updateSortOrder(WS, "B", 10, "A", "C1", true);
        /* 审计落在真正移动的文档上，而不是分类里排在前面的其它文档 */
        verify(workActivityService).record(WS, WorkActivityService.REQUIREMENT_DOC, "A", USER,
                "update", "调整了文档「文档A」的顺序/层级/分类");
    }

    @Test
    void reorderSpaceLevelDocsWithoutProjectIdDoesNotFail() {
        RequirementDoc s1 = doc("S1", null);
        s1.setReqId(null);
        RequirementDoc s2 = doc("S2", null);
        s2.setReqId(null);

        com.hourglass.dto.ReqDocReorderRequest req = new com.hourglass.dto.ReqDocReorderRequest();
        req.setItems(Arrays.asList(item("S1", null), item("S2", null)));
        docService.reorder(USER, WS, req);

        verify(docMapper).updateSortOrder(WS, "S1", 0, null, null, false);
        verify(docMapper).updateSortOrder(WS, "S2", 0, null, null, false);
    }

    @Test
    void reorderRejectsCategoryFromAnotherScope() {
        DocCategoryService cats = mock(DocCategoryService.class);
        org.springframework.test.util.ReflectionTestUtils.setField(docService, "docCategories", cats);
        com.hourglass.entity.DocCategory cat = new com.hourglass.entity.DocCategory();
        cat.setId("C9");
        cat.setWorkspaceId(WS);
        cat.setReqId("R2");
        when(cats.findForDoc(WS, "C9")).thenReturn(cat);
        doc("A", null);

        com.hourglass.dto.ReqDocReorderRequest req = new com.hourglass.dto.ReqDocReorderRequest();
        com.hourglass.dto.ReqDocReorderRequest.Item item = item("A", null);
        item.setCategoryId("C9");
        req.setItems(Collections.singletonList(item));

        AppException ex = assertThrows(AppException.class, () -> docService.reorder(USER, WS, req));
        assertEquals(400, ex.getCode());
        verify(docMapper, never()).updateSortOrder(anyString(), anyString(), any(), any(), any(), anyBoolean());
    }

    @Test
    void requirementDocUpdateRecordsEveryChangedFieldWithoutHtml() {
        RequirementDoc old = new RequirementDoc();
        old.setId("D1");
        old.setWorkspaceId(WS);
        old.setReqId("R1");
        old.setTitle("旧标题");
        old.setDocType(DocumentType.REQUIREMENT.getCode());
        old.setContent("<p>old</p>");
        old.setStatus("draft");
        old.setOwner("Alice");
        old.setOwnerUserId("U2");
        old.setPublishedAt(java.time.LocalDateTime.now());
        when(docMapper.selectById("D1")).thenReturn(old);
        when(reqMapper.selectById("R1")).thenReturn(project("R1", WS, "旧项目", null, "active"));
        when(reqMapper.selectById("R2")).thenReturn(project("R2", WS, "新项目", null, "active"));
        when(taskMapper.selectIdsByReqDocExceptReqForCascade(WS, "D1", "R2"))
                .thenReturn(Arrays.asList("K9"));
        /* 新口径：非负责人改文档需空间管理员；这里验证字段变更留痕 */
        when(projectAccess.canManage(WS, USER)).thenReturn(true);

        ReqDocSaveRequest request = new ReqDocSaveRequest();
        request.setReqId("R2");
        request.setTitle("新标题");
        request.setDocType(DocumentType.TECHNICAL.getCode());
        request.setContent("<p><strong>new</strong></p>");
        request.setStatus("done");
        request.setOwner("Bob");
        docService.update(USER, WS, "D1", request);

        ArgumentCaptor<String> details = ArgumentCaptor.forClass(String.class);
        verify(workActivityService, times(6)).record(eq(WS), eq(WorkActivityService.REQUIREMENT_DOC), eq("D1"),
                eq(USER), eq("update"), details.capture());
        List<String> values = details.getAllValues();
        assertEquals(Arrays.asList("标题：旧标题 → 新标题", "分类：需求文档 → 技术方案", "更新了正文", "状态：draft → done",
                "负责人：Alice → Bob", "所属项目：旧项目 → 新项目"), values);
        for (String detail : values) {
            assertFalse(detail.contains("<p>"));
            assertFalse(detail.contains("<strong>"));
        }
        verify(docMapper).clearTaskRefExceptReq(WS, "D1", "R2");
        verify(deletionTrace).logTaskCascade(WS, USER, Arrays.asList("K9"),
                "需求文档「新标题」已更换归属范围，自动解除关联");
    }

    @Test
    void requirementDocCreateWritesActivity() {
        when(reqMapper.selectById("R1")).thenReturn(project("R1", WS, "项目", null, "active"));
        ReqDocSaveRequest request = new ReqDocSaveRequest();
        request.setReqId("R1");
        request.setTitle("需求标题");
        request.setContent("<p>正文</p>");
        request.setStatus("draft");
        request.setOwner("Alice");

        docService.create(USER, WS, request);

        verify(workActivityService).record(eq(WS), eq(WorkActivityService.REQUIREMENT_DOC),
                org.mockito.ArgumentMatchers.startsWith("D"), eq(USER), eq("create"),
                eq("创建了文档「需求标题」"));
    }

    @Test
    void deletingDocumentMovesItToTrashAndKeepsActivityHistory() {
        RequirementDoc d = doc("D1", null);
        d.setTitle("待删文档");
        when(docMapper.softDelete(WS, "D1", USER)).thenReturn(1);

        docService.delete(USER, WS, "D1");

        /* 软删除：留墓碑、保留活动与评论/历史/附件，30 天内可恢复，彻底删除才清关联 */
        verify(deletionTrace).recordDelete(eq(WS), eq(USER), eq("requirement_doc_delete"),
                eq("requirement_doc"), eq("D1"), eq("待删文档"),
                contains("移入回收站，30 天内可恢复"));
        verify(docMapper).reparentChildren(WS, "D1", null);
        verify(docMapper).softDelete(WS, "D1", USER);
        verify(workActivityService).record(WS, WorkActivityService.REQUIREMENT_DOC, "D1", USER,
                "delete", "将文档「待删文档」移入回收站");
        verify(docMapper, never()).delete("D1");
        verify(workActivityService, never()).deleteByEntity(anyString(), anyString(), anyString());
        verify(deletionTrace, never()).logTaskCascade(anyString(), anyString(), any(), anyString());
    }

    @ParameterizedTest
    @EnumSource(DocumentType.class)
    void createsAllDocumentTypesInMultilevelTree(DocumentType type) {
        stubDocumentTree();
        ReqDocSaveRequest request = documentRequest(type.getCode());

        docService.create(USER, WS, request);

        ArgumentCaptor<RequirementDoc> saved = ArgumentCaptor.forClass(RequirementDoc.class);
        verify(docMapper).insert(saved.capture());
        RequirementDoc doc = saved.getValue();
        assertEquals(type.getCode(), doc.getDocType());
        assertEquals("Dparent", doc.getParentId());
        assertEquals("R1", doc.getReqId());
        assertEquals("markdown", doc.getFormat());
        assertEquals("**正文**", doc.getContent());
        assertEquals("正文", doc.getContentBrief());
        assertEquals(0, doc.getSortOrder());
        try (ValidatorFactory factory = Validation.buildDefaultValidatorFactory()) {
            assertTrue(factory.getValidator().validate(request).isEmpty());
        }
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = " ")
    void creationWithNoTypeDefaultsToOther(String code) {
        stubDocumentTree();
        docService.create(USER, WS, documentRequest(code));

        ArgumentCaptor<RequirementDoc> saved = ArgumentCaptor.forClass(RequirementDoc.class);
        verify(docMapper).insert(saved.capture());
        assertEquals(DocumentType.OTHER.getCode(), saved.getValue().getDocType());
    }

    @ParameterizedTest
    @EnumSource(DocumentType.class)
    void changesClassificationWithoutChangingTreeOrAssociations(DocumentType type) {
        stubDocumentTree();
        DocumentType previous = type == DocumentType.OTHER ? DocumentType.REQUIREMENT : DocumentType.OTHER;
        RequirementDoc old = document("D1", previous);
        old.setParentId("Dparent");
        old.setSortOrder(7);
        when(docMapper.selectById("D1")).thenReturn(old);

        RequirementDoc updated = docService.update(USER, WS, "D1", documentRequest(type.getCode()));

        assertSame(old, updated);
        assertEquals(type.getCode(), updated.getDocType());
        assertEquals("Dparent", updated.getParentId());
        assertEquals(7, updated.getSortOrder());
        assertEquals("R1", updated.getReqId());
        assertEquals("markdown", updated.getFormat());
        assertEquals("**正文**", updated.getContent());
        verify(workActivityService).record(WS, WorkActivityService.REQUIREMENT_DOC, "D1", USER, "update",
                "分类：" + previous.getLabel() + " → " + type.getLabel());
        verify(docMapper, never()).clearTaskRef(anyString(), anyString());
        verify(docMapper, never()).clearTaskRefExceptReq(anyString(), anyString(), anyString());
        verify(docMapper, never()).reparentChildren(anyString(), anyString(), any());
        verify(docMapper, never()).deleteDemandLinksByDoc(anyString(), anyString());

        Demand demand = new Demand();
        demand.setId("DM1");
        demand.setWorkspaceId(WS);
        demand.setReqId("R1");
        when(demandMapper.selectById("DM1")).thenReturn(demand);
        docService.linkDemand(WS, "DM1", "D1", USER);
        verify(docMapper).linkDemand(WS, "DM1", "D1", USER);
        List<Task> tasks = Collections.singletonList(new Task());
        when(taskMapper.selectByReqDoc(WS, "D1")).thenReturn(tasks);
        assertSame(tasks, docService.tasks(WS, "D1"));
    }

    @ParameterizedTest
    @EnumSource(DocumentType.class)
    void omittedOrUnchangedTypeKeepsExistingClassificationWithoutActivity(DocumentType type) {
        stubDocumentTree();
        RequirementDoc old = document("D1", type);
        old.setParentId("Dparent");
        when(docMapper.selectById("D1")).thenReturn(old);

        for (String code : new String[]{null, "", " ", type.getCode()}) {
            docService.update(USER, WS, "D1", documentRequest(code));
            assertEquals(type.getCode(), old.getDocType());
        }
        verifyNoInteractions(workActivityService);
    }

    @Test
    void editingLegacyDocumentWithoutTypeDefaultsToOther() {
        stubDocumentTree();
        RequirementDoc old = document("D1", DocumentType.OTHER);
        old.setDocType(null);
        old.setParentId("Dparent");
        when(docMapper.selectById("D1")).thenReturn(old);

        docService.update(USER, WS, "D1", documentRequest(null));

        assertEquals(DocumentType.OTHER.getCode(), old.getDocType());
        verifyNoInteractions(workActivityService);
    }

    @ParameterizedTest
    @ValueSource(strings = {"invalid", "TECHNICAL", "1", "requirements"})
    void customClassificationIsAcceptedVerbatim(String code) {
        stubDocumentTree();
        ReqDocSaveRequest request = documentRequest(code);
        try (ValidatorFactory factory = Validation.buildDefaultValidatorFactory()) {
            assertTrue(factory.getValidator().validate(request).isEmpty());
        }

        docService.create(USER, WS, request);

        ArgumentCaptor<RequirementDoc> saved = ArgumentCaptor.forClass(RequirementDoc.class);
        verify(docMapper).insert(saved.capture());
        assertEquals(code, saved.getValue().getDocType());
    }

    @Test
    void overlongClassificationIsCutToColumnWidth() {
        stubDocumentTree();
        ReqDocSaveRequest request = documentRequest("technical-solution");
        try (ValidatorFactory factory = Validation.buildDefaultValidatorFactory()) {
            assertTrue(factory.getValidator().validate(request).stream()
                    .anyMatch(v -> "docType".equals(v.getPropertyPath().toString())));
        }

        docService.create(USER, WS, request);

        ArgumentCaptor<RequirementDoc> saved = ArgumentCaptor.forClass(RequirementDoc.class);
        verify(docMapper).insert(saved.capture());
        assertEquals("technical-soluti", saved.getValue().getDocType());
    }

    @ParameterizedTest
    @EnumSource(DocumentType.class)
    void classificationDoesNotBypassParentValidation(DocumentType type) {
        stubDocumentTree();
        RequirementDoc old = document("D1", type);
        when(docMapper.selectById("D1")).thenReturn(old);
        ReqDocSaveRequest request = documentRequest(type.getCode());
        request.setParentId("D1");
        assertThrows(AppException.class, () -> docService.update(USER, WS, "D1", request));

        RequirementDoc child = document("Dchild", DocumentType.OTHER);
        child.setParentId("D1");
        when(docMapper.selectById("Dchild")).thenReturn(child);
        request.setParentId("Dchild");
        assertThrows(AppException.class, () -> docService.update(USER, WS, "D1", request));

        RequirementDoc otherProject = document("Dother", DocumentType.TECHNICAL);
        otherProject.setReqId("R2");
        when(docMapper.selectById("Dother")).thenReturn(otherProject);
        request.setParentId("Dother");
        assertThrows(AppException.class, () -> docService.update(USER, WS, "D1", request));
        verify(docMapper, never()).update(any(RequirementDoc.class), any());
    }

    @Test
    void missingDocumentUsesDocumentMessageButDemandKeepsDemandMessage() {
        assertEquals("文档不存在：Dmissing",
                assertThrows(AppException.class, () -> docService.get(WS, "Dmissing")).getMessage());
        assertEquals("需求不存在：DMmissing",
                assertThrows(AppException.class, () -> docService.docsOfDemand(WS, "DMmissing", USER, 0, 100)).getMessage());
    }

    @Test
    void activityQueriesRejectEntitiesFromAnotherWorkspace() {
        when(reqMapper.selectById("R1")).thenReturn(project("R1", "W2", "其他空间项目", null, "active"));
        assertThrows(AppException.class, () -> requirementService.activities(WS, USER, "R1", 0, 100));
        verify(workActivityService, never()).listByEntity(WS, WorkActivityService.PROJECT, "R1", 0, 100);

        RequirementDoc other = new RequirementDoc();
        other.setId("D1");
        other.setWorkspaceId("W2");
        when(docMapper.selectById("D1")).thenReturn(other);
        assertThrows(AppException.class, () -> docService.activities(WS, USER, "D1", 0, 100));
        verify(workActivityService, never()).listByEntity(WS, WorkActivityService.REQUIREMENT_DOC, "D1", 0, 100);
    }

    private void stubDocumentTree() {
        when(reqMapper.selectById("R1")).thenReturn(project("R1", WS, "项目", null, "active"));
        RequirementDoc root = document("Droot", DocumentType.OTHER);
        RequirementDoc parent = document("Dparent", DocumentType.TECHNICAL);
        parent.setParentId("Droot");
        when(docMapper.selectById("Droot")).thenReturn(root);
        when(docMapper.selectById("Dparent")).thenReturn(parent);
    }

    private static RequirementDoc document(String id, DocumentType type) {
        RequirementDoc doc = new RequirementDoc();
        doc.setId(id);
        doc.setWorkspaceId(WS);
        doc.setReqId("R1");
        doc.setTitle("文档标题");
        doc.setDocType(type.getCode());
        doc.setFormat("markdown");
        doc.setContent("**正文**");
        doc.setStatus("draft");
        doc.setOwner("Alice");
        doc.setPublishedAt(java.time.LocalDateTime.now());
        return doc;
    }

    private static ReqDocSaveRequest documentRequest(String code) {
        ReqDocSaveRequest request = new ReqDocSaveRequest();
        request.setReqId("R1");
        request.setTitle("文档标题");
        request.setDocType(code);
        request.setParentId("Dparent");
        request.setFormat("markdown");
        request.setContent("**正文**");
        request.setStatus("draft");
        request.setOwner("Alice");
        return request;
    }

    private static ReqSaveRequest projectRequest(String name, String description, String status) {
        ReqSaveRequest request = new ReqSaveRequest();
        request.setName(name);
        request.setDescription(description);
        request.setStatus(status);
        return request;
    }

    private static Requirement project(String id, String workspaceId, String name, String description, String status) {
        Requirement project = new Requirement();
        project.setId(id);
        project.setWorkspaceId(workspaceId);
        project.setName(name);
        project.setDescription(description);
        project.setStatus(status);
        return project;
    }
}

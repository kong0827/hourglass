package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.ReqDocMovePreview;
import com.hourglass.dto.ReqDocMoveRequest;
import com.hourglass.entity.DocCategory;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.DocCategoryMapper;
import com.hourglass.mapper.ReqDocShareMapper;
import com.hourglass.mapper.RequirementDocHistoryMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 文档换所属项目：负责人/空间管理员可操作；子文档留在原项目；工作项引用同项目集保留、跨集解绑；
 * 需求关联解除；目标项目须存在、未归档且可写。迁移预览与实际迁移同一口径。
 */
class RequirementDocMoveTest {

    private static final String WS = "W1";
    private static final String OWNER = "U1";
    private static final String OTHER = "U2";
    private static final String DOC_ID = "D1";
    private static final String FROM = "R1";
    private static final String TO = "R2";
    private static final String GATE_MSG = "仅文档负责人或空间管理员可删除 / 调整可见范围 / 发布";

    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final TaskMapper tasks = mock(TaskMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final WorkActivityService activities = mock(WorkActivityService.class);
    private final DeletionTraceService deletionTrace = mock(DeletionTraceService.class);
    private final DocCategoryService docCats = mock(DocCategoryService.class);
    private final DocCategoryMapper catMapper = mock(DocCategoryMapper.class);

    private final RequirementDocService service = new RequirementDocService(docs,
            mock(RequirementDocHistoryMapper.class),
            mock(com.hourglass.mapper.RequirementDocCommentMapper.class),
            reqs, mock(UserMapper.class), tasks, activities, mock(DemandMapper.class), access,
            mock(NotificationEventService.class), mock(ReqDocShareMapper.class), mock(WorkspaceMapper.class),
            mock(DocPreviewService.class), deletionTrace);

    @BeforeEach
    void injectFieldDependencies() {
        ReflectionTestUtils.setField(service, "docCategories", docCats);
        ReflectionTestUtils.setField(service, "categoryMapper", catMapper);
        project(FROM, "源项目", null);
        project(TO, "目标项目", null);
        when(access.roleOf(anyString(), anyString())).thenReturn("member");
        when(docs.selectById(DOC_ID)).thenReturn(doc(FROM, "P0", "C1"));
        when(tasks.selectIdsByReqDocForCascade(WS, DOC_ID)).thenReturn(Collections.<String>emptyList());
        when(tasks.selectIdsByReqDocExceptReqForCascade(WS, DOC_ID, TO))
                .thenReturn(Collections.<String>emptyList());
    }

    /* ---------------- 迁移主流程 ---------------- */

    @Test
    void ownerMovesDocAndChildrenStayInOldProject() {
        assertTrue(service.moveToProject(OWNER, WS, DOC_ID, moveReq(TO, null)) != null);

        verify(docs).updateMove(WS, DOC_ID, TO, null);
        /* 子文档留在原项目：提升到本文档原来的父级 */
        verify(docs).reparentChildren(WS, DOC_ID, "P0");
        verify(docs).deleteDemandLinksByDoc(WS, DOC_ID);
        verify(activities).record(eq(WS), eq(WorkActivityService.REQUIREMENT_DOC), eq(DOC_ID), eq(OWNER),
                eq("update"), contains("所属项目：源项目 → 目标项目"));
    }

    @Test
    void spaceLevelDocCanMoveIntoProject() {
        when(docs.selectById(DOC_ID)).thenReturn(doc(null, null, null));

        service.moveToProject(OWNER, WS, DOC_ID, moveReq(TO, null));

        verify(docs).updateMove(WS, DOC_ID, TO, null);
        verify(activities).record(eq(WS), eq(WorkActivityService.REQUIREMENT_DOC), eq(DOC_ID), eq(OWNER),
                eq("update"), contains("所属项目：空间文档 → 目标项目"));
    }

    @Test
    void categoryInTargetProjectIsAcceptedAndRecorded() {
        DocCategory cat = new DocCategory();
        cat.setId("C2");
        cat.setReqId(TO);
        cat.setName("目标分类");
        when(docCats.findForDoc(WS, "C2")).thenReturn(cat);

        service.moveToProject(OWNER, WS, DOC_ID, moveReq(TO, "C2"));

        verify(docs).updateMove(WS, DOC_ID, TO, "C2");
        verify(activities).record(eq(WS), eq(WorkActivityService.REQUIREMENT_DOC), eq(DOC_ID), eq(OWNER),
                eq("update"), contains("归类到「目标分类」"));
    }

    /* ---------------- 工作项引用：同集保留 / 跨集解绑 ---------------- */

    @Test
    void sameProjectSetKeepsTaskRefs() {
        project(FROM, "源项目", "S1");
        project(TO, "目标项目", "S1");

        service.moveToProject(OWNER, WS, DOC_ID, moveReq(TO, null));

        verify(docs, never()).clearTaskRefExceptReq(anyString(), anyString(), anyString());
        verify(deletionTrace, never()).logTaskCascade(any(), any(), any(), any());
    }

    @Test
    void crossProjectSetUnbindsTaskRefsWithTrace() {
        when(tasks.selectIdsByReqDocExceptReqForCascade(WS, DOC_ID, TO))
                .thenReturn(Arrays.asList("T1", "T2"));

        service.moveToProject(OWNER, WS, DOC_ID, moveReq(TO, null));

        verify(docs).clearTaskRefExceptReq(WS, DOC_ID, TO);
        verify(deletionTrace).logTaskCascade(eq(WS), eq(OWNER), eq(Arrays.asList("T1", "T2")),
                contains("已更换归属项目"));
    }

    /* ---------------- 门控与校验 ---------------- */

    @Test
    void nonOwnerMemberIsDenied() {
        AppException ex = assertThrows(AppException.class,
                () -> service.moveToProject(OTHER, WS, DOC_ID, moveReq(TO, null)));

        assertEquals(403, ex.getCode());
        assertEquals(GATE_MSG, ex.getMessage());
        verify(docs, never()).updateMove(anyString(), anyString(), anyString(), any());
    }

    @Test
    void archivedTargetIsRejected() {
        Requirement archived = project(TO, "目标项目", null);
        archived.setArchivedAt(LocalDateTime.now());

        AppException ex = assertThrows(AppException.class,
                () -> service.moveToProject(OWNER, WS, DOC_ID, moveReq(TO, null)));

        assertEquals("不能移入已归档项目", ex.getMessage());
        verify(docs, never()).updateMove(anyString(), anyString(), anyString(), any());
    }

    @Test
    void sameProjectIsRejected() {
        AppException ex = assertThrows(AppException.class,
                () -> service.moveToProject(OWNER, WS, DOC_ID, moveReq(FROM, null)));

        assertEquals("文档已在目标项目中", ex.getMessage());
        verify(docs, never()).updateMove(anyString(), anyString(), anyString(), any());
    }

    @Test
    void categoryFromOtherProjectIsRejected() {
        DocCategory cat = new DocCategory();
        cat.setId("C1");
        cat.setReqId(FROM);
        cat.setName("源项目分类");
        when(docCats.findForDoc(WS, "C1")).thenReturn(cat);

        AppException ex = assertThrows(AppException.class,
                () -> service.moveToProject(OWNER, WS, DOC_ID, moveReq(TO, "C1")));

        assertEquals("所选分类不属于目标项目", ex.getMessage());
        verify(docs, never()).updateMove(anyString(), anyString(), anyString(), any());
    }

    /* ---------------- 迁移预览 ---------------- */

    @Test
    void previewReportsImpactWithSameScopeAsMove() {
        requirementDocParent();
        when(docs.countChildren(WS, DOC_ID)).thenReturn(3);
        when(tasks.selectIdsByReqDocForCascade(WS, DOC_ID)).thenReturn(Arrays.asList("T1", "T2", "T3"));
        when(tasks.selectIdsByReqDocExceptReqForCascade(WS, DOC_ID, TO)).thenReturn(Arrays.asList("T2"));
        when(docs.countDemandsByDoc(WS, DOC_ID)).thenReturn(2);
        DocCategory oldCat = new DocCategory();
        oldCat.setId("C1");
        oldCat.setReqId(FROM);
        oldCat.setName("旧分类");
        when(docCats.findForDoc(WS, "C1")).thenReturn(oldCat);
        DocCategory targetCat = new DocCategory();
        targetCat.setId("C2");
        targetCat.setReqId(TO);
        targetCat.setName("目标分类");
        when(catMapper.selectByScope(WS, TO)).thenReturn(Collections.singletonList(targetCat));

        ReqDocMovePreview pv = service.previewMoveToProject(OWNER, WS, DOC_ID, TO);

        assertEquals("源项目", pv.getFromName());
        assertEquals("目标项目", pv.getTargetName());
        assertEquals(3, pv.getChildCount());
        assertEquals("父文档", pv.getParentTitle());
        assertEquals("旧分类", pv.getCategoryName());
        assertEquals(3, pv.getTaskRefs());
        assertEquals(1, pv.getTaskRefsUnbound());
        assertEquals(2, pv.getTaskRefsKept());
        assertEquals(2, pv.getDemandLinks());
        assertEquals(1, pv.getCategories().size());
        assertEquals("目标分类", pv.getCategories().get(0).getName());
    }

    @Test
    void previewIsDeniedForNonOwnerMember() {
        AppException ex = assertThrows(AppException.class,
                () -> service.previewMoveToProject(OTHER, WS, DOC_ID, TO));

        assertEquals(403, ex.getCode());
    }

    /* ---------------- helpers ---------------- */

    private Requirement project(String id, String name, String setId) {
        Requirement r = new Requirement();
        r.setId(id);
        r.setWorkspaceId(WS);
        r.setName(name);
        r.setSetId(setId);
        when(reqs.selectById(id)).thenReturn(r);
        return r;
    }

    private void requirementDocParent() {
        RequirementDoc parent = new RequirementDoc();
        parent.setId("P0");
        parent.setWorkspaceId(WS);
        parent.setReqId(FROM);
        parent.setTitle("父文档");
        when(docs.selectById("P0")).thenReturn(parent);
    }

    private RequirementDoc doc(String reqId, String parentId, String categoryId) {
        RequirementDoc d = new RequirementDoc();
        d.setId(DOC_ID);
        d.setWorkspaceId(WS);
        d.setReqId(reqId);
        d.setParentId(parentId);
        d.setCategoryId(categoryId);
        d.setTitle("测试文档");
        d.setDocType("other");
        d.setFormat("markdown");
        d.setContent("正文");
        d.setStatus("active");
        d.setSortOrder(0);
        d.setOwnerUserId(OWNER);
        d.setPublishedAt(LocalDateTime.now());
        return d;
    }

    private ReqDocMoveRequest moveReq(String reqId, String categoryId) {
        ReqDocMoveRequest req = new ReqDocMoveRequest();
        req.setReqId(reqId);
        req.setCategoryId(categoryId);
        return req;
    }
}

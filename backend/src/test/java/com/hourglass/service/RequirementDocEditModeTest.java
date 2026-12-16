package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ReqDocShareMapper;
import com.hourglass.mapper.RequirementDocCommentMapper;
import com.hourglass.mapper.RequirementDocHistoryMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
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

/**
 * 文档编辑权限：仅可读时除负责人与空间管理员外，其他可见成员最多只能评论（评论不禁止）；
 * 草稿保持原行为；调可见范围时可一并调整，未传 editMode 保持原值。
 */
class RequirementDocEditModeTest {

    private static final String WS = "W1";
    private static final String DOC = "D1";
    private static final String OWNER = "U1";
    private static final String OTHER = "U2";
    private static final String ADMIN = "U3";

    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final ReqDocShareMapper shares = mock(ReqDocShareMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final WorkActivityService activities = mock(WorkActivityService.class);
    private final RequirementDocService service = new RequirementDocService(docs,
            mock(RequirementDocHistoryMapper.class),
            mock(RequirementDocCommentMapper.class),
            mock(RequirementMapper.class), mock(UserMapper.class), mock(TaskMapper.class),
            activities, mock(DemandMapper.class), access,
            mock(NotificationEventService.class), shares, mock(WorkspaceMapper.class),
            mock(DocPreviewService.class), mock(DeletionTraceService.class));

    @Test
    void readonlyCapsOtherProjectWriterToComment() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_READONLY);
        when(access.canWrite(WS, OTHER, null)).thenReturn(true);

        assertEquals(RequirementDocService.DOC_ROLE_COMMENT, service.resolveDocRole(WS, OTHER, d));
    }

    @Test
    void readonlyBlocksBodyEditButStillAllowsComment() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_READONLY);
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, OTHER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(access.canWrite(WS, OTHER, null)).thenReturn(true);

        AppException ex = assertThrows(AppException.class, () -> service.rename(OTHER, WS, DOC, "新名"));
        assertEquals(403, ex.getCode());
        assertEquals("本文档已设为仅可读，不能编辑正文", ex.getMessage());
        verify(docs, never()).updateTitle(anyString(), anyString(), anyString());

        assertDoesNotThrow(() -> service.assertDocRole(WS, OTHER, d, RequirementDocService.DOC_ROLE_COMMENT));
    }

    @Test
    void readonlyExemptsOwnerAndSpaceAdmin() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_READONLY);
        when(access.canWrite(WS, OWNER, null)).thenReturn(true);
        when(access.canWrite(WS, ADMIN, null)).thenReturn(true);
        when(access.canManage(WS, ADMIN)).thenReturn(true);

        assertEquals(RequirementDocService.DOC_ROLE_EDIT, service.resolveDocRole(WS, OWNER, d));
        assertEquals(RequirementDocService.DOC_ROLE_EDIT, service.resolveDocRole(WS, ADMIN, d));
    }

    @Test
    void readonlyDoesNotAffectDraft() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_READONLY);
        d.setPublishedAt(null);
        when(access.canWrite(WS, OTHER, null)).thenReturn(true);

        assertEquals(RequirementDocService.DOC_ROLE_EDIT, service.resolveDocRole(WS, OTHER, d));
    }

    @Test
    void editableOrUnsetLeavesProjectWriterEditable() {
        RequirementDoc editable = doc("team", OWNER, RequirementDocService.EDIT_MODE_EDITABLE);
        RequirementDoc legacy = doc("team", OWNER, null);
        when(access.canWrite(WS, OTHER, null)).thenReturn(true);

        assertEquals(RequirementDocService.DOC_ROLE_EDIT, service.resolveDocRole(WS, OTHER, editable));
        assertEquals(RequirementDocService.DOC_ROLE_EDIT, service.resolveDocRole(WS, OTHER, legacy));
    }

    @Test
    void readonlyMemberRoleEditCappedToCommentAndViewStaysView() {
        RequirementDoc d = doc("members", OWNER, RequirementDocService.EDIT_MODE_READONLY);
        when(access.canWrite(WS, OTHER, null)).thenReturn(true);
        when(docs.selectVisibilityMemberRole(DOC, OTHER)).thenReturn("edit");
        assertEquals(RequirementDocService.DOC_ROLE_COMMENT, service.resolveDocRole(WS, OTHER, d));

        when(docs.selectVisibilityMemberRole(DOC, OTHER)).thenReturn("view");
        assertEquals(RequirementDocService.DOC_ROLE_VIEW, service.resolveDocRole(WS, OTHER, d));
    }

    @Test
    void changeVisibilityCanSetReadonlyAndRecordsActivity() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_EDITABLE);
        d.setOwner("张三");
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, OWNER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(access.canWrite(WS, OWNER, null)).thenReturn(true);

        service.changeVisibility(OWNER, WS, DOC, "team", null, null, RequirementDocService.EDIT_MODE_READONLY);

        verify(docs).updateVisibility(WS, DOC, "team", "readonly", "", "张三", OWNER);
        verify(activities).record(eq(WS), eq(WorkActivityService.REQUIREMENT_DOC), eq(DOC), eq(OWNER),
                eq("update"), contains("编辑权限：可编辑 → 仅可读"));
    }

    @Test
    void changeVisibilityWithoutEditModePreservesExistingValue() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_READONLY);
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, OWNER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(access.canWrite(WS, OWNER, null)).thenReturn(true);

        service.changeVisibility(OWNER, WS, DOC, "team", null);

        verify(docs).updateVisibility(WS, DOC, "team", "readonly", "", d.getOwner(), OWNER);
    }

    @Test
    void changeVisibilityRejectsUnknownEditMode() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_EDITABLE);
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, OWNER)).thenReturn(ProjectAccessService.ROLE_MEMBER);

        AppException ex = assertThrows(AppException.class,
                () -> service.changeVisibility(OWNER, WS, DOC, "team", null, null, "weird"));
        assertEquals(400, ex.getCode());
        verify(docs, never()).updateVisibility(anyString(), anyString(), anyString(), any(), anyString(), any(), any());
    }

    @Test
    void partialAllowsListedEditorAndCapsOthers() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_PARTIAL);
        d.setEditMemberIdsRaw("U2");
        when(access.canWrite(WS, OTHER, null)).thenReturn(true);
        when(access.canWrite(WS, "U4", null)).thenReturn(true);

        assertEquals(RequirementDocService.DOC_ROLE_EDIT, service.resolveDocRole(WS, OTHER, d));
        assertEquals(RequirementDocService.DOC_ROLE_COMMENT, service.resolveDocRole(WS, "U4", d));
    }

    @Test
    void partialExemptsOwnerAndSpaceAdmin() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_PARTIAL);
        d.setEditMemberIdsRaw("U2");
        when(access.canWrite(WS, OWNER, null)).thenReturn(true);
        when(access.canWrite(WS, ADMIN, null)).thenReturn(true);
        when(access.canManage(WS, ADMIN)).thenReturn(true);

        assertEquals(RequirementDocService.DOC_ROLE_EDIT, service.resolveDocRole(WS, OWNER, d));
        assertEquals(RequirementDocService.DOC_ROLE_EDIT, service.resolveDocRole(WS, ADMIN, d));
    }

    @Test
    void partialBlocksUnlistedWithDistinctMessage() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_PARTIAL);
        d.setEditMemberIdsRaw("U4");
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, OTHER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(access.canWrite(WS, OTHER, null)).thenReturn(true);

        AppException ex = assertThrows(AppException.class, () -> service.rename(OTHER, WS, DOC, "新名"));
        assertEquals(403, ex.getCode());
        assertEquals("本文档仅指定成员可编辑，你当前只能查看或评论", ex.getMessage());
        verify(docs, never()).updateTitle(anyString(), anyString(), anyString());
    }

    @Test
    void partialDoesNotAffectDraft() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_PARTIAL);
        d.setEditMemberIdsRaw("U2");
        d.setPublishedAt(null);
        when(access.canWrite(WS, "U4", null)).thenReturn(true);

        assertEquals(RequirementDocService.DOC_ROLE_EDIT, service.resolveDocRole(WS, "U4", d));
    }

    @Test
    void changeVisibilityPartialPersistsEditorsAndRecordsActivity() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_EDITABLE);
        d.setOwner("张三");
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, OWNER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(access.canWrite(WS, OWNER, null)).thenReturn(true);
        when(access.canView(WS, "U2", null)).thenReturn(true);
        when(access.canView(WS, "U4", null)).thenReturn(true);

        service.changeVisibility(OWNER, WS, DOC, "team", null, null,
                RequirementDocService.EDIT_MODE_PARTIAL, java.util.Arrays.asList("U2", "U4", "U2"));

        verify(docs).updateVisibility(WS, DOC, "team", "partial", "U2,U4", "张三", OWNER);
        verify(activities).record(eq(WS), eq(WorkActivityService.REQUIREMENT_DOC), eq(DOC), eq(OWNER),
                eq("update"), contains("编辑权限：可编辑 → 部分可编辑"));
    }

    @Test
    void changeVisibilityPartialRequiresAtLeastOneEditor() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_EDITABLE);
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, OWNER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(access.canWrite(WS, OWNER, null)).thenReturn(true);

        AppException ex = assertThrows(AppException.class, () -> service.changeVisibility(OWNER, WS, DOC,
                "team", null, null, RequirementDocService.EDIT_MODE_PARTIAL, java.util.Collections.<String>emptyList()));
        assertEquals(400, ex.getCode());
        verify(docs, never()).updateVisibility(anyString(), anyString(), anyString(), any(), anyString(), any(), any());
    }

    @Test
    void changeVisibilityPartialRejectsEditorOutsideProject() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_EDITABLE);
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, OWNER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(access.canWrite(WS, OWNER, null)).thenReturn(true);
        when(access.canView(WS, "U9", null)).thenReturn(false);

        AppException ex = assertThrows(AppException.class, () -> service.changeVisibility(OWNER, WS, DOC,
                "team", null, null, RequirementDocService.EDIT_MODE_PARTIAL, java.util.Arrays.asList("U9")));
        assertEquals(400, ex.getCode());
        verify(docs, never()).updateVisibility(anyString(), anyString(), anyString(), any(), anyString(), any(), any());
    }

    @Test
    void changeVisibilityMembersPartialRequiresEditorsInsideVisibleList() {
        RequirementDoc d = doc("members", OWNER, RequirementDocService.EDIT_MODE_EDITABLE);
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, OWNER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(access.canWrite(WS, OWNER, null)).thenReturn(true);
        when(access.canView(WS, OTHER, null)).thenReturn(true);
        when(access.canView(WS, "U4", null)).thenReturn(true);
        when(docs.selectVisibilityMemberIds(DOC)).thenReturn(java.util.Arrays.asList(OTHER));

        AppException ex = assertThrows(AppException.class, () -> service.changeVisibility(OWNER, WS, DOC,
                "members", java.util.Arrays.asList(OTHER), null, RequirementDocService.EDIT_MODE_PARTIAL,
                java.util.Arrays.asList(OTHER, "U4")));
        assertEquals(400, ex.getCode());
        verify(docs, never()).updateVisibility(anyString(), anyString(), anyString(), any(), anyString(), any(), any());
    }

    @Test
    void changeVisibilityBackToEditableClearsEditors() {
        RequirementDoc d = doc("team", OWNER, RequirementDocService.EDIT_MODE_PARTIAL);
        d.setEditMemberIdsRaw("U2");
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, OWNER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(access.canWrite(WS, OWNER, null)).thenReturn(true);

        service.changeVisibility(OWNER, WS, DOC, "team", null, null, RequirementDocService.EDIT_MODE_EDITABLE);

        verify(docs).updateVisibility(WS, DOC, "team", "editable", "", d.getOwner(), OWNER);
    }

    private RequirementDoc doc(String visibility, String ownerUserId, String editMode) {
        RequirementDoc d = new RequirementDoc();
        d.setId(DOC);
        d.setWorkspaceId(WS);
        d.setReqId(null);
        d.setTitle("文档");
        d.setDocType("other");
        d.setFormat("markdown");
        d.setContent("正文");
        d.setStatus("active");
        d.setPublishedAt(LocalDateTime.now());
        d.setVisibility(visibility);
        d.setEditMode(editMode);
        d.setOwner("负责人");
        d.setOwnerUserId(ownerUserId);
        return d;
    }
}

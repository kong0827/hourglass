package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.ReqDocSaveRequest;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.mapper.AppNotificationMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementDocHistoryMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import org.junit.jupiter.api.Test;

import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** 文档变更通知：负责人保留原值，只有被他人编辑/删除时才通知。 */
class RequirementDocServiceNotificationTest {

    private static final String WS = "W1";

    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final UserMapper users = mock(UserMapper.class);
    private final WorkActivityService activities = mock(WorkActivityService.class);
    private final NotificationEventService events = mock(NotificationEventService.class);
    private final AppNotificationMapper notes = mock(AppNotificationMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final RequirementDocService service = new RequirementDocService(docs,
            mock(RequirementDocHistoryMapper.class), mock(com.hourglass.mapper.RequirementDocCommentMapper.class),
            reqs, users,
            mock(TaskMapper.class), activities, mock(DemandMapper.class),
            access, events,
            mock(com.hourglass.mapper.ReqDocShareMapper.class),
            mock(com.hourglass.mapper.WorkspaceMapper.class), mock(DocPreviewService.class),
            mock(DeletionTraceService.class));

    {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "attachmentService",
                mock(AttachmentService.class));
        org.springframework.test.util.ReflectionTestUtils.setField(service, "notificationMapper", notes);
    }

    @Test
    void updateNotifiesWatchersExceptActorAndOwner() {
        when(docs.selectById("D1")).thenReturn(doc());
        when(reqs.selectById("R1")).thenReturn(project());
        when(docs.update(any(RequirementDoc.class), any())).thenReturn(1);
        when(access.canManage(WS, "U1")).thenReturn(true);
        when(docs.selectWatcherIds(WS, "D1")).thenReturn(Arrays.asList("U1", "U2", "U3"));

        service.update("U1", WS, "D1", request("<p>new</p>"));

        verify(events).notifyLinkedAsActor(eq("U1"), eq("U3"), eq(WS),
                eq(UserNotificationPreferenceService.DOC_WATCH), eq("doc_changed"),
                eq("文档「文档」有更新"), eq("文档刚有更新，点开查看最新内容"),
                eq("doc"), eq("D1"), eq("R1"));
        verify(events, never()).notifyLinkedAsActor(anyString(), eq("U1"), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
        verify(events, never()).notifyLinkedAsActor(anyString(), eq("U2"), anyString(), anyString(),
                eq("doc_changed"), anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void watcherNotifyMergedWithinDedupWindow() {
        when(docs.selectById("D1")).thenReturn(doc());
        when(reqs.selectById("R1")).thenReturn(project());
        when(docs.update(any(RequirementDoc.class), any())).thenReturn(1);
        when(access.canManage(WS, "U1")).thenReturn(true);
        when(docs.selectWatcherIds(WS, "D1")).thenReturn(Arrays.asList("U3"));
        when(notes.countRecentDocNotify(eq("U3"), eq("doc"), eq("D1"), eq("doc_changed"),
                eq(UserNotificationPreferenceService.DOC_WATCH), any()))
                .thenReturn(1);

        service.update("U1", WS, "D1", request("<p>new</p>"));

        verify(events, never()).notifyLinkedAsActor(anyString(), eq("U3"), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void watcherOutsideNarrowedVisibilityIsNotNotified() {
        RequirementDoc d = doc();
        d.setOwnerUserId("U1");
        d.setVisibility(RequirementDocService.VIS_PERSONAL);
        when(docs.selectById("D1")).thenReturn(d);
        when(reqs.selectById("R1")).thenReturn(project());
        when(docs.update(any(RequirementDoc.class), any())).thenReturn(1);
        when(access.canManage(WS, "U1")).thenReturn(true);
        when(docs.selectWatcherIds(WS, "D1")).thenReturn(Arrays.asList("U3"));

        service.update("U1", WS, "D1", request("<p>new</p>"));

        verify(events, never()).notifyLinkedAsActor(anyString(), eq("U3"), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void watcherInSpecifiedMembersIsNotNotifiedAfterRemoval() {
        RequirementDoc d = doc();
        d.setOwnerUserId("U1");
        d.setVisibility(RequirementDocService.VIS_MEMBERS);
        when(docs.selectById("D1")).thenReturn(d);
        when(reqs.selectById("R1")).thenReturn(project());
        when(docs.update(any(RequirementDoc.class), any())).thenReturn(1);
        when(access.canManage(WS, "U1")).thenReturn(true);
        when(docs.selectWatcherIds(WS, "D1")).thenReturn(Arrays.asList("U3", "U4"));
        when(docs.selectVisibilityMemberIds("D1")).thenReturn(Arrays.asList("U4"));

        service.update("U1", WS, "D1", request("<p>new</p>"));

        verify(events, never()).notifyLinkedAsActor(anyString(), eq("U3"), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
        verify(events).notifyLinkedAsActor(eq("U1"), eq("U4"), eq(WS),
                eq(UserNotificationPreferenceService.DOC_WATCH), eq("doc_changed"),
                anyString(), anyString(), eq("doc"), eq("D1"), eq("R1"));
    }

    @Test
    void watcherNotifySkippedForAutosave() {
        when(docs.selectById("D1")).thenReturn(doc());
        when(reqs.selectById("R1")).thenReturn(project());
        when(docs.update(any(RequirementDoc.class), any())).thenReturn(1);
        when(access.canManage(WS, "U1")).thenReturn(true);
        when(docs.selectWatcherIds(WS, "D1")).thenReturn(Arrays.asList("U3"));
        ReqDocSaveRequest req = request("<p>new</p>");
        req.setAutosave(true);

        service.update("U1", WS, "D1", req);

        verify(events, never()).notifyLinkedAsActor(anyString(), eq("U3"), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
        verify(events, never()).notifyLinkedActor(anyString(), eq("U2"), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void updateByOtherUserKeepsOwnerAndNotifies() {
        RequirementDoc d = doc();
        when(docs.selectById("D1")).thenReturn(d);
        when(reqs.selectById("R1")).thenReturn(project());
        when(docs.update(any(RequirementDoc.class), any())).thenReturn(1);
        /* 非负责人编辑需空间管理员：管理员改动仍保留原负责人并通知他 */
        when(access.canManage(WS, "U1")).thenReturn(true);

        service.update("U1", WS, "D1", request("<p>new</p>"));

        assertEquals("U2", d.getOwnerUserId(), "未带负责人时编辑不能把负责人换成操作者");
        verify(events).notifyLinkedActor("U1", "U2", WS, UserNotificationPreferenceService.DEMAND_STATUS,
                "文档「文档」已更新", "文档内容或属性有更新", "doc", "D1", "R1");
    }

    @Test
    void updateRejectsUnknownStatus() {
        when(docs.selectById("D1")).thenReturn(doc());
        when(reqs.selectById("R1")).thenReturn(project());
        when(access.canManage(WS, "U1")).thenReturn(true);
        ReqDocSaveRequest req = request("<p>new</p>");
        /* published 是发布可见性，不是流转状态；历史误写会让列表状态全部落到「草稿」 */
        req.setStatus("published");

        AppException ex = assertThrows(AppException.class, () -> service.update("U1", WS, "D1", req));

        assertEquals(400, ex.getCode());
    }

    @Test
    void updateByOwnerDoesNotNotifySelf() {
        RequirementDoc d = doc();
        when(docs.selectById("D1")).thenReturn(d);
        when(reqs.selectById("R1")).thenReturn(project());
        when(docs.update(any(RequirementDoc.class), any())).thenReturn(1);

        service.update("U2", WS, "D1", request("<p>new</p>"));

        verifyNoInteractions(events);
    }

    @Test
    void deleteByOtherUserNotifiesOwner() {
        when(docs.selectById("D1")).thenReturn(doc());
        when(access.canManage(WS, "U1")).thenReturn(true);
        when(docs.softDelete(WS, "D1", "U1")).thenReturn(1);

        service.delete("U1", WS, "D1");

        verify(events).notifyLinkedActor("U1", "U2", WS, UserNotificationPreferenceService.DEMAND_STATUS,
                "文档「文档」已移入回收站", "30 天内可在文档列表的回收站中恢复，过期后自动清理",
                "doc", "D1", "R1");
    }

    private RequirementDoc doc() {
        RequirementDoc d = new RequirementDoc();
        d.setId("D1");
        d.setWorkspaceId(WS);
        d.setReqId("R1");
        d.setTitle("文档");
        d.setDocType("requirement");
        d.setFormat("html");
        d.setContent("<p>old</p>");
        d.setStatus("draft");
        d.setOwner("Alice");
        d.setOwnerUserId("U2");
        d.setPublishedAt(java.time.LocalDateTime.now());
        return d;
    }

    private Requirement project() {
        Requirement r = new Requirement();
        r.setId("R1");
        r.setWorkspaceId(WS);
        r.setName("项目A");
        return r;
    }

    private ReqDocSaveRequest request(String content) {
        ReqDocSaveRequest req = new ReqDocSaveRequest();
        req.setReqId("R1");
        req.setTitle("文档");
        req.setDocType("requirement");
        req.setFormat("html");
        req.setContent(content);
        req.setStatus("draft");
        return req;
    }
}

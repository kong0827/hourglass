package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.ReqDocCommentEditRequest;
import com.hourglass.dto.ReqDocCommentRequest;
import com.hourglass.dto.ReqDocCommentView;
import com.hourglass.dto.ReqDocInvolvedActor;
import com.hourglass.dto.ReqDocInvolvedCounts;
import com.hourglass.dto.ReqDocInvolvedPage;
import com.hourglass.dto.ReqDocInvolvedView;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.RequirementDocComment;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.RequirementDocCommentMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class RequirementDocCommentServiceTest {

    private static final String WS = "W1";
    private static final String DOC = "D1";
    private static final String REQ = "R1";
    private static final String USER = "U1";
    private static final String OTHER = "U2";

    private final RequirementDocCommentMapper commentMapper = mock(RequirementDocCommentMapper.class);
    private final RequirementDocMapper docMapper = mock(RequirementDocMapper.class);
    private final UserMapper userMapper = mock(UserMapper.class);
    private final WorkspaceMemberMapper memberMapper = mock(WorkspaceMemberMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final WorkActivityService workActivityService = mock(WorkActivityService.class);
    private final AuditService auditService = mock(AuditService.class);
    private final NotificationEventService notificationEvents = mock(NotificationEventService.class);
    private final TaskCommandService taskCommandService = mock(TaskCommandService.class);
    private final AttachmentService attachmentService = mock(AttachmentService.class);
    private final RequirementDocCommentService service = new RequirementDocCommentService(
            commentMapper, docMapper, userMapper, memberMapper, access, workActivityService, auditService,
            notificationEvents, taskCommandService, attachmentService);

    @Test
    void listReturnsCommentsForVisibleDoc() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        RequirementDocComment c = comment(USER, "hello");
        when(commentMapper.countTopByDoc(WS, DOC, false)).thenReturn(1);
        when(commentMapper.selectTopByDoc(WS, DOC, false, 0, 100)).thenReturn(Collections.singletonList(c));
        when(commentMapper.selectRepliesByParents(eq(WS), eq(DOC), any())).thenReturn(Collections.emptyList());
        when(userMapper.selectByIds(Collections.singletonList(USER)))
                .thenReturn(Collections.singletonList(user(USER, "张三")));
        when(access.canWrite(WS, USER, REQ)).thenReturn(true);

        com.hourglass.dto.PageResult<ReqDocCommentView> page = service.list(WS, USER, DOC, false, 0, 100);

        assertEquals(1, page.getTotal());
        assertEquals(1, page.getItems().size());
        assertEquals("hello", page.getItems().get(0).getContent());
        assertEquals("张三", page.getItems().get(0).getUserName());
    }

    @Test
    void createRejectsViewer() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectByIdForUpdate(WS, DOC)).thenReturn(doc);
        doThrow(new AppException(403, "只读")).when(access).assertInteract(WS, USER, REQ);

        ReqDocCommentRequest req = new ReqDocCommentRequest();
        req.setContent("hi");
        assertThrows(AppException.class, () -> service.create(USER, WS, DOC, req));
    }

    @Test
    void createAllowsMemberAndNotifiesNoOne() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectByIdForUpdate(WS, DOC)).thenReturn(doc);
        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(userMapper.selectById(USER)).thenReturn(user(USER, "李四"));
        when(access.canWrite(WS, USER, REQ)).thenReturn(true);
        when(memberMapper.selectByWorkspace(WS)).thenReturn(Collections.emptyList());

        ReqDocCommentRequest req = new ReqDocCommentRequest();
        req.setContent(" looks good ");
        req.setQuoteText(" quote ");
        service.create(USER, WS, DOC, req);

        ArgumentCaptor<RequirementDocComment> captor = ArgumentCaptor.forClass(RequirementDocComment.class);
        verify(commentMapper).insert(captor.capture());
        RequirementDocComment saved = captor.getValue();
        assertEquals("looks good", saved.getContent());
        assertEquals("quote", saved.getQuoteText());
        assertEquals(USER, saved.getUserId());
        verifyNoInteractions(notificationEvents);
    }

    @Test
    void createNotifiesDocOwnerThroughDigestEntry() {
        RequirementDoc doc = doc(REQ);
        doc.setOwnerUserId(OTHER);
        when(docMapper.selectByIdForUpdate(WS, DOC)).thenReturn(doc);
        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(userMapper.selectById(USER)).thenReturn(user(USER, "李四"));
        when(access.canWrite(WS, USER, REQ)).thenReturn(true);
        when(memberMapper.selectByWorkspace(WS)).thenReturn(Collections.emptyList());
        when(docMapper.selectWatcherIds(WS, DOC)).thenReturn(Collections.emptyList());

        ReqDocCommentRequest req = new ReqDocCommentRequest();
        req.setContent("请确认");
        service.create(USER, WS, DOC, req);

        ArgumentCaptor<RequirementDocComment> captor = ArgumentCaptor.forClass(RequirementDocComment.class);
        verify(commentMapper).insert(captor.capture());
        verify(notificationEvents).notifyDocCommentDigest(eq(OTHER), eq(WS),
                eq(UserNotificationPreferenceService.TASK_COMMENT), contains("有新评论"),
                anyString(), eq("doc"), eq(DOC), eq(captor.getValue().getId()), eq(REQ),
                eq("设计稿"), eq("李四"));
    }

    @Test
    void createNotifiesMentionWithDocMentionPreferenceAndCommentDeepLink() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectByIdForUpdate(WS, DOC)).thenReturn(doc);
        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(userMapper.selectById(USER)).thenReturn(user(USER, "李四"));
        when(access.canWrite(WS, USER, REQ)).thenReturn(true);
        when(memberMapper.selectByWorkspace(WS)).thenReturn(Collections.singletonList(member(OTHER)));
        when(docMapper.selectWatcherIds(WS, DOC)).thenReturn(Collections.emptyList());

        ReqDocCommentRequest req = new ReqDocCommentRequest();
        req.setContent("@王五 看一下");
        req.setMentionUserIds(Collections.singletonList(OTHER));
        service.create(USER, WS, DOC, req);

        ArgumentCaptor<RequirementDocComment> captor = ArgumentCaptor.forClass(RequirementDocComment.class);
        verify(commentMapper).insert(captor.capture());
        /* @提及走 doc_mention 偏好，但通知中心仍归入「评论」，并带评论子 ID 供深链定位 */
        verify(notificationEvents).notifyLinkedAsRef(eq(OTHER), eq(WS),
                eq(UserNotificationPreferenceService.DOC_MENTION),
                eq(UserNotificationPreferenceService.TASK_COMMENT),
                anyString(), anyString(), eq("doc"), eq(DOC), eq(captor.getValue().getId()), eq(REQ));
    }

    @Test
    void createNotifiesWatcherWithDocWatchPreference() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectByIdForUpdate(WS, DOC)).thenReturn(doc);
        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(userMapper.selectById(USER)).thenReturn(user(USER, "李四"));
        when(access.canWrite(WS, USER, REQ)).thenReturn(true);
        when(memberMapper.selectByWorkspace(WS)).thenReturn(Collections.emptyList());
        when(docMapper.selectWatcherIds(WS, DOC)).thenReturn(Collections.singletonList(OTHER));

        ReqDocCommentRequest req = new ReqDocCommentRequest();
        req.setContent("有新进展");
        service.create(USER, WS, DOC, req);

        ArgumentCaptor<RequirementDocComment> captor = ArgumentCaptor.forClass(RequirementDocComment.class);
        verify(commentMapper).insert(captor.capture());
        /* 关注人走聚合入口：站内 30 分钟内合并，作者名与文档标题用于生成摘要 */
        verify(notificationEvents).notifyDocCommentDigest(eq(OTHER), eq(WS),
                eq(UserNotificationPreferenceService.DOC_WATCH),
                anyString(), anyString(), eq("doc"), eq(DOC), eq(captor.getValue().getId()), eq(REQ),
                eq("设计稿"), eq("李四"));
    }

    @Test
    void createSkipsWatcherOutsidePersonalVisibility() {
        RequirementDoc doc = doc(REQ);
        doc.setOwnerUserId(USER);
        doc.setVisibility(RequirementDocService.VIS_PERSONAL);
        when(docMapper.selectByIdForUpdate(WS, DOC)).thenReturn(doc);
        when(userMapper.selectById(USER)).thenReturn(user(USER, "李四"));
        when(access.canWrite(WS, USER, REQ)).thenReturn(true);
        when(memberMapper.selectByWorkspace(WS)).thenReturn(Collections.emptyList());
        when(docMapper.selectWatcherIds(WS, DOC)).thenReturn(Collections.singletonList(OTHER));

        ReqDocCommentRequest req = new ReqDocCommentRequest();
        req.setContent("仅自己可见的更新");
        service.create(USER, WS, DOC, req);

        verify(notificationEvents, never()).notifyDocCommentDigest(eq(OTHER), eq(WS),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString());
    }

    @Test
    void createSkipsWatcherAlreadyMentioned() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectByIdForUpdate(WS, DOC)).thenReturn(doc);
        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(userMapper.selectById(USER)).thenReturn(user(USER, "李四"));
        when(access.canWrite(WS, USER, REQ)).thenReturn(true);
        when(memberMapper.selectByWorkspace(WS)).thenReturn(Collections.singletonList(member(OTHER)));
        when(docMapper.selectWatcherIds(WS, DOC)).thenReturn(Collections.singletonList(OTHER));

        ReqDocCommentRequest req = new ReqDocCommentRequest();
        req.setContent("@王五 请看");
        req.setMentionUserIds(Collections.singletonList(OTHER));
        service.create(USER, WS, DOC, req);

        /* 被 @ 的人已经收到提及通知，不再重复发一条关注通知 */
        verify(notificationEvents, never()).notifyDocCommentDigest(eq(OTHER), eq(WS),
                eq(UserNotificationPreferenceService.DOC_WATCH), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void createSkipsWatcherAlreadyReplied() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectByIdForUpdate(WS, DOC)).thenReturn(doc);
        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(userMapper.selectById(USER)).thenReturn(user(USER, "李四"));
        when(access.canWrite(WS, USER, REQ)).thenReturn(true);
        when(memberMapper.selectByWorkspace(WS)).thenReturn(Collections.emptyList());
        when(docMapper.selectWatcherIds(WS, DOC)).thenReturn(Collections.singletonList(OTHER));
        when(commentMapper.selectById("C1")).thenReturn(comment(OTHER, "原评论"));

        ReqDocCommentRequest req = new ReqDocCommentRequest();
        req.setContent("回复你");
        req.setParentId("C1");
        service.create(USER, WS, DOC, req);

        /* 被回复的人已经收到回复通知，不再重复发一条关注通知 */
        verify(notificationEvents).notifyDocCommentDigest(eq(OTHER), eq(WS),
                eq(UserNotificationPreferenceService.TASK_COMMENT), contains("的评论有回复"),
                anyString(), eq("doc"), eq(DOC), anyString(), eq(REQ), eq("设计稿"), eq("李四"));
        verify(notificationEvents, never()).notifyDocCommentDigest(eq(OTHER), eq(WS),
                eq(UserNotificationPreferenceService.DOC_WATCH), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void createUsesLockedCurrentVisibilityAndProjectForNotifications() {
        RequirementDoc stale = doc(REQ);
        stale.setTitle("旧标题");
        RequirementDoc current = doc("R2");
        current.setTitle("最新稿");
        current.setOwnerUserId(USER);
        current.setVisibility(RequirementDocService.VIS_MEMBERS);
        when(docMapper.selectById(DOC)).thenReturn(stale);
        when(docMapper.selectByIdForUpdate(WS, DOC)).thenReturn(current);
        when(docMapper.selectVisibilityMemberIdsForUpdate(DOC)).thenReturn(Collections.singletonList("U3"));
        when(access.roleOf(eq(WS), anyString())).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(userMapper.selectById(USER)).thenReturn(user(USER, "李四"));
        when(access.canWrite(WS, USER, "R2")).thenReturn(true);
        when(memberMapper.selectByWorkspace(WS)).thenReturn(Collections.emptyList());
        when(docMapper.selectWatcherIds(WS, DOC)).thenReturn(Arrays.asList(OTHER, "U3"));

        ReqDocCommentRequest req = new ReqDocCommentRequest();
        req.setContent("按最新可见范围通知");
        service.create(USER, WS, DOC, req);

        verify(docMapper, never()).selectById(DOC);
        verify(notificationEvents).notifyDocCommentDigest(eq("U3"), eq(WS),
                eq(UserNotificationPreferenceService.DOC_WATCH), contains("最新稿"), anyString(),
                eq("doc"), eq(DOC), anyString(), eq("R2"), eq("最新稿"), eq("李四"));
        verify(notificationEvents, never()).notifyDocCommentDigest(eq(OTHER), eq(WS),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString());
    }

    @Test
    void deleteAllowsAuthor() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        when(commentMapper.selectById("C1")).thenReturn(comment(USER, "x"));

        service.delete(USER, WS, DOC, "C1");

        verify(commentMapper).delete(WS, "C1");
        verify(workActivityService).record(eq(WS), eq(WorkActivityService.REQUIREMENT_DOC), eq(DOC),
                eq(USER), eq("update"), contains("删除了一条评论"));
        verify(auditService).recordCurrent(eq(WS), eq("comment_delete"), eq("comment"), eq("C1"),
                any(), eq(true), anyString(), isNull());
    }

    @Test
    void deleteRejectsReadOnlyAuthor() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        when(commentMapper.selectById("C1")).thenReturn(comment(USER, "x"));
        doThrow(new AppException(403, "只读")).when(access).assertInteract(WS, USER, REQ);

        assertThrows(AppException.class, () -> service.delete(USER, WS, DOC, "C1"));
        verify(commentMapper, never()).delete(anyString(), anyString());
    }

    @Test
    void deleteAllowsNonAuthorWithWritePermission() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        when(commentMapper.selectById("C1")).thenReturn(comment(OTHER, "x"));
        when(access.canWrite(WS, USER, REQ)).thenReturn(true);

        service.delete(USER, WS, DOC, "C1");

        verify(commentMapper).delete(WS, "C1");
    }

    @Test
    void deleteRejectsNonAuthorWithoutWritePermission() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        when(commentMapper.selectById("C1")).thenReturn(comment(OTHER, "x"));
        doThrow(new AppException(403, "只读")).when(access).assertWrite(WS, USER, REQ);

        assertThrows(AppException.class, () -> service.delete(USER, WS, DOC, "C1"));
        verify(commentMapper, never()).delete(anyString(), anyString());
    }

    @Test
    void deletableFlagRequiresCurrentWritePermission() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        when(commentMapper.countTopByDoc(WS, DOC, false)).thenReturn(2);
        when(commentMapper.selectTopByDoc(WS, DOC, false, 0, 100)).thenReturn(Arrays.asList(
                comment(USER, "own"),
                comment(OTHER, "other")));
        when(commentMapper.selectRepliesByParents(eq(WS), eq(DOC), any())).thenReturn(Collections.emptyList());
        when(userMapper.selectByIds(Arrays.asList(USER, OTHER)))
                .thenReturn(Arrays.asList(user(USER, "Me"), user(OTHER, "Other")));
        when(access.canWrite(WS, USER, REQ)).thenReturn(false);

        com.hourglass.dto.PageResult<ReqDocCommentView> page = service.list(WS, USER, DOC, false, 0, 100);
        List<ReqDocCommentView> views = page.getItems();

        assertFalse(views.get(0).isDeletable(), "作者被降权后也不可删");
        assertFalse(views.get(1).isDeletable(), "非作者且无写权限不可删");
        verify(access).canWrite(WS, USER, REQ);
        verify(access).canInteract(WS, USER, REQ);
    }

    @Test
    void deletableFlagAllowsOwnCommentForTestMember() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        when(commentMapper.countTopByDoc(WS, DOC, false)).thenReturn(2);
        when(commentMapper.selectTopByDoc(WS, DOC, false, 0, 100)).thenReturn(Arrays.asList(
                comment(USER, "own"),
                comment(OTHER, "other")));
        when(commentMapper.selectRepliesByParents(eq(WS), eq(DOC), any())).thenReturn(Collections.emptyList());
        when(userMapper.selectByIds(Arrays.asList(USER, OTHER)))
                .thenReturn(Arrays.asList(user(USER, "Me"), user(OTHER, "Other")));
        when(access.canWrite(WS, USER, REQ)).thenReturn(false);
        when(access.canInteract(WS, USER, REQ)).thenReturn(true);

        com.hourglass.dto.PageResult<ReqDocCommentView> page = service.list(WS, USER, DOC, false, 0, 100);
        List<ReqDocCommentView> views = page.getItems();

        assertTrue(views.get(0).isDeletable(), "可测试成员可删自己发表的评论");
        assertFalse(views.get(1).isDeletable(), "非作者即使可测试也不可删");
    }

    @Test
    void listFillsAttachmentsForTopAndReplies() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        RequirementDocComment top = comment(USER, "top");
        top.setId("C1");
        RequirementDocComment reply = comment(OTHER, "reply");
        reply.setId("C2");
        reply.setParentId("C1");
        when(commentMapper.countTopByDoc(WS, DOC, false)).thenReturn(1);
        when(commentMapper.selectTopByDoc(WS, DOC, false, 0, 100)).thenReturn(Collections.singletonList(top));
        when(commentMapper.selectRepliesByParents(WS, DOC, Collections.singletonList("C1")))
                .thenReturn(Collections.singletonList(reply));
        when(userMapper.selectByIds(any()))
                .thenReturn(Arrays.asList(user(USER, "Me"), user(OTHER, "Other")));
        when(attachmentService.docCommentsAttachments(eq(WS), any()))
                .thenReturn(Arrays.asList(attachment("A1", "C1"), attachment("A2", "C2")));

        com.hourglass.dto.PageResult<ReqDocCommentView> page = service.list(WS, USER, DOC, false, 0, 100);
        ReqDocCommentView topView = page.getItems().get(0);

        assertEquals("A1", topView.getAttachments().get(0).getId());
        assertEquals("A2", topView.getReplies().get(0).getAttachments().get(0).getId());
    }

    @Test
    void deleteRemovesAttachmentsOfWholeSubtree() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        when(commentMapper.selectById("C1")).thenReturn(comment(USER, "x"));
        RequirementDocComment reply = comment(OTHER, "r");
        reply.setId("C2");
        reply.setParentId("C1");
        when(commentMapper.selectRepliesByParents(WS, DOC, Collections.singletonList("C1")))
                .thenReturn(Collections.singletonList(reply));

        service.delete(USER, WS, DOC, "C1");

        verify(attachmentService).deleteByDocComments(WS, Arrays.asList("C1", "C2"));
    }

    @Test
    void editAllowsAuthorAndMarksEdited() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(commentMapper.selectById("C1")).thenReturn(comment(USER, "old"));
        when(userMapper.selectByIds(any())).thenReturn(Collections.singletonList(user(USER, "Me")));
        when(memberMapper.selectByWorkspace(WS)).thenReturn(Collections.emptyList());
        when(access.canInteract(WS, USER, REQ)).thenReturn(true);

        ReqDocCommentEditRequest req = new ReqDocCommentEditRequest();
        req.setContent("  new text  ");
        ReqDocCommentView view = service.edit(USER, WS, DOC, "C1", req);

        assertEquals("new text", view.getContent());
        assertTrue(view.getEditedAt() != null, "编辑后应记录编辑时间");
        assertTrue(view.isEditable(), "作者本人应可编辑");
        verify(commentMapper).updateContent(eq(WS), eq("C1"), eq("new text"), isNull(),
                any(java.time.LocalDateTime.class));
    }

    @Test
    void editRejectsNonAuthor() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        when(commentMapper.selectById("C1")).thenReturn(comment(OTHER, "old"));

        ReqDocCommentEditRequest req = new ReqDocCommentEditRequest();
        req.setContent("hijack");
        assertThrows(AppException.class, () -> service.edit(USER, WS, DOC, "C1", req));
        verify(commentMapper, never()).updateContent(anyString(), anyString(), anyString(), any(), any());
    }

    @Test
    void reactTogglesEmojiAndReportsMine() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        RequirementDocComment c = comment(USER, "x");
        when(commentMapper.selectById("C1")).thenReturn(c);
        when(userMapper.selectByIds(any())).thenReturn(Collections.singletonList(user(USER, "Me")));

        ReqDocCommentView added = service.react(USER, WS, DOC, "C1", "👍");
        assertEquals(1, added.getReactions().size());
        assertEquals("👍", added.getReactions().get(0).getEmoji());
        assertEquals(1, added.getReactions().get(0).getCount());
        assertTrue(added.getReactions().get(0).isMine());
        assertEquals(Collections.singletonList("Me"), added.getReactions().get(0).getUserNames());
        verify(commentMapper).updateReactions(eq(WS), eq("C1"), contains("👍"));

        ReqDocCommentView removed = service.react(USER, WS, DOC, "C1", "👍");
        assertTrue(removed.getReactions().isEmpty(), "再点一次应取消回应");
        verify(commentMapper).updateReactions(eq(WS), eq("C1"), isNull());
    }

    @Test
    void reactRejectsUnknownEmoji() {
        RequirementDoc doc = doc(REQ);
        when(docMapper.selectById(DOC)).thenReturn(doc);
        when(commentMapper.selectById("C1")).thenReturn(comment(USER, "x"));

        assertThrows(AppException.class, () -> service.react(USER, WS, DOC, "C1", "🍕"));
        verify(commentMapper, never()).updateReactions(anyString(), anyString(), any());
    }

    private com.hourglass.entity.Attachment attachment(String id, String commentId) {
        com.hourglass.entity.Attachment a = new com.hourglass.entity.Attachment();
        a.setId(id);
        a.setWorkspaceId(WS);
        a.setTargetKind(AttachmentService.KIND_DOC_COMMENT);
        a.setTargetId(commentId);
        a.setFilename(id + ".png");
        return a;
    }

    @Test
    void involvedMapsCountsActorsAndLatestReply() {
        ReqDocInvolvedCounts counts = new ReqDocInvolvedCounts();
        counts.setAllCount(2);
        counts.setUnresolvedCount(1);
        counts.setMentionedCount(1);
        counts.setUnresolvedMentionedCount(0);
        when(access.roleOf(WS, USER)).thenReturn("member");
        when(access.viewerScope(WS, USER)).thenReturn(USER);
        when(commentMapper.countInvolved(WS, USER, USER, false)).thenReturn(counts);
        ReqDocInvolvedView row = new ReqDocInvolvedView();
        row.setRootId("C1");
        row.setDocId(DOC);
        row.setDocTitle("Q4 设计稿");
        row.setLatestCommentId("C9");
        row.setLatestUserId(OTHER);
        row.setLatestContent("最新一条");
        row.setLatestAt(LocalDateTime.now());
        row.setReplyCount(2);
        row.setUnresolved(true);
        row.setQuoteText("配色");
        when(commentMapper.selectInvolvedPage(WS, USER, USER, false, false, false, 0, 20))
                .thenReturn(Collections.singletonList(row));
        when(commentMapper.selectInvolvedActors(eq(WS), anyList())).thenReturn(Arrays.asList(
                actor("C1", USER), actor("C1", OTHER), actor("C1", "U3"),
                actor("C1", "U4"), actor("C1", "U5"), actor("C1", "U6")));
        when(userMapper.selectByIds(anyList())).thenReturn(Arrays.asList(
                user(USER, "张三"), user(OTHER, "李四"), user("U3", "王五"),
                user("U4", "赵六"), user("U5", "钱七"), user("U6", "孙八")));

        ReqDocInvolvedPage page = service.involved(WS, USER, false, false, 0, 20);

        assertEquals(2, page.getTotal());
        assertEquals(2, page.getAllCount());
        assertEquals(1, page.getUnresolvedCount());
        assertEquals(1, page.getMentionedCount());
        assertEquals(1, page.getItems().size());
        ReqDocInvolvedView view = page.getItems().get(0);
        assertEquals("李四", view.getLatestUserName());
        assertEquals(5, view.getActorNames().size());
        assertEquals("张三", view.getActorNames().get(0));
        assertTrue(view.isActorMore());
    }

    @Test
    void involvedMentionFilterUsesMentionTotal() {
        ReqDocInvolvedCounts counts = new ReqDocInvolvedCounts();
        counts.setAllCount(9);
        counts.setMentionedCount(4);
        when(access.roleOf(WS, USER)).thenReturn("member");
        when(access.viewerScope(WS, USER)).thenReturn(USER);
        when(commentMapper.countInvolved(WS, USER, USER, false)).thenReturn(counts);
        when(commentMapper.selectInvolvedPage(WS, USER, USER, false, false, true, 0, 20))
                .thenReturn(Collections.emptyList());

        ReqDocInvolvedPage page = service.involved(WS, USER, false, true, 0, 20);

        assertEquals(4, page.getTotal());
        assertEquals(9, page.getAllCount());
    }

    private ReqDocInvolvedActor actor(String rootId, String userId) {
        ReqDocInvolvedActor a = new ReqDocInvolvedActor();
        a.setRootId(rootId);
        a.setUserId(userId);
        return a;
    }

    private RequirementDoc doc(String reqId) {
        RequirementDoc d = new RequirementDoc();
        d.setId(DOC);
        d.setWorkspaceId(WS);
        d.setReqId(reqId);
        d.setTitle("设计稿");
        d.setPublishedAt(java.time.LocalDateTime.now());
        return d;
    }

    private RequirementDocComment comment(String userId, String content) {
        RequirementDocComment c = new RequirementDocComment();
        c.setId("C1");
        c.setWorkspaceId(WS);
        c.setDocId(DOC);
        c.setUserId(userId);
        c.setContent(content);
        return c;
    }

    private AppUser user(String id, String name) {
        AppUser u = new AppUser();
        u.setId(id);
        u.setDisplayName(name);
        return u;
    }

    private WorkspaceMember member(String userId) {
        WorkspaceMember m = new WorkspaceMember();
        m.setUserId(userId);
        m.setWorkspaceId(WS);
        return m;
    }
}

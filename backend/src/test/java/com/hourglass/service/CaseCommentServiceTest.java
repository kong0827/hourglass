package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.CaseComment;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.CaseCommentMapper;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class CaseCommentServiceTest {

    private final CaseCommentMapper comments = mock(CaseCommentMapper.class);
    private final TestCaseMapper cases = mock(TestCaseMapper.class);
    private final UserMapper users = mock(UserMapper.class);
    private final WorkspaceMemberMapper members = mock(WorkspaceMemberMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final NotificationEventService events = mock(NotificationEventService.class);
    private final AuditService auditService = mock(AuditService.class);
    private final CaseCommentService service = new CaseCommentService(comments, cases, users, members,
            access, events, auditService);

    private TestCase prepareCase(String creator) {
        TestCase c = new TestCase();
        c.setId("C1");
        c.setWorkspaceId("W1");
        c.setReqId("P1");
        c.setTitle("登录校验");
        c.setCreatedByUserId(creator);
        when(cases.selectById("C1")).thenReturn(c);
        AppUser author = new AppUser();
        author.setId("U-author");
        author.setDisplayName("小孔");
        when(users.selectById("U-author")).thenReturn(author);
        return c;
    }

    @Test
    void mentionNotifiesWithCaseDeepLinkAndSkipsCreatorDuplicate() {
        prepareCase("U-creator");
        WorkspaceMember m = new WorkspaceMember();
        m.setUserId("U-dev");
        m.setDisplayName("阿周");
        when(members.selectByWorkspace("W1")).thenReturn(Collections.singletonList(m));

        service.create("U-author", "W1", "C1", "请 @阿周 看一下", Collections.singletonList("U-dev"));

        verify(events).notifyLinkedRef(eq("U-dev"), eq("W1"),
                eq(UserNotificationPreferenceService.TASK_COMMENT),
                eq("用例「登录校验」提到了你"), anyString(), eq("case"), eq("C1"), isNull(), eq("P1"));
        verify(events).notifyLinked(eq("U-creator"), eq("W1"),
                eq(UserNotificationPreferenceService.TASK_COMMENT),
                eq("用例「登录校验」有新评论"), anyString(), eq("case"), eq("C1"), eq("P1"));
        assertEquals(1, org.mockito.Mockito.mockingDetails(comments).getInvocations().stream()
                .filter(i -> "insert".equals(i.getMethod().getName())).count());
    }

    @Test
    void ownCommentDoesNotNotifySelf() {
        prepareCase("U-author");

        service.create("U-author", "W1", "C1", "自己记一下", null);

        verifyNoInteractions(events);
    }

    @Test
    void structuredMentionOutsideWorkspaceIsIgnored() {
        prepareCase("U-creator");
        when(members.selectByWorkspace("W1")).thenReturn(Collections.<WorkspaceMember>emptyList());

        service.create("U-author", "W1", "C1", "提一下", Collections.singletonList("U-outsider"));

        verify(events, never()).notifyLinked(eq("U-outsider"), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void onlyAuthorCanDeleteOwnComment() {
        TestCase c = prepareCase("U-creator");
        CaseComment row = new CaseComment();
        row.setId(7L);
        row.setWorkspaceId("W1");
        row.setCaseId("C1");
        row.setAuthorId("U-author");
        when(comments.selectById(7L)).thenReturn(row);

        assertThrows(AppException.class, () -> service.delete("U-other", "W1", 7L));
        verify(comments, never()).deleteById(7L);

        service.delete("U-author", "W1", 7L);
        verify(comments).deleteById(7L);
        verify(auditService).recordCurrent(eq("W1"), eq("comment_delete"), eq("test_case"),
                eq(c.getId()), eq("登录校验"), eq(true), anyString(), isNull());
    }

    @Test
    void listRejectsMissingCase() {
        when(cases.selectById("C404")).thenReturn(null);
        assertThrows(AppException.class, () -> service.list("W1", "U1", "C404", 0, 20));
    }
}

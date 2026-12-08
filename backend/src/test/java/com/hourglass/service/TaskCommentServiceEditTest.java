package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.entity.Task;
import com.hourglass.entity.TaskComment;
import com.hourglass.entity.TaskLog;
import com.hourglass.mapper.TaskCommentMapper;
import com.hourglass.mapper.TaskLogMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TaskCommentServiceEditTest {

    private final TaskCommentMapper comments = mock(TaskCommentMapper.class);
    private final TaskMapper tasks = mock(TaskMapper.class);
    private final TaskLogMapper logs = mock(TaskLogMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final AuditService audit = mock(AuditService.class);
    private final NotificationEventService events = mock(NotificationEventService.class);
    private final TaskCommentService service = new TaskCommentService(comments, tasks, logs,
            mock(UserMapper.class), mock(WorkspaceMemberMapper.class), events, access,
            mock(TaskWatchService.class), mock(AttachmentService.class), audit);

    @Test
    void authorEditsOwnCommentAndMarksEdited() {
        prepare("U-author", null);

        TaskComment result = service.update("U-author", "W1", 9L, "  修订后的结论  ");

        verify(comments).updateContent(eq(9L), eq("修订后的结论"), any(LocalDateTime.class));
        verify(logs).insert(any(TaskLog.class));
        verify(audit).recordCurrent(eq("W1"), eq("comment_edit"), eq("comment"), eq("9"),
                eq("任务标题"), eq(true), eq("编辑任务「任务标题」下的一条评论"), isNull());
        assertEquals("修订后的结论", result.getContent());
        assertNotNull(result.getEditedAt());
        /* 编辑不重复通知被提及人/负责人，避免改错别字也打扰 */
        verify(events, never()).notify(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any());
    }

    @Test
    void nonAuthorCannotEdit() {
        prepare("U-author", null);

        AppException ex = assertThrows(AppException.class,
                () -> service.update("U-other", "W1", 9L, "改一下"));

        assertEquals(403, ex.getCode());
        verify(comments, never()).updateContent(any(), anyString(), any());
    }

    @Test
    void editRejectedWhenProjectIsReadOnly() {
        prepare("U-author", null);
        doThrow(new AppException(403, "你对该项目只有查看权限"))
                .when(access).assertInteract("W1", "U-author", "P1");

        assertThrows(AppException.class, () -> service.update("U-author", "W1", 9L, "改一下"));
        verify(comments, never()).updateContent(any(), anyString(), any());
    }

    @Test
    void editRejectedWhenTaskIsInTrash() {
        prepare("U-author", LocalDateTime.now());

        assertThrows(AppException.class, () -> service.update("U-author", "W1", 9L, "改一下"));
        verify(comments, never()).updateContent(any(), anyString(), any());
    }

    @Test
    void blankContentIsRejected() {
        prepare("U-author", null);

        assertThrows(AppException.class, () -> service.update("U-author", "W1", 9L, "   "));
        verify(comments, never()).updateContent(any(), anyString(), any());
    }

    @Test
    void editIsCutAtSameUpperLimitAsCreate() {
        prepare("U-author", null);
        StringBuilder body = new StringBuilder();
        for (int i = 0; i < 2100; i++) {
            body.append('错');
        }

        service.update("U-author", "W1", 9L, body.toString());

        ArgumentCaptor<String> content = ArgumentCaptor.forClass(String.class);
        verify(comments).updateContent(eq(9L), content.capture(), any(LocalDateTime.class));
        assertEquals(TaskCommentService.MAX_LEN, content.getValue().length());
    }

    private void prepare(String commentAuthor, LocalDateTime deletedAt) {
        TaskComment comment = new TaskComment();
        comment.setId(9L);
        comment.setWorkspaceId("W1");
        comment.setAuthorId(commentAuthor);
        comment.setTaskId("K1");
        comment.setAuthorName("作者");
        comment.setContent("旧内容");
        when(comments.selectById(9L)).thenReturn(comment);

        Task task = new Task();
        task.setId("K1");
        task.setWorkspaceId("W1");
        task.setReqId("P1");
        task.setTitle("任务标题");
        task.setDeletedAt(deletedAt);
        when(tasks.selectById("K1")).thenReturn(task);
    }
}

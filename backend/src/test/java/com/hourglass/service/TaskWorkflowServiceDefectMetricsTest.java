package com.hourglass.service;

import com.hourglass.dto.TaskReopenCount;
import com.hourglass.mapper.SubtaskMapper;
import com.hourglass.mapper.TaskLogMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 缺陷重开度量：只统计可见项目，空范围不发查询。 */
class TaskWorkflowServiceDefectMetricsTest {

    private static final String USER = "u1";
    private static final String WS = "ws1";

    private final TaskLogMapper logMapper = mock(TaskLogMapper.class);
    private final ProjectAccessService projectAccess = mock(ProjectAccessService.class);
    private final TaskWorkflowService service = new TaskWorkflowService(
            mock(TaskMapper.class), logMapper, mock(SubtaskMapper.class),
            mock(TaskSupport.class), mock(TimeLogService.class), mock(TaskCompletionService.class),
            mock(TaskAuditLogger.class), mock(NotificationEventService.class),
            mock(TaskWatchService.class), projectAccess,
            mock(ColumnTransitionService.class), mock(WorkspaceService.class),
            mock(WorkspaceMemberMapper.class), mock(DeliveryScopeLock.class),
            mock(DemandCompletionService.class));

    @Test
    void countsOnlyVisibleProjectsAndSkipsUnknownIds() {
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(true);
        when(projectAccess.canView(WS, USER, "P2")).thenReturn(false);
        TaskReopenCount one = new TaskReopenCount();
        one.setTaskId("T1");
        one.setReopenCount(2);
        when(logMapper.selectBugReopenCounts(WS, Collections.singletonList("P1")))
                .thenReturn(Collections.singletonList(one));

        List<TaskReopenCount> rows = service.defectReopenCounts(USER, WS,
                Arrays.asList("P1", "P2", "", null));

        assertEquals(1, rows.size());
        assertEquals(2, rows.get(0).getReopenCount());
        verify(logMapper).selectBugReopenCounts(eq(WS), eq(Collections.singletonList("P1")));
    }

    @Test
    void returnsEmptyWithoutQueryWhenNothingVisible() {
        when(projectAccess.canView(WS, USER, "P1")).thenReturn(false);

        assertEquals(0, service.defectReopenCounts(USER, WS, Collections.singletonList("P1")).size());
        assertEquals(0, service.defectReopenCounts(USER, WS, null).size());
        assertEquals(0, service.defectReopenCounts(USER, WS, new ArrayList<String>()).size());
        verify(logMapper, never()).selectBugReopenCounts(eq(WS), anyList());
    }
}

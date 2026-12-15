package com.hourglass.service;

import com.hourglass.dto.BoardQuery;
import com.hourglass.dto.GanttResponse;
import com.hourglass.dto.PageResult;
import com.hourglass.entity.Task;
import com.hourglass.entity.TaskBaseline;
import com.hourglass.entity.TaskDependency;
import com.hourglass.mapper.GanttShareMapper;
import com.hourglass.mapper.TaskBaselineMapper;
import com.hourglass.mapper.TaskDependencyMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TimeLogMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 甘特依赖 / 基线分页与按页裁剪：空间数据量大时不再随第一页全量下发。 */
class GanttPaginationTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final TaskQueryService taskService = mock(TaskQueryService.class);
    private final TaskMapper taskMapper = mock(TaskMapper.class);
    private final TaskDependencyMapper dependencyMapper = mock(TaskDependencyMapper.class);
    private final TaskBaselineMapper baselineMapper = mock(TaskBaselineMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final GanttService service = new GanttService(taskService, taskMapper, dependencyMapper,
            baselineMapper, mock(GanttShareMapper.class), mock(TimeLogMapper.class), mock(UserMapper.class),
            mock(WorkspaceMapper.class), access, mock(PriorityService.class), mock(ActivityService.class));

    @Test
    void depsPagePaginatesAndClampsLimit() {
        when(access.viewerScope(WS, USER)).thenReturn(null);
        when(dependencyMapper.countVisibleByWorkspace(WS, null)).thenReturn(25);
        when(dependencyMapper.selectVisibleByWorkspacePage(WS, null, 20, 100))
                .thenReturn(Arrays.asList(dep("D21"), dep("D22"), dep("D23"), dep("D24"), dep("D25")));

        PageResult<TaskDependency> page = service.depsPage(WS, USER, 20, 999);

        assertEquals(25, page.getTotal());
        assertEquals(20, page.getOffset());
        assertEquals(100, page.getLimit(), "上限收敛到 MAX_LIMIT");
        assertEquals(5, page.getItems().size());
        assertFalse(page.isHasMore());

        when(dependencyMapper.countVisibleByWorkspace(WS, null)).thenReturn(3);
        PageResult<TaskDependency> beyond = service.depsPage(WS, USER, 10, 0);
        assertEquals(0, beyond.getItems().size());
        assertFalse(beyond.isHasMore());
        verify(dependencyMapper, never()).selectVisibleByWorkspacePage(WS, null, 10, 100);
    }

    @Test
    void baselinePagePaginatesWithTotalAndCapturedAt() {
        LocalDateTime captured = LocalDateTime.of(2026, 11, 10, 12, 0);
        when(access.viewerScope(WS, USER)).thenReturn(null);
        when(baselineMapper.countVisibleByWorkspace(WS, null)).thenReturn(2);
        when(baselineMapper.selectVisibleByWorkspacePage(WS, null, 0, 500))
                .thenReturn(Arrays.asList(baseline("T1"), baseline("T2")));
        when(baselineMapper.selectCapturedAt(WS)).thenReturn(captured);

        GanttResponse.BaselinePointMapHolder holder = service.baselinePage(WS, USER, 0, 9999);

        assertEquals(2, holder.getTotal());
        assertEquals(0, holder.getOffset());
        assertEquals(500, holder.getLimit(), "上限收敛到 BASELINE_MAX_LIMIT");
        assertEquals(2, holder.getBaseline().size());
        assertEquals(LocalDate.of(2026, 11, 1), holder.getBaseline().get("T1").getStartDate());
        assertEquals(captured, holder.getBaselineAt());
        assertFalse(holder.isHasMore());
    }

    @Test
    void ganttPageReturnsOnlyDepsAndBaselineForPageTasks() {
        Task t1 = task("T1");
        Task t2 = task("T2");
        List<String> pageIds = Arrays.asList("T1", "T2");
        when(access.viewerScope(WS, USER)).thenReturn(null);
        when(taskMapper.countGantt(eq(WS), any())).thenReturn(2);
        when(taskMapper.selectGantt(eq(WS), any(), eq(0), eq(100))).thenReturn(Arrays.asList(t1, t2));
        when(dependencyMapper.selectVisibleByWorkspaceForTasks(WS, null, pageIds))
                .thenReturn(Collections.singletonList(dep("D1")));
        when(baselineMapper.selectVisibleByWorkspaceForTasks(WS, null, pageIds))
                .thenReturn(Collections.singletonList(baseline("T1")));
        when(baselineMapper.selectCapturedAt(WS)).thenReturn(LocalDateTime.of(2026, 11, 10, 12, 0));
        when(taskMapper.countGanttUnscheduled(eq(WS), any())).thenReturn(0);
        when(taskMapper.selectGanttUnscheduled(eq(WS), any(), eq(100)))
                .thenReturn(Collections.<Task>emptyList());

        GanttResponse resp = service.gantt(WS, USER, new BoardQuery(), null, null, false, 0, 100);

        assertEquals(2, resp.getItems().size());
        assertEquals(1, resp.getDeps().size());
        assertEquals(1, resp.getBaseline().size());
        assertTrue(resp.getBaseline().containsKey("T1"));
        verify(dependencyMapper, never()).selectVisibleByWorkspace(WS, null);
        verify(baselineMapper, never()).selectVisibleByWorkspace(WS, null);
    }

    private TaskDependency dep(String id) {
        TaskDependency d = new TaskDependency();
        d.setId(id);
        d.setWorkspaceId(WS);
        return d;
    }

    private TaskBaseline baseline(String taskId) {
        TaskBaseline b = new TaskBaseline();
        b.setWorkspaceId(WS);
        b.setTaskId(taskId);
        b.setStartDate(LocalDate.of(2026, 11, 1));
        b.setDueDate(LocalDate.of(2026, 11, 5));
        return b;
    }

    private Task task(String id) {
        Task t = new Task();
        t.setId(id);
        t.setWorkspaceId(WS);
        t.setTitle(id);
        return t;
    }
}

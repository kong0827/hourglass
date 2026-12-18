package com.hourglass.service;

import com.hourglass.dto.MyDemandQuery;
import com.hourglass.entity.AppUser;
import com.hourglass.mapper.MyWorkMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MyWorkServiceCountsTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final TaskQueryService taskQuery = mock(TaskQueryService.class);
    private final MyWorkMapper myWorkMapper = mock(MyWorkMapper.class);
    private final ProjectAccessService projectAccess = mock(ProjectAccessService.class);
    private final UserMapper userMapper = mock(UserMapper.class);
    private final ReleasePrepService releasePrep = mock(ReleasePrepService.class);
    private final RequirementMapper requirementMapper = mock(RequirementMapper.class);
    private final RequirementDocMapper docMapper = mock(RequirementDocMapper.class);
    private final VersionTestService versionTestService = mock(VersionTestService.class);
    private final VersionWatchService versionWatch = mock(VersionWatchService.class);
    private final MyWorkService service = new MyWorkService(taskQuery, myWorkMapper, projectAccess,
            mock(WorkspaceMemberMapper.class), userMapper, releasePrep, requirementMapper, docMapper,
            versionTestService, versionWatch);

    @Test
    @SuppressWarnings("unchecked")
    void countsActiveWindowsAndDocFavorites() {
        AppUser me = new AppUser();
        me.setDisplayName("Kong");
        when(userMapper.selectById(USER)).thenReturn(me);
        when(projectAccess.roleOf(WS, USER)).thenReturn("owner");
        when(projectAccess.viewerScope(WS, USER)).thenReturn("V1");

        when(taskQuery.countMyWork(anyString(), any(), anyString(), anyBoolean(), anyBoolean()))
                .thenAnswer(inv -> taskCount((String) inv.getArgument(2)));
        when(taskQuery.countMyWork(anyString(), any(), anyString(), anyBoolean(), anyBoolean(), anyInt()))
                .thenAnswer(inv -> "watch".equals((String) inv.getArgument(2)) ? 5 : 4);

        when(myWorkMapper.countMyDemands(any(MyDemandQuery.class))).thenAnswer(inv -> {
            MyDemandQuery q = inv.getArgument(0);
            if ("review".equals(q.getView())) {
                return 4;
            }
            if (q.isNameOnlyCount()) {
                return 1;
            }
            boolean active = q.isActiveOnly();
            if ("created".equals(q.getView())) {
                return active ? 1 : 2;
            }
            return active ? 2 : 3;
        });
        when(releasePrep.countMyWatchedPlans(WS, USER)).thenReturn(1);
        when(myWorkMapper.countMyTestPlans(WS, USER)).thenReturn(5);
        when(myWorkMapper.countMyMilestones(WS, USER)).thenReturn(6);
        when(requirementMapper.countActive(eq(WS), any())).thenReturn(7);
        when(docMapper.countFavoriteVisible(eq(WS), any(), any(), anyBoolean(), any(), any(), eq(USER), anyBoolean()))
                .thenReturn(3);
        when(versionTestService.countMyPending(USER, WS)).thenReturn(2);

        Map<String, Object> res = service.counts(WS, USER, 30, 30);
        Map<String, Object> pending = (Map<String, Object>) res.get("pending");

        assertEquals(2, pending.get("testSubmissions"));
        assertEquals(3, pending.get("waiting"));
        assertEquals(3, res.get("watchedDocs"));
        assertEquals(9, res.get("watched"));
        assertEquals(3, res.get("watchedRecentClosed"));
        assertEquals(1, res.get("created"));
        assertEquals(1, res.get("createdRecentClosed"));
        assertEquals(2, res.get("createdTasks"));
        assertEquals(2, res.get("createdTasksRecentClosed"));
        assertEquals(7, res.get("projectCount"));
        assertEquals(true, res.get("reviewAvailable"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void countsUseSelectedWindows() {
        AppUser me = new AppUser();
        me.setDisplayName("Kong");
        when(userMapper.selectById(USER)).thenReturn(me);
        when(projectAccess.roleOf(WS, USER)).thenReturn("owner");
        when(projectAccess.viewerScope(WS, USER)).thenReturn("V1");

        when(taskQuery.countMyWork(anyString(), any(), anyString(), anyBoolean(), anyBoolean()))
                .thenAnswer(inv -> taskCount((String) inv.getArgument(2)));
        when(taskQuery.countMyWork(anyString(), any(), anyString(), anyBoolean(), anyBoolean(), anyInt()))
                .thenAnswer(inv -> {
                    String view = inv.getArgument(2);
                    int days = inv.getArgument(5);
                    if ("watch".equals(view)) return days == 0 ? 9 : 5;
                    return days == 7 ? 6 : 4;
                });
        when(myWorkMapper.countMyDemands(any(MyDemandQuery.class))).thenAnswer(inv -> {
            MyDemandQuery q = inv.getArgument(0);
            if ("review".equals(q.getView())) return 4;
            if (q.isNameOnlyCount()) return 1;
            boolean active = q.isActiveOnly();
            if ("created".equals(q.getView())) return active ? 1 : 2;
            if (active) return 2;
            return q.getRecentDays() == 0 ? 4 : 3;
        });
        when(releasePrep.countMyWatchedPlans(WS, USER)).thenReturn(1);
        when(myWorkMapper.countMyTestPlans(WS, USER)).thenReturn(5);
        when(myWorkMapper.countMyMilestones(WS, USER)).thenReturn(6);
        when(requirementMapper.countActive(eq(WS), any())).thenReturn(7);
        when(docMapper.countFavoriteVisible(eq(WS), any(), any(), anyBoolean(), any(), any(), eq(USER), anyBoolean()))
                .thenReturn(3);
        when(versionTestService.countMyPending(USER, WS)).thenReturn(2);

        /* 我发起=近 7 天，我关注=全部（0） */
        Map<String, Object> res = service.counts(WS, USER, 7, 0);

        ArgumentCaptor<Integer> days = ArgumentCaptor.forClass(Integer.class);
        verify(taskQuery, times(2)).countMyWork(anyString(), any(), anyString(), anyBoolean(),
                eq(false), days.capture());
        List<Integer> got = days.getAllValues();
        assertEquals(0, got.get(0));
        assertEquals(7, got.get(1));
        assertEquals(3, ((Map<String, Object>) res.get("pending")).get("waiting"));
        assertEquals(8, res.get("watchedRecentClosed"));
        assertEquals(1, res.get("createdRecentClosed"));
        assertEquals(4, res.get("createdTasksRecentClosed"));
    }

    private static int taskCount(String view) {
        if ("pending".equals(view)) return 2;
        if ("dev".equals(view) || "test".equals(view)) return 1;
        if ("watch".equals(view)) return 3;
        if ("created".equals(view)) return 2;
        if ("waiting".equals(view)) return 3;
        return 0;
    }
}

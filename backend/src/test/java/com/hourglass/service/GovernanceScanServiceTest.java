package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.GovernanceScanState;
import com.hourglass.entity.Workspace;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.GovernanceMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.DayOfWeek;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 关联治理周扫：默认开启、首次只排期、到期统计与通知、权限与计数可见性 */
class GovernanceScanServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final WorkspaceMapper workspaces = mock(WorkspaceMapper.class);
    private final WorkspaceMemberMapper members = mock(WorkspaceMemberMapper.class);
    private final GovernanceMapper governance = mock(GovernanceMapper.class);
    private final WorkspaceService workspaceService = mock(WorkspaceService.class);
    private final AppNotificationService inApp = mock(AppNotificationService.class);
    private final GovernanceScanService service = new GovernanceScanService(workspaces, members, governance,
            workspaceService, inApp);

    private static Workspace workspace(String type, String role) {
        Workspace ws = new Workspace();
        ws.setId(WS);
        ws.setType(type);
        ws.setMyRole(role);
        return ws;
    }

    private static WorkspaceMember member(String userId, String role) {
        WorkspaceMember m = new WorkspaceMember();
        m.setWorkspaceId(WS);
        m.setUserId(userId);
        m.setRole(role);
        return m;
    }

    @Test
    void nextMondayKeepsTodayBeforeNineAndRollsAfter() {
        LocalDateTime mondayEight = LocalDateTime.of(2026, 11, 30, 8, 0);
        LocalDateTime sameDay = GovernanceScanService.nextMonday(mondayEight);
        assertEquals(DayOfWeek.MONDAY, sameDay.getDayOfWeek());
        assertEquals(9, sameDay.getHour());
        assertEquals(0, sameDay.getMinute());

        LocalDateTime mondayTen = LocalDateTime.of(2026, 11, 30, 10, 0);
        LocalDateTime nextWeek = GovernanceScanService.nextMonday(mondayTen);
        assertEquals(mondayTen.toLocalDate().plusWeeks(1), nextWeek.toLocalDate());
        assertEquals(9, nextWeek.getHour());
    }

    @Test
    void stateDefaultsEnabledButHidesCountsFromNonManagers() {
        Workspace ws = workspace("team", null);
        ws.setGovScanLastCounts("{\"task_unlinked\":12}");
        when(workspaces.selectById(WS)).thenReturn(ws);
        when(workspaceService.requireMember(USER, WS)).thenReturn(workspace("team", "member"));

        GovernanceScanState s = service.state(USER, WS);

        assertTrue(s.isEnabled());
        assertFalse(s.isCanManage());
        assertTrue(s.getLastCounts().isEmpty());
        assertNull(s.getNextRunAt());
    }

    @Test
    void stateShowsCountsToManagers() {
        Workspace ws = workspace("team", null);
        ws.setGovScanEnabled(false);
        ws.setGovScanNextAt(LocalDateTime.of(2026, 12, 7, 9, 0));
        ws.setGovScanLastCounts("{\"task_unlinked\":3,\"demand_no_doc\":2}");
        when(workspaces.selectById(WS)).thenReturn(ws);
        when(workspaceService.requireMember(USER, WS)).thenReturn(workspace("team", "owner"));

        GovernanceScanState s = service.state(USER, WS);

        assertFalse(s.isEnabled());
        assertTrue(s.isCanManage());
        assertEquals(3, s.getLastCounts().get(GovernanceService.KIND_TASK_UNLINKED));
        assertEquals(2, s.getLastCounts().get(GovernanceService.KIND_DEMAND_NO_DOC));
        assertEquals("2026-12-07 09:00", s.getNextRunAt());
    }

    @Test
    void toggleRequiresManagerAndSchedulesNextMonday() {
        when(workspaceService.requireManager(USER, WS)).thenReturn(workspace("team", "admin"));
        when(workspaceService.requireMember(USER, WS)).thenReturn(workspace("team", "admin"));
        when(workspaces.selectById(WS)).thenReturn(workspace("team", "admin"));

        service.setEnabled(USER, WS, true);

        ArgumentCaptor<LocalDateTime> next = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(workspaces).updateGovScan(eq(WS), eq(true), next.capture());
        assertEquals(DayOfWeek.MONDAY, next.getValue().getDayOfWeek());
        assertTrue(next.getValue().isAfter(LocalDateTime.now()));

        verify(workspaceService).requireManager(USER, WS);
    }

    @Test
    void toggleRejectsNonManagerBeforeWriting() {
        when(workspaceService.requireManager(USER, WS)).thenThrow(new AppException(403, "仅空间主或管理员可执行该操作"));

        assertEquals(403, assertThrows(AppException.class, () -> service.setEnabled(USER, WS, true)).getCode());
        verify(workspaces, never()).updateGovScan(anyString(), eq(true), any());
    }

    @Test
    void firstDueScanOnlySchedulesWithoutCountingOrNotifying() {
        Workspace ws = workspace("team", null);
        ws.setGovScanEnabled(true);
        when(workspaces.selectDueGovScans(any(), eq(5))).thenReturn(Collections.singletonList(WS));
        when(workspaces.selectById(WS)).thenReturn(ws);

        service.runDue();

        verify(workspaces).claimGovScan(eq(WS), any(), any());
        verify(workspaces, never()).finishGovScan(anyString(), any(), anyString(), any());
        verify(governance, never()).countUnlinkedTasks(anyString(), any(), any(), any(), eq(false));
        verify(inApp, never()).pushImmediate(anyString(), anyString(), anyString(), anyString(), anyString(), any());
    }

    @Test
    void dueScanPersistsCountsAndNotifiesManagersOnly() {
        Workspace ws = workspace("team", null);
        ws.setGovScanEnabled(true);
        ws.setGovScanNextAt(LocalDateTime.now().minusMinutes(1));
        when(workspaces.selectDueGovScans(any(), eq(5))).thenReturn(Collections.singletonList(WS));
        when(workspaces.selectById(WS)).thenReturn(ws);
        when(workspaces.claimGovScan(eq(WS), any(), any())).thenReturn(1);
        when(governance.countUnlinkedTasks(WS, null, null, null, false)).thenReturn(12);
        when(governance.countDemandsWithoutTask(WS, null, null, null, false)).thenReturn(3);
        when(governance.countDemandsWithoutDoc(WS, null, null, null, false)).thenReturn(2);
        when(members.selectByWorkspace(WS)).thenReturn(Arrays.asList(
                member("OWNER", "owner"), member("ADMIN", "admin"), member("MEMBER", "member")));

        service.runDue();

        ArgumentCaptor<String> counts = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<LocalDateTime> next = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(workspaces).finishGovScan(eq(WS), any(), counts.capture(), next.capture());
        assertTrue(counts.getValue().contains("\"task_unlinked\":12"));
        assertEquals(DayOfWeek.MONDAY, next.getValue().getDayOfWeek());

        verify(inApp).pushImmediate(eq("OWNER"), eq(WS), eq("governance_scan"), anyString(), anyString(),
                isNull(), eq("governance"), eq(WS));
        verify(inApp).pushImmediate(eq("ADMIN"), eq(WS), eq("governance_scan"), anyString(), anyString(),
                isNull(), eq("governance"), eq(WS));
        verify(inApp, never()).pushImmediate(eq("MEMBER"), anyString(), anyString(), anyString(), anyString(),
                isNull(), anyString(), anyString());
    }

    @Test
    void personalWorkspaceSkipsNotificationButStillRecordsScan() {
        Workspace ws = workspace("personal", null);
        ws.setGovScanEnabled(true);
        ws.setGovScanNextAt(LocalDateTime.now().minusMinutes(1));
        when(workspaces.selectDueGovScans(any(), eq(5))).thenReturn(Collections.singletonList(WS));
        when(workspaces.selectById(WS)).thenReturn(ws);
        when(workspaces.claimGovScan(eq(WS), any(), any())).thenReturn(1);
        when(governance.countUnlinkedTasks(WS, null, null, null, false)).thenReturn(2);
        when(governance.countDemandsWithoutTask(WS, null, null, null, false)).thenReturn(0);
        when(governance.countDemandsWithoutDoc(WS, null, null, null, false)).thenReturn(0);
        when(members.selectByWorkspace(WS)).thenReturn(Collections.singletonList(member("OWNER", "owner")));

        service.runDue();

        verify(workspaces).finishGovScan(eq(WS), any(), anyString(), any());
        verify(inApp, never()).pushImmediate(anyString(), anyString(), anyString(), anyString(), anyString(), any());
    }

    @Test
    void runNowRecordsCountsWithoutNotifying() {
        Workspace ws = workspace("team", "owner");
        ws.setGovScanEnabled(true);
        Workspace updated = workspace("team", "owner");
        updated.setGovScanEnabled(true);
        updated.setGovScanLastAt(LocalDateTime.of(2026, 12, 3, 9, 0));
        updated.setGovScanLastCounts("{\"task_unlinked\":5,\"demand_no_doc\":1}");
        when(workspaceService.requireManager(USER, WS)).thenReturn(ws);
        when(workspaceService.requireMember(USER, WS)).thenReturn(ws);
        when(workspaces.selectById(WS)).thenReturn(ws, updated);
        when(governance.countUnlinkedTasks(WS, null, null, null, false)).thenReturn(5);
        when(governance.countDemandsWithoutTask(WS, null, null, null, false)).thenReturn(0);
        when(governance.countDemandsWithoutDoc(WS, null, null, null, false)).thenReturn(1);

        GovernanceScanState s = service.runNow(USER, WS);

        assertEquals(5, s.getLastCounts().get(GovernanceService.KIND_TASK_UNLINKED));
        verify(workspaces).finishGovScan(eq(WS), any(), anyString(), any());
        verify(inApp, never()).pushImmediate(anyString(), anyString(), anyString(), anyString(), anyString(), any());
    }
}

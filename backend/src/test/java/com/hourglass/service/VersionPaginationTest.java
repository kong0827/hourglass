package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.dto.CrossProjectVersionRow;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReleasePlanOptionRow;
import com.hourglass.dto.ReleasePlanRow;
import com.hourglass.dto.ReqDocView;
import com.hourglass.dto.VersionMemberView;
import com.hourglass.dto.VersionMembersResponse;
import com.hourglass.dto.VersionOptionView;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.entity.VersionRelease;
import com.hourglass.entity.VersionReleasePlan;
import com.hourglass.mapper.AppNotificationMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.ReleaseMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskLogMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.TestCaseTaskMapper;
import com.hourglass.mapper.TestPlanCaseMapper;
import com.hourglass.mapper.TestPlanMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.VersionMemberMapper;
import com.hourglass.mapper.VersionTaskMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 批 2 版本/发布域分页：offset/limit 归一、COUNT 与明细分页、hasMore 与空页语义。 */
class VersionPaginationTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    /* ---------------- ProjectVersionService ---------------- */

    private final ProjectVersionMapper versions = mock(ProjectVersionMapper.class);
    private final VersionTaskMapper versionTasks = mock(VersionTaskMapper.class);
    private final TaskMapper tasks = mock(TaskMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final ReleasePermissionService permissions = mock(ReleasePermissionService.class);
    private final com.hourglass.mapper.VersionProjectMapper versionProjects =
            mock(com.hourglass.mapper.VersionProjectMapper.class);
    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final TaskPublicationService publications = mock(TaskPublicationService.class);
    private final ProjectVersionService versionsService = new ProjectVersionService(versions, versionTasks, tasks,
            reqs, access, mock(DeliveryScopeLock.class), permissions, mock(ReleaseMapper.class),
            mock(VersionReleaseService.class), mock(DeletionTraceService.class),
            mock(com.hourglass.mapper.VersionCommitmentMapper.class), versionProjects,
            mock(com.hourglass.mapper.DeliveryNoteMapper.class),
            mock(com.hourglass.mapper.ProjectMilestoneMapper.class));

    {
        ReflectionTestUtils.setField(versionsService, "docMapper", docs);
        ReflectionTestUtils.setField(versionsService, "publications", publications);
        ReflectionTestUtils.setField(versionsService, "versionWatchMapper", null);
    }

    private void projectExists() {
        Requirement project = new Requirement();
        project.setId("R1");
        project.setWorkspaceId(WS);
        project.setName("项目一");
        when(reqs.selectById("R1")).thenReturn(project);
    }

    private ProjectVersion version(String id, String reqId, String status) {
        ProjectVersion v = new ProjectVersion();
        v.setId(id);
        v.setWorkspaceId(WS);
        v.setReqId(reqId);
        v.setName(id);
        v.setStatus(status);
        return v;
    }

    private Task task(String id, String reqId) {
        Task t = new Task();
        t.setId(id);
        t.setWorkspaceId(WS);
        t.setReqId(reqId);
        t.setTitle(id);
        return t;
    }

    @Test
    void versionPageClampsPagingAndSkipsQueriesOnOutOfRangeOffset() {
        projectExists();
        when(versions.selectByReq(WS, "R1")).thenReturn(Arrays.asList(
                version("V1", "R1", "active"), version("V2", "R1", "active"),
                version("V3", "R1", "planned")));
        when(versionTasks.selectOptionsByReq(eq(WS), eq("R1"), any(), any(), anyBoolean()))
                .thenReturn(Collections.<Task>emptyList());
        when(versionProjects.selectCoverageViews(eq(WS), anyList())).thenReturn(Collections.emptyList());

        PageResult<ProjectVersion> page = versionsService.page(WS, "R1", USER, false, -5, 500);

        assertEquals(3, page.getTotal());
        assertEquals(0, page.getOffset());
        assertEquals(100, page.getLimit());
        assertEquals(3, page.getItems().size());
        assertFalse(page.isHasMore());

        org.mockito.Mockito.clearInvocations(versionTasks);
        PageResult<ProjectVersion> beyond = versionsService.page(WS, "R1", USER, false, 10, null);

        assertEquals(3, beyond.getTotal());
        assertEquals(10, beyond.getOffset());
        assertEquals(20, beyond.getLimit());
        assertTrue(beyond.getItems().isEmpty());
        assertFalse(beyond.isHasMore());
        verify(versionTasks, never()).selectOptionsByReq(anyString(), anyString(), any(), any(), anyBoolean());
    }

    @Test
    void versionPageSlicesSortedRowsAndReportsHasMore() {
        projectExists();
        when(versions.selectByReq(WS, "R1")).thenReturn(Arrays.asList(
                version("V1", "R1", "active"), version("V2", "R1", "active"),
                version("V3", "R1", "planned")));
        when(versionTasks.selectOptionsByReq(eq(WS), eq("R1"), any(), any(), anyBoolean()))
                .thenReturn(Collections.<Task>emptyList());
        when(versionProjects.selectCoverageViews(eq(WS), anyList())).thenReturn(Collections.emptyList());

        PageResult<ProjectVersion> page = versionsService.page(WS, "R1", USER, false, 0, 2);

        assertEquals(3, page.getTotal());
        assertEquals(2, page.getItems().size());
        assertTrue(page.isHasMore());
        verify(access, org.mockito.Mockito.atLeastOnce()).assertView(WS, USER, "R1");
    }

    @Test
    void versionOptionsPageFiltersVisibleProjectsBeforeCountingAndMasksHiddenHost() {
        when(access.canView(WS, USER, "R1")).thenReturn(true);
        when(access.canView(WS, USER, "R2")).thenReturn(false);
        when(access.canView(WS, USER, "R9")).thenReturn(false);
        VersionOptionView own = new VersionOptionView();
        own.setId("V1");
        own.setReqId("R1");
        own.setReqName("项目一");
        VersionOptionView covering = new VersionOptionView();
        covering.setId("V2");
        covering.setReqId("R9");
        covering.setReqName("隐藏项目");
        when(versions.countOptionsByProjects(WS, Collections.singletonList("R1"))).thenReturn(1);
        when(versions.selectOptionsByProjectsPage(WS, Collections.singletonList("R1"), 0, 100))
                .thenReturn(new ArrayList<VersionOptionView>(Arrays.asList(own, covering)));

        PageResult<VersionOptionView> page = versionsService.optionsPage(WS, USER,
                Arrays.asList("R1", "R2", "R9", "R1", " "), 0, 500);

        assertEquals(1, page.getTotal());
        assertEquals(100, page.getLimit());
        assertEquals(2, page.getItems().size());
        assertEquals("项目一", own.getReqName());
        assertNull(covering.getReqName());

        assertTrue(versionsService.optionsPage(WS, USER, Collections.<String>emptyList(), 0, 10).getItems().isEmpty());
    }

    @Test
    void taskOptionsPageSeparatesCountAndSkipsPageQueryWhenEmpty() {
        projectExists();
        when(versionTasks.countOptionsByReq(WS, "R1")).thenReturn(0);

        PageResult<Task> empty = versionsService.taskOptionsPage(WS, "R1", USER, 0, 20);

        assertEquals(0, empty.getTotal());
        assertTrue(empty.getItems().isEmpty());
        verify(versionTasks, never()).selectOptionsByReqPage(anyString(), anyString(), any(), any(),
                anyBoolean(), eq(0), eq(20));

        when(versionTasks.countOptionsByReq(WS, "R1")).thenReturn(5);
        Task t1 = task("T1", "R1");
        Task t2 = task("T2", "R1");
        when(versionTasks.selectOptionsByReqPage(eq(WS), eq("R1"), eq(USER), any(), anyBoolean(), eq(2), eq(2)))
                .thenReturn(new ArrayList<Task>(Arrays.asList(t1, t2)));

        PageResult<Task> page = versionsService.taskOptionsPage(WS, "R1", USER, 2, 2);

        assertEquals(5, page.getTotal());
        assertEquals(2, page.getItems().size());
        assertTrue(page.isHasMore());
        verify(publications).enrichTasks(eq(WS), anyList());
    }

    @Test
    void taskOptionsForProjectsPageFiltersProjectsThenPages() {
        projectExists();
        when(access.canView(WS, USER, "R1")).thenReturn(true);
        when(access.canView(WS, USER, "R2")).thenReturn(false);
        when(versionTasks.countOptionsByProjects(WS, Collections.singletonList("R1"))).thenReturn(3);
        Task t1 = task("T1", "R1");
        when(versionTasks.selectOptionsByProjectsPage(eq(WS), eq(Collections.singletonList("R1")), eq(USER),
                any(), anyBoolean(), eq(0), eq(1))).thenReturn(new ArrayList<Task>(Collections.singletonList(t1)));

        PageResult<Task> page = versionsService.taskOptionsForProjectsPage(WS, "R1",
                Arrays.asList("R1", "R2"), USER, 0, 1);

        assertEquals(3, page.getTotal());
        assertEquals(1, page.getItems().size());
        assertTrue(page.isHasMore());

        when(access.canView(WS, USER, "R3")).thenReturn(false);
        PageResult<Task> hidden = versionsService.taskOptionsForProjectsPage(WS, "R1",
                Collections.singletonList("R3"), USER, 0, 10);
        assertTrue(hidden.getItems().isEmpty());
        assertEquals(0, hidden.getTotal());
    }

    @Test
    void taskOptionsForVersionPageScopesVisibleProjectsAndHonorsOffset() {
        ProjectVersion v = version("V1", "R1", "active");
        when(versions.selectById("V1")).thenReturn(v);
        when(versionProjects.selectProjectIds(WS, "V1")).thenReturn(Arrays.asList("R1", "R2"));
        when(access.canView(WS, USER, "R2")).thenReturn(false);
        when(versionTasks.countOptionsByVersion(WS, "V1", Collections.singletonList("R1"))).thenReturn(1);
        Task t1 = task("T1", "R1");
        when(versionTasks.selectOptionsByVersionPage(eq(WS), eq("V1"), eq(USER), any(), anyBoolean(),
                eq(Collections.singletonList("R1")), eq(0), eq(20)))
                .thenReturn(new ArrayList<Task>(Collections.singletonList(t1)));

        PageResult<Task> page = versionsService.taskOptionsForVersionPage(WS, "V1", USER, 0, 20);

        assertEquals(1, page.getTotal());
        assertSame(t1, page.getItems().get(0));
        assertFalse(page.isHasMore());

        PageResult<Task> beyond = versionsService.taskOptionsForVersionPage(WS, "V1", USER, 1, 20);
        assertTrue(beyond.getItems().isEmpty());
        assertEquals(1, beyond.getTotal());
    }

    @Test
    void docsForVersionPageSeparatesCountAndPageQuery() {
        ProjectVersion v = version("V1", "C1", "active");
        when(versions.selectById("V1")).thenReturn(v);
        when(versionProjects.selectProjectIds(WS, "V1")).thenReturn(Arrays.asList("C1", "R2"));
        when(access.canViewAny(WS, USER, Arrays.asList("C1", "R2"))).thenReturn(true);
        when(access.canView(WS, USER, "R2")).thenReturn(true);
        when(docs.selectByVersionDocProjectIds(eq(WS), eq("V1"), eq("C1"), any(), eq(USER), anyBoolean()))
                .thenReturn(Collections.singletonList("R2"));
        when(docs.countByVersion(eq(WS), eq("V1"), eq("C1"), any(), eq(USER), anyBoolean(),
                eq(Arrays.asList("C1", "R2")))).thenReturn(3);
        ReqDocView d = new ReqDocView();
        d.setId("D1");
        d.setReqId("R2");
        when(docs.selectByVersionPage(eq(WS), eq("V1"), eq("C1"), any(), eq(USER), anyBoolean(),
                eq(Arrays.asList("C1", "R2")), eq(2), eq(1)))
                .thenReturn(new ArrayList<ReqDocView>(Collections.singletonList(d)));

        PageResult<ReqDocView> page = versionsService.docsForVersionPage(WS, "V1", USER, 2, 1);

        assertEquals(3, page.getTotal());
        assertEquals(1, page.getItems().size());
        assertFalse(page.isHasMore());
        verify(docs).selectByVersionPage(eq(WS), eq("V1"), eq("C1"), any(), eq(USER), anyBoolean(),
                eq(Arrays.asList("C1", "R2")), eq(2), eq(1));

        when(docs.countByVersion(eq(WS), eq("V1"), eq("C1"), any(), eq(USER), anyBoolean(),
                eq(Arrays.asList("C1", "R2")))).thenReturn(0);
        PageResult<ReqDocView> empty = versionsService.docsForVersionPage(WS, "V1", USER, 0, 20);
        assertEquals(0, empty.getTotal());
        assertTrue(empty.getItems().isEmpty());
    }

    /* ---------------- VersionPhaseService ---------------- */

    private final ProjectVersionService phaseVersions = mock(ProjectVersionService.class);

    private VersionPhaseService phaseService() {
        VersionPhaseService service = new VersionPhaseService(versions, versionTasks, reqs,
                mock(DemandMapper.class), mock(com.hourglass.mapper.TimeLogMapper.class), mock(UserMapper.class),
                access, mock(com.hourglass.mapper.DevBranchMapper.class), permissions,
                mock(ReleaseMapper.class), mock(com.hourglass.mapper.VersionCommitmentMapper.class));
        ReflectionTestUtils.setField(service, "versionProjects", versionProjects);
        return service;
    }

    @Test
    void crossProjectVersionsPageExcludesHiddenAtSqlAndPaginates() {
        org.mockito.Mockito.when(access.hiddenProjectIds(WS, USER))
                .thenReturn(Collections.singleton("H1"));
        when(versions.countCrossProjectRows(WS, null, Collections.singletonList("H1"))).thenReturn(2);
        CrossProjectVersionRow row = new CrossProjectVersionRow();
        row.setVersionId("V1");
        row.setReqId("R1");
        row.setVersionStatus("active");
        when(versions.selectCrossProjectRowsPage(WS, null, Collections.singletonList("H1"), 1, 1))
                .thenReturn(new ArrayList<CrossProjectVersionRow>(Collections.singletonList(row)));
        when(versionProjects.selectCoverageViews(eq(WS), anyList())).thenReturn(Collections.emptyList());

        PageResult<CrossProjectVersionRow> page = phaseService().crossProjectVersionsPage(WS, USER, null, 1, 1);

        assertEquals(2, page.getTotal());
        assertEquals(1, page.getItems().size());
        assertFalse(page.isHasMore());
        assertSame(row, page.getItems().get(0));
        verify(versions).countCrossProjectRows(WS, null, Collections.singletonList("H1"));

        when(versions.countCrossProjectRows(WS, "S1", Collections.singletonList("H1"))).thenReturn(2);
        when(versions.selectCrossProjectRowsBySetPage(WS, "S1", Collections.singletonList("H1"), 0, 20))
                .thenReturn(new ArrayList<CrossProjectVersionRow>());
        PageResult<CrossProjectVersionRow> empty = phaseService()
                .crossProjectVersionsPage(WS, USER, "S1", -1, 20);
        assertEquals(2, empty.getTotal());
        assertEquals(0, empty.getOffset());
        assertEquals(20, empty.getLimit());
        assertTrue(empty.getItems().isEmpty());
        assertTrue(empty.isHasMore());
        verify(versions).countCrossProjectRows(WS, "S1", Collections.singletonList("H1"));
    }

    /* ---------------- VersionReleaseService ---------------- */

    private final ReleaseMapper releaseMapper = mock(ReleaseMapper.class);
    private final VersionReleaseService releaseService = new VersionReleaseService(releaseMapper, versions,
            reqs, mock(DemandMapper.class), mock(UserMapper.class), versionTasks,
            mock(WorkspaceMemberMapper.class), mock(DeliveryScopeLock.class), permissions, access,
            mock(TaskPublicationService.class), mock(NotificationEventService.class),
            new ObjectMapper().findAndRegisterModules(), mock(PlatformTransactionManager.class),
            mock(NumberSeqService.class), mock(TestPlanCaseMapper.class), mock(TestCaseTaskMapper.class),
            mock(TestCaseMapper.class), mock(TestPlanMapper.class), mock(AuditService.class),
            mock(WorkActivityService.class), mock(TaskLogMapper.class), mock(CaseSetService.class),
            mock(DemandCompletionService.class), mock(ReleasePrepService.class),
            mock(AutomationSettingsService.class), mock(ReportService.class), mock(DemandService.class));

    private void releaseVersionReady() {
        ProjectVersion v = version("V1", "P1", "active");
        when(versions.selectById("V1")).thenReturn(v);
        when(versionProjects.selectProjectIds(WS, "V1")).thenReturn(null);
    }

    @Test
    void plansPageClampsLimitsAndSkipsHydrationOnEmptyPage() {
        releaseVersionReady();
        when(releaseMapper.countPlans(WS, "V1")).thenReturn(0);

        PageResult<VersionReleasePlan> page = releaseService.plansPage(USER, WS, "V1", -3, 999);

        assertEquals(0, page.getTotal());
        assertEquals(0, page.getOffset());
        assertEquals(100, page.getLimit());
        assertTrue(page.getItems().isEmpty());
        verify(releaseMapper, never()).selectPlansPage(anyString(), anyString(), eq(0), eq(100));

        when(releaseMapper.countPlans(WS, "V1")).thenReturn(3);
        VersionReleasePlan plan = new VersionReleasePlan();
        plan.setId("PL1");
        when(releaseMapper.selectPlansPage(WS, "V1", 0, 2))
                .thenReturn(new ArrayList<VersionReleasePlan>(Collections.singletonList(plan)));
        when(releaseMapper.selectPlannedTaskIds(WS, "PL1")).thenReturn(Collections.<String>emptyList());
        when(releaseMapper.selectPlanVersions(WS, "PL1")).thenReturn(Collections.emptyList());

        PageResult<VersionReleasePlan> first = releaseService.plansPage(USER, WS, "V1", 0, 2);

        assertEquals(3, first.getTotal());
        assertTrue(first.isHasMore());
        assertEquals(1, first.getItems().size());
        assertEquals(0, first.getItems().get(0).getVersionCount());
    }

    @Test
    void planOptionsPageFiltersManageableProjectsBeforeCount() {
        when(releaseMapper.selectPlanVersionOptionProjects(WS)).thenReturn(Arrays.asList("P1", "P2", "P3"));
        when(permissions.canManageRelease(USER, WS, "P1")).thenReturn(true);
        when(permissions.canManageRelease(USER, WS, "P2")).thenReturn(false);
        when(permissions.canManageRelease(USER, WS, "P3")).thenReturn(true);
        when(releaseMapper.countPlanVersionOptions(WS, Arrays.asList("P1", "P3"))).thenReturn(4);
        ReleasePlanOptionRow row = new ReleasePlanOptionRow();
        row.setReqId("P1");
        when(releaseMapper.selectPlanVersionOptionsPage(WS, Arrays.asList("P1", "P3"), 1, 2))
                .thenReturn(new ArrayList<ReleasePlanOptionRow>(Collections.singletonList(row)));

        PageResult<ReleasePlanOptionRow> page = releaseService.planOptionsPage(USER, WS, 1, 2);

        assertEquals(4, page.getTotal());
        assertEquals(1, page.getItems().size());
        assertTrue(page.isHasMore());

        when(releaseMapper.selectPlanVersionOptionProjects(WS)).thenReturn(Collections.singletonList("P2"));
        PageResult<ReleasePlanOptionRow> none = releaseService.planOptionsPage(USER, WS, 0, 20);
        assertEquals(0, none.getTotal());
        assertTrue(none.getItems().isEmpty());
    }

    @Test
    void planTaskOptionsPageRejectsTooManyVersionsAndPagesTasks() {
        List<String> tooMany = new ArrayList<String>();
        for (int i = 0; i < 51; i++) tooMany.add("V" + i);
        assertEquals(400, assertThrows(AppException.class,
                () -> releaseService.planTaskOptionsPage(USER, WS, tooMany, 0, 20)).getCode());

        releaseVersionReady();
        Requirement project = new Requirement();
        project.setId("P1");
        project.setWorkspaceId(WS);
        project.setName("项目一");
        when(reqs.selectById("P1")).thenReturn(project);
        when(releaseMapper.countScopeForVersions(WS, Collections.singletonList("V1"))).thenReturn(0);

        PageResult<Task> empty = releaseService.planTaskOptionsPage(USER, WS,
                Collections.singletonList("V1"), 0, 20);
        assertEquals(0, empty.getTotal());
        assertTrue(empty.getItems().isEmpty());
        verify(releaseMapper, never()).selectScopeForVersionsPage(anyString(), anyList(), eq(0), eq(20));

        when(releaseMapper.countScopeForVersions(WS, Collections.singletonList("V1"))).thenReturn(3);
        Task t1 = task("T1", "P1");
        when(releaseMapper.selectScopeForVersionsPage(WS, Collections.singletonList("V1"), 1, 1))
                .thenReturn(new ArrayList<Task>(Collections.singletonList(t1)));

        PageResult<Task> page = releaseService.planTaskOptionsPage(USER, WS,
                Collections.singletonList("V1"), 1, 1);

        assertEquals(3, page.getTotal());
        assertEquals(1, page.getItems().size());
        assertTrue(page.isHasMore());
        assertEquals("项目一", page.getItems().get(0).getReqName());
    }

    @Test
    void planSchedulePageSeparatesCountAndHonorsFilters() {
        when(access.viewerScope(WS, USER)).thenReturn("U1");
        when(releaseMapper.countPlanSchedule(WS, null, null, null, null,
                Arrays.asList("draft", "ready"), "U1")).thenReturn(0);

        PageResult<ReleasePlanRow> empty = releaseService.planSchedulePage(USER, WS,
                null, null, null, null, "open", -1, 200);

        assertEquals(0, empty.getTotal());
        assertEquals(0, empty.getOffset());
        assertEquals(100, empty.getLimit());
        assertTrue(empty.getItems().isEmpty());
        verify(releaseMapper, never()).selectPlanSchedulePage(anyString(), any(), any(), any(), any(), any(),
                any(), eq(0), eq(100));

        assertEquals(400, assertThrows(AppException.class, () -> releaseService.planSchedulePage(USER, WS,
                "2026-12-31", "2026-11-01", null, null, null, 0, 20)).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> releaseService.planSchedulePage(USER, WS,
                null, null, null, "prod", null, 0, 20)).getCode());

        when(releaseMapper.countPlanSchedule(WS, null, null, "P1", "production",
                Arrays.asList("draft", "ready"), "U1")).thenReturn(2);
        ReleasePlanRow row = new ReleasePlanRow();
        row.setId("PL1");
        row.setStatus("draft");
        row.setVersionId("V1");
        row.setReqId("P1");
        when(releaseMapper.selectPlanSchedulePage(WS, null, null, "P1", "production",
                Arrays.asList("draft", "ready"), "U1", 0, 1))
                .thenReturn(new ArrayList<ReleasePlanRow>(Collections.singletonList(row)));
        when(releaseMapper.selectWatchedPlanIds(WS, USER)).thenReturn(Collections.<String>emptyList());

        PageResult<ReleasePlanRow> page = releaseService.planSchedulePage(USER, WS,
                null, null, "P1", "production", "open", 0, 1);

        assertEquals(2, page.getTotal());
        assertTrue(page.isHasMore());
        verify(access).assertView(WS, USER, "P1");
    }

    @Test
    void recordsPageHandlesKeyLookupAndPagedList() {
        releaseVersionReady();
        when(releaseMapper.selectByKey(WS, "V1", "miss")).thenReturn(null);

        PageResult<VersionRelease> missing = releaseService.recordsPage(USER, WS, "V1", "miss", 0, 20);
        assertEquals(0, missing.getTotal());
        assertTrue(missing.getItems().isEmpty());

        VersionRelease record = new VersionRelease();
        record.setId("REL1");
        when(releaseMapper.selectByKey(WS, "V1", "hit")).thenReturn(record);
        when(releaseMapper.selectItems(WS, "REL1")).thenReturn(Collections.emptyList());

        PageResult<VersionRelease> hit = releaseService.recordsPage(USER, WS, "V1", "hit", 0, 20);
        assertEquals(1, hit.getTotal());
        assertEquals(1, hit.getItems().size());
        assertFalse(hit.isHasMore());

        PageResult<VersionRelease> hitBeyond = releaseService.recordsPage(USER, WS, "V1", "hit", 1, 20);
        assertTrue(hitBeyond.getItems().isEmpty());
        assertEquals(1, hitBeyond.getTotal());

        when(releaseMapper.countRecords(WS, "V1")).thenReturn(5);
        VersionRelease r1 = new VersionRelease();
        r1.setId("REL1");
        VersionRelease r2 = new VersionRelease();
        r2.setId("REL2");
        when(releaseMapper.selectRecordsPage(WS, "V1", 2, 2))
                .thenReturn(new ArrayList<VersionRelease>(Arrays.asList(r1, r2)));
        when(releaseMapper.selectItems(eq(WS), anyString())).thenReturn(Collections.emptyList());

        PageResult<VersionRelease> page = releaseService.recordsPage(USER, WS, "V1", null, 2, 2);

        assertEquals(5, page.getTotal());
        assertEquals(2, page.getItems().size());
        assertTrue(page.isHasMore());

        when(releaseMapper.countRecords(WS, "V1")).thenReturn(0);
        PageResult<VersionRelease> none = releaseService.recordsPage(USER, WS, "V1", null, 0, 20);
        assertEquals(0, none.getTotal());
        assertTrue(none.getItems().isEmpty());
    }

    @Test
    void historyPageClampsAndPagesLogs() {
        releaseVersionReady();
        when(releaseMapper.countLogs(WS, "V1")).thenReturn(0);

        PageResult<java.util.Map<String, Object>> empty = releaseService.historyPage(USER, WS, "V1", 0, 0);
        assertEquals(0, empty.getTotal());
        assertEquals(20, empty.getLimit());
        assertTrue(empty.getItems().isEmpty());
        verify(releaseMapper, never()).selectLogsPage(anyString(), anyString(), eq(0), eq(20));

        when(releaseMapper.countLogs(WS, "V1")).thenReturn(3);
        java.util.Map<String, Object> log = new HashMap<String, Object>();
        log.put("action", "publish");
        when(releaseMapper.selectLogsPage(WS, "V1", 1, 1))
                .thenReturn(new ArrayList<java.util.Map<String, Object>>(Collections.singletonList(log)));

        PageResult<java.util.Map<String, Object>> page = releaseService.historyPage(USER, WS, "V1", 1, 1);

        assertEquals(3, page.getTotal());
        assertEquals(1, page.getItems().size());
        assertTrue(page.isHasMore());
    }

    /* ---------------- VersionMemberService ---------------- */

    private final VersionMemberMapper members = mock(VersionMemberMapper.class);
    private final ProjectVersionService memberVersionService = mock(ProjectVersionService.class);
    private final VersionMemberService memberService = new VersionMemberService(members, versions,
            mock(WorkspaceMemberMapper.class), mock(UserMapper.class), access, permissions,
            mock(NotificationEventService.class), mock(ReleaseMapper.class), mock(AppNotificationMapper.class),
            new ObjectMapper(), memberVersionService, mock(VersionWatchService.class));

    private VersionMemberView memberView(String id) {
        VersionMemberView view = new VersionMemberView();
        view.setUserId(id);
        view.setUserName(id);
        return view;
    }

    @Test
    void memberListPageSlicesEachGroupIndependentlyWithTotalsAndHasMore() {
        ProjectVersion v = version("V1", "R1", "active");
        when(versions.selectById("V1")).thenReturn(v);
        when(members.countManual(WS, "V1")).thenReturn(3);
        when(members.countOwners(WS, "V1")).thenReturn(1);
        when(members.countTesters(WS, "V1")).thenReturn(0);
        when(members.selectManualPage(WS, "V1", 0, 2))
                .thenReturn(new ArrayList<VersionMemberView>(Arrays.asList(memberView("M1"), memberView("M2"))));
        when(members.selectOwnersPage(WS, "V1", 0, 2))
                .thenReturn(new ArrayList<VersionMemberView>(Collections.singletonList(memberView("O1"))));
        when(members.selectRelatedUserIds(WS, "V1")).thenReturn(Arrays.asList("M1", "M2", "O1"));
        when(members.countTextOwners(WS, "V1")).thenReturn(1);
        when(permissions.canManageRelease(USER, WS, "R1")).thenReturn(true);

        VersionMembersResponse page = memberService.listPage(WS, "V1", USER, 0, 2);

        assertEquals(0, page.getOffset());
        assertEquals(2, page.getLimit());
        assertEquals(3, page.getManualTotal());
        assertEquals(1, page.getOwnersTotal());
        assertEquals(0, page.getTestersTotal());
        assertTrue(page.isManualHasMore());
        assertFalse(page.isOwnersHasMore());
        assertFalse(page.isTestersHasMore());
        assertEquals(2, page.getManual().size());
        assertEquals(1, page.getOwners().size());
        assertTrue(page.getTesters().isEmpty());
        assertTrue(page.isCanManage());
        assertEquals(4, page.getTotalCount());
        verify(members, never()).selectTestersPage(anyString(), anyString(), eq(0), eq(2));
    }

    @Test
    void memberListPageBeyondTotalsReturnsEmptyGroupsWithoutQuerying() {
        ProjectVersion v = version("V1", "R1", "released");
        when(versions.selectById("V1")).thenReturn(v);
        when(members.countManual(WS, "V1")).thenReturn(2);
        when(members.countOwners(WS, "V1")).thenReturn(2);
        when(members.countTesters(WS, "V1")).thenReturn(2);
        when(members.selectRelatedUserIds(WS, "V1")).thenReturn(Collections.<String>emptyList());
        when(members.countTextOwners(WS, "V1")).thenReturn(0);

        VersionMembersResponse page = memberService.listPage(WS, "V1", USER, 10, 500);

        assertEquals(10, page.getOffset());
        assertEquals(100, page.getLimit());
        assertEquals(2, page.getManualTotal());
        assertTrue(page.getManual().isEmpty());
        assertTrue(page.getOwners().isEmpty());
        assertTrue(page.getTesters().isEmpty());
        assertFalse(page.isManualHasMore());
        assertFalse(page.isOwnersHasMore());
        assertFalse(page.isTestersHasMore());
        assertFalse(page.isCanManage());
        verify(members, never()).selectManualPage(anyString(), anyString(), eq(10), eq(100));
        verify(members, never()).selectOwnersPage(anyString(), anyString(), eq(10), eq(100));
        verify(members, never()).selectTestersPage(anyString(), anyString(), eq(10), eq(100));
    }
}

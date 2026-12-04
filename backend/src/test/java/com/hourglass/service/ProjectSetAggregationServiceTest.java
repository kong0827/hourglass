package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.CrossProjectVersionRow;
import com.hourglass.dto.ProjectSetVersionReleaseResponse;
import com.hourglass.dto.ReleasePlanRow;
import com.hourglass.dto.VersionCoverageView;
import com.hourglass.entity.ProjectSet;
import com.hourglass.entity.Requirement;
import com.hourglass.mapper.ProjectSetMapper;
import com.hourglass.mapper.RequirementMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ProjectSetAggregationServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String SET = "S1";

    private final ProjectSetMapper sets = mock(ProjectSetMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final VersionPhaseService phaseService = mock(VersionPhaseService.class);
    private final VersionReleaseService releaseService = mock(VersionReleaseService.class);
    private final ProjectSetAggregationService service = new ProjectSetAggregationService(
            sets, reqs, access, phaseService, releaseService);

    @Test
    void missingSetIsNotFound() {
        when(sets.selectById(WS, SET)).thenReturn(null);

        AppException ex = assertThrows(AppException.class, () -> service.versionRelease(WS, USER, SET));
        assertEquals(404, ex.getCode());
    }

    @Test
    void memberWithoutVisibleProjectCannotProbeSet() {
        when(sets.selectById(WS, SET)).thenReturn(projectSet());
        when(access.canManage(WS, USER)).thenReturn(false);
        when(access.hiddenProjectIds(WS, USER)).thenReturn(new HashSet<String>(Collections.singletonList("P1")));
        when(reqs.selectBySet(WS, SET)).thenReturn(Collections.singletonList(project("P1", null, false)));

        AppException ex = assertThrows(AppException.class, () -> service.versionRelease(WS, USER, SET));
        assertEquals(404, ex.getCode());
    }

    @Test
    void aggregatesVisibleProjectsAndKeepsContainerHistoryOutOfCounts() {
        when(sets.selectById(WS, SET)).thenReturn(projectSet());
        when(access.canManage(WS, USER)).thenReturn(false);
        when(access.hiddenProjectIds(WS, USER)).thenReturn(new HashSet<String>(Collections.singletonList("P2")));
        when(reqs.selectBySet(WS, SET)).thenReturn(Arrays.asList(
                project("P1", null, false),
                project("P2", null, false),
                project("P3", ProjectAccessService.CONTAINER_SPLIT, false),
                project("P4", null, true)));
        when(phaseService.crossProjectVersions(WS, USER, SET)).thenReturn(Arrays.asList(
                version("V1", "P1", "active"),
                version("V2", "P1", "planned"),
                version("V3", "P3", "closed")));
        when(releaseService.planScheduleForSet(USER, WS, SET))
                .thenReturn(Collections.singletonList(new ReleasePlanRow()));

        ProjectSetVersionReleaseResponse out = service.versionRelease(WS, USER, SET);

        assertEquals(2, out.getProjects().size(), "隐藏与归档项目都不进入集内项目");
        assertEquals("P1", out.getProjects().get(0).getId());
        assertEquals(Integer.valueOf(2), out.getProjects().get(0).getVersionCount());
        assertFalse(out.getProjects().get(0).getContainer());
        assertTrue(out.getProjects().get(1).getContainer(), "容器项目保留用于展示拆分前历史版本");

        assertEquals(Integer.valueOf(1), out.getSummary().getProjectCount(), "容器不计入项目数");
        assertEquals(Integer.valueOf(2), out.getSummary().getVersionCount(), "容器版本不计入版本数");
        assertEquals(Integer.valueOf(1), out.getSummary().getActiveVersionCount());
        assertEquals(Integer.valueOf(2), out.getSummary().getPendingVersionCount());
        assertEquals(Integer.valueOf(1), out.getSummary().getPlanCount());
        assertEquals(3, out.getVersions().size(), "容器历史版本仍随列表返回");
        assertEquals(1, out.getReleasePlans().size());
    }

    @Test
    void containerOwnedSetVersionCountsOnceWhenItCoversProjects() {
        when(sets.selectById(WS, SET)).thenReturn(projectSet());
        when(access.canManage(WS, USER)).thenReturn(false);
        when(access.hiddenProjectIds(WS, USER)).thenReturn(new HashSet<String>(Collections.singletonList("P2")));
        when(reqs.selectBySet(WS, SET)).thenReturn(Arrays.asList(
                project("P1", null, false),
                project("P2", null, false),
                project("P3", ProjectAccessService.CONTAINER_SPLIT, false)));
        CrossProjectVersionRow containerVersion = version("V3", "P3", "planned");
        containerVersion.setCoverageProjects(Collections.singletonList(coverage("V3", "P1")));
        when(phaseService.crossProjectVersions(WS, USER, SET)).thenReturn(Arrays.asList(
                version("V1", "P1", "active"),
                containerVersion));
        when(releaseService.planScheduleForSet(USER, WS, SET))
                .thenReturn(Collections.<ReleasePlanRow>emptyList());

        ProjectSetVersionReleaseResponse out = service.versionRelease(WS, USER, SET);

        /* 容器承接的集级版本已覆盖子项目，属于真实版本，需计入一次 */
        assertEquals(Integer.valueOf(2), out.getSummary().getVersionCount());
        assertEquals(Integer.valueOf(1), out.getSummary().getActiveVersionCount());
        assertEquals(Integer.valueOf(2), out.getSummary().getPendingVersionCount());
    }

    @Test
    void managerSeesEmptySetWithZeroCounts() {
        when(sets.selectById(WS, SET)).thenReturn(projectSet());
        when(access.canManage(WS, USER)).thenReturn(true);
        when(reqs.selectBySet(WS, SET)).thenReturn(Collections.<Requirement>emptyList());
        when(phaseService.crossProjectVersions(WS, USER, SET))
                .thenReturn(Collections.<CrossProjectVersionRow>emptyList());
        when(releaseService.planScheduleForSet(USER, WS, SET)).thenReturn(Collections.<ReleasePlanRow>emptyList());

        ProjectSetVersionReleaseResponse out = service.versionRelease(WS, USER, SET);

        assertEquals(0, out.getProjects().size());
        assertEquals(Integer.valueOf(0), out.getSummary().getProjectCount());
        assertEquals(Integer.valueOf(0), out.getSummary().getVersionCount());
        assertEquals(Integer.valueOf(0), out.getSummary().getPlanCount());
    }

    private static ProjectSet projectSet() {
        ProjectSet set = new ProjectSet();
        set.setId(SET);
        set.setWorkspaceId(WS);
        set.setName("支付中台");
        return set;
    }

    private static Requirement project(String id, String containerKind, boolean archived) {
        Requirement r = new Requirement();
        r.setId(id);
        r.setWorkspaceId(WS);
        r.setSetId(SET);
        r.setName(id);
        r.setContainerKind(containerKind);
        r.setArchivedAt(archived ? LocalDateTime.now() : null);
        return r;
    }

    private static CrossProjectVersionRow version(String id, String reqId, String status) {
        CrossProjectVersionRow row = new CrossProjectVersionRow();
        row.setVersionId(id);
        row.setVersionName(id);
        row.setReqId(reqId);
        row.setVersionStatus(status);
        return row;
    }

    private static VersionCoverageView coverage(String versionId, String projectId) {
        VersionCoverageView view = new VersionCoverageView();
        view.setVersionId(versionId);
        view.setProjectId(projectId);
        return view;
    }
}

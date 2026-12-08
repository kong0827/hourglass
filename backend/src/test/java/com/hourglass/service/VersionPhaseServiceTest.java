package com.hourglass.service;

import com.hourglass.common.Consts;
import com.hourglass.dto.PhaseStatsResponse;
import com.hourglass.dto.ReleaseNoteResponse;
import com.hourglass.dto.UserDayRow;
import com.hourglass.dto.VersionOverviewResponse;
import com.hourglass.dto.VersionStatsResponse;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.entity.VersionRelease;
import com.hourglass.entity.VersionReleaseItem;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.WorkspaceMemberMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.DevBranchMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.ReleaseMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TimeLogMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.VersionTaskMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class VersionPhaseServiceTest {

    private static final String WS = "W1";
    private static final String REQ = "R1";
    private static final LocalDate FIRST_RELEASE = LocalDate.of(2026, 5, 10);

    private final ProjectVersionMapper versions = mock(ProjectVersionMapper.class);
    private final VersionTaskMapper versionTasks = mock(VersionTaskMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final DemandMapper demands = mock(DemandMapper.class);
    private final TimeLogMapper timeLogs = mock(TimeLogMapper.class);
    private final UserMapper users = mock(UserMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final DevBranchMapper branches = mock(DevBranchMapper.class);
    private final ReleasePermissionService permissions = mock(ReleasePermissionService.class);
    private final ReleaseMapper releases = mock(ReleaseMapper.class);
    private final com.hourglass.mapper.VersionCommitmentMapper commitments =
            mock(com.hourglass.mapper.VersionCommitmentMapper.class);
    private final com.hourglass.mapper.VersionProjectMapper versionProjects =
            mock(com.hourglass.mapper.VersionProjectMapper.class);
    private final TaskPublicationService publications = new TaskPublicationService(mock(com.hourglass.mapper.TaskMapper.class),
            releases, mock(com.hourglass.mapper.TaskLogMapper.class), mock(DeliveryScopeLock.class), permissions,
            new com.fasterxml.jackson.databind.ObjectMapper(),
            mock(com.hourglass.mapper.TaskPublicationJudgementMapper.class));
    private final VersionPhaseService service = new VersionPhaseService(versions, versionTasks, reqs,
            demands, timeLogs, users, access, branches, permissions, releases, commitments);
    private final java.util.Map<String, java.util.List<String>> taskBindings = new java.util.HashMap<String, java.util.List<String>>();
    private final java.util.List<VersionRelease> publicationRecords = new java.util.ArrayList<VersionRelease>();

    @org.junit.jupiter.api.BeforeEach
    void setupProjection() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "publications", publications);
        org.springframework.test.util.ReflectionTestUtils.setField(service, "versionProjects", versionProjects);
        org.mockito.Mockito.doCallRealMethod().when(versionTasks).enrichTasks(any(), anyList());
        when(versionTasks.selectVersionRowsByTaskIds(eq(WS), anyList())).thenAnswer(call -> {
            java.util.List<com.hourglass.dto.TaskVersionBinding> rows = new java.util.ArrayList<com.hourglass.dto.TaskVersionBinding>();
            for (String id : (java.util.List<String>) call.getArgument(1)) {
                for (String versionId : taskBindings.getOrDefault(id, Collections.emptyList())) {
                    com.hourglass.dto.TaskVersionBinding row = new com.hourglass.dto.TaskVersionBinding();
                    row.setTaskId(id); row.setVersionId(versionId); row.setVersionName(versionId);
                    rows.add(row);
                }
            }
            return rows;
        });
        when(releases.selectPublicationRecords(eq(WS), anyList())).thenAnswer(call -> {
            for (VersionRelease record : publicationRecords) record.setItems(releases.selectItems(WS, record.getId()));
            return publicationRecords;
        });
    }

    private void bind(Task task, String versionId) {
        taskBindings.put(task.getId(), Collections.singletonList(versionId));
    }

    @Test
    void phaseStatsGroupsHoursByLogDayAndAveragesOnlyCompletedTaskWork() {
        when(reqs.selectById(REQ)).thenReturn(requirement(REQ, FIRST_RELEASE));
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Arrays.asList(
                completed("T1", FIRST_RELEASE.minusDays(9), FIRST_RELEASE.minusDays(8), 120, 100, "story"),
                completed("T2", FIRST_RELEASE.plusDays(22), FIRST_RELEASE.plusDays(20), 60, null, "bug"),
                open("T3", FIRST_RELEASE.plusDays(10), 30, 90)));
        when(timeLogs.sumUserDayMinutesByReq(WS, REQ)).thenReturn(Arrays.asList(
                log("U1", FIRST_RELEASE.minusDays(5), 60),
                log("U1", FIRST_RELEASE.plusDays(10), 30),
                log("U2", FIRST_RELEASE.plusDays(22), 90)));
        when(users.selectById("U1")).thenReturn(user("U1", "Alice"));
        when(users.selectById("U2")).thenReturn(user("U2", "Bob"));

        PhaseStatsResponse response = service.phaseStats(WS, REQ, "U9");

        PhaseStatsResponse.Phase mvp = response.getMvp();
        assertEquals(1, mvp.getDoneTasks());
        assertEquals(1, mvp.getStoryCount());
        assertEquals(120, mvp.getAvgTaskMinutes(), "仅按完成任务自身工时取均值，不含未完成任务的 30 分钟");
        assertEquals(60, mvp.getWorkMinutes(), "首版工时按计时自然日归组");
        assertEquals(1, mvp.getMemberCount());
        assertEquals(60, mvp.getAvgMemberMinutes());
        assertEquals("Alice", mvp.getMemberHours().get(0).getName());

        PhaseStatsResponse.Phase post = response.getPost();
        assertEquals(1, post.getDoneTasks());
        assertEquals(1, post.getBugCount());
        assertEquals(60, post.getAvgTaskMinutes());
        assertEquals(120, post.getWorkMinutes());
        assertEquals(2, post.getMemberCount());
        assertEquals(60, post.getAvgMemberMinutes());
    }

    @Test
    void versionStatsDoesNotInventPreLaunchBindingsFromReleaseDate() {
        when(reqs.selectById(REQ)).thenReturn(requirement(REQ, FIRST_RELEASE));
        when(versions.selectByReq(WS, REQ)).thenReturn(Arrays.asList(
                version("V1", "V1.0", "released", LocalDateTime.of(2026, 5, 1, 10, 0)),
                version("V2", "V2.0", "planned", null)));
        Task plannedTask = open("T3", FIRST_RELEASE.plusDays(30), 0, 60);
        bind(plannedTask, "V2");
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Arrays.asList(
                completed("T1", FIRST_RELEASE.minusDays(5), null, 100, null, "task"),
                completed("T2", FIRST_RELEASE.plusDays(20), null, 50, null, "task"),
                plannedTask));
        Demand scheduled = new Demand();
        scheduled.setVersionId("V2");
        scheduled.setStatus("plan");
        Demand rejected = new Demand();
        rejected.setVersionId("V1");
        rejected.setStatus("rej");
        when(demands.selectByReq(WS, REQ)).thenReturn(Arrays.asList(scheduled, rejected));

        VersionStatsResponse response = service.versionStats(WS, REQ, "U9");

        VersionStatsResponse.VersionStat v1 = response.getVersions().get(0);
        assertEquals(0, v1.getTaskCount(), "不根据日期伪造版本成员");
        assertEquals(0, v1.getPreLaunchCount());
        assertEquals(0, v1.getWorkMinutes());
        assertNull(v1.getAvgTaskMinutes());
        assertEquals(0, v1.getDemandCount(), "已拒绝的需求不计入版本关联数");

        VersionStatsResponse.VersionStat v2 = response.getVersions().get(1);
        assertEquals(1, v2.getTaskCount(), "V2 绑定任务数");
        assertEquals(0, v2.getPreLaunchCount(), "V2 前置任务数");
        assertEquals(1, v2.getDemandCount(), "V2 关联需求数");
        assertEquals(1, v2.getScheduledDemandCount(), "V2 已排期需求数");

        assertEquals(2, response.getUnbound().getTaskCount(), "未绑定任务无论完成日期都留在待规划桶");
    }

    @Test
    void versionStatsSeparatesImmutableDeliveryCountsFromCurrentPlanning() {
        when(reqs.selectById(REQ)).thenReturn(requirement(REQ, FIRST_RELEASE));
        when(versions.selectByReq(WS, REQ)).thenReturn(Collections.singletonList(
                version("V1", "V1.0", "released", FIRST_RELEASE.atStartOfDay())));
        VersionRelease record = releaseRecord("V1");
        when(releases.selectRecords(WS, "V1")).thenReturn(Collections.singletonList(record));
        when(versionTasks.selectReleaseRecordsByReq(WS, REQ)).thenAnswer(call -> {
            record.setItems(releases.selectItems(WS, record.getId()));
            return Collections.singletonList(record);
        });
        when(releases.selectItems(WS, record.getId())).thenReturn(Arrays.asList(
                releaseItem("T1", "D1", "published", 120, 90),
                releaseItem("T2", "D1", "incomplete", 10, 60),
                releaseItem("T3", "D2", "already_published", 30, 20)));
        Task unbound = completed("FOLD", FIRST_RELEASE.minusDays(1), null, 600, 500, "task");
        Task rebound = completed("T1", FIRST_RELEASE.plusDays(1), null, 999, 400, "task");
        bind(rebound, "V2");
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Arrays.asList(unbound, rebound));

        VersionStatsResponse.VersionStat stat = service.versionStats(WS, REQ, "U9").getVersions().get(0);

        assertEquals("release_snapshot", stat.getReleaseEvidenceKind());
        assertEquals(record.getId(), stat.getReleaseRecordId());
        assertEquals(1, stat.getPublishedTaskCount());
        assertEquals(2, stat.getExcludedTaskCount());
        assertEquals(0, stat.getPreLaunchCount());
        assertEquals(0, stat.getWorkMinutes(), "正式历史不把未绑定工作项自动搬入版本统计");
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Collections.<Task>emptyList());
        VersionStatsResponse.VersionStat changed = service.versionStats(WS, REQ, "U9").getVersions().get(0);
        assertEquals(0, changed.getTaskCount());
        assertEquals(stat.getPublishedTaskCount(), changed.getPublishedTaskCount());
        assertEquals(stat.getExcludedTaskCount(), changed.getExcludedTaskCount());
    }

    @Test
    void versionStatsSplitsWorkMinutesIntoDevAndTestWithoutGoingNegative() {
        when(reqs.selectById(REQ)).thenReturn(requirement(REQ, null));
        when(versions.selectByReq(WS, REQ)).thenReturn(Collections.singletonList(
                version("V1", "V1.0", "active", null)));
        Task withTest = completed("T1", LocalDate.of(2026, 5, 20), null, 300, 240, "task");
        withTest.setTestMinutes(120);
        Task open = open("T2", LocalDate.of(2026, 5, 2), 100, 60);
        /* 脏数据：测试分钟超过累计时截到累计，开发不为负 */
        open.setTestMinutes(140);
        bind(withTest, "V1");
        bind(open, "V1");
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Arrays.asList(withTest, open));

        VersionStatsResponse.VersionStat stat = service.versionStats(WS, REQ, "U9").getVersions().get(0);

        assertEquals(400, stat.getWorkMinutes());
        assertEquals(220, stat.getTestMinutes());
        assertEquals(180, stat.getDevMinutes());
        assertEquals(stat.getWorkMinutes(), stat.getDevMinutes() + stat.getTestMinutes());
    }

    @Test
    void unboundBucketSplitsOnlyCompletedWorkSoDevPlusTestMatchesWork() {
        when(reqs.selectById(REQ)).thenReturn(requirement(REQ, null));
        when(versions.selectByReq(WS, REQ)).thenReturn(Collections.<ProjectVersion>emptyList());
        Task done = completed("T1", LocalDate.of(2026, 5, 20), null, 200, 150, "task");
        done.setTestMinutes(120);
        Task doing = open("T2", LocalDate.of(2026, 5, 2), 100, 60);
        doing.setTestMinutes(80);
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Arrays.asList(done, doing));

        VersionStatsResponse.Bucket bucket = service.versionStats(WS, REQ, "U9").getUnbound();

        assertEquals(200, bucket.getWorkMinutes());
        assertEquals(120, bucket.getTestMinutes(), "待规划桶的工时只算已完成，测试拆分沿用同一口径");
        assertEquals(80, bucket.getDevMinutes());
        assertEquals(bucket.getWorkMinutes(), bucket.getDevMinutes() + bucket.getTestMinutes());
    }

    @Test
    void versionStatsComparesCurrentBindingsAgainstCommitmentBaseline() {
        when(reqs.selectById(REQ)).thenReturn(requirement(REQ, null));
        ProjectVersion active = version("V1", "V1.0", "active", null);
        active.setCommitmentAt(LocalDateTime.of(2026, 5, 1, 9, 0));
        when(versions.selectByReq(WS, REQ)).thenReturn(Collections.singletonList(active));
        Task kept = completed("T1", LocalDate.of(2026, 5, 20), null, 100, 120, "task");
        bind(kept, "V1");
        Task added = open("T2", LocalDate.of(2026, 5, 2), 0, 90);
        bind(added, "V1");
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Arrays.asList(kept, added));
        when(commitments.selectByReq(WS, REQ)).thenReturn(Arrays.asList(
                commitment("V1", "T1", 120),
                commitment("V1", "T3", 60)));

        VersionStatsResponse.VersionStat stat = service.versionStats(WS, REQ, "U9").getVersions().get(0);

        VersionStatsResponse.Commitment c = stat.getCommitment();
        assertEquals(LocalDateTime.of(2026, 5, 1, 9, 0), c.getCapturedAt());
        assertEquals(2, c.getTaskCount(), "基线只记录启动时的工作项");
        assertEquals(180, c.getEstimateMinutes());
        assertEquals(1, c.getDoneCount());
        assertEquals(50, c.getDonePct());
        assertEquals(1, c.getAddedCount());
        assertEquals(90, c.getAddedEstimateMinutes());
        assertEquals(1, c.getRemovedCount());
        assertEquals(60, c.getRemovedEstimateMinutes());
    }

    @Test
    void setVersionStatsReadsReleaseEvidenceAndBaselineFromOwningContainer() {
        when(reqs.selectById(REQ)).thenReturn(requirement(REQ, null));
        ProjectVersion setVersion = version("VS", "集版本", "active", null);
        setVersion.setReqId("CONTAINER");
        setVersion.setCommitmentAt(LocalDateTime.of(2026, 5, 1, 9, 0));
        when(versions.selectByReqCovering(WS, REQ)).thenReturn(Collections.singletonList(setVersion));
        when(versionProjects.selectProjectIds(WS, "VS")).thenReturn(Arrays.asList("CONTAINER", REQ));
        when(access.canView(WS, "U9", "CONTAINER")).thenReturn(true);
        Task ownerTask = completed("T1", FIRST_RELEASE.minusDays(1), null, 100, 120, "task");
        ownerTask.setReqId("CONTAINER");
        bind(ownerTask, "VS");
        Task coveredTask = open("T2", FIRST_RELEASE.plusDays(1), 0, 60);
        bind(coveredTask, "VS");
        when(versionTasks.selectStatsByVersions(WS, Collections.singletonList("VS")))
                .thenReturn(Arrays.asList(ownerTask, coveredTask));
        VersionRelease record = releaseRecord("VS");
        when(versionTasks.selectReleaseRecordsByReq(WS, "CONTAINER")).thenAnswer(call -> {
            record.setItems(releases.selectItems(WS, record.getId()));
            return Collections.singletonList(record);
        });
        when(releases.selectItems(WS, record.getId())).thenReturn(Collections.singletonList(
                releaseItem("T1", null, "published", 100, 120)));
        when(commitments.selectByReq(WS, "CONTAINER")).thenReturn(Collections.singletonList(
                commitment("VS", "T1", 120)));
        when(permissions.canManageRelease("U9", WS, "CONTAINER")).thenReturn(true);

        VersionStatsResponse.VersionStat stat = service.versionStats(WS, REQ, "U9", true)
                .getVersions().get(0);

        assertEquals(2, stat.getTaskCount(), "集级版本统计跨覆盖项目工作项");
        assertEquals("release_snapshot", stat.getReleaseEvidenceKind(), "发布证据按版本归属项目读取");
        assertEquals(record.getId(), stat.getReleaseRecordId());
        assertEquals(1, stat.getPublishedTaskCount());
        assertEquals(1, stat.getCommitment().getTaskCount(), "承诺基线按版本归属项目读取");
        assertTrue(stat.getCanPublish(), "可发布判定跟随版本归属项目，而非查看项目");
    }

    @Test
    void versionStatsLeavesCommitmentNullForLegacyVersionsWithoutSnapshot() {
        when(reqs.selectById(REQ)).thenReturn(requirement(REQ, null));
        when(versions.selectByReq(WS, REQ)).thenReturn(Collections.singletonList(
                version("V1", "V1.0", "active", null)));
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Collections.<Task>emptyList());

        VersionStatsResponse.VersionStat stat = service.versionStats(WS, REQ, "U9").getVersions().get(0);

        assertNull(stat.getCommitment());
    }

    @Test
    void versionStatsLabelsMissingFormalEvidenceAsPlannedScopeWithZeroRecordCounts() {
        when(reqs.selectById(REQ)).thenReturn(requirement(REQ, null));
        when(versions.selectByReq(WS, REQ)).thenReturn(Arrays.asList(
                version("V1", "V1.0", "released", FIRST_RELEASE.atStartOfDay()),
                version("V2", "V2.0", "active", null)));
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Collections.<Task>emptyList());

        VersionStatsResponse response = service.versionStats(WS, REQ, "U9");

        assertEquals("planned_scope", response.getVersions().get(0).getReleaseEvidenceKind());
        assertEquals(0, response.getVersions().get(0).getPublishedTaskCount());
        assertEquals(0, response.getVersions().get(0).getExcludedTaskCount());
        assertNull(response.getVersions().get(0).getReleaseRecordId());
        assertEquals("planned_scope", response.getVersions().get(1).getReleaseEvidenceKind());
        assertEquals(0, response.getVersions().get(1).getPublishedTaskCount());
        verify(releases, never()).selectSuccess(WS, "V2");
    }

    @Test
    void versionStatsDerivesBranchProgressFromTasks() {
        when(reqs.selectById(REQ)).thenReturn(requirement(REQ, FIRST_RELEASE));
        when(versions.selectByReq(WS, REQ)).thenReturn(Arrays.asList(
                version("V1", "V1.0", "released", LocalDateTime.of(2026, 5, 1, 10, 0)),
                version("V2", "V2.0", "active", null)));
        Task fold = completed("T1", FIRST_RELEASE.minusDays(5), null, 100, null, "task");
        fold.setBranchId("B1");
        bind(fold, "V1");
        Task v2OnDevBranch = open("T3", FIRST_RELEASE.plusDays(30), 0, 60);
        bind(v2OnDevBranch, "V2");
        v2OnDevBranch.setBranchId("B1");
        Task v2OnMergingBranch = open("T4", FIRST_RELEASE.plusDays(31), 0, 30);
        bind(v2OnMergingBranch, "V2");
        v2OnMergingBranch.setBranchId("B3");
        Task unboundPost = completed("T2", FIRST_RELEASE.plusDays(20), null, 50, null, "task");
        unboundPost.setBranchId("B2");
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Arrays.asList(fold, v2OnDevBranch,
                v2OnMergingBranch, unboundPost));
        when(demands.selectByReq(WS, REQ)).thenReturn(Collections.<Demand>emptyList());
        when(branches.selectBriefsByWorkspace(WS)).thenReturn(Arrays.asList(
                brief("B1", "feature/login", "dev"),
                brief("B2", "hotfix/pay", "testing"),
                brief("B3", "release/2.0", "merging")));

        VersionStatsResponse response = service.versionStats(WS, REQ, "U9");

        VersionStatsResponse.VersionStat v1 = response.getVersions().get(0);
        assertEquals(1, v1.getBranches().size(), "只依据实际版本绑定统计分支");
        assertEquals("feature/login", v1.getBranches().get(0).getName());
        assertEquals("dev", v1.getBranches().get(0).getStatus());
        assertEquals(1, v1.getBranches().get(0).getTaskCount());

        VersionStatsResponse.VersionStat v2 = response.getVersions().get(1);
        assertEquals(2, v2.getBranches().size());
        assertEquals("feature/login", v2.getBranches().get(0).getName(), "分支按状态 dev→merging 排序");
        assertEquals("release/2.0", v2.getBranches().get(1).getName());

        assertEquals(1, response.getUnbound().getBranches().size());
        assertEquals("hotfix/pay", response.getUnbound().getBranches().get(0).getName(),
                "待规划桶同样带分支进度");
        assertEquals(1, response.getUnbound().getBranches().get(0).getTaskCount());
    }

    @Test
    void overviewQueriesTasksOncePerProjectAndCachesMemberNames() {
        when(reqs.selectAll(WS)).thenReturn(Arrays.asList(
                requirement("R1", FIRST_RELEASE), requirement("R2", null)));
        when(versionTasks.selectStatsByReq(WS, "R1")).thenReturn(Collections.<Task>emptyList());
        when(versionTasks.selectStatsByReq(WS, "R2")).thenReturn(Collections.<Task>emptyList());
        when(versions.selectByReq(WS, "R1")).thenReturn(Collections.<ProjectVersion>emptyList());
        when(versions.selectByReq(WS, "R2")).thenReturn(Collections.<ProjectVersion>emptyList());
        when(timeLogs.sumUserDayMinutesByReq(WS, "R1"))
                .thenReturn(Collections.singletonList(log("U1", FIRST_RELEASE, 60)));
        when(timeLogs.sumUserDayMinutesByReq(WS, "R2"))
                .thenReturn(Collections.singletonList(log("U1", FIRST_RELEASE, 60)));
        when(users.selectById("U1")).thenReturn(user("U1", "Alice"));

        VersionOverviewResponse overview = service.overview(WS, "U9");

        assertEquals(2, overview.getProjects().size());
        assertEquals(120, overview.getTotals().getMvpWorkMinutes());
        verify(versionTasks, times(1)).selectStatsByReq(WS, "R1");
        verify(versionTasks, times(1)).selectStatsByReq(WS, "R2");
        verify(users, times(1)).selectById("U1");
    }

    @Test
    void phaseStatsWithoutReleaseDateKeepsEverythingInMvp() {
        when(reqs.selectById(REQ)).thenReturn(requirement(REQ, null));
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Collections.singletonList(
                completed("T1", FIRST_RELEASE.plusDays(5), null, 30, null, "task")));
        when(timeLogs.sumUserDayMinutesByReq(WS, REQ)).thenReturn(Collections.<UserDayRow>emptyList());

        PhaseStatsResponse response = service.phaseStats(WS, REQ, "U9");

        assertEquals(1, response.getMvp().getDoneTasks());
        assertEquals(0, response.getPost().getDoneTasks());
        assertNull(response.getMvp().getAvgMemberMinutes());
    }

    @Test
    void releaseSnapshotUsesOnlyPublishedItemsAndNeverDriftsWithLiveBusinessData() {
        ProjectVersion liveVersion = version("V1", "新版名称", "released", FIRST_RELEASE.atTime(12, 0));
        when(versions.selectById("V1")).thenReturn(liveVersion);
        VersionRelease record = releaseRecord("V1");
        record.setPublishedCount(99); // 合计必须来自 published items，而非记录计数或当前范围
        when(releases.selectRecords(WS, "V1")).thenReturn(Collections.singletonList(record));
        when(versionTasks.selectReleaseRecordsByReq(WS, REQ)).thenAnswer(call -> {
            record.setItems(releases.selectItems(WS, record.getId()));
            return Collections.singletonList(record);
        });
        VersionReleaseItem published = releaseItem("T1", "D1", "published", 120, 90);
        VersionReleaseItem second = releaseItem("T2", "D1", "published", null, null);
        second.setBoardColumn(Consts.COL_BACKLOG);
        second.setCompletedAt(null);
        when(releases.selectItems(WS, record.getId())).thenReturn(Arrays.asList(
                published, second, releaseItem("T3", "D2", "candidate", 900, 800),
                releaseItem("T4", "D3", "already_published", 700, 600)));

        ReleaseNoteResponse before = service.releaseNote(WS, "V1", "U9");
        assertEquals("release_snapshot", before.getEvidenceKind());
        assertEquals(record.getId(), before.getReleaseRecordId());
        assertEquals(record.getRecordedAt(), before.getRecordedAt());
        assertEquals(record.getPublishedOn(), before.getGeneratedAt());
        assertEquals("捕获版本", before.getVersion().getName());
        assertEquals(record.getPublishedOn().atStartOfDay(), before.getVersion().getReleasedAt());
        assertNull(before.getVersion().getTargetDate(), "未捕获的日期不能从当前版本补齐");
        assertEquals(2, before.getTotalCount());
        assertEquals(1, before.getDoneCount());
        assertEquals(Consts.COL_BACKLOG, before.getTasks().get(1).getBoardColumn());
        assertNull(before.getTasks().get(1).getCompletedAt(), "实际发布不能伪造工作完成");
        assertEquals(120, before.getWorkMinutes());
        assertEquals(90, before.getEstimateMinutes());
        Task task = before.getTasks().get(0);
        assertEquals("捕获任务T1", task.getTitle());
        assertEquals("捕获负责人", task.getOwner());
        assertEquals("捕获项目", task.getReqName());
        assertEquals(Collections.singletonList("V1"), task.getVersionIds());
        assertEquals(Collections.singletonList("捕获版本"), task.getVersionNames());
        assertEquals(FIRST_RELEASE.minusDays(2).atStartOfDay(), task.getCompletedAt());
        assertEquals(record.getPublishedOn(), task.getPublishedAt());
        assertNull(task.getPreLaunchFold());
        assertEquals(1, before.getDemands().size(), "只取已发布条目的关联需求并去重");
        Demand demand = before.getDemands().get(0);
        assertEquals("D1", demand.getId());
        assertEquals("捕获需求D1", demand.getTitle());
        assertEquals("V-target", demand.getVersionId());
        assertEquals("捕获需求目标版本", demand.getVersionName());

        liveVersion.setName("再次改名");
        liveVersion.setTargetDate(FIRST_RELEASE.plusYears(1));
        liveVersion.setReleasedAt(FIRST_RELEASE.plusYears(1).atStartOfDay());
        Task changedTask = completed("T1", FIRST_RELEASE.plusDays(10), null, 9999, 8888, "bug");
        bind(changedTask, "V2");
        changedTask.setTitle("当前已改名或改绑的任务");
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Collections.singletonList(changedTask));
        Demand changedDemand = new Demand();
        changedDemand.setId("D1");
        changedDemand.setTitle("当前需求名称");
        when(demands.selectByVersion(WS, "V1")).thenReturn(Collections.singletonList(changedDemand));

        assertEquals(before, service.releaseNote(WS, "V1", "U9"));
        verifyNoInteractions(versionTasks, demands, reqs, timeLogs, users, branches);
    }

    @Test
    void emptySuccessSnapshotDoesNotFoldPreLaunchTasksIntoDelivery() {
        when(versions.selectById("V1")).thenReturn(version("V1", "V1", "released", FIRST_RELEASE.atStartOfDay()));
        VersionRelease record = releaseRecord("V1");
        when(releases.selectRecords(WS, "V1")).thenReturn(Collections.singletonList(record));
        when(versionTasks.selectReleaseRecordsByReq(WS, REQ)).thenAnswer(call -> {
            record.setItems(releases.selectItems(WS, record.getId()));
            return Collections.singletonList(record);
        });
        when(releases.selectItems(WS, record.getId())).thenReturn(Collections.singletonList(
                releaseItem("T1", "D1", "incomplete", 100, 100)));
        when(versionTasks.selectStatsByVersions(WS, Collections.singletonList("V1"))).thenReturn(Collections.singletonList(
                completed("PRE", FIRST_RELEASE.minusDays(1), null, 300, 200, "task")));

        ReleaseNoteResponse response = service.releaseNote(WS, "V1", "U9");

        assertEquals("release_snapshot", response.getEvidenceKind());
        assertEquals(0, response.getTotalCount());
        assertEquals(0, response.getDoneCount());
        assertEquals(0, response.getWorkMinutes());
        assertEquals(0, response.getEstimateMinutes());
        assertTrue(response.getDemands().isEmpty());
        verifyNoInteractions(versionTasks, demands, reqs);
    }

    @Test
    void releasedWithoutRecordDoesNotInventBindingsFromHistoricalDate() {
        ProjectVersion version = version("V1", "V1", "released", FIRST_RELEASE.atStartOfDay());
        when(versions.selectById("V1")).thenReturn(version);
        when(versions.selectByReq(WS, REQ)).thenReturn(Collections.singletonList(version));
        when(reqs.selectById(REQ)).thenReturn(requirement(REQ, FIRST_RELEASE));
        when(versionTasks.selectStatsByVersions(WS, Collections.singletonList("V1"))).thenReturn(Collections.singletonList(
                completed("PRE", FIRST_RELEASE.minusDays(1), null, 300, 200, "task")));

        ReleaseNoteResponse response = service.releaseNote(WS, "V1", "U9");

        assertEquals("no_release_record", response.getEvidenceKind());
        assertNull(response.getReleaseRecordId());
        assertNull(response.getRecordedAt());
        assertEquals(0, response.getTotalCount());
        assertEquals(0, response.getWorkMinutes());
        assertTrue(response.getTasks().isEmpty(), "历史日期不能生成未绑定任务的交付证据");
        verify(releases, never()).selectItems(any(), any());
    }

    @Test
    void unreleasedVersionIsPlannedScopeNotReleaseEvidence() {
        when(versions.selectById("V2")).thenReturn(version("V2", "V2", "active", null));
        Task task = open("T1", FIRST_RELEASE.plusDays(1), 60, 120);
        bind(task, "V2");
        when(versionTasks.selectStatsByVersions(WS, Collections.singletonList("V2")))
                .thenReturn(Collections.singletonList(task));

        ReleaseNoteResponse response = service.releaseNote(WS, "V2", "U9");

        assertEquals("planned_scope", response.getEvidenceKind());
        assertNull(response.getReleaseRecordId());
        assertNull(response.getRecordedAt());
        assertEquals(1, response.getTotalCount());
        assertEquals(0, response.getDoneCount());
        verify(releases).selectRecords(WS, "V2");
        verify(releases).selectPublicationRecords(WS, Collections.singletonList("T1"));
        verify(releases, never()).selectItems(any(), any());
    }

    @Test
    void plannedScopeNoteListsLegacyCrossProjectDemandReferencedByVersionTask() {
        /* sql/106 口径 7：任务在版本内、需求属于其他项目且 version_id 已清，规划说明仍要列出需求 */
        when(versions.selectById("V2")).thenReturn(version("V2", "V2", "active", null));
        Task task = open("T1", FIRST_RELEASE.plusDays(1), 60, 120);
        task.setDemandId("D9");
        bind(task, "V2");
        when(versionTasks.selectStatsByVersions(WS, Collections.singletonList("V2")))
                .thenReturn(Collections.singletonList(task));
        Demand legacy = new Demand();
        legacy.setId("D9");
        legacy.setWorkspaceId(WS);
        legacy.setReqId("OTHER");
        legacy.setTitle("跨项目需求");
        when(demands.selectByIds(WS, Collections.singletonList("D9")))
                .thenReturn(Collections.singletonList(legacy));
        when(access.canView(WS, "U9", "OTHER")).thenReturn(true);

        ReleaseNoteResponse response = service.releaseNote(WS, "V2", "U9");

        assertEquals(1, response.getDemands().size());
        assertEquals("D9", response.getDemands().get(0).getId());
        assertEquals("跨项目需求", response.getDemands().get(0).getTitle());
    }

    @Test
    void setVersionReleaseNoteReadsTasksAcrossCoveredProjects() {
        when(versions.selectById("V2")).thenReturn(version("V2", "V2", "active", null));
        com.hourglass.mapper.VersionProjectMapper versionProjects = mock(com.hourglass.mapper.VersionProjectMapper.class);
        when(versionProjects.selectProjectIds(WS, "V2")).thenReturn(Arrays.asList(REQ, "P2"));
        org.springframework.test.util.ReflectionTestUtils.setField(service, "versionProjects", versionProjects);
        Task owner = open("T1", FIRST_RELEASE.plusDays(1), 60, 120);
        bind(owner, "V2");
        Task covered = open("T2", FIRST_RELEASE.plusDays(2), 30, 60);
        covered.setReqId("P2");
        bind(covered, "V2");
        when(versionTasks.selectStatsByVersions(WS, Collections.singletonList("V2")))
                .thenReturn(Arrays.asList(owner, covered));

        ReleaseNoteResponse response = service.releaseNote(WS, "V2", "U9");

        assertEquals(2, response.getTotalCount(), "集级版本发布说明包含覆盖项目的工作项");
        assertEquals(90, response.getWorkMinutes());
        assertEquals(180, response.getEstimateMinutes());
    }

    @Test
    void versionPermissionsUseRealScopeStrictIdentityAndWritableAccess() {
        Requirement project = requirement(REQ, FIRST_RELEASE);
        project.setOwnerUserId("PM");
        when(reqs.selectById(REQ)).thenReturn(project);
        ProjectVersion first = version("V1", "V1", "released", FIRST_RELEASE.atStartOfDay());
        ProjectVersion active = version("V2", "V2", "active", null);
        active.setRevision(7L);
        when(versions.selectByReq(WS, REQ)).thenReturn(Arrays.asList(first, active));
        Task folded = completed("PRE", FIRST_RELEASE.minusDays(1), null, 300, 200, "task");
        folded.setOwnerUserId("U9");
        Task real = open("REAL", FIRST_RELEASE.plusDays(2), 10, 20);
        bind(real, "V2");
        real.setOwnerUserId("OTHER");
        real.setOwner("同名负责人");
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Arrays.asList(folded, real));
        WorkspaceMemberMapper members = mock(WorkspaceMemberMapper.class);
        WorkspaceMember member = new WorkspaceMember();
        member.setRole("member");
        when(members.selectMember(WS, "U9")).thenReturn(member);
        when(access.canWrite(any(WorkspaceMember.class), eq(WS), eq(REQ))).thenReturn(true);
        com.hourglass.mapper.WorkspaceMapper workspaces = mock(com.hourglass.mapper.WorkspaceMapper.class);
        when(workspaces.selectReleaseAccessScope(WS)).thenReturn("owner,admin,project_owner,project_write");
        ReleasePermissionService actualPermissions = new ReleasePermissionService(members, reqs, access,
                new ReleaseAccessScopeService(workspaces, mock(ActivityService.class)));
        VersionPhaseService actual = new VersionPhaseService(versions, versionTasks, reqs,
                demands, timeLogs, users, access, branches, actualPermissions, releases, commitments);
        org.springframework.test.util.ReflectionTestUtils.setField(actual, "publications", publications);

        VersionStatsResponse initial = actual.versionStats(WS, REQ, "U9");
        assertEquals(0, initial.getVersions().get(0).getPreLaunchCount());
        assertTrue(initial.getVersions().get(0).getCanPublish(), "项目可写即可记录发布，不要求空间管理员");
        assertTrue(initial.getVersions().get(1).getCanPublish(), "折算任务或显示名都不影响按项目写权限判定发布权");
        assertTrue(initial.getVersions().get(1).getCanManageReleasePlan());
        assertEquals(7L, initial.getVersions().get(1).getRevision());

        real.setOwnerUserId("U9");
        assertTrue(actual.versionStats(WS, REQ, "U9").getVersions().get(1).getCanPublish(), "任务负责人身份不是判定依据，写权限才是");
        when(access.canWrite(any(WorkspaceMember.class), eq(WS), eq(REQ))).thenReturn(false);
        assertFalse(actual.versionStats(WS, REQ, "U9").getVersions().get(1).getCanPublish());
        assertFalse(actual.versionStats(WS, REQ).getVersions().get(1).getCanPublish(), "无身份不能沿用 canWrite(null) 的宽松语义");

        when(access.canWrite(any(WorkspaceMember.class), eq(WS), eq(REQ))).thenReturn(true);
        project.setOwnerUserId("U9");
        VersionStatsResponse managed = actual.versionStats(WS, REQ, "U9");
        assertTrue(managed.getVersions().get(0).getCanManageReleasePlan());
        assertTrue(managed.getVersions().get(1).getCanManageReleasePlan());
        assertTrue(managed.getVersions().get(0).getCanPublish(), "正式历史不禁止项目管理者记录后续发布事实");
    }

    @Test
    void overviewPassesViewerIdentityAndOnlyActualBindingsToPermissions() {
        when(reqs.selectAll(WS)).thenReturn(Collections.singletonList(requirement(REQ, FIRST_RELEASE)));
        ProjectVersion active = version("V2", "V2", "active", null);
        when(versions.selectByReq(WS, REQ)).thenReturn(Collections.singletonList(active));
        Task real = open("REAL", FIRST_RELEASE.plusDays(1), 0, 20);
        bind(real, "V2");
        Task unbound = open("UNBOUND", FIRST_RELEASE.plusDays(1), 0, 20);
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Arrays.asList(real, unbound));
        when(permissions.canManageRelease("U9", WS, REQ)).thenReturn(true);

        VersionOverviewResponse response = service.overview(WS, "U9");

        assertEquals(1, response.getTotals().getVersionCount());
        verify(permissions).canManageRelease("U9", WS, REQ);
        verify(versionTasks).selectStatsByReq(WS, REQ);
    }

    @Test
    void manyToManyMembershipCountsInEachVersionButOnlyOnceInGlobalTotals() {
        Requirement project = requirement(REQ, null);
        when(reqs.selectById(REQ)).thenReturn(project);
        when(reqs.selectAll(WS)).thenReturn(Collections.singletonList(project));
        when(versions.selectByReq(WS, REQ)).thenReturn(Arrays.asList(
                version("V1", "V1", "active", null), version("V2", "V2", "planned", null)));
        Task shared = completed("SHARED", FIRST_RELEASE, null, 120, 120, "story");
        taskBindings.put(shared.getId(), Arrays.asList("V1", "V2"));
        when(versionTasks.selectStatsByReq(WS, REQ)).thenReturn(Collections.singletonList(shared));
        when(timeLogs.sumUserDayMinutesByReq(WS, REQ)).thenReturn(
                Collections.singletonList(log("U1", FIRST_RELEASE, 120)));

        VersionStatsResponse scoped = service.versionStats(WS, REQ, "U9");
        assertEquals(1, scoped.getVersions().get(0).getTaskCount());
        assertEquals(1, scoped.getVersions().get(1).getTaskCount());
        assertEquals(120, scoped.getVersions().get(0).getWorkMinutes());
        assertEquals(120, scoped.getVersions().get(1).getWorkMinutes());
        assertEquals(0, scoped.getUnbound().getTaskCount());
        VersionOverviewResponse overview = service.overview(WS, "U9");
        assertEquals(1, overview.getTotals().getMvpDoneTasks());
        assertEquals(120, overview.getTotals().getTotalWorkMinutes());
        assertEquals(1, overview.getProjects().get(0).getMvpDoneTasks());
        assertEquals(Arrays.asList("V1", "V2"), shared.getVersionIds());
    }

    private VersionRelease releaseRecord(String versionId) {
        VersionRelease record = new VersionRelease();
        record.setId("REL-1");
        record.setWorkspaceId(WS);
        record.setReqId(REQ);
        record.setVersionId(versionId);
        record.setVersionName("捕获版本");
        record.setProjectName("捕获项目");
        record.setResult("success");
        record.setEnvironment("production"); record.setOperation("deploy"); record.setCoverage("full");
        record.setTargetKeys(Collections.singletonList("main"));
        record.setOccurredAt(FIRST_RELEASE.atStartOfDay());
        publicationRecords.add(record);
        record.setPublishedOn(FIRST_RELEASE);
        record.setRecordedAt(FIRST_RELEASE.plusDays(1).atTime(9, 30));
        return record;
    }

    private VersionReleaseItem releaseItem(String taskId, String demandId, String disposition,
                                           Integer workMinutes, Integer estimateMinutes) {
        VersionReleaseItem item = new VersionReleaseItem();
        item.setTaskId(taskId);
        item.setTitle("捕获任务" + taskId);
        item.setItemType("story");
        item.setOwnerUserId("U1");
        item.setOwnerName("捕获负责人");
        item.setDemandId(demandId);
        item.setDemandTitle("捕获需求" + demandId);
        item.setTargetVersionId("V-target");
        item.setTargetVersionName("捕获需求目标版本");
        item.setBoardColumn(Consts.COL_DONE);
        item.setCompletedAt(FIRST_RELEASE.minusDays(2).atStartOfDay());
        item.setDisposition(disposition);
        item.setWorkMinutes(workMinutes);
        item.setEstimateMinutes(estimateMinutes);
        return item;
    }

    private Requirement requirement(String id, LocalDate firstReleasedAt) {
        Requirement r = new Requirement();
        r.setId(id);
        r.setWorkspaceId(WS);
        r.setName(id);
        r.setFirstReleasedAt(firstReleasedAt);
        return r;
    }

    @Test void releaseNoteRequiresEveryCoveredProjectVisible() {
        /* 发布说明列出覆盖项目全部工作项与需求：只可见部分项目时不能读 */
        ProjectVersion v = version("VC", "1.0", "active", null);
        when(versions.selectById("VC")).thenReturn(v);
        when(versionProjects.selectProjectIds(WS, "VC")).thenReturn(Arrays.asList(REQ, "P2"));
        org.mockito.Mockito.doThrow(new com.hourglass.common.AppException(404, "项目不存在或你没有访问权限：P2"))
                .when(access).assertView(WS, "U9", "P2");

        org.junit.jupiter.api.Assertions.assertThrows(com.hourglass.common.AppException.class,
                () -> service.releaseNote(WS, "VC", "U9"));

        verifyNoInteractions(releases);
    }

    private ProjectVersion version(String id, String name, String status, LocalDateTime releasedAt) {
        ProjectVersion v = new ProjectVersion();
        v.setId(id);
        v.setWorkspaceId(WS);
        v.setReqId(REQ);
        v.setName(name);
        v.setStatus(status);
        v.setReleasedAt(releasedAt);
        return v;
    }

    private com.hourglass.entity.VersionCommitmentTask commitment(String versionId, String taskId, Integer minutes) {
        com.hourglass.entity.VersionCommitmentTask row = new com.hourglass.entity.VersionCommitmentTask();
        row.setWorkspaceId(WS);
        row.setVersionId(versionId);
        row.setTaskId(taskId);
        row.setTaskTitle(taskId);
        row.setEstimateMinutes(minutes);
        return row;
    }

    private DevBranch brief(String id, String name, String status) {
        DevBranch b = new DevBranch();
        b.setId(id);
        b.setWorkspaceId(WS);
        b.setName(name);
        b.setStatus(status);
        return b;
    }

    private Task completed(String id, LocalDate completedAt, LocalDate dueDate, Integer totalMinutes,
                           Integer estimateMinutes, String itemType) {
        Task t = new Task();
        t.setId(id);
        t.setWorkspaceId(WS);
        t.setReqId(REQ);
        t.setTitle(id);
        t.setBoardColumn(Consts.COL_DONE);
        t.setCompletedAt(completedAt == null ? null : completedAt.atStartOfDay());
        t.setDueDate(dueDate);
        t.setTotalMinutes(totalMinutes);
        t.setEstimateMinutes(estimateMinutes);
        t.setItemType(itemType);
        return t;
    }

    private Task open(String id, LocalDate startDate, Integer totalMinutes, Integer estimateMinutes) {
        Task t = new Task();
        t.setId(id);
        t.setWorkspaceId(WS);
        t.setReqId(REQ);
        t.setTitle(id);
        t.setBoardColumn(Consts.COL_DOING);
        t.setStartDate(startDate);
        t.setTotalMinutes(totalMinutes);
        t.setEstimateMinutes(estimateMinutes);
        t.setItemType("task");
        return t;
    }

    private UserDayRow log(String userId, LocalDate day, int minutes) {
        UserDayRow row = new UserDayRow();
        row.setUserId(userId);
        row.setDay(day);
        row.setTotalMinutes(minutes);
        return row;
    }

    private AppUser user(String id, String displayName) {
        AppUser u = new AppUser();
        u.setId(id);
        u.setDisplayName(displayName);
        return u;
    }

    private com.hourglass.dto.VersionTestPlanSummary plan(String status, int cases, int executed, int failed, int blocked) {
        com.hourglass.dto.VersionTestPlanSummary p = new com.hourglass.dto.VersionTestPlanSummary();
        p.setStatus(status);
        p.setCaseCount(cases);
        p.setExecutedCount(executed);
        p.setFailedCount(failed);
        p.setBlockedCount(blocked);
        return p;
    }

    @Test
    void deriveTestStageFollowsFiveStates() {
        assertEquals("UNSUBMITTED", VersionPhaseService.deriveTestStage(null, false));
        assertEquals("SUBMITTED", VersionPhaseService.deriveTestStage(null, true));
        assertEquals("TESTING", VersionPhaseService.deriveTestStage(plan("running", 10, 0, 0, 0), true));
        assertEquals("TESTING", VersionPhaseService.deriveTestStage(plan("running", 10, 3, 0, 0), true));
        assertEquals("REGRESSION_PENDING", VersionPhaseService.deriveTestStage(plan("running", 10, 8, 2, 0), true));
        assertEquals("REGRESSION_PENDING", VersionPhaseService.deriveTestStage(plan("running", 10, 8, 0, 1), true));
        assertEquals("TEST_DONE", VersionPhaseService.deriveTestStage(plan("running", 10, 10, 0, 0), true));
        assertEquals("TEST_DONE", VersionPhaseService.deriveTestStage(plan("done", 10, 6, 0, 0), true));
        assertEquals("TEST_DONE", VersionPhaseService.deriveTestStage(plan("done", 10, 6, 1, 0), true),
                "计划已显式结束，不再因残留失败回退到待回归");
        assertEquals("TESTING", VersionPhaseService.deriveTestStage(plan("running", 0, 0, 0, 0), true),
                "已开始但尚未录入用例的计划显示测试中");
    }
}

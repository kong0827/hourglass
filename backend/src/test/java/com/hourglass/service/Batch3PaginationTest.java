package com.hourglass.service;

import com.hourglass.common.GitLabClient;
import com.hourglass.common.Paging;
import com.hourglass.dto.BranchPendingGroup;
import com.hourglass.dto.BranchQuery;
import com.hourglass.dto.BranchVersionTag;
import com.hourglass.dto.MilestoneView;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ProjectRiskView;
import com.hourglass.dto.ReqTaskAggRow;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.ProjectMilestone;
import com.hourglass.entity.ProjectRepo;
import com.hourglass.entity.ProjectSet;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Requirement;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.DevBranchAliasMapper;
import com.hourglass.mapper.DevBranchMapper;
import com.hourglass.mapper.ProjectMilestoneMapper;
import com.hourglass.mapper.ProjectRepoMapper;
import com.hourglass.mapper.ProjectRiskMapper;
import com.hourglass.mapper.ProjectSetMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.ReleaseMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class Batch3PaginationTest {

    private static final String WS = "W1";
    private static final String REQ = "R1";
    private static final String USER = "U1";

    /* ---------- Paging 工具 ---------- */

    @Test
    void pagingNormalizesDefaultsBoundsAndSlices() {
        assertEquals(0, Paging.offset(null));
        assertEquals(0, Paging.offset(-5));
        assertEquals(7, Paging.offset(7));
        assertEquals(20, Paging.limit(null));
        assertEquals(20, Paging.limit(0));
        assertEquals(20, Paging.limit(-3));
        assertEquals(100, Paging.limit(500));
        assertEquals(100, Paging.limit(100));
        assertEquals(5, Paging.limit(0, 5, 10));
        assertEquals(10, Paging.limit(99, 5, 10));

        List<String> rows = Arrays.asList("a", "b", "c", "d");
        assertTrue(Paging.slice(null, 0, 20).isEmpty());
        assertEquals(Arrays.asList("b", "c"), Paging.slice(rows, 1, 2));
        assertTrue(Paging.slice(rows, 10, 20).isEmpty());
        assertEquals(Collections.singletonList("a"), Paging.slice(rows, -2, 0), "负偏移按 0、非正 limit 按 1 处理");

        PageResult<String> page = Paging.slicePage(rows, 1, 2);
        assertEquals(4, page.getTotal());
        assertEquals(1, page.getOffset());
        assertEquals(2, page.getLimit());
        assertEquals(Arrays.asList("b", "c"), page.getItems());
        assertTrue(page.isHasMore());
        assertFalse(Paging.slicePage(rows, 3, 2).isHasMore());
        PageResult<String> empty = Paging.slicePage(null, null, null);
        assertEquals(0, empty.getTotal());
        assertTrue(empty.getItems().isEmpty());
        assertEquals(20, empty.getLimit());
    }

    /* ---------- 风险登记 ---------- */

    @Test
    void riskListPagesItemsButKeepsFullScopeCounts() {
        ProjectRiskMapper risks = mock(ProjectRiskMapper.class);
        RequirementMapper reqs = mock(RequirementMapper.class);
        ProjectVersionMapper versions = mock(ProjectVersionMapper.class);
        DemandMapper demands = mock(DemandMapper.class);
        TaskMapper tasks = mock(TaskMapper.class);
        ProjectAccessService access = mock(ProjectAccessService.class);
        ProjectRiskService service = new ProjectRiskService(risks, reqs, versions, demands, tasks, access);

        List<ProjectRiskView> all = new ArrayList<ProjectRiskView>();
        for (int i = 0; i < 5; i++) {
            ProjectRiskView v = riskView("K" + i, "open");
            v.setReqId(REQ);
            all.add(v);
        }
        when(access.hiddenProjectIds(WS, USER)).thenReturn(new HashSet<String>());
        when(risks.selectList(WS, null, null, null)).thenReturn(all);

        Map<String, Object> page = service.list(WS, USER, null, null, null, 1, 2);

        List<ProjectRiskView> items = (List<ProjectRiskView>) page.get("items");
        assertEquals(2, items.size());
        assertEquals("K1", items.get(0).getId());
        assertEquals("K2", items.get(1).getId());
        assertEquals(5, page.get("total"));
        assertEquals(1, page.get("offset"));
        assertEquals(2, page.get("limit"));
        assertEquals(Boolean.TRUE, page.get("hasMore"));
        Map<String, Object> counts = (Map<String, Object>) page.get("counts");
        assertEquals(5, counts.get("active"), "counts 仍按筛选范围全量统计");
        assertEquals(5, counts.get("open"));

        Map<String, Object> clamped = service.list(WS, USER, null, null, null, -9, 999);
        assertEquals(0, clamped.get("offset"));
        assertEquals(100, clamped.get("limit"));
        assertEquals(5, ((List<ProjectRiskView>) clamped.get("items")).size());
        assertEquals(Boolean.FALSE, clamped.get("hasMore"));

        Map<String, Object> tail = service.list(WS, USER, null, null, null, 4, 2);
        assertEquals(1, ((List<ProjectRiskView>) tail.get("items")).size());
        assertEquals(Boolean.FALSE, tail.get("hasMore"));

        Map<String, Object> defaults = service.list(WS, USER, null, null, null, null, null);
        assertEquals(20, defaults.get("limit"));
        assertEquals(5, ((List<ProjectRiskView>) defaults.get("items")).size());
    }

    @Test
    void riskOptionsPaginationReportsIndependentTotalsAndHasMore() {
        ProjectRiskMapper risks = mock(ProjectRiskMapper.class);
        RequirementMapper reqs = mock(RequirementMapper.class);
        ProjectVersionMapper versions = mock(ProjectVersionMapper.class);
        DemandMapper demands = mock(DemandMapper.class);
        TaskMapper tasks = mock(TaskMapper.class);
        ProjectAccessService access = mock(ProjectAccessService.class);
        ProjectRiskService service = new ProjectRiskService(risks, reqs, versions, demands, tasks, access);

        Requirement req = new Requirement();
        req.setId(REQ);
        req.setWorkspaceId(WS);
        req.setName("项目一");
        when(reqs.selectById(REQ)).thenReturn(req);
        when(versions.selectByReqCovering(WS, REQ)).thenReturn(Arrays.asList(
                version("V1"), version("V2"), version("V3")));
        List<Demand> demandRows = new ArrayList<Demand>();
        for (int i = 0; i < 5; i++) {
            Demand d = new Demand();
            d.setId("D" + i);
            d.setTitle("需求" + i);
            demandRows.add(d);
        }
        when(demands.selectByReq(WS, REQ)).thenReturn(demandRows);

        Map<String, Object> page = service.options(WS, USER, REQ, 1, 2);

        assertEquals(2, ((List<?>) page.get("versions")).size());
        assertEquals(2, ((List<?>) page.get("demands")).size());
        assertEquals(3, page.get("versionTotal"));
        assertEquals(5, page.get("demandTotal"));
        assertEquals(1, page.get("offset"));
        assertEquals(2, page.get("limit"));
        assertEquals(Boolean.FALSE, page.get("versionHasMore"));
        assertEquals(Boolean.TRUE, page.get("demandHasMore"));

        Map<String, Object> tail = service.options(WS, USER, REQ, 4, 2);
        assertTrue(((List<?>) tail.get("versions")).isEmpty());
        assertEquals(1, ((List<?>) tail.get("demands")).size());
        assertEquals(Boolean.FALSE, tail.get("versionHasMore"));
        assertEquals(Boolean.FALSE, tail.get("demandHasMore"));
    }

    /* ---------- 项目集 ---------- */

    @Test
    void projectSetListPageSlicesAfterVisibilityFilter() {
        ProjectSetMapper sets = mock(ProjectSetMapper.class);
        RequirementMapper reqs = mock(RequirementMapper.class);
        TaskMapper tasks = mock(TaskMapper.class);
        WorkspaceMemberMapper members = mock(WorkspaceMemberMapper.class);
        ProjectAccessService access = mock(ProjectAccessService.class);
        AuditService audit = mock(AuditService.class);
        ProjectSetService service = new ProjectSetService(sets, reqs, tasks, members, access, audit);

        when(access.canManage(WS, USER)).thenReturn(true);
        when(sets.selectAll(WS)).thenReturn(Arrays.asList(
                projectSet("S1", "集一", 0), projectSet("S2", "集二", 1), projectSet("S3", "集三", 2)));
        when(reqs.selectAll(WS)).thenReturn(Collections.<Requirement>emptyList());
        when(tasks.countByReq(WS)).thenReturn(Collections.<ReqTaskAggRow>emptyList());
        when(members.selectByWorkspace(WS)).thenReturn(Collections.emptyList());

        PageResult<ProjectSet> page = service.listPage(WS, USER, 1, 1);

        assertEquals(3, page.getTotal());
        assertEquals(1, page.getOffset());
        assertEquals(1, page.getLimit());
        assertEquals(1, page.getItems().size());
        assertEquals("S2", page.getItems().get(0).getId());
        assertTrue(page.isHasMore());

        PageResult<ProjectSet> clamped = service.listPage(WS, USER, -1, 500);
        assertEquals(0, clamped.getOffset());
        assertEquals(100, clamped.getLimit());
        assertEquals(3, clamped.getItems().size());
        assertFalse(clamped.isHasMore());

        PageResult<ProjectSet> beyond = service.listPage(WS, USER, 10, 20);
        assertEquals(3, beyond.getTotal());
        assertTrue(beyond.getItems().isEmpty());
        assertFalse(beyond.isHasMore());
    }

    /* ---------- 项目里程碑 ---------- */

    @Test
    void milestoneListPageUsesCountAndPageQuery() {
        ProjectMilestoneMapper milestones = mock(ProjectMilestoneMapper.class);
        ProjectVersionMapper versions = mock(ProjectVersionMapper.class);
        TaskMapper tasks = mock(TaskMapper.class);
        RequirementMapper reqs = mock(RequirementMapper.class);
        ReleaseMapper releases = mock(ReleaseMapper.class);
        UserMapper users = mock(UserMapper.class);
        ProjectAccessService access = mock(ProjectAccessService.class);
        ProjectMilestoneService service = new ProjectMilestoneService(
                milestones, versions, tasks, reqs, releases, users, access);

        Requirement req = new Requirement();
        req.setId(REQ);
        req.setWorkspaceId(WS);
        req.setOwnerUserId("U-owner");
        when(reqs.selectById(REQ)).thenReturn(req);
        when(milestones.countByReq(WS, REQ)).thenReturn(5);
        when(milestones.selectByReqPage(WS, REQ, 2, 2)).thenReturn(Arrays.asList(
                milestone("M2"), milestone("M3")));
        when(tasks.selectByReq(WS, REQ)).thenReturn(Collections.emptyList());
        when(milestones.selectTaskLinksByReq(WS, REQ)).thenReturn(Collections.emptyList());
        when(versions.selectByReqCovering(WS, REQ)).thenReturn(Collections.emptyList());

        PageResult<MilestoneView> page = service.listPage(WS, REQ, USER, 2, 2);

        assertEquals(5, page.getTotal());
        assertEquals(2, page.getOffset());
        assertEquals(2, page.getLimit());
        assertEquals(2, page.getItems().size());
        assertEquals("M2", page.getItems().get(0).getId());
        assertTrue(page.isHasMore());
        verify(access).assertView(WS, USER, REQ);

        /* 越界页不再查明细 SQL */
        PageResult<MilestoneView> beyond = service.listPage(WS, REQ, USER, 50, 20);
        assertEquals(5, beyond.getTotal());
        assertTrue(beyond.getItems().isEmpty());
        assertFalse(beyond.isHasMore());
        verify(milestones, never()).selectByReqPage(WS, REQ, 50, 20);
    }

    /* ---------- 分支版本 facets ---------- */

    @Test
    void branchVersionsPageClearsStatusVersionAndPagesFacets() {
        DevBranchMapper branchMapper = mock(DevBranchMapper.class);
        ProjectRepoMapper repoMapper = mock(ProjectRepoMapper.class);
        TaskMapper taskMapper = mock(TaskMapper.class);
        UserMapper userMapper = mock(UserMapper.class);
        ProjectAccessService access = mock(ProjectAccessService.class);
        BranchAccessService branchAccess = mock(BranchAccessService.class);
        RequirementMapper requirementMapper = mock(RequirementMapper.class);
        NotificationEventService events = mock(NotificationEventService.class);
        DeletionTraceService deletionTrace = mock(DeletionTraceService.class);
        RepoService repoService = mock(RepoService.class);
        GitLabClient gitLab = mock(GitLabClient.class);
        BranchService service = new BranchService(branchMapper, repoMapper, taskMapper, userMapper, access,
                branchAccess, requirementMapper, events, deletionTrace, repoService, gitLab);

        when(access.viewerScope(WS, USER)).thenReturn(USER);
        when(branchMapper.countVersionFacets(any(BranchQuery.class))).thenReturn(5);
        when(branchMapper.selectVersionFacetsPage(any(BranchQuery.class))).thenReturn(Arrays.asList(
                tag("V2"), tag("V3")));

        BranchQuery query = new BranchQuery();
        query.setStatus("dev");
        query.setVersionId("VX");
        PageResult<BranchVersionTag> page = service.versionsPage(WS, USER, query, 2, 2);

        assertEquals(5, page.getTotal());
        assertEquals(2, page.getOffset());
        assertEquals(2, page.getLimit());
        assertEquals(2, page.getItems().size());
        assertTrue(page.isHasMore());
        ArgumentCaptor<BranchQuery> captured = ArgumentCaptor.forClass(BranchQuery.class);
        verify(branchMapper).selectVersionFacetsPage(captured.capture());
        BranchQuery sent = captured.getValue();
        assertNull(sent.getStatus(), "版本 facets 不受分支状态筛选影响");
        assertNull(sent.getVersionId(), "版本 facets 不受当前版本筛选影响");
        assertEquals(2, sent.getOffset());
        assertEquals(2, sent.getLimit());
        assertEquals(USER, sent.getViewerId());
        assertEquals(WS, sent.getWorkspaceId());

        /* 越界时不再查明细 */
        PageResult<BranchVersionTag> beyond = service.versionsPage(WS, USER, query, 5, 20);
        assertEquals(5, beyond.getTotal());
        assertTrue(beyond.getItems().isEmpty());
        assertFalse(beyond.isHasMore());

        PageResult<BranchVersionTag> clamped = service.versionsPage(WS, USER, query, -3, 999);
        assertEquals(0, clamped.getOffset());
        assertEquals(100, clamped.getLimit());
    }

    /* ---------- 分支待确认分组 ---------- */

    @Test
    void pendingGroupsPagePagesByRepoKeyGroup() {
        ProjectRepoMapper repoMapper = mock(ProjectRepoMapper.class);
        DevBranchMapper branchMapper = mock(DevBranchMapper.class);
        DevBranchAliasMapper aliasMapper = mock(DevBranchAliasMapper.class);
        UserMapper userMapper = mock(UserMapper.class);
        RepoService repoService = mock(RepoService.class);
        ProjectAccessService access = mock(ProjectAccessService.class);
        BranchAccessService branchAccess = mock(BranchAccessService.class);
        GitLabClient gitLab = mock(GitLabClient.class);
        GitSyncService service = new GitSyncService(repoMapper, branchMapper, aliasMapper, userMapper,
                repoService, access, branchAccess, gitLab);

        when(access.viewerScope(WS, USER)).thenReturn(USER);
        when(branchMapper.countPendingGroupKeys(any(BranchQuery.class))).thenReturn(3);
        when(branchMapper.selectPendingGroupKeys(any(BranchQuery.class)))
                .thenReturn(Arrays.asList(null, "RP1"));
        DevBranch unbound = new DevBranch();
        unbound.setId("B0");
        unbound.setWorkspaceId(WS);
        unbound.setName("手动分支");
        DevBranch bound = new DevBranch();
        bound.setId("B1");
        bound.setWorkspaceId(WS);
        bound.setName("feature/x");
        bound.setRepoId("RP1");
        when(branchMapper.selectPendingByRepoKeys(any(BranchQuery.class), anyList(), eq(true)))
                .thenReturn(Arrays.asList(unbound, bound));
        ProjectRepo repo = new ProjectRepo();
        repo.setId("RP1");
        repo.setWorkspaceId(WS);
        repo.setReqId(REQ);
        repo.setReqName("项目一");
        repo.setName("主仓库");
        repo.setRepoUrl("https://gitlab.example.com/g/p");
        when(repoMapper.selectVisible(WS, USER)).thenReturn(Collections.singletonList(repo));

        PageResult<BranchPendingGroup> page = service.pendingGroupsPage(WS, USER, new BranchQuery(), null, null);

        assertEquals(3, page.getTotal(), "total 是仓库分组数而非分支条数");
        assertEquals(0, page.getOffset());
        assertEquals(20, page.getLimit());
        assertEquals(2, page.getItems().size());
        assertTrue(page.isHasMore());
        assertNull(page.getItems().get(0).getRepoId());
        assertEquals("已解绑仓库", page.getItems().get(0).getRepoName());
        assertEquals(1, page.getItems().get(0).getCount());
        assertEquals("RP1", page.getItems().get(1).getRepoId());
        assertEquals("主仓库", page.getItems().get(1).getRepoName());
        assertEquals("项目一", page.getItems().get(1).getReqName());

        ArgumentCaptor<List> repoIdsCaptor = ArgumentCaptor.forClass(List.class);
        verify(branchMapper).selectPendingByRepoKeys(any(BranchQuery.class), repoIdsCaptor.capture(), eq(true));
        assertEquals(Collections.singletonList("RP1"), repoIdsCaptor.getValue());

        /* 越界页不查 key 与明细 */
        when(branchMapper.countPendingGroupKeys(any(BranchQuery.class))).thenReturn(3);
        PageResult<BranchPendingGroup> beyond = service.pendingGroupsPage(WS, USER, new BranchQuery(), 3, 20);
        assertEquals(3, beyond.getTotal());
        assertTrue(beyond.getItems().isEmpty());
        assertFalse(beyond.isHasMore());
    }

    /* ---------- helpers ---------- */

    private static ProjectRiskView riskView(String id, String status) {
        ProjectRiskView v = new ProjectRiskView();
        v.setId(id);
        v.setStatus(status);
        v.setProbability("medium");
        v.setImpact("medium");
        v.setReviewDate(LocalDate.now().plusDays(10));
        v.setUpdatedAt(LocalDateTime.now());
        return v;
    }

    private static ProjectVersion version(String id) {
        ProjectVersion v = new ProjectVersion();
        v.setId(id);
        v.setWorkspaceId(WS);
        v.setReqId(REQ);
        v.setName(id);
        v.setStatus("active");
        return v;
    }

    private static ProjectSet projectSet(String id, String name, int sort) {
        ProjectSet s = new ProjectSet();
        s.setId(id);
        s.setWorkspaceId(WS);
        s.setName(name);
        s.setStatus("active");
        s.setColor("#8a8578");
        s.setSortOrder(sort);
        s.setOwnerUserId(USER);
        return s;
    }

    private static ProjectMilestone milestone(String id) {
        ProjectMilestone m = new ProjectMilestone();
        m.setId(id);
        m.setWorkspaceId(WS);
        m.setReqId(REQ);
        m.setName("里程碑" + id);
        m.setKind("custom");
        m.setTargetDate(LocalDate.now().plusDays(10));
        m.setOwnerUserId("U-owner");
        m.setKeyMilestone(true);
        m.setRevision(0L);
        return m;
    }

    private static BranchVersionTag tag(String versionId) {
        BranchVersionTag t = new BranchVersionTag();
        t.setVersionId(versionId);
        t.setName(versionId);
        t.setStatus("active");
        return t;
    }
}

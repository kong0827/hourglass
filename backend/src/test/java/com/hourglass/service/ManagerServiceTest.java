package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Consts;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.RoadmapEntry;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Category;
import com.hourglass.entity.Demand;
import com.hourglass.entity.ProjectMemberRole;
import com.hourglass.entity.ProjectMilestone;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.entity.TaskLog;
import com.hourglass.entity.TimeAgg;
import com.hourglass.entity.TimeLog;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ProjectMemberRoleMapper;
import com.hourglass.mapper.ProjectMilestoneMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskLogMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TimeLogMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ManagerServiceTest {

    private static final String WORKSPACE = "W1";
    private static final String VIEWER = "U1";
    private static final LocalDate TODAY = LocalDate.of(2026, 11, 11);
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-11-11T08:00:00Z"), ZoneId.of("UTC"));

    private final TaskMapper taskMapper = mock(TaskMapper.class);
    private final TaskLogMapper taskLogMapper = mock(TaskLogMapper.class);
    private final RequirementMapper requirementMapper = mock(RequirementMapper.class);
    private final TimeLogMapper timeLogMapper = mock(TimeLogMapper.class);
    private final WorkspaceMemberMapper memberMapper = mock(WorkspaceMemberMapper.class);
    private final AppNotificationService notificationService = mock(AppNotificationService.class);
    private final CategoryService categoryService = mock(CategoryService.class);
    private final ReleasePermissionService releasePermission = mock(ReleasePermissionService.class);
    private final ProjectMemberRoleMapper roleMapper = mock(ProjectMemberRoleMapper.class);
    private final DemandMapper demandMapper = mock(DemandMapper.class);
    private final UserMapper userMapper = mock(UserMapper.class);
    private final ProjectVersionMapper roadmapVersionMapper = mock(ProjectVersionMapper.class);
    private final ProjectMilestoneMapper roadmapMilestoneMapper = mock(ProjectMilestoneMapper.class);
    private final TaskAuditLogger taskAuditLogger = mock(TaskAuditLogger.class);
    private final AuditService auditService = mock(AuditService.class);

    @Test
    void portfolioHealthUsesOverdueStagnationAndOverload() {
        Requirement red = requirement("R1", "红色项目");
        Requirement orange = requirement("R2", "橙色项目");
        Requirement green = requirement("R3", "绿色项目");

        Task overdue = openTask("T1", "R1", "custom", 100);
        overdue.setDueDate(TODAY.minusDays(1));
        overdue.setCreatedAt(TODAY.minusDays(20).atStartOfDay());
        Task overloaded = openTask("T2", "R2", Consts.COL_DOING, 720);
        overloaded.setDueDate(TODAY);
        Task normal = openTask("T3", "R3", "custom", 100);

        ManagerService service = service(Arrays.asList(overdue, overloaded, normal),
                Arrays.asList(red, orange, green), Collections.<TimeAgg>emptyList(),
                Collections.<TimeLog>emptyList(), Collections.<WorkspaceMember>emptyList());
        Map<String, Object> portfolio = service.portfolio(WORKSPACE, VIEWER);
        List<Map<String, Object>> projects = castList(portfolio.get("projects"));

        assertEquals("red", project(projects, "R1").get("health"));
        assertEquals("orange", project(projects, "R2").get("health"));
        assertEquals("green", project(projects, "R3").get("health"));
        assertEquals(1, project(projects, "R3").get("doing"), "未配置规则的自定义列按正常处理计进行中");
        assertEquals(0, project(projects, "R3").get("backlog"));
        assertEquals(1, project(projects, "R2").get("doing"));
    }

    @Test
    void portfolioIgnoresRecycleBinTasks() {
        Requirement req = requirement("R1", "项目一");
        Task active = openTask("T1", "R1", "custom", 100);
        Task deleted = openTask("T2", "R1", "custom", 100);
        deleted.setDeletedAt(TODAY.atStartOfDay());

        ManagerService service = service(Arrays.asList(active, deleted),
                Collections.singletonList(req), Collections.<TimeAgg>emptyList(),
                Collections.<TimeLog>emptyList(), Collections.<WorkspaceMember>emptyList());
        List<Map<String, Object>> projects = castList(service.portfolio(WORKSPACE, VIEWER).get("projects"));

        assertEquals(1, project(projects, "R1").get("doing"));
        assertEquals(1, project(projects, "R1").get("total"), "回收站任务不计入");
    }

    @Test
    void statusBucketsFollowColumnProcessingRule() {
        Requirement req = requirement("R1", "项目一");
        Task backlog = openTask("T1", "R1", Consts.COL_BACKLOG, 60);
        backlog.setProcessingRule("normal");
        Task testing = openTask("T2", "R1", "testing", 60);
        testing.setProcessingRule("normal");
        Task waiting = openTask("T3", "R1", "waiting", 60);
        waiting.setProcessingRule("waiting");
        Task ended = openTask("T4", "R1", "accept", 60);
        ended.setProcessingRule("ended");
        Task done = openTask("T5", "R1", Consts.COL_DONE, 60);
        done.setCompletedAt(TODAY.atStartOfDay());

        ManagerService service = service(Arrays.asList(backlog, testing, waiting, ended, done),
                Collections.singletonList(req), Collections.<TimeAgg>emptyList(),
                Collections.<TimeLog>emptyList(), Collections.<WorkspaceMember>emptyList());
        Map<String, Object> p = project(castList(service.portfolio(WORKSPACE, VIEWER).get("projects")), "R1");
        assertEquals(2, p.get("backlog"), "待处理列（库内规则为 normal）与等待接续列计待处理");
        assertEquals(1, p.get("doing"), "正常处理的自定义列计进行中");
        assertEquals(1, p.get("ended"), "执行结束列单独计数，不计未完成");
        assertEquals(1, p.get("done"));

        Map<String, Object> counts = castMap(service.project(WORKSPACE, "R1", VIEWER).get("counts"));
        assertEquals(2, counts.get("backlog"));
        assertEquals(1, counts.get("doing"));
        assertEquals(1, counts.get("ended"));
        List<Map<String, Object>> weeks = castList(castMap(service.reports(WORKSPACE, "R1", VIEWER).get("flow")).get("weeks"));
        Map<String, Object> current = weeks.get(weeks.size() - 1);
        assertEquals(2, current.get("backlog"));
        assertEquals(1, current.get("doing"));
        assertEquals(1, current.get("ended"));
        assertEquals(1, current.get("done"));
    }

    @Test
    void endedColumnDoesNotCountAsOverdueButWaitingDoes() {
        Requirement req = requirement("R1", "项目一");
        Task ended = openTask("T1", "R1", "archive", 100);
        ended.setProcessingRule("ended");
        ended.setDueDate(TODAY.minusDays(3));
        Task waiting = openTask("T2", "R1", "waiting", 100);
        waiting.setProcessingRule("waiting");
        waiting.setDueDate(TODAY.minusDays(2));

        ManagerService service = service(Arrays.asList(ended, waiting),
                Collections.singletonList(req), Collections.<TimeAgg>emptyList(),
                Collections.<TimeLog>emptyList(), Collections.<WorkspaceMember>emptyList());
        List<Map<String, Object>> projects = castList(service.portfolio(WORKSPACE, VIEWER).get("projects"));
        assertEquals(1, project(projects, "R1").get("overdue"), "执行结束列不计逾期，等待列仍计");
        assertEquals("T2", castList(service.risks(WORKSPACE, VIEWER).get("overdue")).get(0).get("id"),
                "风险列表与项目逾期计数同一口径");
    }

    @Test
    void workloadUsesPerTaskRemainingAndLatestDueCapacity() {
        Requirement requirement = requirement("R1", "项目一");
        Task task = openTask("T1", "R1", Consts.COL_DOING, 700);
        task.setOwnerUserId("U1");
        task.setDueDate(TODAY);
        Task done = openTask("T2", "R1", Consts.COL_DONE, 10000);
        done.setOwnerUserId("U1");
        Task unassigned = openTask("T3", "R1", "custom", null);

        WorkspaceMember member = new WorkspaceMember();
        member.setUserId("U1");
        member.setDisplayName("Alice");
        WorkspaceMember loggedOnly = new WorkspaceMember();
        loggedOnly.setUserId("U2");
        loggedOnly.setDisplayName("Bob");
        TimeLog thisWeek = timeLog("U1", "T1", TODAY.atTime(9, 0), 60);
        TimeLog lastWeek = timeLog("U1", TODAY.minusWeeks(1).atTime(9, 0), 30);
        TimeLog loggedOnlyWeek = timeLog("U2", TODAY.atTime(10, 0), 45);

        ManagerService service = service(Arrays.asList(task, done, unassigned), Arrays.asList(requirement),
                Arrays.asList(actual("T1", 120)), Arrays.asList(thisWeek, lastWeek, loggedOnlyWeek),
                Arrays.asList(member, loggedOnly));
        Map<String, Object> workload = service.workload(WORKSPACE, VIEWER);
        List<Map<String, Object>> members = castList(workload.get("members"));
        Map<String, Object> alice = member(members, "U1");

        assertEquals(580, alice.get("remainingMinutes"), "剩余=max(预估-实际,0)");
        assertEquals(1, alice.get("workdays"));
        assertEquals(480, alice.get("capacityMinutes"));
        assertEquals(121, alice.get("loadPct"));
        assertEquals(true, alice.get("overloaded"));
        assertEquals(60, alice.get("weekMinutes"));
        assertEquals(30, alice.get("lastWeekMinutes"));
        assertEquals(Arrays.asList(0, 0, 60, 0, 0, 0, 0), alice.get("dayMinutes"));
        List<Map<String, Object>> tasks = castList(alice.get("tasks"));
        assertEquals(1, tasks.size(), "完成列任务不能进入工作量");
        assertEquals(120, tasks.get(0).get("totalMinutes"));
        assertEquals("项目一", tasks.get(0).get("reqName"));
        assertEquals("2026-11-09", workload.get("weekStart"), "周视图下钻需要周一日期");
        List<Map<String, Object>> aliceLogs = castList(alice.get("weekLogs"));
        assertEquals(1, aliceLogs.size(), "本周计时明细用于按周下钻，上周记录不进入");
        assertEquals(TODAY.toString(), aliceLogs.get(0).get("date"));
        assertEquals("T1", aliceLogs.get(0).get("taskId"));
        assertEquals("T1", aliceLogs.get(0).get("title"));
        assertEquals("项目一", aliceLogs.get(0).get("reqName"));
        assertEquals("R1", aliceLogs.get(0).get("reqId"), "计时明细带项目 ID 供前端关联跳转");
        assertEquals(60, aliceLogs.get(0).get("minutes"));
        List<Map<String, Object>> loggedOnlyLogs = castList(member(members, "U2").get("weekLogs"));
        assertEquals(1, loggedOnlyLogs.size());
        assertEquals("未关联工作项", loggedOnlyLogs.get(0).get("title"));
        assertEquals("未归类", loggedOnlyLogs.get(0).get("reqName"));
        assertEquals(null, loggedOnlyLogs.get(0).get("reqId"), "无工作项的计时 reqId 为空，前端回落纯文本");
        assertEquals("2026-11-02", workload.get("lastWeekStart"), "上周对比下钻需要上周周一日期");
        List<Map<String, Object>> aliceLastLogs = castList(alice.get("lastWeekLogs"));
        assertEquals(1, aliceLastLogs.size(), "上周计时明细用于差异下钻，本周记录不进入");
        assertEquals(TODAY.minusWeeks(1).toString(), aliceLastLogs.get(0).get("date"));
        assertEquals(30, aliceLastLogs.get(0).get("minutes"));
        assertEquals(0, castList(member(members, "U2").get("lastWeekLogs")).size());
        assertTrue(member(members, "unassigned") != null, "未指派任务也必须保留");
        assertEquals(45, member(members, "U2").get("weekMinutes"), "只有计时、无未完成任务成员也要进入周视图");
    }

    @Test
    void workloadMergesTestEstimateIntoTestOwnerLoad() {
        Requirement requirement = requirement("R1", "项目一");
        Task waiting = openTask("T1", "R1", Consts.COL_TEST, 0);
        waiting.setTestOwnerUserId("U9");
        waiting.setTestEstimateMinutes(240);
        Task testing = openTask("T2", "R1", Consts.COL_TESTING, 0);
        testing.setTestOwnerUserId("U9");
        testing.setTestEstimateMinutes(180);
        /* 已完成测试项：只计本周测试工时，不进测试剩余 */
        Task finished = openTask("T3", "R1", Consts.COL_DONE, 0);
        finished.setTestOwnerUserId("U9");
        finished.setTestEstimateMinutes(300);
        /* 既是开发负责人又兼测试：开发剩余与测试剩余合并进同一负载 */
        Task owned = openTask("T4", "R1", Consts.COL_DOING, 480);
        owned.setOwnerUserId("U1");
        Task ownedTesting = openTask("T5", "R1", Consts.COL_TEST, 0);
        ownedTesting.setTestOwnerUserId("U1");
        ownedTesting.setTestEstimateMinutes(60);

        WorkspaceMember developer = new WorkspaceMember();
        developer.setUserId("U1");
        developer.setDisplayName("Alice");
        WorkspaceMember tester = new WorkspaceMember();
        tester.setUserId("U9");
        tester.setDisplayName("Tess");
        TimeLog testLog = timeLog("U9", "T2", TODAY.atTime(9, 0), 54);
        TimeAgg tested = actual("T2", 54);
        tested.setTestMinutes(54);

        ManagerService service = service(Arrays.asList(waiting, testing, finished, owned, ownedTesting),
                Arrays.asList(requirement), Arrays.asList(tested),
                Arrays.asList(testLog), Arrays.asList(developer, tester));
        List<Map<String, Object>> members = castList(service.workload(WORKSPACE, VIEWER).get("members"));
        Map<String, Object> testerRow = member(members, "U9");

        assertTrue(testerRow != null, "只有测试在手项的成员也要出现在负载名册");
        assertEquals(0, testerRow.get("remainingMinutes"), "测试项不进开发剩余（名册合计去重口径）");
        assertEquals(366, testerRow.get("testRemainingMinutes"), "测试剩余 = 测试预估 − 测试窗口内已计工时");
        assertEquals(366, testerRow.get("loadRemainingMinutes"), "测试剩余并入成员总负载的剩余");
        assertEquals(2400, testerRow.get("capacityMinutes"), "没有截止日的测试项按默认 5 个工作日折算容量");
        assertEquals(15, testerRow.get("loadPct"), "测试剩余计入负载百分比");
        assertEquals(1, testerRow.get("testWaiting"));
        assertEquals(1, testerRow.get("testDoing"));
        assertEquals(54, testerRow.get("testWeekMinutes"), "本周测试工时按测试负责人的计时统计");
        assertEquals(2, castList(testerRow.get("testTaskRefs")).size(), "已完成测试项只计工时，不进在手计数");

        Map<String, Object> devRow = member(members, "U1");
        assertEquals(480, devRow.get("remainingMinutes"), "开发剩余保持 owner 口径");
        assertEquals(60, devRow.get("testRemainingMinutes"));
        assertEquals(540, devRow.get("loadRemainingMinutes"), "兼测试的成员负载按开发 + 测试剩余合并");
        assertEquals(23, devRow.get("loadPct"));
    }

    @Test
    void workloadRosterKeepsEveryMemberExceptSystemAdminAndUsesOwnDailyCapacity() {
        Task aliceTask = openTask("T1", "R1", Consts.COL_DOING, 1400);
        aliceTask.setOwnerUserId("U1");
        aliceTask.setDueDate(TODAY);
        Task adminTask = openTask("T2", "R1", Consts.COL_DOING, 600);
        adminTask.setOwnerUserId("U9");
        adminTask.setDueDate(TODAY);

        AppUser aliceUser = new AppUser();
        aliceUser.setId("U1");
        aliceUser.setWorkMaxHours(7);
        AppUser adminUser = new AppUser();
        adminUser.setId("U9");
        adminUser.setRole("admin");
        when(userMapper.selectByIds(any())).thenReturn(Arrays.asList(aliceUser, adminUser));

        ManagerService service = service(Arrays.asList(aliceTask, adminTask),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Arrays.asList(workspaceMember("U1", "Alice", "A", "开发"),
                        workspaceMember("U2", "Idle", "A", "开发"),
                        workspaceMember("U9", "管理员", "A", "开发")));
        List<Map<String, Object>> members = castList(service.workload(WORKSPACE, VIEWER).get("members"));

        Map<String, Object> alice = member(members, "U1");
        assertEquals(420, alice.get("capacityMinutes"), "容量按本人计时上限 7h × 1 个工作日");
        assertEquals(420, alice.get("capacityMinutesPerDay"), "每日容量按本人计时上限 7h");
        assertEquals(333, alice.get("loadPct"), "1400 ÷ 420 四舍五入");
        assertTrue(member(members, "U2") != null, "没有在途项的成员也要留在名册里");
        assertEquals(0, member(members, "U2").get("remainingMinutes"));
        assertEquals(2400, member(members, "U2").get("capacityMinutes"), "未设置计时上限按 8h × 默认 5 天");
        assertNull(member(members, "U9"), "系统管理员账号不占负载行");
    }

    @Test
    void workloadCapacityWindowIsCappedByConfigurableMaxWorkdays() {
        Task task = openTask("T1", "R1", Consts.COL_DOING, 100);
        task.setOwnerUserId("U1");
        task.setDueDate(TODAY.plusDays(60));

        ManagerService service = service(Collections.singletonList(task),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Collections.singletonList(workspaceMember("U1", "Alice", "A", "开发")));
        Map<String, Object> workload = service.workload(WORKSPACE, VIEWER);
        Map<String, Object> alice = member(castList(workload.get("members")), "U1");

        assertEquals(22, workload.get("maxWorkdays"), "窗口上限默认 22 个工作日");
        assertEquals(22, alice.get("workdays"), "截止日再远也只按窗口上限折算");
        assertEquals(22 * 480, alice.get("capacityMinutes"));

        ReflectionTestUtils.setField(service, "maxWorkdays", 10);
        Map<String, Object> narrowed = service.workload(WORKSPACE, VIEWER);
        assertEquals(10, narrowed.get("maxWorkdays"));
        assertEquals(10 * 480, member(castList(narrowed.get("members")), "U1").get("capacityMinutes"),
                "配置调小后容量窗口随之收紧");
    }

    @Test
    void workloadCapacityUsesStatutoryHolidaysAndExplainsDeduction() {
        Task task = openTask("T1", "R1", Consts.COL_DOING, 2880);
        task.setOwnerUserId("U1");
        task.setDueDate(LocalDate.of(2026, 10, 10));
        Clock october = Clock.fixed(Instant.parse("2026-09-28T08:00:00Z"), ZoneId.of("UTC"));

        ManagerService service = service(Collections.singletonList(task),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Collections.singletonList(workspaceMember("U1", "Alice", "A", "开发")),
                mock(ProjectAccessService.class), october);
        Map<String, Object> alice = member(castList(service.workload(WORKSPACE, VIEWER).get("members")), "U1");

        assertEquals(10, alice.get("baseWorkdays"), "基准按周一至周五");
        assertEquals(6, alice.get("workdays"), "扣 5 天国庆、加 1 天调休上班");
        assertEquals(4800, alice.get("baseCapacityMinutes"));
        assertEquals(2880, alice.get("capacityMinutes"), "调整后容量按真实工作日折算");
        assertEquals(2400, alice.get("holidayMinutes"));
        assertEquals(480, alice.get("makeupMinutes"));
        assertEquals(0, alice.get("capacityGapMinutes"));
        assertEquals(100, alice.get("loadPct"));
        assertEquals("2026-10-10", alice.get("capacityWindowEnd"));

        List<Map<String, Object>> adjustments = castList(alice.get("capacityAdjustments"));
        assertEquals(2, adjustments.size());
        assertEquals("国庆", adjustments.get(0).get("name"));
        assertEquals(-2400, adjustments.get(0).get("minutes"));
        assertEquals("makeup", adjustments.get(1).get("type"));

        Map<String, Object> projectAlice = member(castList(service.project(WORKSPACE, "R1", VIEWER).get("members")), "U1");
        assertEquals(2880, projectAlice.get("capacityMinutes"), "项目视图与成员视图同一容量口径");
        assertEquals(0, projectAlice.get("capacityGapMinutes"));
    }

    @Test
    void workloadSplitsMemberLoadByProjectWithoutReservation() {
        Task first = openTask("T1", "R1", Consts.COL_DOING, 1440);
        first.setOwnerUserId("U1");
        first.setDueDate(TODAY.plusDays(1));
        Task second = openTask("T2", "R2", Consts.COL_DOING, 480);
        second.setOwnerUserId("U1");
        second.setDueDate(TODAY.plusDays(1));

        ManagerService service = service(Arrays.asList(first, second),
                Arrays.asList(requirement("R1", "项目一"), requirement("R2", "项目二")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Collections.singletonList(workspaceMember("U1", "Alice", "A", "开发")));
        Map<String, Object> alice = member(castList(service.workload(WORKSPACE, VIEWER).get("members")), "U1");

        assertEquals(960, alice.get("capacityMinutes"), "今天到明天共 2 个工作日");
        assertEquals(1920, alice.get("loadRemainingMinutes"));
        assertEquals(-960, alice.get("capacityGapMinutes"));
        assertEquals(200, alice.get("loadPct"));

        List<Map<String, Object>> projects = castList(alice.get("projects"));
        Map<String, Object> p1 = project(projects, "R1");
        Map<String, Object> p2 = project(projects, "R2");
        assertEquals(75, p1.get("sharePct"), "按剩余工时拆分：1440 / 1920");
        assertEquals(150, p1.get("capacityPct"), "单个项目已占用 150% 调整后容量");
        assertEquals(25, p2.get("sharePct"));
        assertEquals(50, p2.get("capacityPct"));
    }

    @Test
    void roadmapMergesVersionsAndMilestonesAndSkipsHiddenProjects() {
        LocalDate to = TODAY.plusWeeks(8);
        ProjectVersion soon = roadmapVersion("V1", "R1", "v1.1", "planned", LocalDate.of(2026, 11, 20));
        soon.setTaskCount(4);
        soon.setDoneCount(1);
        ProjectVersion late = roadmapVersion("V2", "R2", "v2.0", "active", LocalDate.of(2026, 10, 30));
        late.setTaskCount(0);
        late.setDoneCount(0);
        ProjectVersion hidden = roadmapVersion("V3", "R3", "v3.0", "planned", LocalDate.of(2026, 11, 25));
        when(roadmapVersionMapper.selectUpcomingForRoadmap(WORKSPACE, to))
                .thenReturn(Arrays.asList(soon, late, hidden));

        ProjectMilestone mark = roadmapMilestone("M1", "R1", "封版", LocalDate.of(2026, 11, 15), "V1");
        mark.setKeyMilestone(true);
        ProjectMilestone overdueMark = roadmapMilestone("M2", "R2", "验收", LocalDate.of(2026, 10, 1), null);
        when(roadmapMilestoneMapper.selectUpcomingForRoadmap(WORKSPACE, to))
                .thenReturn(Arrays.asList(mark, overdueMark));

        ProjectAccessService access = mock(ProjectAccessService.class);
        when(access.hiddenProjectIds(WORKSPACE, VIEWER)).thenReturn(Collections.singleton("R3"));
        ManagerService service = service(Collections.<Task>emptyList(),
                Arrays.asList(requirement("R1", "项目一"), requirement("R2", "项目二"),
                        requirement("R3", "不可见项目")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Collections.<WorkspaceMember>emptyList(), access);

        Map<String, Object> roadmap = service.roadmap(WORKSPACE, VIEWER, null);
        assertEquals(8, roadmap.get("weeks"), "默认看未来 8 周");
        assertEquals(TODAY, roadmap.get("today"));
        assertEquals(to, roadmap.get("to"));

        List<RoadmapEntry> entries = (List<RoadmapEntry>) roadmap.get("entries");
        assertEquals(4, entries.size(), "隐藏项目的版本不出现");
        assertEquals("M2", entries.get(0).getId(), "按目标日排序：最早逾期里程碑在最前");
        assertEquals(true, entries.get(0).getOverdue());
        assertEquals("milestone", entries.get(0).getType());
        assertEquals("项目二", entries.get(0).getProjectName());
        assertEquals("V2", entries.get(1).getId());
        assertEquals(true, entries.get(1).getOverdue(), "目标日已过的版本标逾期但保留在路线图");
        assertEquals("M1", entries.get(2).getId());
        assertEquals("项目一", entries.get(2).getProjectName());
        assertEquals(true, entries.get(2).getKeyMilestone());
        assertEquals("pending", entries.get(2).getStatus());
        assertEquals("V1", entries.get(3).getId());
        assertEquals(25, entries.get(3).getProgressPct(), "版本进度取关联工作项完成数");
        assertEquals("planned", entries.get(3).getStatus());
    }

    @Test
    void roadmapCapsWeeksAndToleratesMissingMappers() {
        ManagerService service = service(Collections.<Task>emptyList(),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Collections.<WorkspaceMember>emptyList());
        Map<String, Object> capped = service.roadmap(WORKSPACE, VIEWER, 100);
        assertEquals(26, capped.get("weeks"));
        assertEquals(TODAY.plusWeeks(26), capped.get("to"));

        ManagerService bare = new ManagerService(taskMapper, requirementMapper, timeLogMapper, memberMapper,
                notificationService, mock(ProjectAccessService.class), categoryService, releasePermission,
                auditService, taskAuditLogger, CLOCK);
        Map<String, Object> empty = bare.roadmap(WORKSPACE, VIEWER, 4);
        assertTrue(castList(empty.get("entries")).isEmpty(), "未注入版本/里程碑 mapper 时返回空时间线");
    }

    @Test
    void projectUsesAverageTaskProgressAndCompletedTaskDeviation() {
        Task doing = openTask("T1", "R1", Consts.COL_DOING, 100);
        doing.setProgress(40);
        Task done = openTask("T2", "R1", Consts.COL_DONE, 200);
        ManagerService service = service(Arrays.asList(doing, done), Arrays.asList(requirement("R1", "项目一")),
                Arrays.asList(actual("T1", 500), actual("T2", 240)),
                Collections.<TimeLog>emptyList(), Collections.<WorkspaceMember>emptyList());

        Map<String, Object> metrics = castMap(service.project(WORKSPACE, "R1", VIEWER).get("metrics"));
        assertEquals(70, metrics.get("progressPct"));
        assertEquals(20.0, metrics.get("deviationPct"), "偏差只计算已完成任务，不能混入进行中实际工时");
        List<Map<String, Object>> projects = castList(service.portfolio(WORKSPACE, VIEWER).get("projects"));
        assertEquals(70, project(projects, "R1").get("progressPct"));
    }

    @Test
    void deliveryUsesNearestRankPercentilesAndExclusiveBucketBoundaries() {
        List<Task> tasks = new ArrayList<Task>();
        LocalDate start = LocalDate.of(2026, 1, 1);
        for (int days = 1; days <= 20; days++) {
            Task task = openTask("T" + days, "R1", Consts.COL_DONE, 0);
            task.setStartDate(start);
            task.setCompletedAt(start.plusDays(days).atStartOfDay());
            tasks.add(task);
        }
        ManagerService service = service(tasks, Arrays.asList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Collections.<WorkspaceMember>emptyList());

        Map<String, Object> reports = service.reports(WORKSPACE, "R1", VIEWER);
        Map<String, Object> delivery = castMap(reports.get("delivery"));
        assertEquals(10L, delivery.get("p50Days"));
        assertEquals(17L, delivery.get("p85Days"));
        assertEquals(10.5, delivery.get("averageDays"));
        List<Map<String, Object>> buckets = castList(delivery.get("buckets"));
        assertEquals(0, buckets.get(0).get("count"));
        assertEquals(2, buckets.get(1).get("count"));
        assertEquals(5, buckets.get(2).get("count"));
        assertEquals(13, buckets.get(3).get("count"));
    }

    @Test
    void burndownSubtractsOnlyActualWorkCompletedByEachDate() {
        Task first = openTask("T1", "R1", Consts.COL_DONE, 300);
        first.setCompletedAt(TODAY.minusDays(1).atStartOfDay());
        Task second = openTask("T2", "R1", Consts.COL_DONE, 200);
        second.setCompletedAt(TODAY.atStartOfDay());
        ManagerService service = service(Arrays.asList(first, second),
                Arrays.asList(requirement("R1", "项目一")),
                Arrays.asList(actual("T1", 120), actual("T2", 80)),
                Collections.<TimeLog>emptyList(), Collections.<WorkspaceMember>emptyList());

        Map<String, Object> burndown = castMap(service.reports(WORKSPACE, null, VIEWER).get("burndown"));
        List<Map<String, Object>> points = castList(burndown.get("points"));
        assertEquals(14, points.size());
        assertEquals(380, points.get(12).get("remainingMinutes"));
        assertEquals(300, points.get(13).get("remainingMinutes"));
        assertEquals(500, points.get(0).get("idealMinutes"));
        assertEquals(0, points.get(13).get("idealMinutes"));
    }

    @Test
    void hiddenProjectTimeIsExcludedFromPortfolioAndWorkload() {
        Requirement visible = requirement("R1", "可见项目");
        Requirement hidden = requirement("R2", "隐藏项目");
        Task visibleTask = openTask("T1", "R1", Consts.COL_DOING, 600);
        visibleTask.setOwnerUserId("U1");
        visibleTask.setDueDate(TODAY);
        Task hiddenTask = openTask("T2", "R2", Consts.COL_DOING, 600);
        hiddenTask.setOwnerUserId("U2");
        hiddenTask.setDueDate(TODAY);

        WorkspaceMember alice = new WorkspaceMember();
        alice.setUserId("U1");
        alice.setDisplayName("Alice");
        WorkspaceMember bob = new WorkspaceMember();
        bob.setUserId("U2");
        bob.setDisplayName("Bob");

        TimeLog visibleLog = timeLog("U1", "T1", TODAY.atTime(9, 0), 60);
        TimeLog hiddenLog = timeLog("U2", "T2", TODAY.atTime(9, 0), 45);
        TimeLog untaskedLog = timeLog("U1", null, TODAY.atTime(10, 0), 30);

        ProjectAccessService access = mock(ProjectAccessService.class);
        when(access.hiddenProjectIds(WORKSPACE, VIEWER)).thenReturn(Collections.singleton("R2"));
        ManagerService service = service(Arrays.asList(visibleTask, hiddenTask),
                Arrays.asList(visible, hidden), Collections.<TimeAgg>emptyList(),
                Arrays.asList(visibleLog, hiddenLog, untaskedLog), Arrays.asList(alice, bob), access);

        Map<String, Object> portfolio = service.portfolio(WORKSPACE, VIEWER);
        Map<String, Object> kpis = castMap(portfolio.get("kpis"));
        assertEquals(90, kpis.get("weekWorkMinutes"), "隐藏项目工时不能进入周工时，未关联任务的计时保留");
        Map<String, Object> byTask = castMap(portfolio.get("weekWorkByTask"));
        assertEquals(60, byTask.get("T1"));
        assertFalse(byTask.containsKey("T2"));

        Map<String, Object> workload = service.workload(WORKSPACE, VIEWER);
        List<Map<String, Object>> members = castList(workload.get("members"));
        assertEquals(90, member(members, "U1").get("weekMinutes"));
        Map<String, Object> bobRow = member(members, "U2");
        assertTrue(bobRow != null, "名册不做过滤：没有可见在途项的成员仍占一行");
        assertEquals(0, bobRow.get("weekMinutes"), "隐藏项目的计时不能进入成员工时");
        assertEquals(0, bobRow.get("remainingMinutes"));
    }

    @Test
    void portfolioSplitsRollingWeekFromPreviousSevenDays() {
        Requirement requirement = requirement("R1", "项目一");
        Task thisWeek = openTask("T1", "R1", Consts.COL_DONE, 600);
        thisWeek.setCompletedAt(TODAY.minusDays(1).atStartOfDay());
        Task lastWeek = openTask("T2", "R1", Consts.COL_DONE, 600);
        lastWeek.setCompletedAt(TODAY.minusDays(8).atStartOfDay());
        Task tooOld = openTask("T3", "R1", Consts.COL_DONE, 600);
        tooOld.setCompletedAt(TODAY.minusDays(20).atStartOfDay());

        TimeLog nowLog = timeLog("U1", "T1", TODAY.atTime(9, 0), 60);
        TimeLog prevLog = timeLog("U1", "T2", TODAY.minusDays(8).atTime(9, 0), 30);
        TimeLog oldLog = timeLog("U1", "T3", TODAY.minusDays(20).atTime(9, 0), 500);
        ManagerService service = service(Arrays.asList(thisWeek, lastWeek, tooOld),
                Collections.singletonList(requirement), Collections.<TimeAgg>emptyList(),
                Arrays.asList(nowLog, prevLog, oldLog), Collections.<WorkspaceMember>emptyList());

        Map<String, Object> portfolio = service.portfolio(WORKSPACE, VIEWER);
        Map<String, Object> kpis = castMap(portfolio.get("kpis"));
        assertEquals(TODAY.minusDays(6), kpis.get("weekFrom"));
        assertEquals(TODAY, kpis.get("weekTo"));
        assertEquals(1, kpis.get("weekCompleted"), "近 7 天完成只算滚动窗口内");
        assertEquals(1, kpis.get("weekCompletedPrev"), "前 7 天单独统计，供结论条对比");
        assertEquals(60, kpis.get("weekWorkMinutes"));
        assertEquals(30, kpis.get("weekWorkMinutesPrev"), "前 7 天计时不能混进本周工时");
        Map<String, Object> byTask = castMap(portfolio.get("weekWorkByTask"));
        assertEquals(60, byTask.get("T1"));
        assertFalse(byTask.containsKey("T2"), "前 7 天的计时只进对比值，不进本周明细");
        assertFalse(byTask.containsKey("T3"));
    }

    @Test
    void portfolioTrendComparesOverdueBlockedAndDeviationWithSevenDaysAgo() {
        Requirement req = requirement("R1", "项目一");
        Task overdueLong = openTask("T1", "R1", Consts.COL_DOING, 100);
        overdueLong.setCreatedAt(TODAY.minusDays(20).atStartOfDay());
        overdueLong.setDueDate(TODAY.minusDays(8));
        Task overdueNew = openTask("T2", "R1", Consts.COL_DOING, 100);
        overdueNew.setCreatedAt(TODAY.minusDays(20).atStartOfDay());
        overdueNew.setDueDate(TODAY.minusDays(5));
        Task blockedLong = openTask("T3", "R1", Consts.COL_DOING, 100);
        blockedLong.setCreatedAt(TODAY.minusDays(20).atStartOfDay());
        blockedLong.setBlocked(true);
        Task blockedNew = openTask("T4", "R1", Consts.COL_DOING, 100);
        blockedNew.setCreatedAt(TODAY.minusDays(20).atStartOfDay());
        blockedNew.setBlocked(true);
        Task doneNow = openTask("T5", "R1", Consts.COL_DONE, 1000);
        doneNow.setCreatedAt(TODAY.minusDays(20).atStartOfDay());
        doneNow.setCompletedAt(TODAY.minusDays(2).atStartOfDay());
        Task donePrev = openTask("T6", "R1", Consts.COL_DONE, 500);
        donePrev.setCreatedAt(TODAY.minusDays(20).atStartOfDay());
        donePrev.setCompletedAt(TODAY.minusDays(8).atStartOfDay());
        Task resolved = openTask("T7", "R1", Consts.COL_DOING, 100);
        resolved.setCreatedAt(TODAY.minusDays(20).atStartOfDay());
        Task blockedAfterCutoff = openTask("T8", "R1", Consts.COL_DOING, 100);
        blockedAfterCutoff.setCreatedAt(TODAY.minusDays(3).atStartOfDay());
        blockedAfterCutoff.setBlocked(true);

        List<TimeAgg> actual = Arrays.asList(actual("T5", 1200), actual("T6", 400));
        ManagerService service = service(
                Arrays.asList(overdueLong, overdueNew, blockedLong, blockedNew, doneNow, donePrev, resolved, blockedAfterCutoff),
                Collections.singletonList(req), actual, Collections.<TimeLog>emptyList(), Collections.<WorkspaceMember>emptyList());
        when(taskLogMapper.selectBlockedEvents(WORKSPACE)).thenReturn(Arrays.asList(
                blockedEvent("T3", "标记为被阻塞（等接口）", TODAY.minusDays(12).atStartOfDay()),
                blockedEvent("T4", "标记为被阻塞", TODAY.minusDays(1).atStartOfDay()),
                blockedEvent("T7", "标记为被阻塞", TODAY.minusDays(12).atStartOfDay()),
                blockedEvent("T7", "解除阻塞", TODAY.minusDays(9).atStartOfDay())));

        Map<String, Object> portfolio = service.portfolio(WORKSPACE, VIEWER);
        Map<String, Object> trend = castMap(portfolio.get("trend"));
        assertEquals(TODAY.minusDays(7), trend.get("since"), "对比基点是 7 天前");
        assertEquals(2, trend.get("overdueNow"));
        assertEquals(1, trend.get("overduePrev"), "7 天前只有截止日早于基点的 T1 已逾期");
        assertEquals(1, trend.get("overdueDelta"));
        assertEquals(3, trend.get("blockedNow"), "T3、T4、T8 当前被阻塞");
        assertEquals(1, trend.get("blockedPrev"), "T3 在 7 天前已阻塞；T4 是之后才标记；T7 之前已解除；T8 当时还不存在");
        assertEquals(2, trend.get("blockedDelta"));
        assertEquals(1, trend.get("completedNow"));
        assertEquals(1, trend.get("completedPrev"));
        assertEquals(20.0, trend.get("deviationPctNow"), "近 7 天完成：(1200-1000)/1000");
        assertEquals(-20.0, trend.get("deviationPctPrev"), "前 7 天完成：(400-500)/500");
        assertEquals(40.0, trend.get("deviationDelta"), "偏差扩大 40 个百分点");

        Map<String, Object> cardTrend = castMap(project(castList(portfolio.get("projects")), "R1").get("trend"));
        assertEquals(2, cardTrend.get("overdueNow"));
        assertEquals(3, cardTrend.get("blockedNow"));
        assertEquals(20.0, cardTrend.get("deviationPctNow"));

        Map<String, Object> projectTrend = castMap(service.project(WORKSPACE, "R1", VIEWER).get("trend"));
        assertEquals(1, projectTrend.get("overdueDelta"));
        assertEquals(2, projectTrend.get("blockedDelta"));
        assertEquals(40.0, projectTrend.get("deviationDelta"));
    }

    @Test
    void workloadRangeSumsOnlyInsideRangeAndScalesCapacityByWorkdays() {
        Requirement requirement = requirement("R1", "项目一");
        Task task = openTask("T1", "R1", Consts.COL_DOING, 700);
        task.setOwnerUserId("U1");
        task.setDueDate(TODAY);
        WorkspaceMember member = new WorkspaceMember();
        member.setUserId("U1");
        member.setDisplayName("Alice");

        TimeLog inside = timeLog("U1", "T1", TODAY.atTime(9, 0), 60);
        TimeLog alsoInside = timeLog("U1", "T1", TODAY.minusDays(5).atTime(9, 0), 90);
        TimeLog outside = timeLog("U1", "T1", TODAY.minusDays(30).atTime(9, 0), 500);
        ManagerService service = service(Collections.singletonList(task), Collections.singletonList(requirement),
                Collections.<TimeAgg>emptyList(), Arrays.asList(inside, alsoInside, outside),
                Collections.singletonList(member));

        /* 连续 14 天必含 10 个工作日，与起算日是周几无关 */
        Map<String, Object> range = service.workload(WORKSPACE, VIEWER, TODAY.minusDays(13), TODAY);
        assertEquals("2026-10-29", range.get("rangeFrom"));
        assertEquals(TODAY.toString(), range.get("rangeTo"));
        assertEquals(10, range.get("rangeWorkdays"), "区间容量按区间内工作日折算，不能沿用 5 天周容量");
        Map<String, Object> alice = member(castList(range.get("members")), "U1");
        assertEquals(150, alice.get("rangeMinutes"), "区间外的计时不能混进区间合计");
        assertEquals(60, alice.get("weekMinutes"), "周口径与区间口径同时产出，桌面端不受影响");

        Map<String, Object> clamped = service.workload(WORKSPACE, VIEWER, TODAY.minusDays(200), TODAY);
        assertEquals(TODAY.minusDays(91).toString(), clamped.get("rangeFrom"), "超长区间从终点往前截到 92 天");

        Map<String, Object> swapped = service.workload(WORKSPACE, VIEWER, TODAY, TODAY.minusDays(3));
        assertEquals(TODAY.minusDays(3).toString(), swapped.get("rangeFrom"), "起终点写反要自动交换");
        assertEquals(TODAY.toString(), swapped.get("rangeTo"));

        Map<String, Object> plain = service.workload(WORKSPACE, VIEWER);
        assertNull(plain.get("rangeFrom"), "桌面端不传区间时不产出区间字段");
        assertNull(member(castList(plain.get("members")), "U1").get("rangeMinutes"));
    }

    @Test
    void legacyTextOwnerMergesIntoResolvedAccountWithoutDoublingHours() {
        Requirement requirement = requirement("R1", "项目一");
        Task byId = openTask("T1", "R1", Consts.COL_DOING, 120);
        byId.setOwnerUserId("U1");
        byId.setDueDate(TODAY);
        /* 历史数据：只有负责人文本，没有账号ID */
        Task byName = openTask("T2", "R1", Consts.COL_BACKLOG, 60);
        byName.setOwner("Alice");
        byName.setDueDate(TODAY);
        WorkspaceMember member = new WorkspaceMember();
        member.setUserId("U1");
        member.setDisplayName("Alice");
        TimeLog log = timeLog("U1", "T1", TODAY.atTime(9, 0), 90);
        ManagerService service = service(Arrays.asList(byId, byName), Collections.singletonList(requirement),
                Collections.<TimeAgg>emptyList(), Collections.singletonList(log),
                Collections.singletonList(member));

        Map<String, Object> range = service.workload(WORKSPACE, VIEWER, TODAY.minusDays(6), TODAY);
        List<Map<String, Object>> members = castList(range.get("members"));
        assertEquals(1, members.size(), "同一账号的按ID与按名字任务必须合成一行");
        assertNull(member(members, "Alice"), "能解析到成员的文本负责人不能单独成行");
        assertEquals(90, member(members, "U1").get("rangeMinutes"), "工时只统计一遍");
    }

    @Test
    void defectTrendCountsOpenedClosedAndOpenByWeek() {
        Task openBug = openTask("T1", "R1", Consts.COL_DOING, 100);
        openBug.setItemType("bug");
        openBug.setCreatedAt(TODAY.minusDays(1).atStartOfDay());
        openBug.setSeverity("major");

        Task closedBug = openTask("T2", "R1", Consts.COL_DONE, 100);
        closedBug.setItemType("bug");
        closedBug.setCreatedAt(LocalDate.of(2026, 10, 6).atStartOfDay());
        closedBug.setCompletedAt(TODAY.minusDays(1).atStartOfDay());

        Task oldClosedBug = openTask("T3", "R1", Consts.COL_DONE, 100);
        oldClosedBug.setItemType("bug");
        oldClosedBug.setCreatedAt(LocalDate.of(2026, 10, 21).atStartOfDay());
        oldClosedBug.setCompletedAt(LocalDate.of(2026, 10, 22).atStartOfDay());

        Task story = openTask("T4", "R1", Consts.COL_BACKLOG, 100);
        story.setItemType("story");
        story.setCreatedAt(TODAY.minusDays(1).atStartOfDay());

        ManagerService service = service(Arrays.asList(openBug, closedBug, oldClosedBug, story),
                Collections.singletonList(requirement("R1", "项目一")), Collections.<TimeAgg>emptyList(),
                Collections.<TimeLog>emptyList(), Collections.<WorkspaceMember>emptyList());
        Map<String, Object> defects = castMap(service.reports(WORKSPACE, null, VIEWER).get("defects"));

        List<Map<String, Object>> weeks = castList(defects.get("weeks"));
        assertEquals(8, weeks.size());
        assertEquals(1, defects.get("openCount"), "存量只统计最后一周周末仍未关闭的缺陷");

        Map<String, Object> current = week(weeks, LocalDate.of(2026, 11, 9));
        assertEquals(1, current.get("opened"), "本周新增只算 bug");
        assertEquals(1, current.get("closed"), "本周关闭只算 bug");
        assertEquals(1, current.get("open"));

        Map<String, Object> historical = week(weeks, LocalDate.of(2026, 10, 19));
        assertEquals(1, historical.get("opened"));
        assertEquals(1, historical.get("closed"));
        assertEquals(1, historical.get("open"), "当周即关闭的缺陷不计入周末存量（否则为 2）");
    }

    @Test
    void nudgesCountOnlyNotificationsActuallyWrittenAndReportDeduped() {
        Task fresh = openTask("T1", "R1", Consts.COL_BACKLOG, 60);
        fresh.setOwnerUserId("U1");
        Task recent = openTask("T2", "R1", Consts.COL_BACKLOG, 60);
        recent.setOwnerUserId("U1");
        Task broken = openTask("T3", "R1", Consts.COL_BACKLOG, 60);
        broken.setOwnerUserId("U1");
        WorkspaceMember member = new WorkspaceMember();
        member.setUserId("U1");
        member.setDisplayName("Alice");
        ProjectAccessService access = mock(ProjectAccessService.class);
        when(access.canManage(WORKSPACE, "M1")).thenReturn(true);
        when(access.hiddenProjectIds(WORKSPACE, "M1")).thenReturn(Collections.<String>emptySet());
        when(access.canViewTask(eq(WORKSPACE), eq("U1"), any(Task.class))).thenReturn(true);
        ManagerService service = service(Arrays.asList(fresh, recent, broken), Collections.<Requirement>emptyList(),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Collections.singletonList(member), access);
        when(notificationService.pushResult(eq("U1"), eq(WORKSPACE), eq("manager_nudge"), any(), any(), eq("T1")))
                .thenReturn(AppNotificationService.PushResult.INSERTED);
        when(notificationService.pushResult(eq("U1"), eq(WORKSPACE), eq("manager_nudge"), any(), any(), eq("T2")))
                .thenReturn(AppNotificationService.PushResult.DEDUPED);
        when(notificationService.pushResult(eq("U1"), eq(WORKSPACE), eq("manager_nudge"), any(), any(), eq("T3")))
                .thenReturn(AppNotificationService.PushResult.FAILED);

        Map<String, Object> result = service.nudges(WORKSPACE, "M1", Arrays.asList("T1", "T2", "T3"));
        assertEquals(1, result.get("sent"), "6 小时去重命中的不计入已发送");
        assertEquals(1, result.get("deduped"));
        assertEquals(1, result.get("failed"), "写入失败既不算发送也不算去重");
        assertEquals(0, result.get("skipped"));
        verify(auditService).recordCurrent(eq(WORKSPACE), eq("manager_nudge"), eq("workspace"), eq(WORKSPACE),
                isNull(), eq(true), contains("催办 1 个工作项：T1"), isNull());
        verify(taskAuditLogger).log(eq("M1"), eq(WORKSPACE), eq("T1"), eq("nudge"),
                contains("被管理员催办"));
        verify(taskAuditLogger, never()).log(any(), any(), eq("T2"), any(), any());
    }

    @Test
    void nudgeBatchSkipsInvalidTaskInsteadOfAborting() {
        Task fresh = openTask("T1", "R1", Consts.COL_BACKLOG, 60);
        fresh.setOwnerUserId("U1");
        WorkspaceMember member = new WorkspaceMember();
        member.setUserId("U1");
        member.setDisplayName("Alice");
        ProjectAccessService access = mock(ProjectAccessService.class);
        when(access.canManage(WORKSPACE, "M1")).thenReturn(true);
        when(access.hiddenProjectIds(WORKSPACE, "M1")).thenReturn(Collections.<String>emptySet());
        when(access.canViewTask(eq(WORKSPACE), eq("U1"), any(Task.class))).thenReturn(true);
        ManagerService service = service(Collections.singletonList(fresh), Collections.<Requirement>emptyList(),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Collections.singletonList(member), access);
        when(notificationService.pushResult(eq("U1"), eq(WORKSPACE), eq("manager_nudge"), any(), any(), eq("T1")))
                .thenReturn(AppNotificationService.PushResult.INSERTED);

        /* 不存在的 ID 只计入 skipped，批量里其余任务照常催办 */
        Map<String, Object> result = service.nudges(WORKSPACE, "M1", Arrays.asList("T1", "MISSING"));
        assertEquals(1, result.get("sent"));
        assertEquals(1, result.get("skipped"));
        assertEquals(0, result.get("failed"));
        verify(auditService).recordCurrent(eq(WORKSPACE), eq("manager_nudge"), eq("workspace"), eq(WORKSPACE),
                isNull(), eq(true), contains("催办 1 个工作项：T1"), isNull());
        verify(taskAuditLogger).log(eq("M1"), eq(WORKSPACE), eq("T1"), eq("nudge"),
                contains("被管理员催办"));
    }

    @Test
    void projectModulesReconcileWithProjectTotals() {
        Requirement req = requirement("R1", "项目一");
        Category sales = category("G1", "客户与会员");
        Category empty = category("G2", "空模块");

        Task done = openTask("T1", "R1", Consts.COL_DONE, 60);
        done.setCategoryId("G1");
        done.setTotalMinutes(120);
        done.setCompletedAt(TODAY.atStartOfDay());
        Task doing = openTask("T2", "R1", Consts.COL_DOING, 60);
        doing.setCategoryId("G1");
        doing.setTotalMinutes(30);
        doing.setProgress(50);
        Task unassigned = openTask("T3", "R1", Consts.COL_BACKLOG, 30);
        unassigned.setCategoryId("");
        unassigned.setTotalMinutes(0);

        ManagerService service = service(Arrays.asList(done, doing, unassigned),
                Collections.singletonList(req), Arrays.asList(actual("T1", 120), actual("T2", 30)),
                Collections.<TimeLog>emptyList(), Collections.<WorkspaceMember>emptyList());
        when(categoryService.list(WORKSPACE, "R1")).thenReturn(Arrays.asList(sales, empty));
        Map<String, Object> result = service.project(WORKSPACE, "R1", VIEWER);

        List<Map<String, Object>> modules = castList(result.get("modules"));
        assertEquals(2, modules.size(), "零工作项的模块也要列出");
        Map<String, Object> first = modules.get(0);
        assertEquals("客户与会员", first.get("name"));
        assertEquals(2, first.get("total"));
        assertEquals(1, first.get("done"));
        assertEquals(120, first.get("estimateMinutes"));
        assertEquals(150, first.get("actualMinutes"));
        assertEquals(30, first.get("remainingMinutes"), "只剩未完成工作项的预估差额");
        assertEquals(75, first.get("progressPct"), "模块进度按工作项完成度平均");
        assertEquals(100.0, ((Number) first.get("deviationPct")).doubleValue(), 0.001);
        Map<String, Object> emptyModule = modules.get(1);
        assertEquals(0, emptyModule.get("total"));
        assertEquals(0, emptyModule.get("progressPct"));
        assertNull(emptyModule.get("deviationPct"));

        Map<String, Object> unassignedRow = castMap(result.get("unassigned"));
        assertEquals(1, unassignedRow.get("total"));
        assertEquals(30, unassignedRow.get("estimateMinutes"));

        Map<String, Object> projectMetrics = castMap(result.get("metrics"));
        assertEquals(150, projectMetrics.get("estimateMinutes"));
        assertEquals(150, projectMetrics.get("actualMinutes"));
        assertEquals(60, projectMetrics.get("remainingMinutes"), "模块剩余 30 + 未指定 30");
        assertEquals(50, projectMetrics.get("progressPct"), "项目进度按全部工作项计算，不是模块百分比平均");
        assertEquals((Integer) 150, (Integer) first.get("estimateMinutes") + (Integer) unassignedRow.get("estimateMinutes"),
                "Σ模块 + 未指定 = 项目合计");
        assertFalse((Boolean) result.get("canManageModules"));

        when(releasePermission.canManageProject(VIEWER, WORKSPACE, "R1")).thenReturn(true);
        assertTrue((Boolean) service.project(WORKSPACE, "R1", VIEWER).get("canManageModules"));
    }

    @Test
    void projectTasksFillLegacyCrossProjectDemandTitle() {
        /* sql/106 口径 7 保留的跨项目关联：驾驶舱清单仍要显示需求标题，由空间范围批量补齐 */
        Requirement req = requirement("R1", "项目一");
        Task linked = openTask("T1", "R1", Consts.COL_DOING, 60);
        linked.setDemandId("D2");
        Task plain = openTask("T2", "R1", Consts.COL_DOING, 60);
        when(demandMapper.selectByReq(WORKSPACE, "R1")).thenReturn(Collections.<Demand>emptyList());
        Demand legacy = new Demand();
        legacy.setId("D2");
        legacy.setWorkspaceId(WORKSPACE);
        legacy.setReqId("R2");
        legacy.setTitle("跨项目需求");
        when(demandMapper.selectByIds(WORKSPACE, Collections.singletonList("D2")))
                .thenReturn(Collections.singletonList(legacy));

        ManagerService service = service(Arrays.asList(linked, plain), Collections.singletonList(req),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Collections.<WorkspaceMember>emptyList());
        List<Map<String, Object>> tasks = castList(service.project(WORKSPACE, "R1", VIEWER).get("tasks"));

        assertEquals("跨项目需求", task(tasks, "T1").get("demandTitle"));
        assertNull(task(tasks, "T2").get("demandTitle"));
        verify(demandMapper).selectByIds(WORKSPACE, Collections.singletonList("D2"));
    }

    @Test
    void projectSplitsActualMinutesIntoDevAndTestPerModuleAndTask() {
        Requirement req = requirement("R1", "项目一");
        Category sales = category("G1", "客户与会员");
        Task done = openTask("T1", "R1", Consts.COL_DONE, 120);
        done.setCategoryId("G1");
        Task unassigned = openTask("T2", "R1", Consts.COL_DOING, 60);
        unassigned.setCategoryId("");
        TimeAgg withTest = actual("T1", 300);
        withTest.setTestMinutes(120);
        /* 脏数据：测试分钟大于累计时只截到累计，开发不为负 */
        TimeAgg overTest = actual("T2", 60);
        overTest.setTestMinutes(90);

        ManagerService service = service(Arrays.asList(done, unassigned), Collections.singletonList(req),
                Arrays.asList(withTest, overTest), Collections.<TimeLog>emptyList(),
                Collections.<WorkspaceMember>emptyList());
        when(categoryService.list(WORKSPACE, "R1")).thenReturn(Collections.singletonList(sales));
        Map<String, Object> result = service.project(WORKSPACE, "R1", VIEWER);

        Map<String, Object> metrics = castMap(result.get("metrics"));
        assertEquals(360, metrics.get("actualMinutes"));
        assertEquals(180, metrics.get("devMinutes"));
        assertEquals(180, metrics.get("testMinutes"));
        assertEquals((Integer) metrics.get("actualMinutes"),
                (Integer) metrics.get("devMinutes") + (Integer) metrics.get("testMinutes"), "开发 + 测试 = 累计实际");

        Map<String, Object> moduleRow = castList(result.get("modules")).get(0);
        assertEquals(180, moduleRow.get("devMinutes"));
        assertEquals(120, moduleRow.get("testMinutes"));
        Map<String, Object> unassignedRow = castMap(result.get("unassigned"));
        assertEquals(0, unassignedRow.get("devMinutes"));
        assertEquals(60, unassignedRow.get("testMinutes"));

        Map<String, Object> taskRow = castList(result.get("tasks")).stream()
                .filter(row -> "T1".equals(row.get("id"))).findFirst().orElseThrow(AssertionError::new);
        assertEquals(120, taskRow.get("testMinutes"));
    }

    @Test
    void projectLabelsInheritWorkspaceJobAndAllowProjectOverrideAndSecondaryRoles() {
        WorkspaceMember alice = workspaceMember("U1", "Alice", " 公司A ", " 开发 ");
        Task byId = ownedTask("T1", "R1", "U1", 100);
        Task byName = openTask("T2", "R1", Consts.COL_BACKLOG, 100);
        byName.setOwner("Alice");
        Task otherProject = ownedTask("T3", "R2", "U1", 200);
        when(roleMapper.selectByProject(WORKSPACE, "R1"))
                .thenReturn(Collections.singletonList(role("R1", "U1", "  ", " 测试 ", "测试", " ")));
        when(roleMapper.selectByProject(WORKSPACE, "R2"))
                .thenReturn(Collections.singletonList(role("R2", "U1", "架构")));
        ManagerService service = service(Arrays.asList(byId, byName, otherProject),
                Arrays.asList(requirement("R1", "一"), requirement("R2", "二")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(), Collections.singletonList(alice));

        Map<String, Object> inherited = member(castList(service.project(WORKSPACE, "R1", VIEWER).get("members")), "U1");
        assertEquals("U1", inherited.get("userId"));
        assertEquals("公司A", inherited.get("companyName"));
        assertEquals("开发", inherited.get("jobTitle"));
        assertEquals("开发", inherited.get("effectiveRoleTitle"));
        assertEquals(Collections.singletonList("测试"), inherited.get("secondaryRoleTitles"));
        assertEquals(2, inherited.get("taskCount"), "历史文本负责人也继承同一成员的标签");
        Map<String, Object> overridden = member(castList(service.project(WORKSPACE, "R2", VIEWER).get("members")), "U1");
        assertEquals("架构", overridden.get("effectiveRoleTitle"));
        assertEquals("开发", overridden.get("jobTitle"));
        verify(roleMapper, times(1)).selectByProject(WORKSPACE, "R1");
        verify(roleMapper, times(1)).selectByProject(WORKSPACE, "R2");
    }

    @Test
    void departmentFilterNarrowsReportsAndWorkloadAndKeepsOptions() {
        WorkspaceMember alice = workspaceMember("U1", "Alice", "A", "开发");
        alice.setDepartment("研发部");
        WorkspaceMember bob = workspaceMember("U2", "Bob", "B", "测试");
        bob.setDepartment("测试部");
        Task first = ownedTask("T1", "R1", "U1", 100);
        Task second = ownedTask("T2", "R1", "U2", 200);
        ManagerService service = service(Arrays.asList(first, second), Collections.singletonList(requirement("R1", "一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(), Arrays.asList(alice, bob));

        Map<String, Object> reports = service.reports(WORKSPACE, "R1", VIEWER, null, null, null, "研发部");
        assertEquals(100, castMap(reports.get("burndown")).get("totalEstimateMinutes"));
        assertEquals("研发部", castMap(reports.get("scope")).get("department"));
        Map<String, Object> options = castMap(reports.get("filterOptions"));
        assertEquals(Arrays.asList("测试部", "研发部"), options.get("departmentNames"), "部门候选保留未选中的部门");

        Map<String, Object> workload = service.workload(WORKSPACE, VIEWER, "R1", null, null, "研发部");
        assertEquals(1, castList(workload.get("members")).size());
        assertEquals("研发部", member(castList(workload.get("members")), "U1").get("department"));
        assertEquals("研发部", castMap(workload.get("scope")).get("department"));
        assertEquals(options, workload.get("filterOptions"));

        Map<String, Object> unset = service.reports(WORKSPACE, "R1", VIEWER, null, null, null, "__unset__");
        assertEquals(0, castMap(unset.get("burndown")).get("totalEstimateMinutes"));
        assertEquals("__unset__", castMap(unset.get("scope")).get("department"));
    }

    @Test
    void filtersMatchInheritedPrimaryAndSecondaryButNotOverriddenWorkspaceJob() {
        WorkspaceMember alice = workspaceMember("U1", "Alice", "A", "开发");
        WorkspaceMember bob = workspaceMember("U2", "Bob", "B", "运维");
        Task first = ownedTask("T1", "R1", "U1", 100);
        Task second = ownedTask("T2", "R1", "U2", 200);
        when(roleMapper.selectByProject(WORKSPACE, "R1")).thenReturn(Arrays.asList(
                role("R1", "U1", " ", "评审"), role("R1", "U2", "测试")));
        ManagerService service = service(Arrays.asList(first, second), Collections.singletonList(requirement("R1", "一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(), Arrays.asList(alice, bob));

        Map<String, Object> inherited = service.reports(WORKSPACE, " R1 ", VIEWER, " 开发 ", " A ");
        assertEquals(100, castMap(inherited.get("burndown")).get("totalEstimateMinutes"));
        assertEquals(100, castMap(service.reports(WORKSPACE, "R1", VIEWER, "评审", null).get("burndown"))
                .get("totalEstimateMinutes"));
        assertEquals(0, castMap(service.reports(WORKSPACE, "R1", VIEWER, "运维", null).get("burndown"))
                .get("totalEstimateMinutes"), "项目主角色覆盖空间职能后，不能再按空间职能命中");
        Map<String, Object> options = castMap(inherited.get("filterOptions"));
        assertEquals(Arrays.asList("开发", "测试", "评审"), options.get("roleTitles"));
        assertEquals(Arrays.asList("A", "B"), options.get("companyNames"), "选中公司后其他候选不丢失");
        assertEquals("R1", castMap(inherited.get("scope")).get("reqId"));
        assertEquals("开发", castMap(inherited.get("scope")).get("roleTitle"));
        assertEquals("A", castMap(inherited.get("scope")).get("companyName"));
        Map<String, Object> workload = service.workload(WORKSPACE, VIEWER, "R1", "评审", "A");
        assertEquals(1, castList(workload.get("members")).size());
        assertEquals("开发", member(castList(workload.get("members")), "U1").get("effectiveRoleTitle"));
        assertEquals(options, workload.get("filterOptions"));
    }

    @Test
    void reportsFilterByVersionAndKeepDrilldownScopeAligned() {
        Task first = openTask("T1", "R1", "custom", 100);
        first.setVersionIds(Arrays.asList("V1"));
        first.setVersionNames(Arrays.asList("V1.1"));
        Task second = openTask("T2", "R1", "custom", 200);
        second.setVersionIds(Arrays.asList("V2"));
        second.setVersionNames(Arrays.asList("V1.2"));
        Task unbound = openTask("T3", "R1", "custom", 400);

        ManagerService service = service(Arrays.asList(first, second, unbound),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Collections.<WorkspaceMember>emptyList());

        Map<String, Object> scoped = service.reports(WORKSPACE, "R1", VIEWER, null, null, "V1");
        assertEquals(100, castMap(scoped.get("burndown")).get("totalEstimateMinutes"));
        assertEquals("V1", castMap(scoped.get("scope")).get("versionId"));
        List<Map<String, Object>> versions = castList(castMap(scoped.get("filterOptions")).get("versions"));
        assertEquals(2, versions.size(), "版本候选只列实际绑定的计划版本");
        assertEquals("V1", versions.get(0).get("id"));
        assertEquals("V1.1", versions.get(0).get("name"));

        Map<String, Object> all = service.reports(WORKSPACE, "R1", VIEWER);
        assertEquals(700, castMap(all.get("burndown")).get("totalEstimateMinutes"));
        assertNull(castMap(all.get("scope")).get("versionId"));
    }

    @Test
    void sameMemberRolesStayProjectSpecificWhenRecalculatingWorkload() {
        WorkspaceMember alice = workspaceMember("U1", "Alice", "A", "运维");
        Task dev = ownedTask("T1", "R1", "U1", 120);
        Task qa = ownedTask("T2", "R2", "U1", 400);
        Task inherited = ownedTask("T3", "R3", "U1", 80);
        when(roleMapper.selectByProject(WORKSPACE, "R1"))
                .thenReturn(Collections.singletonList(role("R1", "U1", "开发", "评审")));
        when(roleMapper.selectByProject(WORKSPACE, "R2"))
                .thenReturn(Collections.singletonList(role("R2", "U1", "测试")));
        ManagerService service = service(Arrays.asList(dev, qa, inherited), Arrays.asList(
                requirement("R1", "开发项目"), requirement("R2", "测试项目"), requirement("R3", "继承项目")),
                Arrays.asList(actual("T1", 30), actual("T2", 40)), Arrays.asList(
                        timeLog("U1", "T1", TODAY.atTime(9, 0), 30),
                        timeLog("U1", "T2", TODAY.atTime(10, 0), 40)), Collections.singletonList(alice));

        Map<String, Object> all = service.workload(WORKSPACE, VIEWER);
        Map<String, Object> row = member(castList(all.get("members")), "U1");
        assertEquals("运维", row.get("effectiveRoleTitle"), "跨项目不能把第一个项目角色当全局主角色");
        assertEquals(Arrays.asList("开发", "测试", "评审", "运维"), row.get("roleTitles"));
        Map<String, Object> filtered = service.workload(WORKSPACE, VIEWER, null, "开发", null);
        Map<String, Object> devRow = member(castList(filtered.get("members")), "U1");
        assertEquals(90, devRow.get("remainingMinutes"));
        assertEquals(30, devRow.get("weekMinutes"));
        assertEquals(1, castList(devRow.get("tasks")).size());
        assertEquals("T1", castList(devRow.get("tasks")).get(0).get("id"));
        List<Map<String, Object>> distribution = castList(devRow.get("projects"));
        assertEquals(1, distribution.size());
        assertEquals("R1", distribution.get(0).get("reqId"));
        assertEquals(Arrays.asList("开发", "评审"), distribution.get(0).get("roleTitles"));
        assertEquals(Arrays.asList("开发", "评审"), devRow.get("roleTitles"));
        assertEquals(all.get("filterOptions"), filtered.get("filterOptions"));
        assertEquals(400, castMap(service.reports(WORKSPACE, null, VIEWER, "测试", null).get("burndown"))
                .get("totalEstimateMinutes"));
        Map<String, Object> projectOnly = service.workload(WORKSPACE, VIEWER, " R2 ", null, null);
        assertEquals("测试", member(castList(projectOnly.get("members")), "U1").get("effectiveRoleTitle"));
        assertEquals(40, member(castList(projectOnly.get("members")), "U1").get("weekMinutes"));
        assertEquals(1, castList(projectOnly.get("projects")).size());
    }

    @Test
    void workloadFiltersTasksAndAllTimeWindowsByTaskOwnerNotLogActor() {
        WorkspaceMember alice = workspaceMember("U1", "Alice", "A", "开发");
        WorkspaceMember bob = workspaceMember("U2", "Bob", "B", "测试");
        Task first = ownedTask("T1", "R1", "U1", 300);
        first.setDueDate(TODAY);
        Task excluded = ownedTask("T2", "R1", "U2", 900);
        Task done = ownedTask("T3", "R1", "U1", 5000);
        done.setBoardColumn(Consts.COL_DONE);
        Task otherProject = ownedTask("T4", "R2", "U1", 600);
        ManagerService service = service(Arrays.asList(first, excluded, done, otherProject),
                Arrays.asList(requirement("R1", "一"), requirement("R2", "二")),
                Collections.singletonList(actual("T1", 60)), Arrays.asList(
                        timeLog("U1", "T1", TODAY.atTime(9, 0), 20),
                        timeLog("U2", "T1", TODAY.atTime(10, 0), 45),
                        timeLog("U2", "T3", TODAY.atTime(11, 0), 15),
                        timeLog("U1", "T2", TODAY.atTime(12, 0), 200),
                        timeLog("U1", "T4", TODAY.atTime(13, 0), 300),
                        timeLog("U1", null, TODAY.atTime(14, 0), 400),
                        timeLog("U1", "T1", TODAY.minusWeeks(1).atTime(9, 0), 10),
                        timeLog("U1", "T2", TODAY.minusWeeks(1).atTime(9, 0), 100),
                        timeLog("U1", "T1", TODAY.minusDays(10).atTime(9, 0), 70)), Arrays.asList(alice, bob));

        Map<String, Object> filtered = service.workload(WORKSPACE, VIEWER, TODAY.minusDays(13), TODAY,
                "R1", "开发", "A");
        Map<String, Object> aliceRow = member(castList(filtered.get("members")), "U1");
        assertEquals(240, aliceRow.get("remainingMinutes"));
        assertEquals(50, aliceRow.get("loadPct"));
        assertEquals(20, aliceRow.get("weekMinutes"));
        assertEquals(10, aliceRow.get("lastWeekMinutes"));
        assertEquals(100, aliceRow.get("rangeMinutes"));
        assertEquals(Arrays.asList(0, 0, 20, 0, 0, 0, 0), aliceRow.get("dayMinutes"));
        assertEquals(1, castList(aliceRow.get("tasks")).size(), "完成列仍按原算法不计开放工作量");
        assertEquals(1, castList(aliceRow.get("projects")).size());
        assertEquals(1, castList(aliceRow.get("weekLogs")).size(), "下钻/导出明细与统计必须同源");
        assertEquals("T1", castList(aliceRow.get("weekLogs")).get(0).get("taskId"));
        assertEquals("R1", castList(aliceRow.get("weekLogs")).get(0).get("reqId"));
        Map<String, Object> bobRow = member(castList(filtered.get("members")), "U2");
        assertEquals(0, bobRow.get("remainingMinutes"));
        assertEquals(60, bobRow.get("weekMinutes"), "计时人职能不匹配也保留其在匹配负责人任务上的计时");
        assertEquals(2, castList(bobRow.get("weekLogs")).size(), "匹配的完成任务计时仍保留");
        assertEquals("B", bobRow.get("companyName"));
        assertEquals(Arrays.asList("A", "B"), castMap(filtered.get("filterOptions")).get("companyNames"));
    }

    @Test
    void reportsRecalculateAllFiveChartsFromMatchingOwners() {
        WorkspaceMember alice = workspaceMember("U1", "Alice", "A", "开发");
        WorkspaceMember bob = workspaceMember("U2", "Bob", "B", "测试");
        Task open = ownedTask("T1", "R1", "U1", 100);
        open.setItemType("bug");
        Task done = ownedTask("T2", "R1", "U1", 200);
        done.setItemType("bug");
        done.setBoardColumn(Consts.COL_DONE);
        done.setStartDate(TODAY.minusDays(3));
        done.setCompletedAt(TODAY.minusDays(1).atStartOfDay());
        Task excluded = ownedTask("T3", "R1", "U2", 900);
        excluded.setItemType("bug");
        ManagerService service = service(Arrays.asList(open, done, excluded), Collections.singletonList(requirement("R1", "一")),
                Collections.singletonList(actual("T2", 80)), Collections.<TimeLog>emptyList(), Arrays.asList(alice, bob));

        Map<String, Object> reports = service.reports(WORKSPACE, "R1", VIEWER, "开发", "A");
        assertEquals(300, castMap(reports.get("burndown")).get("totalEstimateMinutes"));
        assertEquals(220, castMap(reports.get("burndown")).get("remainingMinutes"));
        assertEquals(20, castMap(reports.get("velocity")).get("averageMinutes"));
        Map<String, Object> velocityWeek = week(castList(castMap(reports.get("velocity")).get("weeks")), TODAY.minusDays(2));
        assertEquals(1, velocityWeek.get("completedCount"));
        Map<String, Object> flowWeek = week(castList(castMap(reports.get("flow")).get("weeks")), TODAY.minusDays(2));
        assertEquals(1, flowWeek.get("doing"));
        assertEquals(1, flowWeek.get("done"));
        assertEquals(2L, castMap(reports.get("delivery")).get("p50Days"));
        assertEquals(1, castList(castMap(reports.get("delivery")).get("buckets")).get(1).get("count"));
        assertEquals(1, castMap(reports.get("defects")).get("openCount"));
        Map<String, Object> defectWeek = week(castList(castMap(reports.get("defects")).get("weeks")), TODAY.minusDays(2));
        assertEquals(2, defectWeek.get("opened"));
        assertEquals(1, defectWeek.get("closed"));
    }

    @Test
    void unsetMatchesOnlyEntirelyBlankRolesAndBlankCompanyIncludingUnassigned() {
        WorkspaceMember blank = workspaceMember("U1", "Blank", "  ", " ");
        WorkspaceMember secondary = workspaceMember("U2", "Secondary", null, null);
        Task first = ownedTask("T1", "R1", "U1", 100);
        Task second = ownedTask("T2", "R1", "U2", 200);
        Task unassigned = openTask("T3", "R1", Consts.COL_BACKLOG, 300);
        when(roleMapper.selectByProject(WORKSPACE, "R1")).thenReturn(Arrays.asList(
                role("R1", "U1", " ", " "), role("R1", "U2", null, "测试")));
        ManagerService service = service(Arrays.asList(first, second, unassigned), Collections.singletonList(requirement("R1", "一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(), Arrays.asList(blank, secondary));

        Map<String, Object> unset = service.reports(WORKSPACE, "R1", VIEWER, "__unset__", "__unset__");
        assertEquals(400, castMap(unset.get("burndown")).get("totalEstimateMinutes"), "有兼岗就不属于未标角色");
        assertEquals(Arrays.asList("__unset__", "测试"), castMap(unset.get("filterOptions")).get("roleTitles"));
        assertEquals(Collections.singletonList("__unset__"), castMap(unset.get("filterOptions")).get("companyNames"));
        assertEquals(600, castMap(service.reports(WORKSPACE, "R1", VIEWER, null, "__unset__").get("burndown"))
                .get("totalEstimateMinutes"));
        Map<String, Object> workload = service.workload(WORKSPACE, VIEWER, "R1", "__unset__", "__unset__");
        assertNull(member(castList(workload.get("members")), "U2"));
        Map<String, Object> row = member(castList(workload.get("members")), "U1");
        assertNull(row.get("effectiveRoleTitle"));
        assertNull(row.get("companyName"));
        assertEquals(Collections.emptyList(), row.get("roleTitles"));
        assertNull(member(castList(workload.get("members")), "unassigned").get("userId"));
    }

    @Test
    void hiddenProjectsNeverSupplyFilterOptionsOrTriggerRoleLookup() {
        WorkspaceMember alice = workspaceMember("U1", "Alice", "A", "开发");
        WorkspaceMember secret = workspaceMember("U2", "Secret", "秘密公司", "秘密职能");
        Task visible = ownedTask("T1", "R1", "U1", 100);
        Task hidden = ownedTask("T2", "R2", "U2", 200);
        ProjectAccessService access = mock(ProjectAccessService.class);
        when(access.hiddenProjectIds(WORKSPACE, VIEWER)).thenReturn(Collections.singleton("R2"));
        ManagerService service = service(Arrays.asList(visible, hidden),
                Arrays.asList(requirement("R1", "一"), requirement("R2", "隐藏")), Collections.<TimeAgg>emptyList(),
                Arrays.asList(timeLog("U1", "T1", TODAY.atTime(9, 0), 20),
                        timeLog("U2", "T2", TODAY.atTime(10, 0), 999)), Arrays.asList(alice, secret), access);

        Map<String, Object> workload = service.workload(WORKSPACE, VIEWER, null, "开发", "A");
        assertEquals(Collections.singletonList("开发"), castMap(workload.get("filterOptions")).get("roleTitles"));
        assertEquals(Collections.singletonList("A"), castMap(workload.get("filterOptions")).get("companyNames"));
        assertEquals(1, castList(workload.get("members")).size());
        assertEquals(20, member(castList(workload.get("members")), "U1").get("weekMinutes"));
        assertEquals(workload.get("filterOptions"), service.reports(WORKSPACE, null, VIEWER).get("filterOptions"));
        assertEquals(404, assertThrows(AppException.class,
                () -> service.workload(WORKSPACE, VIEWER, " R2 ", null, null)).getCode());
        assertEquals(404, assertThrows(AppException.class,
                () -> service.reports(WORKSPACE, "R2", VIEWER, null, null)).getCode());
        assertEquals(404, assertThrows(AppException.class,
                () -> service.project(WORKSPACE, "R2", VIEWER)).getCode());
        verify(roleMapper, never()).selectByProject(WORKSPACE, "R2");
        verify(roleMapper, times(2)).selectByProject(WORKSPACE, "R1");
        verify(roleMapper, never()).selectOne(any(), any(), any());
    }

    @Test
    void displayFilterValidationTrimsAndKeepsOriginalConstructorsOptional() {
        Task task = ownedTask("T1", "R1", "U1", 100);
        String maxRole = String.join("", Collections.nCopies(32, "职"));
        String maxCompany = String.join("", Collections.nCopies(64, "司"));
        WorkspaceMember alice = workspaceMember("U1", "Alice", maxCompany, maxRole);
        ManagerService service = service(Collections.singletonList(task), Collections.singletonList(requirement("R1", "一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(), Collections.singletonList(alice));
        ReflectionTestUtils.setField(service, "roleMapper", null);

        Map<String, Object> boundary = service.reports(WORKSPACE, null, VIEWER, " " + maxRole + " ", " " + maxCompany + " ");
        assertEquals(100, castMap(boundary.get("burndown")).get("totalEstimateMinutes"));
        assertEquals(400, assertThrows(AppException.class,
                () -> service.reports(WORKSPACE, null, VIEWER, maxRole + "职", null)).getCode());
        assertEquals(400, assertThrows(AppException.class,
                () -> service.workload(WORKSPACE, VIEWER, null, null, maxCompany + "司")).getCode());
        Map<String, Object> blanks = service.workload(WORKSPACE, VIEWER, " ", " ", " ");
        assertNull(castMap(blanks.get("scope")).get("reqId"));
        assertNull(castMap(blanks.get("scope")).get("roleTitle"));
        assertNull(castMap(blanks.get("scope")).get("companyName"));
        assertEquals(100, member(castList(blanks.get("members")), "U1").get("remainingMinutes"));
    }

    @Test
    void ambiguousLegacyNamesRemainUnresolvedAndSupplementaryLabelsAreValid() {
        Task task = openTask("T1", "R1", Consts.COL_DOING, 100);
        task.setOwner("同名");
        String supplementary = String.join("", Collections.nCopies(32, "𠀀"));
        WorkspaceMember first = workspaceMember("U1", "同名", "甲", supplementary);
        WorkspaceMember second = workspaceMember("U2", "同名", "乙", "测试");
        ManagerService service = service(Collections.singletonList(task), Collections.singletonList(requirement("R1", "一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(), Arrays.asList(first, second));
        assertEquals(0, castMap(service.reports(WORKSPACE, null, VIEWER, supplementary, null).get("burndown")).get("totalEstimateMinutes"));
        assertEquals(100, castMap(service.reports(WORKSPACE, null, VIEWER, "__unset__", "__unset__").get("burndown")).get("totalEstimateMinutes"));
        task.setOwnerUserId("U1");
        assertEquals(100, castMap(service.reports(WORKSPACE, null, VIEWER, supplementary, "甲").get("burndown")).get("totalEstimateMinutes"));
    }

    @Test
    void literalUnsetAndEscapedPrefixLabelsDoNotCollideWithUnsetFilters() {
        Task task = ownedTask("T1", "R1", "U1", 100);
        WorkspaceMember member = workspaceMember("U1", "一", "__label__:公司", "__unset__");
        ManagerService service = service(Collections.singletonList(task), Collections.singletonList(requirement("R1", "一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(), Collections.singletonList(member));
        Map<String, Object> result = service.reports(WORKSPACE, null, VIEWER, "__label__:__unset__", "__label__:__label__:公司");
        assertEquals(100, castMap(result.get("burndown")).get("totalEstimateMinutes"));
        assertEquals(Collections.singletonList("__label__:__unset__"), castMap(result.get("filterOptions")).get("roleTitles"));
        assertEquals("__label__:__unset__", castMap(result.get("scope")).get("roleTitle"));
        assertEquals(0, castMap(service.reports(WORKSPACE, null, VIEWER, "__unset__", null).get("burndown")).get("totalEstimateMinutes"));
    }

    @Test
    void investmentAttributesActualByLogDateAndEstimateByPlannedStart() {
        Requirement req = requirement("R1", "项目一");
        Task current = ownedTask("T1", "R1", "U1", 600);
        current.setStartDate(LocalDate.of(2026, 10, 2));
        Task earlier = ownedTask("T2", "R1", "U2", 480);
        earlier.setStartDate(LocalDate.of(2026, 8, 20));
        TimeLog unended = timeLog("U1", "T1", LocalDateTime.of(2026, 10, 7, 9, 0), 500);
        unended.setEndedAt(null);

        ManagerService service = service(Arrays.asList(current, earlier), Collections.singletonList(req),
                Collections.<TimeAgg>emptyList(), Arrays.asList(
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 5, 9, 0), 120),
                        timeLog("U2", "T1", LocalDateTime.of(2026, 11, 2, 9, 0), 60),
                        timeLog("U2", "T2", LocalDateTime.of(2026, 10, 10, 9, 0), 300),
                        timeLog("U2", "T2", LocalDateTime.of(2026, 9, 10, 9, 0), 999),
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 8, 9, 0), 0),
                        unended),
                Arrays.asList(workspaceMember("U1", "Alice", "A", "开发"),
                        workspaceMember("U2", "Bob", "A", "开发")));

        Map<String, Object> q4 = service.investment(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, null);
        Map<String, Object> totals = castMap(q4.get("totals"));
        assertEquals(2, totals.get("users"), "0 分钟与未结束计时不计入人力");
        assertEquals(1, totals.get("projects"));
        assertEquals(2, totals.get("tasks"));
        assertEquals(600, totals.get("estimateMinutes"), "跨期工作项的预估整条落在计划开始日所属周期");
        assertEquals(480, totals.get("actualMinutes"), "实际按计时开始日归属，9 月计时不进 Q4");

        List<Map<String, Object>> months = castList(q4.get("months"));
        assertEquals(3, months.size(), "区间内空月份也要返回，前端补空槽");
        assertEquals("2026-10", months.get(0).get("key"));
        assertEquals(420, months.get(0).get("actualMinutes"));
        assertEquals(600, months.get(0).get("estimateMinutes"));
        assertEquals(60, months.get(1).get("actualMinutes"));
        assertEquals(0, months.get(2).get("actualMinutes"));

        Map<String, Object> year = service.investment(WORKSPACE, VIEWER,
                "2026-01-01", "2026-12-31", null, null, null);
        assertEquals(1080, castMap(year.get("totals")).get("estimateMinutes"));
        assertEquals(1479, castMap(year.get("totals")).get("actualMinutes"));
    }

    @Test
    void investmentDoesNotCountUnassignedEstimateAsHeadcount() {
        Task owned = ownedTask("T1", "R1", "U1", 120);
        owned.setStartDate(LocalDate.of(2026, 11, 3));
        Task unassigned = openTask("T2", "R1", Consts.COL_DOING, 300);
        unassigned.setStartDate(LocalDate.of(2026, 11, 4));
        ManagerService service = service(Arrays.asList(owned, unassigned),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(),
                Collections.singletonList(timeLog("U1", "T1", LocalDateTime.of(2026, 11, 5, 9, 0), 60)),
                Collections.singletonList(workspaceMember("U1", "Alice", "A", "开发")));

        Map<String, Object> result = service.investment(WORKSPACE, VIEWER,
                "2026-11-01", "2026-11-30", null, null, null);
        Map<String, Object> totals = castMap(result.get("totals"));
        assertEquals(420, totals.get("estimateMinutes"));
        assertEquals(1, totals.get("users"), "未指派的预估计入工时，但不能算作一个成员");
        List<Map<String, Object>> members = castList(castMap(result.get("rows")).get("member"));
        assertEquals(2, members.size());
        assertEquals(0, member(members, "x:unassigned").get("users"));
    }

    @Test
    void investmentSplitsDevelopmentAndTestInsideTestWindow() {
        Task task = ownedTask("T1", "R1", "U1", 600);
        task.setStartDate(LocalDate.of(2026, 10, 2));
        task.setTestStartedAt(LocalDateTime.of(2026, 10, 10, 9, 0));
        task.setTestFinishedAt(LocalDateTime.of(2026, 10, 12, 18, 0));
        ManagerService service = service(Collections.singletonList(task),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Arrays.asList(
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 9, 9, 0), 60),
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 10, 9, 0), 30),
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 12, 17, 0), 40),
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 13, 9, 0), 50)),
                Collections.singletonList(workspaceMember("U1", "Alice", "A", "开发")));

        Map<String, Object> data = service.investment(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, null);
        Map<String, Object> totals = castMap(data.get("totals"));
        assertEquals(180, totals.get("actualMinutes"));
        assertEquals(70, totals.get("testMinutes"), "测试窗口首尾日期都算测试");
        assertEquals(110, totals.get("devMinutes"));
        Map<String, Object> project = castList(castMap(data.get("rows")).get("project")).get(0);
        assertEquals(180, project.get("actualMinutes"));
        assertEquals(110, project.get("devMinutes"));
        assertEquals(70, project.get("testMinutes"));
    }

    @Test
    void investmentFiltersActualByLogActorAndEstimateByOwner() {
        WorkspaceMember alice = workspaceMember("U1", "Alice", "A", "开发");
        WorkspaceMember bob = workspaceMember("U2", "Bob", "B", "测试");
        Task first = ownedTask("T1", "R1", "U1", 600);
        first.setStartDate(LocalDate.of(2026, 10, 2));
        Task second = ownedTask("T2", "R1", "U2", 300);
        second.setStartDate(LocalDate.of(2026, 10, 3));
        when(roleMapper.selectByProject(WORKSPACE, "R1")).thenReturn(Arrays.asList(
                role("R1", "U1", "开发"), role("R1", "U2", "测试")));
        ManagerService service = service(Arrays.asList(first, second),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Arrays.asList(
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 5, 9, 0), 120),
                        timeLog("U2", "T1", LocalDateTime.of(2026, 10, 6, 9, 0), 60),
                        timeLog("U2", "T2", LocalDateTime.of(2026, 10, 7, 9, 0), 40)),
                Arrays.asList(alice, bob));

        Map<String, Object> filtered = service.investment(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, "B");
        Map<String, Object> totals = castMap(filtered.get("totals"));
        assertEquals(100, totals.get("actualMinutes"), "实际按计时人所在公司筛选，不按任务负责人");
        assertEquals(300, totals.get("estimateMinutes"), "预估按负责人所在公司筛选");
        assertEquals(1, totals.get("users"));
        Map<String, Object> memberRow = castMap(castList(castMap(filtered.get("rows")).get("member")).get(0));
        assertEquals("u:U2", memberRow.get("key"));
        assertEquals(100, memberRow.get("actualMinutes"));
        assertEquals(300, memberRow.get("estimateMinutes"));
        assertEquals(Arrays.asList("A", "B"),
                castMap(filtered.get("filterOptions")).get("companyNames"), "候选公司保留未选中的 A");

        Map<String, Object> byRole = service.investment(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, "测试", null);
        assertEquals(100, castMap(byRole.get("totals")).get("actualMinutes"));
        assertEquals(300, castMap(byRole.get("totals")).get("estimateMinutes"));
    }

    @Test
    void investmentGroupsRolesByPrimaryButMatchesSecondary() {
        WorkspaceMember alice = workspaceMember("U1", "Alice", "A", "运维");
        WorkspaceMember bob = workspaceMember("U2", "Bob", "A", "测试");
        Task task = ownedTask("T1", "R1", "U1", 300);
        task.setStartDate(LocalDate.of(2026, 10, 2));
        when(roleMapper.selectByProject(WORKSPACE, "R1")).thenReturn(Collections.singletonList(
                role("R1", "U1", "后端", "测试负责人")));
        ManagerService service = service(Collections.singletonList(task),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Arrays.asList(
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 5, 9, 0), 100),
                        timeLog("U2", "T1", LocalDateTime.of(2026, 10, 6, 9, 0), 50)),
                Arrays.asList(alice, bob));

        Map<String, Object> data = service.investment(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, null);
        List<Map<String, Object>> roles = castList(castMap(data.get("rows")).get("role"));
        assertEquals("后端", roles.get(0).get("name"));
        assertEquals(100, roles.get(0).get("actualMinutes"));
        assertEquals(300, roles.get(0).get("estimateMinutes"));
        assertEquals("测试", roles.get(1).get("name"));
        assertEquals(50, roles.get(1).get("actualMinutes"));

        Map<String, Object> bySecondary = service.investment(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, "测试负责人", null);
        assertEquals(100, castMap(bySecondary.get("totals")).get("actualMinutes"), "兼岗筛选能命中，但归组仍按主岗");
        List<Map<String, Object>> filteredRoles = castList(castMap(bySecondary.get("rows")).get("role"));
        assertEquals(1, filteredRoles.size());
        assertEquals("后端", filteredRoles.get(0).get("name"));
    }

    @Test
    void investmentGroupsPositionsByJobTitleSeparateFromProjectRole() {
        WorkspaceMember alice = workspaceMember("U1", "Alice", "A", "产品经理");
        WorkspaceMember bob = workspaceMember("U2", "Bob", "A", "后端开发");
        Task task = ownedTask("T1", "R1", "U1", 300);
        task.setStartDate(LocalDate.of(2026, 10, 2));
        when(roleMapper.selectByProject(WORKSPACE, "R1")).thenReturn(Collections.singletonList(
                role("R1", "U1", "业务接口人")));
        ManagerService service = service(Collections.singletonList(task),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Arrays.asList(
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 5, 9, 0), 100),
                        timeLog("U2", "T1", LocalDateTime.of(2026, 10, 6, 9, 0), 50)),
                Arrays.asList(alice, bob));

        Map<String, Object> data = service.investment(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, null);
        List<Map<String, Object>> positions = castList(castMap(data.get("rows")).get("position"));
        assertEquals("产品经理", positions.get(0).get("name"), "按实际工时降序，产品经理排首位");
        assertEquals(100, positions.get(0).get("actualMinutes"));
        assertEquals(300, positions.get(0).get("estimateMinutes"), "预估按负责人岗位归集");
        assertEquals(1, positions.get(0).get("users"));
        assertEquals("后端开发", positions.get(1).get("name"));
        assertEquals(50, positions.get(1).get("actualMinutes"));
        List<Map<String, Object>> roles = castList(castMap(data.get("rows")).get("role"));
        assertEquals("业务接口人", roles.get(0).get("name"), "职能取空间岗位，项目角色是另一个口径");

        PageResult<Map<String, Object>> drill = service.investmentTasks(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, null, "position", "产品经理", 0, 10);
        assertEquals(1, drill.getTotal());
        assertEquals(100, drill.getItems().get(0).get("totalMinutes"));
        assertEquals(300, drill.getItems().get(0).get("estimateMinutes"));
    }

    @Test
    void investmentDrillUsesSameScopeAndValidatesRange() {
        Task task = ownedTask("T1", "R1", "U1", 600);
        task.setStartDate(LocalDate.of(2026, 10, 2));
        Task other = ownedTask("T2", "R1", "U2", 300);
        other.setStartDate(LocalDate.of(2026, 10, 3));
        when(roleMapper.selectByProject(WORKSPACE, "R1")).thenReturn(Arrays.asList(
                role("R1", "U1", "开发"), role("R1", "U2", "测试")));
        ManagerService service = service(Arrays.asList(task, other),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Arrays.asList(
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 5, 9, 0), 120),
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 6, 9, 0), 60),
                        timeLog("U2", "T1", LocalDateTime.of(2026, 10, 7, 9, 0), 30)),
                Arrays.asList(workspaceMember("U1", "Alice", "A", "开发"),
                        workspaceMember("U2", "Bob", "A", "测试")));

        PageResult<Map<String, Object>> projectDrill = service.investmentTasks(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, null, "project", "R1", null, null);
        assertEquals(2, projectDrill.getTotal(), "项目下钻同时包含本期有计时和有预估的工作项");
        Map<String, Object> taskRow = null;
        for (Map<String, Object> row : projectDrill.getItems()) {
            if ("T1".equals(row.get("id"))) {
                taskRow = row;
            }
        }
        assertEquals("T1", taskRow.get("id"));
        assertEquals(210, taskRow.get("totalMinutes"));
        assertEquals(600, taskRow.get("estimateMinutes"));

        PageResult<Map<String, Object>> memberDrill = service.investmentTasks(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, null, "member", "u:U1", 0, 10);
        assertEquals(1, memberDrill.getTotal());
        assertEquals(180, memberDrill.getItems().get(0).get("totalMinutes"), "成员下钻只算该成员自己的计时");

        PageResult<Map<String, Object>> monthDrill = service.investmentTasks(WORKSPACE, VIEWER,
                "2026-10-01", "2026-10-31", null, null, null, null, null, 0, 10);
        assertEquals(2, monthDrill.getTotal(), "不传维度时按区间返回全部工作项");
        Map<String, Object> monthRow = null;
        for (Map<String, Object> row : monthDrill.getItems()) {
            if ("T1".equals(row.get("id"))) {
                monthRow = row;
            }
        }
        assertEquals(210, monthRow.get("totalMinutes"));
        assertEquals(600, monthRow.get("estimateMinutes"));
        PageResult<Map<String, Object>> emptyMonthDrill = service.investmentTasks(WORKSPACE, VIEWER,
                "2026-11-01", "2026-11-30", null, null, null, null, null, 0, 10);
        assertEquals(0, emptyMonthDrill.getTotal(), "整月下钻只含该月发生的计时和计划开始的工作项");

        assertEquals(400, assertThrows(AppException.class, () -> service.investment(WORKSPACE, VIEWER,
                "2026-12-31", "2026-10-01", null, null, null)).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.investment(WORKSPACE, VIEWER,
                null, "2026-12-31", null, null, null)).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.investment(WORKSPACE, VIEWER,
                "2024-01-01", "2026-12-31", null, null, null)).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.investmentTasks(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, null, "week", "R1", null, null)).getCode());
        assertEquals(400, assertThrows(AppException.class, () -> service.investmentTasks(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, null, "project", " ", null, null)).getCode());
    }

    @Test
    void investmentMemberFilterNarrowsToSelectedAccounts() {
        Task first = ownedTask("T1", "R1", "U1", 600);
        first.setStartDate(LocalDate.of(2026, 10, 2));
        Task second = ownedTask("T2", "R1", "U2", 300);
        second.setStartDate(LocalDate.of(2026, 10, 3));
        ManagerService service = service(Arrays.asList(first, second),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Arrays.asList(
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 5, 9, 0), 120),
                        timeLog("U2", "T2", LocalDateTime.of(2026, 10, 6, 9, 0), 60)),
                Arrays.asList(workspaceMember("U1", "Alice", "A", "开发"),
                        workspaceMember("U2", "Bob", "B", "测试")));

        Map<String, Object> onlyU1 = service.investment(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, null, Collections.singletonList("U1"));
        Map<String, Object> totals = castMap(onlyU1.get("totals"));
        assertEquals(120, totals.get("actualMinutes"), "圈人后只保留选中成员的计时");
        assertEquals(600, totals.get("estimateMinutes"), "预估同样按选中负责人过滤");
        assertEquals(1, totals.get("users"));
        List<Map<String, Object>> members = castList(castMap(onlyU1.get("rows")).get("member"));
        assertEquals(1, members.size());
        assertEquals("u:U1", members.get(0).get("key"));
        List<Map<String, Object>> memberOptions = castList(castMap(onlyU1.get("filterOptions")).get("members"));
        assertEquals(2, memberOptions.size(), "成员候选保留未选中的人，方便继续加选");

        Map<String, Object> all = service.investment(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, null, Collections.<String>emptyList());
        assertEquals(180, castMap(all.get("totals")).get("actualMinutes"), "空圈选等于全部成员");
    }

    @Test
    void investmentMemberBreakdownRanksMembersAndCapsItems() {
        Task big = ownedTask("T1", "R1", "U1", 600);
        big.setStartDate(LocalDate.of(2026, 10, 2));
        Task small = ownedTask("T2", "R1", "U1", 100);
        small.setStartDate(LocalDate.of(2026, 10, 3));
        Task other = ownedTask("T3", "R1", "U2", 200);
        other.setStartDate(LocalDate.of(2026, 10, 4));
        ManagerService service = service(Arrays.asList(big, small, other),
                Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Arrays.asList(
                        timeLog("U1", "T1", LocalDateTime.of(2026, 10, 5, 9, 0), 300),
                        timeLog("U1", "T2", LocalDateTime.of(2026, 10, 6, 9, 0), 60),
                        timeLog("U2", "T3", LocalDateTime.of(2026, 10, 7, 9, 0), 120)),
                Arrays.asList(workspaceMember("U1", "Alice", "A", "开发"),
                        workspaceMember("U2", "Bob", "A", "测试")));

        Map<String, Object> data = service.investmentMemberBreakdown(WORKSPACE, VIEWER,
                "2026-10-01", "2026-12-31", null, null, null, null, 1);
        assertEquals(480, castMap(data.get("totals")).get("actualMinutes"));
        List<Map<String, Object>> members = castList(data.get("members"));
        assertEquals(2, members.size());
        Map<String, Object> top = members.get(0);
        assertEquals("u:U1", top.get("key"), "按实际工时降序排列");
        assertEquals(360, top.get("actualMinutes"));
        assertEquals(75L, top.get("sharePct"), "占比按实际工时计算");
        assertEquals(1, castList(top.get("items")).size(), "每人工作项按上限截断");
        assertEquals(Boolean.TRUE, top.get("itemTruncated"));
        assertEquals("T1", castList(top.get("items")).get(0).get("id"), "截断时优先保留工时高的工作项");
    }

    @Test
    void portfolioOmitsTasksAndServesPagedDrill() {
        Requirement req = requirement("R1", "项目一");
        List<Task> tasks = new ArrayList<Task>();
        for (int i = 1; i <= 25; i++) {
            tasks.add(ownedTask(String.format("T%02d", i), "R1", "U1", 100));
        }
        ManagerService service = service(tasks, Collections.singletonList(req),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Collections.singletonList(workspaceMember("U1", "Alice", "A", "开发")));

        Map<String, Object> portfolio = service.portfolio(WORKSPACE, VIEWER);
        Map<String, Object> card = project(castList(portfolio.get("projects")), "R1");
        assertFalse(card.containsKey("tasks"), "组合概览不再随卡片下发全量工作项");

        PageResult<Map<String, Object>> first = service.portfolioTasks(WORKSPACE, VIEWER,
                "R1", null, null, null, null, null, 0, 20);
        assertEquals(25, first.getTotal());
        assertEquals(20, first.getItems().size());
        assertTrue(first.isHasMore());
        PageResult<Map<String, Object>> second = service.portfolioTasks(WORKSPACE, VIEWER,
                "R1", null, null, null, null, null, 20, 20);
        assertEquals(5, second.getItems().size());
        assertFalse(second.isHasMore());
        assertEquals("T21", second.getItems().get(0).get("id"));
    }

    @Test
    void riskListsPageAndKeepCountsAndProjectTotals() {
        List<Task> tasks = new ArrayList<Task>();
        for (int i = 1; i <= 25; i++) {
            Task task = openTask(String.format("T%02d", i), "R1", Consts.COL_DOING, 100);
            task.setOwner("Alice");
            task.setDueDate(TODAY.minusDays(i % 3 == 0 ? 5 : 1));
            tasks.add(task);
        }
        ManagerService service = service(tasks, Collections.singletonList(requirement("R1", "项目一")),
                Collections.<TimeAgg>emptyList(), Collections.<TimeLog>emptyList(),
                Collections.singletonList(workspaceMember("U1", "Alice", "A", "开发")));

        Map<String, Object> risks = service.risks(WORKSPACE, VIEWER);
        assertEquals(20, castList(risks.get("overdue")).size());
        assertEquals(25, castMap(risks.get("counts")).get("overdue"));
        assertEquals(Boolean.TRUE, castMap(risks.get("hasMore")).get("overdue"));
        assertEquals(25, risks.get("total"));
        assertEquals(25, castMap(castMap(risks.get("totals")).get("all")).get("overdue"));
        assertEquals(25, castMap(castMap(risks.get("byProject")).get("R1")).get("overdue"));

        Map<String, Object> filtered = service.risks(WORKSPACE, VIEWER, "mine", "Alice", "T", "due");
        assertEquals(25, castMap(filtered.get("counts")).get("overdue"));
        assertEquals(20, castList(filtered.get("overdue")).size());

        PageResult<Map<String, Object>> next = service.riskTasks(WORKSPACE, VIEWER,
                "overdue", null, "Alice", null, "due", 20, 20);
        assertEquals(25, next.getTotal());
        assertEquals(5, next.getItems().size());
        assertFalse(next.isHasMore());
        PageResult<Map<String, Object>> first = service.riskTasks(WORKSPACE, VIEWER,
                "overdue", null, "Alice", null, "due", 0, 20);
        assertTrue(first.isHasMore());
        assertEquals(TODAY.minusDays(5), first.getItems().get(0).get("dueDate"));
        assertEquals(400, assertThrows(AppException.class, () -> service.riskTasks(WORKSPACE, VIEWER,
                "other", null, null, null, null, 0, 20)).getCode());
    }

    @Test
    void workloadServesSummaryCountsAndMemberPagedTasksAndLogs() {
        Requirement req = requirement("R1", "项目一");
        List<Task> tasks = new ArrayList<Task>();
        for (int i = 1; i <= 25; i++) {
            Task task = ownedTask(String.format("T%02d", i), "R1", "U1", 600);
            if (i == 1) {
                task.setBlocked(Boolean.TRUE);
            }
            tasks.add(task);
        }
        List<TimeLog> logs = new ArrayList<TimeLog>();
        for (int i = 1; i <= 25; i++) {
            logs.add(timeLog("U1", "T01", TODAY.atTime(9, 0), i));
        }
        ManagerService service = service(tasks, Collections.singletonList(req),
                Collections.<TimeAgg>emptyList(), logs,
                Collections.singletonList(workspaceMember("U1", "Alice", "A", "开发")));

        Map<String, Object> workload = service.workload(WORKSPACE, VIEWER);
        Map<String, Object> alice = member(castList(workload.get("members")), "U1");
        assertEquals(25, alice.get("taskTotal"));
        assertEquals(20, castList(alice.get("tasks")).size());
        assertEquals(Boolean.TRUE, alice.get("tasksHasMore"));
        assertEquals(25, castMap(alice.get("taskCounts")).get("open"));
        assertEquals(25, castMap(alice.get("taskCounts")).get("doing"));
        assertEquals(25, alice.get("weekLogTotal"));
        assertEquals(20, castList(alice.get("weekLogs")).size());
        assertEquals(Boolean.TRUE, alice.get("weekLogsHasMore"));

        PageResult<Map<String, Object>> taskPage = service.workloadMemberTasks(WORKSPACE, VIEWER,
                "U1", Collections.singletonList("R1"), null, null, null, null, null,
                "R1", false, null, "all", 20, 20);
        assertEquals(25, taskPage.getTotal());
        assertEquals(5, taskPage.getItems().size());
        assertFalse(taskPage.isHasMore());
        PageResult<Map<String, Object>> blocked = service.workloadMemberTasks(WORKSPACE, VIEWER,
                "U1", Collections.singletonList("R1"), null, null, null, null, null,
                "R1", false, null, "blocked", 0, 20);
        assertEquals(1, blocked.getTotal());
        assertEquals("T01", blocked.getItems().get(0).get("id"));

        PageResult<Map<String, Object>> logPage = service.workloadMemberLogs(WORKSPACE, VIEWER,
                "U1", Collections.singletonList("R1"), null, null, null, null, null,
                "week", null, 20, 20);
        assertEquals(25, logPage.getTotal());
        assertEquals(5, logPage.getItems().size());
        assertFalse(logPage.isHasMore());
        PageResult<Map<String, Object>> wednesday = service.workloadMemberLogs(WORKSPACE, VIEWER,
                "U1", Collections.singletonList("R1"), null, null, null, null, null,
                "week", 2, 0, 100);
        assertEquals(25, wednesday.getTotal());
        PageResult<Map<String, Object>> monday = service.workloadMemberLogs(WORKSPACE, VIEWER,
                "U1", Collections.singletonList("R1"), null, null, null, null, null,
                "week", 0, 0, 100);
        assertEquals(0, monday.getTotal());
        PageResult<Map<String, Object>> lastWeek = service.workloadMemberLogs(WORKSPACE, VIEWER,
                "U1", Collections.singletonList("R1"), null, null, null, null, null,
                "last", null, 0, 100);
        assertEquals(0, lastWeek.getTotal());
    }

    private WorkspaceMember workspaceMember(String id, String name, String company, String job) {
        WorkspaceMember member = new WorkspaceMember();
        member.setUserId(id);
        member.setDisplayName(name);
        member.setCompanyName(company);
        member.setJobTitle(job);
        return member;
    }

    private ProjectMemberRole role(String projectId, String userId, String title, String... secondary) {
        ProjectMemberRole role = new ProjectMemberRole();
        role.setWorkspaceId(WORKSPACE);
        role.setProjectId(projectId);
        role.setUserId(userId);
        role.setRoleTitle(title);
        role.setSecondaryRoleTitles(Arrays.asList(secondary));
        return role;
    }

    private Task ownedTask(String id, String reqId, String ownerId, int estimate) {
        Task task = openTask(id, reqId, Consts.COL_DOING, estimate);
        task.setOwnerUserId(ownerId);
        return task;
    }

    private ManagerService service(List<Task> tasks, List<Requirement> requirements, List<TimeAgg> actual,
                                   List<TimeLog> logs, List<WorkspaceMember> members) {
        return service(tasks, requirements, actual, logs, members, mock(ProjectAccessService.class));
    }

    private ManagerService service(List<Task> tasks, List<Requirement> requirements, List<TimeAgg> actual,
                                   List<TimeLog> logs, List<WorkspaceMember> members, ProjectAccessService access) {
        return service(tasks, requirements, actual, logs, members, access, CLOCK);
    }

    private ManagerService service(List<Task> tasks, List<Requirement> requirements, List<TimeAgg> actual,
                                   List<TimeLog> logs, List<WorkspaceMember> members, ProjectAccessService access,
                                   Clock clock) {
        when(taskMapper.selectAll(WORKSPACE)).thenReturn(tasks);
        when(requirementMapper.selectAll(WORKSPACE)).thenReturn(requirements);
        when(timeLogMapper.sumByTaskByWorkspace(WORKSPACE)).thenReturn(actual);
        when(timeLogMapper.sumStageByTaskByWorkspace(WORKSPACE)).thenReturn(actual);
        when(timeLogMapper.selectByWorkspaceBetween(eq(WORKSPACE), any(LocalDateTime.class), any(LocalDateTime.class)))
                .thenReturn(logs);
        when(memberMapper.selectByWorkspace(WORKSPACE)).thenReturn(members);
        when(taskLogMapper.selectBlockedEvents(WORKSPACE)).thenReturn(Collections.<TaskLog>emptyList());
        when(categoryService.list(eq(WORKSPACE), any())).thenReturn(Collections.<Category>emptyList());
        when(releasePermission.canManageProject(any(), eq(WORKSPACE), any())).thenReturn(false);
        ManagerService service = new ManagerService(taskMapper, requirementMapper, timeLogMapper, memberMapper,
                notificationService, access, categoryService, releasePermission,
                auditService, taskAuditLogger, clock);
        ReflectionTestUtils.setField(service, "roleMapper", roleMapper);
        ReflectionTestUtils.setField(service, "demandMapper", demandMapper);
        ReflectionTestUtils.setField(service, "userMapper", userMapper);
        ReflectionTestUtils.setField(service, "roadmapVersionMapper", roadmapVersionMapper);
        ReflectionTestUtils.setField(service, "roadmapMilestoneMapper", roadmapMilestoneMapper);
        ReflectionTestUtils.setField(service, "taskLogMapper", taskLogMapper);
        return service;
    }

    private Requirement requirement(String id, String name) {
        Requirement requirement = new Requirement();
        requirement.setId(id);
        requirement.setWorkspaceId(WORKSPACE);
        requirement.setName(name);
        requirement.setStatus("active");
        return requirement;
    }

    private ProjectVersion roadmapVersion(String id, String reqId, String name, String status, LocalDate target) {
        ProjectVersion version = new ProjectVersion();
        version.setId(id);
        version.setWorkspaceId(WORKSPACE);
        version.setReqId(reqId);
        version.setName(name);
        version.setStatus(status);
        version.setTargetDate(target);
        return version;
    }

    private ProjectMilestone roadmapMilestone(String id, String reqId, String name, LocalDate target, String versionId) {
        ProjectMilestone milestone = new ProjectMilestone();
        milestone.setId(id);
        milestone.setWorkspaceId(WORKSPACE);
        milestone.setReqId(reqId);
        milestone.setName(name);
        milestone.setKind(versionId == null ? "manual" : "version");
        milestone.setVersionId(versionId);
        milestone.setTargetDate(target);
        return milestone;
    }

    private Category category(String id, String name) {
        Category category = new Category();
        category.setId(id);
        category.setWorkspaceId(WORKSPACE);
        category.setProjectId("R1");
        category.setName(name);
        category.setColor("#2563eb");
        category.setSortOrder(0);
        return category;
    }

    private TaskLog blockedEvent(String taskId, String detail, LocalDateTime at) {
        TaskLog log = new TaskLog();
        log.setTaskId(taskId);
        log.setWorkspaceId(WORKSPACE);
        log.setAction("update");
        log.setDetail(detail);
        log.setCreatedAt(at);
        return log;
    }

    private Task openTask(String id, String reqId, String column, Integer estimateMinutes) {
        Task task = new Task();
        task.setId(id);
        task.setWorkspaceId(WORKSPACE);
        task.setTitle(id);
        task.setReqId(reqId);
        task.setBoardColumn(column);
        task.setEstimateMinutes(estimateMinutes);
        task.setCreatedAt(TODAY.minusDays(1).atStartOfDay());
        task.setUpdatedAt(TODAY.atStartOfDay());
        return task;
    }

    private TimeAgg actual(String taskId, int minutes) {
        TimeAgg actual = new TimeAgg();
        actual.setTaskId(taskId);
        actual.setTotalMinutes(minutes);
        return actual;
    }

    private TimeLog timeLog(String userId, LocalDateTime startedAt, int minutes) {
        return timeLog(userId, null, startedAt, minutes);
    }

    private TimeLog timeLog(String userId, String taskId, LocalDateTime startedAt, int minutes) {
        TimeLog log = new TimeLog();
        log.setUserId(userId);
        log.setTaskId(taskId);
        log.setStartedAt(startedAt);
        log.setEndedAt(startedAt.plusMinutes(minutes));
        log.setMinutes(minutes);
        return log;
    }

    private Map<String, Object> project(List<Map<String, Object>> projects, String reqId) {
        for (Map<String, Object> project : projects) {
            if (reqId.equals(project.get("reqId"))) {
                return project;
            }
        }
        throw new AssertionError("项目不存在：" + reqId);
    }

    private Map<String, Object> task(List<Map<String, Object>> tasks, String id) {
        for (Map<String, Object> task : tasks) {
            if (id.equals(task.get("id"))) {
                return task;
            }
        }
        throw new AssertionError("工作项不存在：" + id);
    }

    private Map<String, Object> week(List<Map<String, Object>> weeks, LocalDate start) {
        for (Map<String, Object> week : weeks) {
            if (start.equals(week.get("start"))) {
                return week;
            }
        }
        throw new AssertionError("周不存在：" + start);
    }

    private Map<String, Object> member(List<Map<String, Object>> members, String key) {
        for (Map<String, Object> member : members) {
            if (key.equals(member.get("key"))) {
                return member;
            }
        }
        return null;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> castMap(Object value) {
        return (Map<String, Object>) value;
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> castList(Object value) {
        return (List<Map<String, Object>>) value;
    }
}

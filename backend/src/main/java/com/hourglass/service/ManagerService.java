package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Consts;
import com.hourglass.common.MemberLabelRules;
import com.hourglass.common.TaskCalc;
import com.hourglass.common.WorkCalendar;
import com.hourglass.common.WorkTime;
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
import com.hourglass.mapper.VersionTaskMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/** 管理组只读聚合与站内催办。 */
@Service
public class ManagerService {

    /** 与 WorkTime 的每日上限统一：默认 8 小时 × 标准工作日 */
    public static final int DAILY_CAPACITY_MINUTES = WorkTime.MAX_MINUTES_PER_DAY;

    private static final int DEFAULT_WORKDAYS = 5;
    private static final int MIN_WORKDAYS = 1;
    /* 负载容量按“今天到最晚截止日”的工作日折算，最多算一个月（默认 22 个工作日）：
       再远的截止日不再摊薄负载，避免长排期被永久判成低负载。
       可改配置文件 app.workload.max-workdays；字段初始值保证测试直接 new 时也是 22。 */
    @Value("${app.workload.max-workdays:22}")
    private int maxWorkdays = 22;
    private static final int BURNDOWN_DAYS = 14;
    private static final int VELOCITY_WEEKS = 4;
    private static final int FLOW_WEEKS = 8;
    private static final int DEFECT_WEEKS = 8;
    private static final int PROJECT_WEEKS = 8;
    private static final int WEEK_DAYS = 7;
    /** 手机端团队视图的区间上限：再长就退化成「全部历史」，快照与七日格表格都吃不消 */
    private static final int MAX_RANGE_DAYS = 92;
    /** 投入结构允许按年查看：两年多足够覆盖「本年度 + 上年对比」的深链，避免全量历史拖垮聚合 */
    private static final int MAX_INVESTMENT_DAYS = 800;
    private static final int STAGNANT_DAYS = 7;
    private static final int RED_OVERDUE_PERCENT = 10;
    /** 组合路线图默认看未来 8 周；上限 26 周，避免一次拉出整年版本 */
    private static final int ROADMAP_WEEKS = 8;
    private static final int ROADMAP_MAX_WEEKS = 26;
    private static final int PERCENT = 100;
    private static final int MAX_NUDGES = 100;
    /** 审计摘要里最多列出的任务名个数，其余用「等 N 个」收口 */
    private static final int NUDGE_AUDIT_TITLES = 5;
    private static final Logger log = LoggerFactory.getLogger(ManagerService.class);
    private static final int DRILL_MAX_LIMIT = 100;
    /** 管理驾驶舱列表类接口默认每页条数（20），上限 100，配合前端「加载更多」 */
    private static final int MANAGER_PAGE_LIMIT = 20;
    private static final int MANAGER_MAX_LIMIT = 100;
    private static final String UNASSIGNED_KEY = "unassigned";
    private static final String UNASSIGNED_MEMBER_KEY = "x:unassigned";
    private static final String UNASSIGNED_NAME = "未指派";
    private static final String UNCATEGORIZED_NAME = "未归类";
    private static final String UNSET_FILTER = "__unset__";
    private static final String UNSET_COMPANY_NAME = "未设公司";
    private static final String UNSET_ROLE_NAME = "未设角色";

    private final TaskMapper taskMapper;
    private final RequirementMapper requirementMapper;
    private final TimeLogMapper timeLogMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final AppNotificationService notificationService;
    private final ProjectAccessService projectAccess;
    private final CategoryService categoryService;
    private final ReleasePermissionService releasePermission;
    private final AuditService auditService;
    private final TaskAuditLogger taskAuditLogger;
    private final Clock clock;

    /** 展示标签可选注入，保留已有构造器与调用方；不参与鉴权。 */
    @Autowired(required = false)
    private ProjectMemberRoleMapper roleMapper;

    /** 报表版本筛选按需批量挂回任务绑定；测试与旧调用方可不注入。 */
    @Autowired(required = false)
    private VersionTaskMapper versionTaskMapper;

    /** 任务行的「已发布」事实；测试与旧调用方可不注入。 */
    @Autowired(required = false)
    private TaskPublicationService publications;

    /** 驾驶舱工作项清单的「关联需求」标题；测试与旧调用方可不注入。 */
    @Autowired(required = false)
    private DemandMapper demandMapper;

    /** 个人计时上限与系统管理员标记：负载容量按各成员自己的设置折算；测试与旧调用方可不注入。 */
    @Autowired(required = false)
    private UserMapper userMapper;

    /** 工作项时间线：健康趋势回放 7 天前阻塞状态用；测试与旧调用方可不注入，缺省退回当前阻塞标记。 */
    @Autowired(required = false)
    private TaskLogMapper taskLogMapper;

    /** 组合路线图：只读版本与里程碑，测试与旧调用方可不注入，缺省返回空时间线。 */
    @Autowired(required = false)
    private ProjectVersionMapper roadmapVersionMapper;

    @Autowired(required = false)
    private ProjectMilestoneMapper roadmapMilestoneMapper;

    @Autowired
    public ManagerService(TaskMapper taskMapper, RequirementMapper requirementMapper,
                          TimeLogMapper timeLogMapper, WorkspaceMemberMapper memberMapper,
                          AppNotificationService notificationService, ProjectAccessService projectAccess,
                          CategoryService categoryService, ReleasePermissionService releasePermission,
                          AuditService auditService, TaskAuditLogger taskAuditLogger) {
        this(taskMapper, requirementMapper, timeLogMapper, memberMapper, notificationService,
                projectAccess, categoryService, releasePermission, auditService, taskAuditLogger,
                Clock.systemDefaultZone());
    }

    ManagerService(TaskMapper taskMapper, RequirementMapper requirementMapper,
                   TimeLogMapper timeLogMapper, WorkspaceMemberMapper memberMapper,
                   AppNotificationService notificationService, ProjectAccessService projectAccess,
                   CategoryService categoryService, ReleasePermissionService releasePermission,
                   AuditService auditService, TaskAuditLogger taskAuditLogger, Clock clock) {
        this.taskMapper = taskMapper;
        this.requirementMapper = requirementMapper;
        this.timeLogMapper = timeLogMapper;
        this.memberMapper = memberMapper;
        this.notificationService = notificationService;
        this.projectAccess = projectAccess;
        this.categoryService = categoryService;
        this.releasePermission = releasePermission;
        this.auditService = auditService;
        this.taskAuditLogger = taskAuditLogger;
        this.clock = clock;
    }

    public Map<String, Object> portfolio(String workspaceId, String userId) {
        LocalDate today = today();
        /* 「本周完成 / 周工时」用近 7 天滚动窗口：周一当天不再恒为 0；
           同时把前 7 天一起取回，给页头做同期对照 */
        LocalDate weekFrom = today.minusDays(6);
        LocalDate weekTo = today.plusDays(1);
        LocalDate prevFrom = today.minusDays(13);
        Snapshot snapshot = load(workspaceId, prevFrom, weekTo, userId);
        List<TimeLog> weekLogs = logsBetween(snapshot.logs, weekFrom, weekTo);
        List<TimeLog> prevLogs = logsBetween(snapshot.logs, prevFrom, weekFrom);
        Map<String, String> reqNames = requirementNames(snapshot.requirements);
        /* 成员负载容量按个人计时上限折算，项目卡片一次取回账号设置 */
        Map<String, AppUser> users = workloadUsers(snapshot.members);
        /* 健康趋势要对比 7 天前：阻塞状态按事件回放一次，项目卡片共用 */
        BlockedHistory blockedHistory = blockedHistory(workspaceId, today.minusDays(TREND_DAYS));

        /* 按项目分组一次，避免每个项目都全量扫一遍任务（O(项目数 × 任务数)） */
        Map<String, List<Task>> tasksByReq = new HashMap<String, List<Task>>();
        for (Task task : snapshot.tasks) {
            List<Task> bucket = tasksByReq.get(task.getReqId());
            if (bucket == null) {
                bucket = new ArrayList<Task>();
                tasksByReq.put(task.getReqId(), bucket);
            }
            bucket.add(task);
        }
        List<Map<String, Object>> projects = new ArrayList<Map<String, Object>>();
        int activeProjects = 0;
        for (Requirement requirement : snapshot.requirements) {
            if ("active".equals(requirement.getStatus())) {
                activeProjects++;
            }
            List<Task> projectTasks = tasksByReq.get(requirement.getId());
            projects.add(projectCard(requirement,
                    projectTasks == null ? Collections.<Task>emptyList() : projectTasks,
                    snapshot, today, users, weekLogs, blockedHistory));
        }

        Counts counts = countTasks(snapshot.tasks, today);
        Map<String, Object> kpis = new LinkedHashMap<String, Object>();
        kpis.put("activeProjects", activeProjects);
        kpis.put("overdueTasks", counts.overdue);
        kpis.put("blockedTasks", counts.blocked);
        kpis.put("undoneTasks", counts.backlog + counts.doing + counts.ended);
        kpis.put("weekFrom", weekFrom);
        kpis.put("weekTo", today);
        kpis.put("weekCompleted", completedBetween(snapshot.tasks, weekFrom, weekTo).size());
        kpis.put("weekCompletedPrev", completedBetween(snapshot.tasks, prevFrom, weekFrom).size());
        kpis.put("weekWorkMinutes", sumLogs(weekLogs));
        kpis.put("weekWorkMinutesPrev", sumLogs(prevLogs));
        Map<String, Integer> weekWorkByTask = new LinkedHashMap<String, Integer>();
        for (TimeLog log : weekLogs) {
            if (log != null && hasText(log.getTaskId())) {
                Integer current = weekWorkByTask.get(log.getTaskId());
                weekWorkByTask.put(log.getTaskId(), (current == null ? 0 : current) + minutes(log.getMinutes()));
            }
        }

        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("today", today);
        result.put("kpis", kpis);
        result.put("trend", trend(snapshot.tasks, today, blockedHistory));
        result.put("weekWorkByTask", weekWorkByTask);
        result.put("projects", projects);
        /* 不再下发全量工作项明细：下钻改走 /api/manager/portfolio/tasks 分页接口 */
        return result;
    }

    /**
     * 组合概览工作项明细（分页）：服务端按项目集 / 单项目 / 我负责的 / 指标口径过滤，
     * 前端所有「查看明细」与「加载更多」共用本接口，避免一次性下发全量任务。
     */
    public PageResult<Map<String, Object>> portfolioTasks(String workspaceId, String userId,
                                                          String reqId, String setId, Boolean mineOnly,
                                                          String metric, String epicId, Boolean ungrouped,
                                                          Integer offset, Integer limit) {
        LocalDate today = today();
        Snapshot snapshot = load(workspaceId, null, null, userId);
        Map<String, String> reqNames = requirementNames(snapshot.requirements);
        Set<String> reqIds = null;
        if (hasText(reqId)) {
            reqIds = new HashSet<String>();
            reqIds.add(reqId);
        } else {
            if (hasText(setId)) {
                reqIds = new HashSet<String>();
                for (Requirement requirement : snapshot.requirements) {
                    if (setId.equals(requirement.getSetId())) {
                        reqIds.add(requirement.getId());
                    }
                }
            }
            if (Boolean.TRUE.equals(mineOnly)) {
                Set<String> mine = new HashSet<String>();
                for (Requirement requirement : snapshot.requirements) {
                    if (userId != null && userId.equals(requirement.getOwnerUserId())) {
                        mine.add(requirement.getId());
                    }
                }
                if (reqIds == null) {
                    reqIds = mine;
                } else {
                    reqIds.retainAll(mine);
                }
            }
        }
        List<Task> matched = new ArrayList<Task>();
        for (Task task : snapshot.tasks) {
            if (reqIds != null && (task.getReqId() == null || !reqIds.contains(task.getReqId()))) {
                continue;
            }
            if (hasText(epicId) || Boolean.TRUE.equals(ungrouped)) {
                if ("epic".equals(task.getItemType())) {
                    continue;
                }
                if (hasText(epicId)) {
                    if (!epicId.equals(task.getEpicId())) {
                        continue;
                    }
                } else if (hasText(task.getEpicId())) {
                    continue;
                }
            }
            if (matchesPortfolioMetric(task, metric, today)) {
                matched.add(task);
            }
        }
        String kind = metric == null ? "" : metric.trim();
        if ("overdue".equals(kind)) {
            Collections.sort(matched, severityDateComparator());
        } else if ("blocked".equals(kind)) {
            Collections.sort(matched, new Comparator<Task>() {
                @Override
                public int compare(Task left, Task right) {
                    int due = compareDate(left.getDueDate(), right.getDueDate());
                    if (due != 0) {
                        return due;
                    }
                    return compareNullable(left.getId(), right.getId());
                }
            });
        } else if ("weekDone".equals(kind)) {
            Collections.sort(matched, new Comparator<Task>() {
                @Override
                public int compare(Task left, Task right) {
                    int done = compareNullable(right.getCompletedAt(), left.getCompletedAt());
                    return done != 0 ? done : compareNullable(left.getId(), right.getId());
                }
            });
        }
        int safeOffset = offset == null || offset < 0 ? 0 : offset;
        int safeLimit = limit == null || limit <= 0 ? MANAGER_PAGE_LIMIT
                : Math.min(limit, MANAGER_MAX_LIMIT);
        int total = matched.size();
        List<Task> pageTasks = safeOffset >= total ? Collections.<Task>emptyList()
                : matched.subList(safeOffset, Math.min(total, safeOffset + safeLimit));
        return PageResult.of(taskMaps(pageTasks, reqNames), total, safeOffset, safeLimit);
    }

    private boolean matchesPortfolioMetric(Task task, String metric, LocalDate today) {
        String kind = metric == null ? "" : metric.trim();
        if (kind.isEmpty() || "all".equals(kind)) {
            return true;
        }
        if ("overdue".equals(kind)) {
            return isOverdue(task, today);
        }
        if ("blocked".equals(kind)) {
            return !isDone(task) && Boolean.TRUE.equals(task.getBlocked());
        }
        if ("weekDone".equals(kind)) {
            if (!isDone(task) || task.getCompletedAt() == null) {
                return false;
            }
            LocalDate completed = task.getCompletedAt().toLocalDate();
            return !completed.isBefore(today.minusDays(6));
        }
        String bucket = TaskCalc.statusBucket(task.getBoardColumn(), task.getProcessingRule());
        return kind.equals(bucket);
    }

    /**
     * 组合路线图：当前空间可见项目在未来 N 周内要交付的版本与里程碑，按目标日排成一条时间线。
     * 只读聚合：版本进度取关联工作项完成数，里程碑状态只区分「待达成 / 已逾期」，
     * 自动达成与证据推导仍以里程碑详情为准，不在这里重算。
     */
    public Map<String, Object> roadmap(String workspaceId, String userId, Integer weeks) {
        int span = weeks == null ? ROADMAP_WEEKS : Math.max(1, Math.min(weeks, ROADMAP_MAX_WEEKS));
        LocalDate today = today();
        LocalDate to = today.plusWeeks(span);
        Set<String> hidden = projectAccess.hiddenProjectIds(workspaceId, userId);
        Map<String, String> projectNames = new HashMap<String, String>();
        for (Requirement requirement : emptyIfNull(requirementMapper.selectAll(workspaceId))) {
            projectNames.put(requirement.getId(), requirement.getName());
        }

        List<RoadmapEntry> entries = new ArrayList<RoadmapEntry>();
        if (roadmapVersionMapper != null) {
            for (ProjectVersion version : emptyIfNull(roadmapVersionMapper.selectUpcomingForRoadmap(workspaceId, to))) {
                if (hidden.contains(version.getReqId())) {
                    continue;
                }
                RoadmapEntry entry = new RoadmapEntry();
                entry.setType("version");
                entry.setId(version.getId());
                entry.setReqId(version.getReqId());
                entry.setProjectName(projectNames.get(version.getReqId()));
                entry.setTitle(version.getName());
                entry.setStatus(version.getStatus());
                entry.setStartDate(version.getStartDate());
                entry.setTargetDate(version.getTargetDate());
                int total = version.getTaskCount() == null ? 0 : version.getTaskCount();
                int done = version.getDoneCount() == null ? 0 : version.getDoneCount();
                entry.setProgressPct(percent(done, total));
                entry.setKeyMilestone(Boolean.FALSE);
                entry.setOverdue(version.getTargetDate() != null && version.getTargetDate().isBefore(today));
                entries.add(entry);
            }
        }
        if (roadmapMilestoneMapper != null) {
            for (ProjectMilestone milestone : emptyIfNull(
                    roadmapMilestoneMapper.selectUpcomingForRoadmap(workspaceId, to))) {
                if (hidden.contains(milestone.getReqId())) {
                    continue;
                }
                RoadmapEntry entry = new RoadmapEntry();
                entry.setType("milestone");
                entry.setId(milestone.getId());
                entry.setReqId(milestone.getReqId());
                entry.setProjectName(projectNames.get(milestone.getReqId()));
                entry.setTitle(milestone.getName());
                entry.setVersionId(milestone.getVersionId());
                boolean overdue = milestone.getTargetDate() != null && milestone.getTargetDate().isBefore(today);
                entry.setStatus(overdue ? "overdue" : "pending");
                entry.setTargetDate(milestone.getTargetDate());
                entry.setKeyMilestone(Boolean.TRUE.equals(milestone.getKeyMilestone()));
                entry.setOverdue(overdue);
                entries.add(entry);
            }
        }
        Collections.sort(entries, new Comparator<RoadmapEntry>() {
            @Override
            public int compare(RoadmapEntry a, RoadmapEntry b) {
                int byDate = compareDate(a.getTargetDate(), b.getTargetDate());
                if (byDate != 0) {
                    return byDate;
                }
                /* 同一目标日先版本后里程碑：版本是交付批次，里程碑挂在版本节点上 */
                if (!a.getType().equals(b.getType())) {
                    return "version".equals(a.getType()) ? -1 : 1;
                }
                return safe(a.getTitle()).compareTo(safe(b.getTitle()));
            }
        });

        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("today", today);
        result.put("from", today);
        result.put("to", to);
        result.put("weeks", span);
        result.put("entries", entries);
        return result;
    }

    private static int compareDate(LocalDate a, LocalDate b) {
        if (a == null && b == null) {
            return 0;
        }
        if (a == null) {
            return 1;
        }
        if (b == null) {
            return -1;
        }
        return a.compareTo(b);
    }

    public Map<String, Object> project(String workspaceId, String reqId, String userId) {
        LocalDate today = today();
        LocalDate weekStart = mondayOf(today);
        Snapshot snapshot = load(workspaceId, weekStart, weekStart.plusWeeks(1), userId);
        Requirement requirement = requireProject(snapshot.requirements, reqId);
        List<Task> tasks = tasksForReq(snapshot.tasks, requirement.getId());
        enrichVersions(workspaceId, tasks);
        enrichDemandTitles(workspaceId, requirement.getId(), tasks);
        Counts counts = countTasks(tasks, today);
        BlockedHistory blockedHistory = blockedHistory(workspaceId, today.minusDays(TREND_DAYS));

        Map<String, Object> project = new LinkedHashMap<String, Object>();
        project.put("id", requirement.getId());
        project.put("reqId", requirement.getId());
        project.put("name", requirement.getName());
        project.put("description", requirement.getDescription());
        project.put("objective", requirement.getObjective());
        project.put("status", requirement.getStatus());
        project.put("ownerUserId", requirement.getOwnerUserId());
        project.put("ownerName", memberDisplayName(snapshot.members, requirement.getOwnerUserId()));
        project.put("plannedStart", requirement.getPlannedStart());
        project.put("plannedEnd", requirement.getPlannedEnd());
        project.put("archivedAt", requirement.getArchivedAt());
        project.put("firstReleasedAt", requirement.getFirstReleasedAt());
        project.put("createdAt", requirement.getCreatedAt());
        project.put("updatedAt", requirement.getUpdatedAt());

        Map<String, Object> metrics = new LinkedHashMap<String, Object>();
        metrics.put("startDate", minStartDate(tasks));
        metrics.put("dueDate", maxDueDate(tasks));
        metrics.putAll(metricTotals(tasks));

        /* 模块统计与项目统计共用同一批任务和同一套公式：Σ模块 + 未指定 = 项目合计 */
        List<Category> modules = categoryService.list(workspaceId, requirement.getId());
        Set<String> moduleIds = new HashSet<String>();
        for (Category category : modules) {
            moduleIds.add(category.getId());
        }
        Map<String, List<Task>> grouped = new HashMap<String, List<Task>>();
        List<Task> unassignedTasks = new ArrayList<Task>();
        for (Task task : tasks) {
            String categoryId = task.getCategoryId();
            if (!hasText(categoryId) || !moduleIds.contains(categoryId)) {
                unassignedTasks.add(task);
                continue;
            }
            List<Task> bucket = grouped.get(categoryId);
            if (bucket == null) {
                bucket = new ArrayList<Task>();
                grouped.put(categoryId, bucket);
            }
            bucket.add(task);
        }
        List<Map<String, Object>> moduleStats = new ArrayList<Map<String, Object>>();
        for (Category category : modules) {
            List<Task> moduleTasks = grouped.get(category.getId());
            Map<String, Object> row = new LinkedHashMap<String, Object>();
            row.put("id", category.getId());
            row.put("name", category.getName());
            row.put("color", category.getColor());
            row.put("sortOrder", category.getSortOrder());
            row.putAll(bucketMetrics(moduleTasks == null ? Collections.<Task>emptyList() : moduleTasks, today));
            moduleStats.add(row);
        }

        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("today", today);
        result.put("project", project);
        result.put("metrics", metrics);
        result.put("counts", countsMap(counts));
        result.put("trend", trend(tasks, today, blockedHistory));
        result.put("modules", moduleStats);
        result.put("unassigned", bucketMetrics(unassignedTasks, today));
        result.put("canManageModules", releasePermission.canManageProject(
                userId, workspaceId, requirement.getId()));
        result.put("canWriteProject", projectAccess.canWrite(workspaceId, userId, requirement.getId()));
        result.put("weekly", weekly(tasks, today));
        result.put("epics", epics(tasks));
        RoleContext roles = roleContext(workspaceId, Collections.singletonList(requirement), snapshot.members);
        List<Map<String, Object>> members = projectMembers(tasks, snapshot.members, snapshot.logs, today,
                workloadUsers(snapshot.members));
        Map<String, MemberAccumulator> owners = memberAccumulators(openTasks(tasks), snapshot.members);
        for (Map<String, Object> row : members) {
            MemberAccumulator owner = owners.get(row.get("key"));
            putMemberLabels(row, memberLabels(roles, requirement.getId(), memberUserId(owner, roles)));
        }
        result.put("members", members);
        result.put("capacityMinutesPerDay", DAILY_CAPACITY_MINUTES);
        result.put("tasks", taskMaps(tasks, requirementNames(snapshot.requirements)));
        return result;
    }

    public Map<String, Object> reports(String workspaceId, String reqId, String userId) {
        return reports(workspaceId, reqId, userId, null, null, null);
    }

    public Map<String, Object> reports(String workspaceId, String reqId, String userId,
                                       String roleTitle, String companyName) {
        return reports(workspaceId, reqId, userId, roleTitle, companyName, null);
    }

    public Map<String, Object> reports(String workspaceId, String reqId, String userId,
                                       String roleTitle, String companyName, String versionId) {
        return reports(workspaceId, reqId, userId, roleTitle, companyName, versionId, null);
    }

    public Map<String, Object> reports(String workspaceId, String reqId, String userId,
                                       String roleTitle, String companyName, String versionId,
                                       String department) {
        DisplayFilter filter = displayFilter(reqId, roleTitle, companyName, versionId, department);
        LocalDate today = today();
        Snapshot snapshot = load(workspaceId, null, null, userId);
        List<Requirement> requirements = scopedRequirements(snapshot, filter.reqId);
        RoleContext roles = roleContext(workspaceId, requirements, snapshot.members);
        List<Task> baseTasks = filter.reqId == null ? snapshot.tasks : tasksForReq(snapshot.tasks, filter.reqId);
        enrichVersions(workspaceId, baseTasks);
        Map<String, Object> options = filterOptions(baseTasks, roles);
        List<Task> tasks = filterTasks(baseTasks, roles, filter);

        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("burndown", burndown(tasks, today));
        result.put("velocity", velocity(tasks, today));
        result.put("flow", flow(tasks, today));
        result.put("delivery", delivery(tasks));
        result.put("defects", defects(tasks, today));
        putFilterMetadata(result, options, filter);
        return result;
    }

    /**
     * 交付图表下钻：与 reports 共用同一批任务和筛选标签，按图表口径挑出明细后分页。
     * 图表本身由后台按同一范围重算，这里只是把参与该点的任务列出来。
     */
    public PageResult<Map<String, Object>> reportTasks(String workspaceId, String userId,
                                                       String reqId, String roleTitle, String companyName,
                                                       String chart, String weekStart, String state,
                                                       String bucket, String date,
                                                       Integer offset, Integer limit) {
        return reportTasks(workspaceId, userId, reqId, roleTitle, companyName, chart, weekStart,
                state, bucket, date, null, offset, limit);
    }

    public PageResult<Map<String, Object>> reportTasks(String workspaceId, String userId,
                                                       String reqId, String roleTitle, String companyName,
                                                       String chart, String weekStart, String state,
                                                       String bucket, String date, String versionId,
                                                       Integer offset, Integer limit) {
        return reportTasks(workspaceId, userId, reqId, roleTitle, companyName, chart, weekStart,
                state, bucket, date, versionId, offset, limit, null);
    }

    public PageResult<Map<String, Object>> reportTasks(String workspaceId, String userId,
                                                       String reqId, String roleTitle, String companyName,
                                                       String chart, String weekStart, String state,
                                                       String bucket, String date, String versionId,
                                                       Integer offset, Integer limit, String pubState) {
        return reportTasks(workspaceId, userId, reqId, roleTitle, companyName, chart, weekStart,
                state, bucket, date, versionId, offset, limit, pubState, null);
    }

    public PageResult<Map<String, Object>> reportTasks(String workspaceId, String userId,
                                                       String reqId, String roleTitle, String companyName,
                                                       String chart, String weekStart, String state,
                                                       String bucket, String date, String versionId,
                                                       Integer offset, Integer limit, String pubState,
                                                       String department) {
        DisplayFilter filter = displayFilter(reqId, roleTitle, companyName, versionId, department);
        Snapshot snapshot = load(workspaceId, null, null, userId);
        List<Requirement> requirements = scopedRequirements(snapshot, filter.reqId);
        RoleContext roles = roleContext(workspaceId, requirements, snapshot.members);
        List<Task> baseTasks = filter.reqId == null ? snapshot.tasks : tasksForReq(snapshot.tasks, filter.reqId);
        enrichVersions(workspaceId, baseTasks);
        List<Task> tasks = filterTasks(baseTasks, roles, filter);

        String kind = chart == null ? "" : chart.trim();
        List<Task> matched = new ArrayList<Task>();
        if ("velocity".equals(kind)) {
            LocalDate start = requiredDate(weekStart, "weekStart");
            matched = completedBetween(tasks, start, start.plusDays(WEEK_DAYS));
            sortByCompletedDesc(matched);
        } else if ("flow".equals(kind)) {
            LocalDate start = requiredDate(weekStart, "weekStart");
            LocalDate weekEnd = start.plusDays(WEEK_DAYS - 1L);
            String expected = state == null ? "" : state.trim();
            if (!"done".equals(expected) && !"ended".equals(expected)
                    && !"doing".equals(expected) && !"backlog".equals(expected)) {
                throw AppException.badRequest("不支持的累积流状态");
            }
            for (Task task : tasks) {
                if (expected.equals(flowState(task, weekEnd))) {
                    matched.add(task);
                }
            }
            sortByCreatedDesc(matched);
        } else if ("delivery".equals(kind)) {
            String expected = bucket == null ? "" : bucket.trim();
            if (expected.isEmpty()) {
                throw AppException.badRequest("缺少交付周期分桶");
            }
            for (Task task : tasks) {
                Long days = deliveryDays(task);
                if (days != null && expected.equals(deliveryBucketLabel(days))) {
                    matched.add(task);
                }
            }
            sortByCompletedDesc(matched);
        } else if ("defects".equals(kind)) {
            LocalDate start = requiredDate(weekStart, "weekStart");
            LocalDate end = start.plusDays(WEEK_DAYS - 1L);
            String expected = state == null ? "" : state.trim();
            if (!"opened".equals(expected) && !"closed".equals(expected) && !"open".equals(expected)) {
                throw AppException.badRequest("不支持的缺陷口径");
            }
            for (Task task : tasks) {
                if (!"bug".equals(task.getItemType())) {
                    continue;
                }
                /* 已取消缺陷不再视为未关闭存量：否则会永远挂在「未关闭」上 */
                if (com.hourglass.common.Consts.COL_CANCELED.equals(task.getBoardColumn())) {
                    continue;
                }
                LocalDate created = date(task.getCreatedAt());
                LocalDate completed = date(task.getCompletedAt());
                if ("opened".equals(expected) && created != null
                        && !created.isBefore(start) && !created.isAfter(end)) {
                    matched.add(task);
                } else if ("closed".equals(expected) && completed != null
                        && !completed.isBefore(start) && !completed.isAfter(end)) {
                    matched.add(task);
                } else if ("open".equals(expected) && created != null && !created.isAfter(end)
                        && (completed == null || completed.isAfter(end))) {
                    matched.add(task);
                }
            }
            if ("opened".equals(expected) || "open".equals(expected)) {
                sortByCreatedDesc(matched);
            } else {
                sortByCompletedDesc(matched);
            }
        } else if ("burn".equals(kind)) {
            LocalDate point = requiredDate(date, "date");
            for (Task task : tasks) {
                if (isDone(task) && task.getCompletedAt() != null
                        && !date(task.getCompletedAt()).isAfter(point)) {
                    matched.add(task);
                }
            }
            sortByCompletedDesc(matched);
        } else {
            throw AppException.badRequest("不支持的图表下钻");
        }

        int safeOffset = Math.max(0, offset == null ? 0 : offset);
        int safeLimit = limit == null || limit <= 0 ? DRILL_MAX_LIMIT : Math.min(limit, DRILL_MAX_LIMIT);
        matched = filterByPublication(matched, pubState);
        int total = matched.size();
        List<Task> pageTasks = safeOffset >= total ? Collections.<Task>emptyList()
                : matched.subList(safeOffset, Math.min(total, safeOffset + safeLimit));
        return PageResult.of(taskMaps(pageTasks, requirementNames(requirements)),
                total, safeOffset, safeLimit);
    }

    /**
     * 投入结构（年度 / 季度）。
     *
     * <p>实际工时按 {@code time_log.started_at} 的日期归属周期，预估工时按工作项的
     * 计划开始日（空则创建日）整条归属；窗口内 / 外沿用「计时日期是否落在测试窗口内」的拆分。
     * 周期边界只决定「算哪一段」，跨期工作项不会被摊分到多个周期。</p>
     */
    public Map<String, Object> investment(String workspaceId, String userId,
                                          String fromValue, String toValue,
                                          String reqId, String roleTitle, String companyName) {
        return investment(workspaceId, userId, fromValue, toValue, reqId, roleTitle, companyName, null);
    }

    public Map<String, Object> investment(String workspaceId, String userId,
                                          String fromValue, String toValue,
                                          String reqId, String roleTitle, String companyName,
                                          List<String> memberUserIds) {
        return investment(workspaceId, userId, fromValue, toValue, reqId, roleTitle, companyName,
                memberUserIds, null);
    }

    public Map<String, Object> investment(String workspaceId, String userId,
                                          String fromValue, String toValue,
                                          String reqId, String roleTitle, String companyName,
                                          List<String> memberUserIds, String department) {
        InvestmentContext context = investmentContext(workspaceId, userId, fromValue, toValue,
                reqId, roleTitle, companyName, memberUserIds, department);
        Map<String, InvestBucket> projects = new LinkedHashMap<String, InvestBucket>();
        Map<String, InvestBucket> members = new LinkedHashMap<String, InvestBucket>();
        Map<String, InvestBucket> companies = new LinkedHashMap<String, InvestBucket>();
        Map<String, InvestBucket> roles = new LinkedHashMap<String, InvestBucket>();
        Map<String, InvestBucket> positions = new LinkedHashMap<String, InvestBucket>();
        Map<String, InvestBucket> months = new LinkedHashMap<String, InvestBucket>();
        InvestBucket totals = new InvestBucket("total", "合计");

        LocalDate cursor = context.from.withDayOfMonth(1);
        LocalDate lastMonth = context.to.withDayOfMonth(1);
        while (!cursor.isAfter(lastMonth)) {
            months.put(monthKey(cursor), new InvestBucket(monthKey(cursor), monthLabel(cursor)));
            cursor = cursor.plusMonths(1);
        }

        for (InvestmentItem item : context.items) {
            String projectKey = investmentProjectKey(item);
            String projectName = investmentProjectName(item, context.reqNames);
            bucket(projects, projectKey, projectName).add(item);
            bucket(members, item.memberKey, item.memberName).add(item);
            bucket(companies, item.companyKey, item.companyName).add(item);
            bucket(roles, item.roleKey, item.roleName).add(item);
            /* 岗位缺失和「未指派负责人」不是一回事，这里单独叫「未设岗位」 */
            bucket(positions, item.positionKey, item.positionName == null ? "未设岗位" : item.positionName).add(item);
            bucket(months, monthKey(item.date), monthLabel(item.date)).add(item);
            totals.add(item);
        }

        Map<String, Object> rows = new LinkedHashMap<String, Object>();
        rows.put("project", investmentRows(projects, false));
        rows.put("member", investmentRows(members, true));
        rows.put("company", investmentRows(companies, false));
        rows.put("role", investmentRows(roles, false));
        rows.put("position", investmentRows(positions, false));

        Map<String, Object> range = new LinkedHashMap<String, Object>();
        range.put("from", context.from.toString());
        range.put("to", context.to.toString());
        range.put("days", ChronoUnit.DAYS.between(context.from, context.to) + 1);

        Map<String, Object> scope = new LinkedHashMap<String, Object>();
        scope.put("reqId", context.filter.reqId);
        scope.put("roleTitle", context.filter.roleUnset ? UNSET_FILTER
                : labelFilterOption(context.filter.roleTitle));
        scope.put("companyName", context.filter.companyUnset ? UNSET_FILTER
                : labelFilterOption(context.filter.companyName));
        scope.put("department", context.filter.departmentUnset ? UNSET_FILTER
                : labelFilterOption(context.filter.department));

        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("range", range);
        result.put("scope", scope);
        result.put("totals", totals.toMap());
        List<Map<String, Object>> monthRows = new ArrayList<Map<String, Object>>();
        for (InvestBucket month : months.values()) {
            monthRows.add(month.toMap());
        }
        result.put("months", monthRows);
        result.put("rows", rows);
        result.put("filterOptions", context.options);
        return result;
    }

    /** 投入结构下钻：按同一周期与筛选，把某个分组内的计时 / 预估聚到工作项上；不传维度时返回区间内全部工作项。 */
    public PageResult<Map<String, Object>> investmentTasks(String workspaceId, String userId,
                                                           String fromValue, String toValue,
                                                           String reqId, String roleTitle, String companyName,
                                                           String dimension, String key,
                                                           Integer offset, Integer limit) {
        return investmentTasks(workspaceId, userId, fromValue, toValue, reqId, roleTitle, companyName,
                dimension, key, offset, limit, null);
    }

    public PageResult<Map<String, Object>> investmentTasks(String workspaceId, String userId,
                                                           String fromValue, String toValue,
                                                           String reqId, String roleTitle, String companyName,
                                                           String dimension, String key,
                                                           Integer offset, Integer limit,
                                                           List<String> memberUserIds) {
        return investmentTasks(workspaceId, userId, fromValue, toValue, reqId, roleTitle, companyName,
                dimension, key, offset, limit, memberUserIds, null);
    }

    public PageResult<Map<String, Object>> investmentTasks(String workspaceId, String userId,
                                                           String fromValue, String toValue,
                                                           String reqId, String roleTitle, String companyName,
                                                           String dimension, String key,
                                                           Integer offset, Integer limit,
                                                           List<String> memberUserIds, String pubState) {
        return investmentTasks(workspaceId, userId, fromValue, toValue, reqId, roleTitle, companyName,
                dimension, key, offset, limit, memberUserIds, pubState, null);
    }

    public PageResult<Map<String, Object>> investmentTasks(String workspaceId, String userId,
                                                           String fromValue, String toValue,
                                                           String reqId, String roleTitle, String companyName,
                                                           String dimension, String key,
                                                           Integer offset, Integer limit,
                                                           List<String> memberUserIds, String pubState,
                                                           String department) {
        String dim = trimmed(dimension);
        String target = trimmed(key);
        /* 不传维度时按整个区间下钻（趋势柱按月点开用），传维度则必须带分组键 */
        if (dim != null) {
            if (!"project".equals(dim) && !"member".equals(dim)
                    && !"company".equals(dim) && !"role".equals(dim)
                    && !"position".equals(dim)) {
                throw AppException.badRequest("不支持的投入分析维度");
            }
            if (target == null) {
                throw AppException.badRequest("缺少下钻分组");
            }
        }
        InvestmentContext context = investmentContext(workspaceId, userId, fromValue, toValue,
                reqId, roleTitle, companyName, memberUserIds, department);
        Map<String, InvestmentTaskRow> grouped = new LinkedHashMap<String, InvestmentTaskRow>();
        for (InvestmentItem item : context.items) {
            if (dim != null && !investmentItemInGroup(item, dim, target)) {
                continue;
            }
            String taskId = item.task.getId();
            if (taskId == null) {
                continue;
            }
            InvestmentTaskRow row = grouped.get(taskId);
            if (row == null) {
                row = new InvestmentTaskRow(item.task);
                grouped.put(taskId, row);
            }
            if (item.actual) {
                row.actualMinutes += item.minutes;
                if (item.test) {
                    row.testMinutes += item.minutes;
                }
            } else {
                row.estimateMinutes += item.estimateMinutes;
            }
        }
        List<InvestmentTaskRow> rows = new ArrayList<InvestmentTaskRow>(grouped.values());
        Collections.sort(rows, new Comparator<InvestmentTaskRow>() {
            @Override
            public int compare(InvestmentTaskRow left, InvestmentTaskRow right) {
                int actual = Integer.compare(right.actualMinutes, left.actualMinutes);
                if (actual != 0) {
                    return actual;
                }
                int estimate = Integer.compare(right.estimateMinutes, left.estimateMinutes);
                if (estimate != 0) {
                    return estimate;
                }
                return compareNullable(left.task.getTitle(), right.task.getTitle());
            }
        });
        rows = filterTaskRowsByPublication(rows, pubState);

        int safeOffset = Math.max(0, offset == null ? 0 : offset);
        int safeLimit = limit == null || limit <= 0 ? DRILL_MAX_LIMIT : Math.min(limit, DRILL_MAX_LIMIT);
        int total = rows.size();
        List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
        if (safeOffset < total) {
            for (InvestmentTaskRow row : rows.subList(safeOffset, Math.min(total, safeOffset + safeLimit))) {
                Map<String, Object> item = taskMap(row.task, context.reqNames);
                item.put("estimateMinutes", row.estimateMinutes);
                item.put("totalMinutes", row.actualMinutes);
                item.put("devMinutes", Math.max(0, row.actualMinutes - row.testMinutes));
                item.put("testMinutes", row.testMinutes);
                items.add(item);
            }
        }
        return PageResult.of(items, total, safeOffset, safeLimit);
    }

    /**
     * 投入总结事实：一次聚合同时产出合计、按成员排序的分组与每人 Top 工作项，
     * 供 AI 总结与报告附录复用，避免逐人重复加载快照。数字全部服务端算好，模型只引用。
     */
    public Map<String, Object> investmentMemberBreakdown(String workspaceId, String userId,
                                                         String fromValue, String toValue,
                                                         String reqId, String roleTitle, String companyName,
                                                         List<String> memberUserIds, int maxItemsPerMember) {
        return investmentMemberBreakdown(workspaceId, userId, fromValue, toValue, reqId, roleTitle,
                companyName, memberUserIds, maxItemsPerMember, null);
    }

    public Map<String, Object> investmentMemberBreakdown(String workspaceId, String userId,
                                                         String fromValue, String toValue,
                                                         String reqId, String roleTitle, String companyName,
                                                         List<String> memberUserIds, int maxItemsPerMember,
                                                         String department) {
        InvestmentContext context = investmentContext(workspaceId, userId, fromValue, toValue,
                reqId, roleTitle, companyName, memberUserIds, department);
        Map<String, InvestBucket> members = new LinkedHashMap<String, InvestBucket>();
        Map<String, Map<String, InvestmentTaskRow>> memberTasks =
                new LinkedHashMap<String, Map<String, InvestmentTaskRow>>();
        InvestBucket totals = new InvestBucket("total", "合计");
        for (InvestmentItem item : context.items) {
            bucket(members, item.memberKey, item.memberName).add(item);
            totals.add(item);
            if (item.task.getId() == null) {
                continue;
            }
            Map<String, InvestmentTaskRow> rows = memberTasks.get(item.memberKey);
            if (rows == null) {
                rows = new LinkedHashMap<String, InvestmentTaskRow>();
                memberTasks.put(item.memberKey, rows);
            }
            InvestmentTaskRow row = rows.get(item.task.getId());
            if (row == null) {
                row = new InvestmentTaskRow(item.task);
                rows.put(item.task.getId(), row);
            }
            if (item.actual) {
                row.actualMinutes += item.minutes;
                if (item.test) {
                    row.testMinutes += item.minutes;
                }
            } else {
                row.estimateMinutes += item.estimateMinutes;
            }
        }

        List<InvestBucket> ordered = new ArrayList<InvestBucket>(members.values());
        Collections.sort(ordered, new Comparator<InvestBucket>() {
            @Override
            public int compare(InvestBucket left, InvestBucket right) {
                int actual = Integer.compare(right.actualMinutes, left.actualMinutes);
                if (actual != 0) {
                    return actual;
                }
                int estimate = Integer.compare(right.estimateMinutes, left.estimateMinutes);
                if (estimate != 0) {
                    return estimate;
                }
                return compareNullable(left.name, right.name);
            }
        });

        int cap = Math.max(1, maxItemsPerMember);
        List<Map<String, Object>> memberRows = new ArrayList<Map<String, Object>>();
        for (InvestBucket bucket : ordered) {
            Map<String, Object> row = bucket.toMap();
            row.put("companyName", joinedLabels(bucket.companyNames, "多个公司"));
            row.put("roleTitle", joinedLabels(bucket.roleNames, "多个角色"));
            row.put("sharePct", totals.actualMinutes > 0
                    ? Math.round(bucket.actualMinutes * 100.0 / totals.actualMinutes) : 0);
            Map<String, InvestmentTaskRow> grouped = memberTasks.get(bucket.key);
            List<InvestmentTaskRow> taskRows = grouped == null
                    ? new ArrayList<InvestmentTaskRow>()
                    : new ArrayList<InvestmentTaskRow>(grouped.values());
            Collections.sort(taskRows, new Comparator<InvestmentTaskRow>() {
                @Override
                public int compare(InvestmentTaskRow left, InvestmentTaskRow right) {
                    int actual = Integer.compare(right.actualMinutes, left.actualMinutes);
                    if (actual != 0) {
                        return actual;
                    }
                    return compareNullable(left.task.getTitle(), right.task.getTitle());
                }
            });
            List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
            for (int i = 0; i < taskRows.size() && i < cap; i++) {
                InvestmentTaskRow taskRow = taskRows.get(i);
                Map<String, Object> item = taskMap(taskRow.task, context.reqNames);
                item.put("estimateMinutes", taskRow.estimateMinutes);
                item.put("totalMinutes", taskRow.actualMinutes);
                item.put("devMinutes", Math.max(0, taskRow.actualMinutes - taskRow.testMinutes));
                item.put("testMinutes", taskRow.testMinutes);
                items.add(item);
            }
            row.put("items", items);
            row.put("itemTruncated", taskRows.size() > cap);
            memberRows.add(row);
        }

        Map<String, Object> range = new LinkedHashMap<String, Object>();
        range.put("from", context.from.toString());
        range.put("to", context.to.toString());
        range.put("days", ChronoUnit.DAYS.between(context.from, context.to) + 1);

        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("range", range);
        result.put("totals", totals.toMap());
        result.put("members", memberRows);
        return result;
    }

    private InvestmentContext investmentContext(String workspaceId, String userId,
                                                String fromValue, String toValue,
                                                String reqId, String roleTitle, String companyName,
                                                List<String> memberUserIds, String department) {
        LocalDate from = requiredDate(fromValue, "from");
        LocalDate to = requiredDate(toValue, "to");
        if (from.isAfter(to)) {
            throw AppException.badRequest("开始日期不能晚于结束日期");
        }
        if (ChronoUnit.DAYS.between(from, to) + 1 > MAX_INVESTMENT_DAYS) {
            throw AppException.badRequest("投入报表区间最多 " + MAX_INVESTMENT_DAYS + " 天");
        }
        DisplayFilter filter = displayFilter(reqId, roleTitle, companyName, null, department);
        filter.memberKeys = investmentMemberKeys(memberUserIds);
        Snapshot snapshot = load(workspaceId, from, to.plusDays(1), userId);
        List<Requirement> requirements = scopedRequirements(snapshot, filter.reqId);
        RoleContext roles = roleContext(workspaceId, requirements, snapshot.members);
        Map<String, String> reqNames = requirementNames(requirements);
        Map<String, Task> tasksById = new HashMap<String, Task>();
        for (Task task : snapshot.tasks) {
            if (task.getId() != null) {
                tasksById.put(task.getId(), task);
            }
        }

        InvestmentContext context = new InvestmentContext();
        context.from = from;
        context.to = to;
        context.filter = filter;
        context.reqNames = reqNames;
        context.items = new ArrayList<InvestmentItem>();
        Set<String> companies = new LinkedHashSet<String>();
        Set<String> titles = new LinkedHashSet<String>();
        Set<String> departments = new LinkedHashSet<String>();
        Map<String, Map<String, Object>> memberOptions = new LinkedHashMap<String, Map<String, Object>>();

        for (TimeLog log : snapshot.logs) {
            if (log == null || log.getTaskId() == null || log.getStartedAt() == null) {
                continue;
            }
            if (log.getEndedAt() == null || minutes(log.getMinutes()) <= 0) {
                continue;
            }
            LocalDate logDate = log.getStartedAt().toLocalDate();
            if (logDate.isBefore(from) || logDate.isAfter(to)) {
                continue;
            }
            Task task = tasksById.get(log.getTaskId());
            if (task == null) {
                continue;
            }
            if (filter.reqId != null && !filter.reqId.equals(task.getReqId())) {
                continue;
            }
            String actorId = trimmed(log.getUserId());
            if (actorId == null) {
                continue;
            }
            MemberLabels labels = memberLabels(roles, task.getReqId(), actorId);
            InvestmentItem item = investmentActualItem(task, actorId, log, labels, snapshot.members);
            collectInvestmentOptions(item, companies, titles, departments);
            collectInvestmentMember(item, memberOptions, snapshot.members);
            if (investmentMatches(item, filter)) {
                context.items.add(item);
            }
        }

        for (Task task : snapshot.tasks) {
            if (filter.reqId != null && !filter.reqId.equals(task.getReqId())) {
                continue;
            }
            LocalDate planned = task.getStartDate() != null ? task.getStartDate() : date(task.getCreatedAt());
            if (planned == null || planned.isBefore(from) || planned.isAfter(to)) {
                continue;
            }
            int estimate = minutes(task.getEstimateMinutes());
            if (estimate <= 0) {
                continue;
            }
            String ownerId = taskOwnerId(task, roles);
            MemberLabels labels = memberLabels(roles, task.getReqId(), ownerId);
            InvestmentItem item = investmentEstimateItem(task, ownerId, planned, estimate, labels,
                    snapshot.members);
            collectInvestmentOptions(item, companies, titles, departments);
            collectInvestmentMember(item, memberOptions, snapshot.members);
            if (investmentMatches(item, filter)) {
                context.items.add(item);
            }
        }

        Map<String, Object> options = new LinkedHashMap<String, Object>();
        options.put("companyNames", sorted(companies));
        options.put("departmentNames", sorted(departments));
        options.put("roleTitles", sorted(titles));
        options.put("members", sortedMemberOptions(memberOptions));
        context.options = options;
        return context;
    }

    /** 圈人筛选只认账号成员（memberKey 形如 u:userId）；纯文本负责人 / 未指派不参与勾选。 */
    private Set<String> investmentMemberKeys(List<String> memberUserIds) {
        if (memberUserIds == null || memberUserIds.isEmpty()) {
            return null;
        }
        Set<String> keys = new LinkedHashSet<String>();
        for (String id : memberUserIds) {
            String trimmed = trimmed(id);
            if (trimmed != null) {
                keys.add("u:" + trimmed);
            }
        }
        return keys.isEmpty() ? null : keys;
    }

    private void collectInvestmentMember(InvestmentItem item, Map<String, Map<String, Object>> memberOptions,
                                         List<WorkspaceMember> members) {
        if (item.memberKey == null || !item.memberKey.startsWith("u:")) {
            return;
        }
        String userId = item.memberKey.substring(2);
        if (memberOptions.containsKey(userId)) {
            return;
        }
        Map<String, Object> option = new LinkedHashMap<String, Object>();
        option.put("userId", userId);
        option.put("name", item.memberName);
        option.put("companyName", item.companyName);
        String jobTitle = null;
        for (WorkspaceMember member : members) {
            if (member != null && userId.equals(member.getUserId())) {
                jobTitle = member.getJobTitle();
                break;
            }
        }
        option.put("jobTitle", jobTitle);
        memberOptions.put(userId, option);
    }

    private List<Map<String, Object>> sortedMemberOptions(Map<String, Map<String, Object>> memberOptions) {
        List<Map<String, Object>> list = new ArrayList<Map<String, Object>>(memberOptions.values());
        Collections.sort(list, new Comparator<Map<String, Object>>() {
            @Override
            public int compare(Map<String, Object> left, Map<String, Object> right) {
                return compareNullable((String) left.get("name"), (String) right.get("name"));
            }
        });
        return list;
    }

    private InvestmentItem investmentActualItem(Task task, String actorId, TimeLog log,
                                                MemberLabels labels, List<WorkspaceMember> members) {
        InvestmentItem item = new InvestmentItem();
        item.task = task;
        item.actual = true;
        item.date = log.getStartedAt().toLocalDate();
        item.minutes = minutes(log.getMinutes());
        item.test = isTestLog(log, task);
        item.memberKey = "u:" + actorId;
        item.memberName = memberDisplayName(members, actorId);
        item.companyName = labels.companyName;
        item.departmentName = labels.department;
        item.roleName = labels.effectiveRoleTitle;
        item.roleFilterTitles = roleTitles(labels);
        item.companyKey = item.companyName == null ? UNASSIGNED_KEY : item.companyName;
        item.roleKey = item.roleName == null ? UNASSIGNED_KEY : item.roleName;
        /* 职能取空间岗位，不受项目角色覆盖：产品经理在项目里可能挂「业务接口人」 */
        item.positionName = labels.jobTitle;
        item.positionKey = item.positionName == null ? UNASSIGNED_KEY : item.positionName;
        return item;
    }

    private InvestmentItem investmentEstimateItem(Task task, String ownerId, LocalDate planned,
                                                  int estimate, MemberLabels labels,
                                                  List<WorkspaceMember> members) {
        InvestmentItem item = new InvestmentItem();
        item.task = task;
        item.actual = false;
        item.date = planned;
        item.estimateMinutes = estimate;
        item.memberKey = ownerId != null ? "u:" + ownerId
                : (hasText(task.getOwner()) ? "n:" + task.getOwner().trim() : UNASSIGNED_MEMBER_KEY);
        item.memberName = ownerId != null ? memberDisplayName(members, ownerId)
                : (hasText(task.getOwner()) ? task.getOwner().trim() : UNASSIGNED_NAME);
        item.companyName = labels.companyName;
        item.departmentName = labels.department;
        item.roleName = labels.effectiveRoleTitle;
        item.roleFilterTitles = roleTitles(labels);
        item.companyKey = item.companyName == null ? UNASSIGNED_KEY : item.companyName;
        item.roleKey = item.roleName == null ? UNASSIGNED_KEY : item.roleName;
        item.positionName = labels.jobTitle;
        item.positionKey = item.positionName == null ? UNASSIGNED_KEY : item.positionName;
        return item;
    }

    private void collectInvestmentOptions(InvestmentItem item, Set<String> companies, Set<String> titles,
                                          Set<String> departments) {
        companies.add(item.companyName == null ? UNSET_FILTER : labelFilterOption(item.companyName));
        departments.add(item.departmentName == null ? UNSET_FILTER : labelFilterOption(item.departmentName));
        if (item.roleFilterTitles.isEmpty()) {
            titles.add(UNSET_FILTER);
        } else {
            for (String title : item.roleFilterTitles) {
                titles.add(labelFilterOption(title));
            }
        }
    }

    /**
     * 投入筛选按「谁投入」匹配：实际看计时人，预估看负责人；
     * 与交付图表按工作项负责人过滤不同，否则会漏掉跨项目支援的计时。
     */
    private boolean investmentMatches(InvestmentItem item, DisplayFilter filter) {
        if (filter.memberKeys != null && !filter.memberKeys.isEmpty()
                && !filter.memberKeys.contains(item.memberKey)) {
            return false;
        }
        if (filter.roleTitle != null) {
            if (filter.roleUnset) {
                if (!item.roleFilterTitles.isEmpty()) {
                    return false;
                }
            } else if (!item.roleFilterTitles.contains(filter.roleTitle)) {
                return false;
            }
        }
        if (filter.companyName != null) {
            if (filter.companyUnset) {
                if (item.companyName != null) {
                    return false;
                }
            } else if (!filter.companyName.equals(item.companyName)) {
                return false;
            }
        }
        if (filter.department != null) {
            if (filter.departmentUnset) {
                if (item.departmentName != null) {
                    return false;
                }
            } else if (!filter.department.equals(item.departmentName)) {
                return false;
            }
        }
        return true;
    }

    private boolean isTestLog(TimeLog log, Task task) {
        if (log.getStartedAt() == null || task.getTestStartedAt() == null || task.getTestFinishedAt() == null) {
            return false;
        }
        LocalDate day = log.getStartedAt().toLocalDate();
        LocalDate testFrom = task.getTestStartedAt().toLocalDate();
        LocalDate testTo = task.getTestFinishedAt().toLocalDate();
        return !day.isBefore(testFrom) && !day.isAfter(testTo);
    }

    private InvestBucket bucket(Map<String, InvestBucket> buckets, String key, String name) {
        InvestBucket bucket = buckets.get(key);
        if (bucket == null) {
            bucket = new InvestBucket(key, name);
            buckets.put(key, bucket);
        }
        return bucket;
    }

    private List<Map<String, Object>> investmentRows(Map<String, InvestBucket> buckets, boolean memberRows) {
        List<InvestBucket> ordered = new ArrayList<InvestBucket>(buckets.values());
        Collections.sort(ordered, new Comparator<InvestBucket>() {
            @Override
            public int compare(InvestBucket left, InvestBucket right) {
                int actual = Integer.compare(right.actualMinutes, left.actualMinutes);
                if (actual != 0) {
                    return actual;
                }
                int estimate = Integer.compare(right.estimateMinutes, left.estimateMinutes);
                if (estimate != 0) {
                    return estimate;
                }
                return compareNullable(left.name, right.name);
            }
        });
        List<Map<String, Object>> result = new ArrayList<Map<String, Object>>();
        for (InvestBucket bucket : ordered) {
            Map<String, Object> row = bucket.toMap();
            if (memberRows) {
                row.put("companyName", joinedLabels(bucket.companyNames, "多个公司"));
                row.put("roleTitle", joinedLabels(bucket.roleNames, "多个角色"));
            }
            result.add(row);
        }
        return result;
    }

    private String joinedLabels(Set<String> values, String overflowLabel) {
        if (values.isEmpty()) {
            return null;
        }
        List<String> list = sorted(values);
        if (list.size() == 1) {
            return list.get(0);
        }
        if (list.size() == 2) {
            return list.get(0) + " / " + list.get(1);
        }
        return list.get(0) + " 等 " + list.size() + " 个";
    }

    private String investmentProjectKey(InvestmentItem item) {
        return item.task.getReqId() == null ? UNASSIGNED_KEY : item.task.getReqId();
    }

    private String investmentProjectName(InvestmentItem item, Map<String, String> reqNames) {
        if (item.task.getReqId() == null) {
            return UNCATEGORIZED_NAME;
        }
        String name = reqNames.get(item.task.getReqId());
        return name == null ? UNCATEGORIZED_NAME : name;
    }

    private boolean investmentItemInGroup(InvestmentItem item, String dimension, String key) {
        if ("project".equals(dimension)) {
            return key.equals(investmentProjectKey(item));
        }
        if ("member".equals(dimension)) {
            return key.equals(item.memberKey);
        }
        if ("company".equals(dimension)) {
            return key.equals(item.companyKey);
        }
        if ("position".equals(dimension)) {
            return key.equals(item.positionKey);
        }
        return key.equals(item.roleKey);
    }

    private String monthKey(LocalDate date) {
        return date.getYear() + "-" + (date.getMonthValue() < 10 ? "0" : "")
                + date.getMonthValue();
    }

    private String monthLabel(LocalDate date) {
        return date.getMonthValue() + "月";
    }

    public Map<String, Object> workload(String workspaceId, String userId) {
        return workload(workspaceId, userId, null, null);
    }

    /**
     * 成员负载。
     *
     * <p>周口径（{@code weekStart} / {@code dayMinutes} / {@code lastWeekMinutes}）始终按本周与上周计算，
     * 不传区间时与桌面端历史行为完全一致；传入 {@code rangeFrom}/{@code rangeTo} 时额外产出
     * {@code rangeMinutes}（成员在该区间内的实际计时）与 {@code rangeFrom}/{@code rangeTo}/{@code rangeWorkdays}，
     * 供手机端团队视图按「本月 / 近 30 天」等区间统计投入。区间超过 {@link #MAX_RANGE_DAYS} 天会被从终点往前截断。</p>
     */
    public Map<String, Object> workload(String workspaceId, String userId,
                                        LocalDate rangeFrom, LocalDate rangeTo) {
        return workload(workspaceId, userId, rangeFrom, rangeTo, null, null, null);
    }

    public Map<String, Object> workload(String workspaceId, String userId,
                                        String reqId, String roleTitle, String companyName) {
        return workload(workspaceId, userId, null, null, reqId, roleTitle, companyName, null);
    }

    public Map<String, Object> workload(String workspaceId, String userId,
                                        String reqId, String roleTitle, String companyName,
                                        String department) {
        return workload(workspaceId, userId, null, null, reqId, roleTitle, companyName, department);
    }

    /** 桌面端按预设区间取「区间已计」；缺任一日期时退回自然周口径。 */
    public Map<String, Object> workloadRange(String workspaceId, String userId,
                                             String from, String to,
                                             String reqId, String roleTitle, String companyName) {
        return workloadRange(workspaceId, userId, from, to, reqId, roleTitle, companyName, null);
    }

    public Map<String, Object> workloadRange(String workspaceId, String userId,
                                             String from, String to,
                                             String reqId, String roleTitle, String companyName,
                                             String department) {
        return workload(workspaceId, userId, optionalDate(from, "from"), optionalDate(to, "to"),
                reqId, roleTitle, companyName, department);
    }

    public Map<String, Object> workload(String workspaceId, String userId,
                                        LocalDate rangeFrom, LocalDate rangeTo,
                                        String reqId, String roleTitle, String companyName) {
        return workload(workspaceId, userId, rangeFrom, rangeTo, reqId, roleTitle, companyName, null);
    }

    public Map<String, Object> workload(String workspaceId, String userId,
                                        LocalDate rangeFrom, LocalDate rangeTo,
                                        String reqId, String roleTitle, String companyName,
                                        String department) {
        WorkloadBundle bundle = buildWorkloadBundle(workspaceId, userId, rangeFrom, rangeTo,
                reqId, roleTitle, companyName, department);
        List<Map<String, Object>> members = new ArrayList<Map<String, Object>>();
        for (MemberAccumulator member : bundle.accumulators.values()) {
            List<Task> testTasks = bundle.testTasksByMember.containsKey(member.key)
                    ? bundle.testTasksByMember.get(member.key) : Collections.<Task>emptyList();
            Map<String, Object> item = workloadMember(member, testTasks, bundle.logs, bundle.weekStart,
                    bundle.today, bundle.reqNames, bundle.tasksById, bundle.users);
            putWorkloadLabels(item, member, testTasks, bundle.roles, bundle.filter.reqId, bundle.logs,
                    bundle.tasksById);
            if (bundle.range != null) {
                item.put("rangeMinutes", minutesInRange(member.userId, bundle.logs,
                        bundle.range[0], bundle.range[1]));
            }
            members.add(item);
        }

        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("capacityMinutesPerDay", DAILY_CAPACITY_MINUTES);
        result.put("workdays", DEFAULT_WORKDAYS);
        result.put("maxWorkdays", Math.max(MIN_WORKDAYS, maxWorkdays));
        result.put("calendarYears", WorkCalendar.coveredYears());
        result.put("weekStart", bundle.weekStart.toString());
        result.put("lastWeekStart", bundle.weekStart.minusWeeks(1).toString());
        if (bundle.range != null) {
            result.put("rangeFrom", bundle.range[0].toString());
            result.put("rangeTo", bundle.range[1].toString());
            result.put("rangeWorkdays", countWorkdays(bundle.range[0], bundle.range[1]));
        }
        result.put("projects", bundle.projects);
        result.put("members", members);
        putFilterMetadata(result, bundle.options, bundle.filter);
        return result;
    }

    /** 成员负载推导中间态：主接口与成员工作台分页接口共用同一份任务/计时/筛选口径。 */
    private static class WorkloadBundle {
        LocalDate today;
        LocalDate weekStart;
        LocalDate[] range;
        List<Requirement> requirements;
        RoleContext roles;
        List<Task> tasks;
        List<TimeLog> logs;
        LinkedHashMap<String, MemberAccumulator> accumulators;
        LinkedHashMap<String, List<Task>> testTasksByMember;
        Map<String, String> reqNames;
        Map<String, Task> tasksById;
        Map<String, AppUser> users;
        List<Map<String, Object>> projects;
        DisplayFilter filter;
        Map<String, Object> options;
    }

    private WorkloadBundle buildWorkloadBundle(String workspaceId, String userId,
                                               LocalDate rangeFrom, LocalDate rangeTo,
                                               String reqId, String roleTitle, String companyName,
                                               String department) {
        DisplayFilter filter = displayFilter(reqId, roleTitle, companyName, null, department);
        LocalDate today = today();
        LocalDate weekStart = mondayOf(today);
        LocalDate[] range = normalizeRange(rangeFrom, rangeTo);
        LocalDate logFrom = weekStart.minusWeeks(1);
        LocalDate logBefore = weekStart.plusWeeks(1);
        if (range != null) {
            if (range[0].isBefore(logFrom)) {
                logFrom = range[0];
            }
            if (range[1].plusDays(1).isAfter(logBefore)) {
                logBefore = range[1].plusDays(1);
            }
        }
        Snapshot snapshot = load(workspaceId, logFrom, logBefore, userId);
        List<Requirement> requirements = scopedRequirements(snapshot, filter.reqId);
        RoleContext roles = roleContext(workspaceId, requirements, snapshot.members);
        List<Task> baseTasks = filter.reqId == null ? snapshot.tasks : tasksForReq(snapshot.tasks, filter.reqId);
        List<TimeLog> baseLogs = filter.reqId == null ? snapshot.logs : logsForTasks(snapshot.logs, baseTasks);
        Map<String, Object> options = filterOptions(baseTasks, roles);
        List<Task> tasks = filterTasks(baseTasks, roles, filter);
        // 计时按关联任务的负责人和项目标签裁剪，不能按计时人自己的角色裁剪。
        List<TimeLog> logs = filter.hasMemberFilter() ? logsForTasks(baseLogs, tasks) : baseLogs;
        Map<String, String> reqNames = requirementNames(requirements);
        LinkedHashMap<String, MemberAccumulator> accumulators = memberAccumulators(openTasks(tasks), snapshot.members);
        includeLoggedMembers(accumulators, logs, snapshot.members);
        LinkedHashMap<String, List<Task>> testTasksByMember = testTasksByMember(tasks, snapshot.members);
        includeTestMembers(accumulators, testTasksByMember, snapshot.members);
        Map<String, AppUser> users = workloadUsers(snapshot.members);
        removeSystemAdmins(accumulators, users);
        includeWorkspaceMembers(accumulators, snapshot.members, users, roles, filter);

        List<Map<String, Object>> projects = new ArrayList<Map<String, Object>>();
        for (Requirement requirement : requirements) {
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("id", requirement.getId());
            item.put("name", requirement.getName());
            projects.add(item);
        }
        Map<String, Task> tasksById = new HashMap<String, Task>();
        for (Task task : tasks) {
            tasksById.put(task.getId(), task);
        }

        WorkloadBundle bundle = new WorkloadBundle();
        bundle.today = today;
        bundle.weekStart = weekStart;
        bundle.range = range;
        bundle.requirements = requirements;
        bundle.roles = roles;
        bundle.tasks = tasks;
        bundle.logs = logs;
        bundle.accumulators = accumulators;
        bundle.testTasksByMember = testTasksByMember;
        bundle.reqNames = reqNames;
        bundle.tasksById = tasksById;
        bundle.users = users;
        bundle.projects = projects;
        bundle.filter = filter;
        bundle.options = options;
        return bundle;
    }

    /**
     * 成员工作台「手里的工作项」分页：与主负载接口共享筛选与负载口径，
     * 支持按项目、发布状态与状态分桶过滤后分页返回，避免主接口一次性下发全量任务。
     */
    public PageResult<Map<String, Object>> workloadMemberTasks(String workspaceId, String userId,
                                                               String memberKey, List<String> reqIds,
                                                               String roleTitle, String companyName,
                                                               String department, String from, String to,
                                                               String projectReqId, boolean ungrouped,
                                                               String pub, String filter,
                                                               Integer offset, Integer limit) {
        if (!hasText(memberKey)) {
            throw AppException.badRequest("memberKey 不能为空");
        }
        LocalDate rangeFrom = optionalDate(from, "from");
        LocalDate rangeTo = optionalDate(to, "to");
        List<String> scopes = normalizeWorkloadReqScopes(reqIds);
        LocalDate today = today();
        LinkedHashMap<String, Task> merged = new LinkedHashMap<String, Task>();
        Map<String, String> reqNames = new HashMap<String, String>();
        for (String scope : scopes) {
            WorkloadBundle bundle = buildWorkloadBundle(workspaceId, userId, rangeFrom, rangeTo,
                    scope, roleTitle, companyName, department);
            reqNames.putAll(bundle.reqNames);
            MemberAccumulator member = bundle.accumulators.get(memberKey);
            if (member == null) {
                continue;
            }
            for (Task task : member.tasks) {
                if (task != null && task.getId() != null && !merged.containsKey(task.getId())) {
                    merged.put(task.getId(), task);
                }
            }
        }
        String wantProject = projectReqId == null ? "" : projectReqId.trim();
        String pubState = pub == null ? "all" : pub.trim();
        String kind = filter == null ? "all" : filter.trim();
        List<Task> filtered = new ArrayList<Task>();
        for (Task task : merged.values()) {
            String taskReq = task.getReqId() == null ? "" : task.getReqId();
            if (ungrouped) {
                if (hasText(taskReq)) {
                    continue;
                }
            } else if (hasText(wantProject) && !wantProject.equals(taskReq)) {
                continue;
            }
            if ("published".equals(pubState) && !published(task)) {
                continue;
            }
            if ("unpublished".equals(pubState) && published(task)) {
                continue;
            }
            if ("doing".equals(kind) || "backlog".equals(kind) || "ended".equals(kind)) {
                String bucket = TaskCalc.statusBucket(task.getBoardColumn(), task.getProcessingRule());
                if (!kind.equals(bucket)) {
                    continue;
                }
            } else if ("overdue".equals(kind)) {
                if (!isOverdue(task, today)) {
                    continue;
                }
            } else if ("blocked".equals(kind)) {
                if (!Boolean.TRUE.equals(task.getBlocked())) {
                    continue;
                }
            }
            filtered.add(task);
        }
        int safeOffset = offset == null || offset < 0 ? 0 : offset;
        int safeLimit = limit == null || limit <= 0 ? MANAGER_PAGE_LIMIT : Math.min(limit, MANAGER_MAX_LIMIT);
        int total = filtered.size();
        List<Task> page = safeOffset >= total ? Collections.<Task>emptyList()
                : filtered.subList(safeOffset, Math.min(total, safeOffset + safeLimit));
        return PageResult.of(taskMaps(page, reqNames), total, safeOffset, safeLimit);
    }

    /**
     * 成员工作台计时明细分页：按本周 / 上周及可选星期几过滤，与主负载接口的计时口径一致。
     */
    public PageResult<Map<String, Object>> workloadMemberLogs(String workspaceId, String userId,
                                                              String memberKey, List<String> reqIds,
                                                              String roleTitle, String companyName,
                                                              String department, String from, String to,
                                                              String logScope, Integer dayIdx,
                                                              Integer offset, Integer limit) {
        if (!hasText(memberKey)) {
            throw AppException.badRequest("memberKey 不能为空");
        }
        LocalDate rangeFrom = optionalDate(from, "from");
        LocalDate rangeTo = optionalDate(to, "to");
        List<String> scopes = normalizeWorkloadReqScopes(reqIds);
        boolean last = "last".equals(logScope);
        LocalDate today = today();
        LocalDate weekStart = mondayOf(today);
        LocalDate windowStart = last ? weekStart.minusWeeks(1) : weekStart;
        LocalDate windowEnd = windowStart.plusWeeks(1);
        LinkedHashMap<String, Map<String, Object>> rows = new LinkedHashMap<String, Map<String, Object>>();
        for (String scope : scopes) {
            WorkloadBundle bundle = buildWorkloadBundle(workspaceId, userId, rangeFrom, rangeTo,
                    scope, roleTitle, companyName, department);
            MemberAccumulator member = bundle.accumulators.get(memberKey);
            String memberUserId = member == null ? null : member.userId;
            if (memberUserId == null) {
                continue;
            }
            for (TimeLog log : bundle.logs) {
                if (log == null || !memberUserId.equals(log.getUserId()) || log.getStartedAt() == null) {
                    continue;
                }
                LocalDate date = log.getStartedAt().toLocalDate();
                if (date.isBefore(windowStart) || !date.isBefore(windowEnd)) {
                    continue;
                }
                if (dayIdx != null) {
                    if (dayIdx < 0 || dayIdx > 6 || !date.equals(windowStart.plusDays(dayIdx))) {
                        continue;
                    }
                }
                String id = log.getId() == null ? null : String.valueOf(log.getId());
                if (id == null) {
                    id = memberUserId + "|" + log.getTaskId() + "|" + log.getStartedAt() + "|" + log.getMinutes();
                }
                if (!rows.containsKey(id)) {
                    rows.put(id, weekLogRow(log, bundle.tasksById, bundle.reqNames));
                }
            }
        }
        List<Map<String, Object>> all = new ArrayList<Map<String, Object>>(rows.values());
        Collections.sort(all, new Comparator<Map<String, Object>>() {
            @Override
            public int compare(Map<String, Object> a, Map<String, Object> b) {
                int date = String.valueOf(b.get("date")).compareTo(String.valueOf(a.get("date")));
                if (date != 0) {
                    return date;
                }
                return String.valueOf(b.get("id")).compareTo(String.valueOf(a.get("id")));
            }
        });
        int safeOffset = offset == null || offset < 0 ? 0 : offset;
        int safeLimit = limit == null || limit <= 0 ? MANAGER_PAGE_LIMIT : Math.min(limit, MANAGER_MAX_LIMIT);
        int total = all.size();
        List<Map<String, Object>> page = safeOffset >= total ? Collections.<Map<String, Object>>emptyList()
                : all.subList(safeOffset, Math.min(total, safeOffset + safeLimit));
        return PageResult.of(page, total, safeOffset, safeLimit);
    }

    private List<String> normalizeWorkloadReqScopes(List<String> reqIds) {
        List<String> scopes = new ArrayList<String>();
        if (reqIds == null || reqIds.isEmpty()) {
            scopes.add(null);
            return scopes;
        }
        for (String raw : reqIds) {
            if (raw == null) {
                continue;
            }
            for (String part : raw.split(",")) {
                String trimmed = part.trim();
                if (!trimmed.isEmpty() && !scopes.contains(trimmed)) {
                    scopes.add(trimmed);
                }
            }
        }
        if (scopes.isEmpty()) {
            scopes.add(null);
        }
        return scopes;
    }

    public Map<String, Object> risks(String workspaceId, String userId) {
        return risks(workspaceId, userId, null, null, null);
    }

    public Map<String, Object> risks(String workspaceId, String userId, String scope, String owner, String q) {
        return risks(workspaceId, userId, scope, owner, q, null);
    }

    /**
     * 风险清单（逾期 / 阻塞 / 停滞）：三组只返回首屏页与总数，完整清单走 /api/manager/risks/tasks 分页。
     * scope=mine、owner、q 均为服务端过滤，保证分页与筛选口径一致；sort=due 按截止日排序。
     */
    public Map<String, Object> risks(String workspaceId, String userId, String scope, String owner, String q,
                                     String sort) {
        return risks(workspaceId, userId, scope, owner, q, sort, null);
    }

    public Map<String, Object> risks(String workspaceId, String userId, String scope, String owner, String q,
                                     String sort, String sortDir) {
        LocalDate today = today();
        Snapshot snapshot = load(workspaceId, null, null, userId);
        return risksFromSnapshot(snapshot, today, workloadUsers(snapshot.members), userId, scope, owner, q,
                sort, sortDir);
    }

    /** 风险清单续页：按类型分页返回工作项明细。 */
    public PageResult<Map<String, Object>> riskTasks(String workspaceId, String userId, String type,
                                                     String scope, String owner, String q, String sort,
                                                     Integer offset, Integer limit) {
        return riskTasks(workspaceId, userId, type, scope, owner, q, sort, null, offset, limit);
    }

    public PageResult<Map<String, Object>> riskTasks(String workspaceId, String userId, String type,
                                                     String scope, String owner, String q, String sort,
                                                     String sortDir, Integer offset, Integer limit) {
        String kind = type == null ? "" : type.trim();
        if (!"overdue".equals(kind) && !"blocked".equals(kind) && !"stagnant".equals(kind)) {
            throw AppException.badRequest("type 仅支持 overdue / blocked / stagnant");
        }
        LocalDate today = today();
        Snapshot snapshot = load(workspaceId, null, null, userId);
        Map<String, List<Task>> lists = collectRiskTasks(snapshot, today);
        Set<String> meNames = riskMeNames(snapshot, userId);
        List<Task> filtered = filterRiskTasks(lists.get(kind), meNames, "mine".equals(scope), owner, q);
        sortRiskTasks(filtered, kind, sort, sortDir, today);
        int safeOffset = offset == null || offset < 0 ? 0 : offset;
        int safeLimit = limit == null || limit <= 0 ? MANAGER_PAGE_LIMIT : Math.min(limit, MANAGER_MAX_LIMIT);
        int total = filtered.size();
        List<Task> page = safeOffset >= total ? Collections.<Task>emptyList()
                : filtered.subList(safeOffset, Math.min(total, safeOffset + safeLimit));
        return PageResult.of(taskMaps(page, requirementNames(snapshot.requirements)), total, safeOffset, safeLimit);
    }

    /** 手机团队页一次加载任务与风险，避免同一请求内重复全量查询。 */
    public Map<String, Object> mobileTeamSnapshot(String workspaceId, String userId) {
        Snapshot snapshot = load(workspaceId, null, null, userId);
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("tasks", snapshot.tasks);
        result.put("risks", risksFromSnapshot(snapshot, today(), workloadUsers(snapshot.members),
                userId, null, null, null, null, null));
        return result;
    }

    private Map<String, List<Task>> collectRiskTasks(Snapshot snapshot, LocalDate today) {
        List<Task> overdue = new ArrayList<Task>();
        List<Task> blocked = new ArrayList<Task>();
        List<Task> stagnant = new ArrayList<Task>();
        for (Task task : snapshot.tasks) {
            if (isDone(task)) {
                continue;
            }
            if (isOverdue(task, today)) {
                overdue.add(task);
            }
            if (Boolean.TRUE.equals(task.getBlocked())) {
                blocked.add(task);
            }
            if (isStagnant(task, today)) {
                stagnant.add(task);
            }
        }
        Comparator<Task> severityDate = severityDateComparator();
        Collections.sort(overdue, severityDate);
        Collections.sort(blocked, severityDate);
        Collections.sort(stagnant, new Comparator<Task>() {
            @Override
            public int compare(Task left, Task right) {
                int severity = Integer.compare(priorityRank(left.getPriority()), priorityRank(right.getPriority()));
                if (severity != 0) {
                    return severity;
                }
                int date = compareNullable(updatedDate(left), updatedDate(right));
                return date != 0 ? date : compareNullable(left.getId(), right.getId());
            }
        });
        Map<String, List<Task>> lists = new LinkedHashMap<String, List<Task>>();
        lists.put("overdue", overdue);
        lists.put("blocked", blocked);
        lists.put("stagnant", stagnant);
        return lists;
    }

    private Set<String> riskMeNames(Snapshot snapshot, String meUserId) {
        Set<String> names = new HashSet<String>();
        if (meUserId == null) {
            return names;
        }
        for (WorkspaceMember member : snapshot.members) {
            if (member != null && meUserId.equals(member.getUserId())) {
                if (hasText(member.getDisplayName())) {
                    names.add(member.getDisplayName().trim());
                }
                if (hasText(member.getUsername())) {
                    names.add(member.getUsername().trim());
                }
            }
        }
        return names;
    }

    private List<Task> filterRiskTasks(List<Task> tasks, Set<String> meNames, boolean mine,
                                       String owner, String q) {
        List<Task> out = new ArrayList<Task>();
        String ownerFilter = hasText(owner) ? owner.trim() : null;
        String keyword = hasText(q) ? q.trim().toLowerCase(Locale.ROOT) : null;
        for (Task task : tasks) {
            if (mine && (meNames.isEmpty() || task.getOwner() == null
                    || !meNames.contains(task.getOwner().trim()))) {
                continue;
            }
            if (ownerFilter != null && (task.getOwner() == null
                    || !ownerFilter.equals(task.getOwner().trim()))) {
                continue;
            }
            if (keyword != null && (task.getTitle() == null
                    || !task.getTitle().toLowerCase(Locale.ROOT).contains(keyword))) {
                continue;
            }
            out.add(task);
        }
        return out;
    }

    private Map<String, Object> risksFromSnapshot(Snapshot snapshot, LocalDate today,
                                                  Map<String, AppUser> users,
                                                  String viewerId, String scope, String owner, String q,
                                                  String sort, String sortDir) {
        Map<String, String> reqNames = requirementNames(snapshot.requirements);
        Map<String, List<Task>> lists = collectRiskTasks(snapshot, today);
        Set<String> riskIds = new LinkedHashSet<String>();
        Set<String> overdueBlockedIds = new LinkedHashSet<String>();
        Set<String> ownerNames = new TreeSet<String>();
        Map<String, Map<String, Object>> byProject = new LinkedHashMap<String, Map<String, Object>>();
        for (Map.Entry<String, List<Task>> entry : lists.entrySet()) {
            String kind = entry.getKey();
            for (Task task : entry.getValue()) {
                riskIds.add(task.getId());
                if ("overdue".equals(kind) || "blocked".equals(kind)) {
                    overdueBlockedIds.add(task.getId());
                }
                if (hasText(task.getOwner())) {
                    ownerNames.add(task.getOwner().trim());
                }
                if (hasText(task.getReqId())) {
                    Map<String, Object> row = byProject.get(task.getReqId());
                    if (row == null) {
                        row = new LinkedHashMap<String, Object>();
                        row.put("overdue", 0);
                        row.put("blocked", 0);
                        row.put("stagnant", 0);
                        byProject.put(task.getReqId(), row);
                    }
                    row.put(kind, ((Integer) row.get(kind)) + 1);
                }
            }
        }

        Set<String> meNames = riskMeNames(snapshot, viewerId);
        /* 页签计数不随 owner/q 收起：全部项目与「我负责」各自给逾期 / 阻塞 / 停滞总数 */
        Map<String, Object> totalAll = new LinkedHashMap<String, Object>();
        Map<String, Object> totalMine = new LinkedHashMap<String, Object>();
        for (Map.Entry<String, List<Task>> entry : lists.entrySet()) {
            String kind = entry.getKey();
            int mineCount = 0;
            for (Task task : entry.getValue()) {
                if (task.getOwner() != null && meNames.contains(task.getOwner().trim())) {
                    mineCount++;
                }
            }
            totalAll.put(kind, entry.getValue().size());
            totalMine.put(kind, mineCount);
        }
        Map<String, Object> totals = new LinkedHashMap<String, Object>();
        totals.put("all", totalAll);
        totals.put("mine", totalMine);
        boolean mine = "mine".equals(scope);
        int safeLimit = MANAGER_PAGE_LIMIT;
        Map<String, Object> counts = new LinkedHashMap<String, Object>();
        Map<String, Object> hasMore = new LinkedHashMap<String, Object>();
        Map<String, List<Task>> filteredLists = new LinkedHashMap<String, List<Task>>();
        List<Map<String, Object>> overduePage = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> blockedPage = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> stagnantPage = new ArrayList<Map<String, Object>>();
        for (Map.Entry<String, List<Task>> entry : lists.entrySet()) {
            String kind = entry.getKey();
            List<Task> filtered = filterRiskTasks(entry.getValue(), meNames, mine, owner, q);
            sortRiskTasks(filtered, kind, sort, sortDir, today);
            filteredLists.put(kind, filtered);
            counts.put(kind, filtered.size());
            hasMore.put(kind, filtered.size() > safeLimit);
            List<Task> page = filtered.size() > safeLimit ? filtered.subList(0, safeLimit) : filtered;
            List<Map<String, Object>> mapped = taskMaps(page, reqNames);
            if ("overdue".equals(kind)) {
                overduePage = mapped;
            } else if ("blocked".equals(kind)) {
                blockedPage = mapped;
            } else {
                stagnantPage = mapped;
            }
        }
        Map<String, Object> stats = new LinkedHashMap<String, Object>();
        int overdueMaxDays = 0;
        for (Task task : filteredLists.get("overdue")) {
            overdueMaxDays = Math.max(overdueMaxDays, riskSeverity(task, "overdue", today));
        }
        stats.put("overdueMaxDays", overdueMaxDays);
        List<Map<String, Object>> todayTop = riskTodayTop(filteredLists, reqNames, today);

        List<Map<String, Object>> overloaded = new ArrayList<Map<String, Object>>();
        LinkedHashMap<String, MemberAccumulator> members = memberAccumulators(openTasks(snapshot.tasks), snapshot.members);
        LinkedHashMap<String, List<Task>> testTasksByMember = testTasksByMember(snapshot.tasks, snapshot.members);
        includeTestMembers(members, testTasksByMember, snapshot.members);
        for (MemberAccumulator member : members.values()) {
            List<Task> testTasks = testTasksByMember.containsKey(member.key)
                    ? testTasksByMember.get(member.key) : Collections.<Task>emptyList();
            int testRemainingMinutes = testRemaining(testTasks);
            int remainingMinutes = remaining(member.tasks);
            int loadRemainingMinutes = remainingMinutes + testRemainingMinutes;
            CapacityPlan capacity = capacityPlan(latestDueFor(member.latestDue, testTasks), today,
                    dailyCapacityMinutes(member.userId, users));
            int loadPct = loadPct(loadRemainingMinutes, capacity.adjustedMinutes);
            if (loadPct > PERCENT) {
                Map<String, Object> item = new LinkedHashMap<String, Object>();
                item.put("key", member.key);
                item.put("name", member.name);
                item.put("loadPct", loadPct);
                item.put("remainingMinutes", loadRemainingMinutes);
                item.put("testRemainingMinutes", testRemainingMinutes);
                putCapacity(item, capacity, loadRemainingMinutes);
                overloaded.add(item);
            }
        }
        Collections.sort(overloaded, new Comparator<Map<String, Object>>() {
            @Override
            public int compare(Map<String, Object> left, Map<String, Object> right) {
                return Integer.compare((Integer) right.get("loadPct"), (Integer) left.get("loadPct"));
            }
        });

        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("today", today);
        result.put("overdue", overduePage);
        result.put("blocked", blockedPage);
        result.put("stagnant", stagnantPage);
        result.put("overloaded", overloaded);
        result.put("total", riskIds.size());
        /* 手机端旧口径：逾期 + 阻塞去重后的总数；数组改为分页后需要独立计数 */
        result.put("overdueBlockedTotal", overdueBlockedIds.size());
        result.put("counts", counts);
        result.put("hasMore", hasMore);
        result.put("limit", safeLimit);
        result.put("owners", new ArrayList<String>(ownerNames));
        result.put("totals", totals);
        result.put("stats", stats);
        result.put("todayTop", todayTop);
        result.put("byProject", byProject);
        return result;
    }

    public Map<String, Object> nudges(String workspaceId, String userId, List<String> taskIds) {
        if (!projectAccess.canManage(workspaceId, userId)) {
            throw new AppException(403, "仅空间主或管理员可发起催办");
        }
        if (taskIds == null || taskIds.isEmpty()) {
            throw AppException.badRequest("taskIds 不能为空");
        }
        if (taskIds.size() > MAX_NUDGES) {
            throw AppException.badRequest("单次最多催办 " + MAX_NUDGES + " 个任务");
        }
        LinkedHashSet<String> uniqueIds = new LinkedHashSet<String>();
        for (String taskId : taskIds) {
            if (!hasText(taskId)) {
                throw AppException.badRequest("taskIds 不能包含空值");
            }
            uniqueIds.add(taskId.trim());
        }

        Set<String> hiddenReqs = projectAccess.hiddenProjectIds(workspaceId, userId);
        Map<String, Task> tasksById = new HashMap<String, Task>();
        for (Task task : emptyIfNull(taskMapper.selectAll(workspaceId))) {
            if (task.getDeletedAt() != null) {
                continue;
            }
            if (task.getReqId() != null && hiddenReqs.contains(task.getReqId())) {
                continue;
            }
            tasksById.put(task.getId(), task);
        }
        List<Task> selected = new ArrayList<Task>();
        int invalid = 0;
        for (String taskId : uniqueIds) {
            Task task = tasksById.get(taskId);
            /* 风险页是快照：单条已完成、已取消或已不可见，不应让整批催办全部失败 */
            if (task == null) {
                invalid++;
                continue;
            }
            if (com.hourglass.common.Consts.COL_CANCELED.equals(task.getBoardColumn()) || isDone(task)) {
                invalid++;
                continue;
            }
            selected.add(task);
        }
        if (selected.isEmpty()) {
            throw AppException.badRequest("没有可催办的任务（已取消、已完成、不可见或不属于当前空间）");
        }

        List<WorkspaceMember> members = emptyIfNull(memberMapper.selectByWorkspace(workspaceId));
        Map<String, WorkspaceMember> membersById = membersById(members);
        Map<String, String> userIdsByName = userIdsByName(members);
        LocalDate today = today();
        int sent = 0;
        int skipped = invalid;
        int deduped = 0;
        int failed = 0;
        List<Task> nudged = new ArrayList<Task>();
        for (Task task : selected) {
            String ownerUserId = null;
            if (hasText(task.getOwnerUserId())) {
                WorkspaceMember member = membersById.get(task.getOwnerUserId().trim());
                ownerUserId = member == null ? null : member.getUserId();
            } else if (hasText(task.getOwner())) {
                ownerUserId = userIdsByName.get(task.getOwner().trim());
            }
            if (ownerUserId == null) {
                skipped++;
                continue;
            }
            /* 接收人也必须当前可见该任务/项目，避免向被设为 none 的成员泄露标题与逾期原因 */
            if (!projectAccess.canViewTask(workspaceId, ownerUserId, task)) {
                skipped++;
                continue;
            }
            /* 同一任务 6 小时内已催办过会被去重；写入失败必须单独计数，不能伪装成去重 */
            AppNotificationService.PushResult result = notificationService.pushResult(ownerUserId, workspaceId,
                    "manager_nudge", "管理催办：" + safe(task.getTitle()), nudgeBody(task, today), task.getId());
            if (result == AppNotificationService.PushResult.INSERTED) {
                sent++;
                nudged.add(task);
            } else if (result == AppNotificationService.PushResult.DEDUPED) {
                deduped++;
            } else {
                failed++;
                log.warn("催办通知写入失败（workspace={} task={} user={}）", workspaceId, task.getId(), ownerUserId);
            }
        }

        recordNudges(workspaceId, userId, nudged, today, skipped, deduped, failed);

        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("sent", sent);
        result.put("skipped", skipped);
        result.put("deduped", deduped);
        result.put("failed", failed);
        return result;
    }

    /**
     * 催办留痕：批次一条管理员审计，实际发出的任务各写一条任务时间线。
     * 通知已发出后日志失败不能反过来让请求报错，因此逐条降级告警。
     */
    private void recordNudges(String workspaceId, String userId, List<Task> nudged, LocalDate today,
                              int skipped, int deduped, int failed) {
        if (nudged.isEmpty()) {
            return;
        }
        List<String> titles = new ArrayList<String>();
        for (int i = 0; i < nudged.size() && i < NUDGE_AUDIT_TITLES; i++) {
            titles.add(safe(nudged.get(i).getTitle()));
        }
        StringBuilder detail = new StringBuilder("催办 ").append(nudged.size()).append(" 个工作项：")
                .append(String.join("、", titles));
        if (nudged.size() > NUDGE_AUDIT_TITLES) {
            detail.append(" 等 ").append(nudged.size()).append(" 个");
        }
        if (skipped > 0) {
            detail.append("（跳过 ").append(skipped).append("：未指派、不可见、已取消或已完成）");
        }
        if (deduped > 0) {
            detail.append("（6 小时内已催办，去重 ").append(deduped).append("）");
        }
        if (failed > 0) {
            detail.append("（写入失败 ").append(failed).append("，请检查通知服务）");
        }
        auditService.recordCurrent(workspaceId, "manager_nudge", "workspace", workspaceId, null,
                true, detail.toString(), null);
        for (Task task : nudged) {
            try {
                taskAuditLogger.log(userId, workspaceId, task.getId(), "nudge",
                        "被管理员催办：" + nudgeBody(task, today));
            } catch (Exception e) {
                log.warn("催办任务时间线写入失败（workspace={} task={}）：{}", workspaceId, task.getId(), e);
            }
        }
    }

    private Map<String, Object> projectCard(Requirement requirement, List<Task> tasks,
                                            Snapshot snapshot, LocalDate today, Map<String, AppUser> users,
                                            List<TimeLog> weekLogs, BlockedHistory blockedHistory) {
        Counts counts = countTasks(tasks, today);
        LocalDate lastCompletedAt = lastCompletedAt(tasks);
        int stagnantDays = stagnantDays(tasks, lastCompletedAt, today);
        List<Map<String, Object>> members = projectMembers(tasks, snapshot.members, weekLogs, today, users);
        int overloadedMembers = 0;
        LinkedHashSet<String> ownerNames = new LinkedHashSet<String>();
        Map<String, WorkspaceMember> membersById = membersById(snapshot.members);
        for (Map<String, Object> member : members) {
            if (Boolean.TRUE.equals(member.get("overloaded"))) {
                overloadedMembers++;
            }
        }
        for (Task task : tasks) {
            String ownerName = ownerName(task, membersById);
            if (hasText(ownerName)) {
                ownerNames.add(ownerName.trim());
            }
        }

        boolean red = counts.total > 0
                && counts.overdue * PERCENT > counts.total * RED_OVERDUE_PERCENT
                && stagnantDays >= STAGNANT_DAYS;
        String health = red ? "red" : (counts.overdue > 0 || overloadedMembers > 0 ? "orange" : "green");
        Set<String> taskIds = taskIds(tasks);
        int weekWorkMinutes = 0;
        for (TimeLog log : weekLogs) {
            if (log != null && taskIds.contains(log.getTaskId())) {
                weekWorkMinutes += minutes(log.getMinutes());
            }
        }

        List<Task> overdueTasks = new ArrayList<Task>();
        List<Task> blockedTasks = new ArrayList<Task>();
        LocalDate latestTaskDue = null;
        for (Task task : tasks) {
            if (isOverdue(task, today)) {
                overdueTasks.add(task);
            }
            if (!isDone(task) && Boolean.TRUE.equals(task.getBlocked())) {
                blockedTasks.add(task);
            }
            if (!"epic".equals(task.getItemType()) && task.getDueDate() != null
                    && (latestTaskDue == null || task.getDueDate().isAfter(latestTaskDue))) {
                latestTaskDue = task.getDueDate();
            }
        }
        Comparator<Task> dueAsc = new Comparator<Task>() {
            @Override
            public int compare(Task left, Task right) {
                int due = compareDate(left.getDueDate(), right.getDueDate());
                return due != 0 ? due : compareNullable(left.getTitle(), right.getTitle());
            }
        };
        Collections.sort(overdueTasks, dueAsc);
        Collections.sort(blockedTasks, dueAsc);
        List<Map<String, Object>> overdueSamples = new ArrayList<Map<String, Object>>();
        for (int i = 0; i < overdueTasks.size() && i < 2; i++) {
            overdueSamples.add(sampleTask(overdueTasks.get(i)));
        }
        List<Map<String, Object>> blockedSamples = new ArrayList<Map<String, Object>>();
        for (int i = 0; i < blockedTasks.size() && i < 2; i++) {
            blockedSamples.add(sampleTask(blockedTasks.get(i)));
        }
        LocalDate overdueEarliestDue = overdueTasks.isEmpty() ? null : overdueTasks.get(0).getDueDate();
        int overdueMaxDays = overdueEarliestDue == null ? 0
                : (int) Math.max(0, ChronoUnit.DAYS.between(overdueEarliestDue, today));

        Map<String, List<Task>> childrenByEpic = new HashMap<String, List<Task>>();
        List<Task> ungroupedTasks = new ArrayList<Task>();
        for (Task task : tasks) {
            if ("epic".equals(task.getItemType())) {
                continue;
            }
            if (hasText(task.getEpicId())) {
                List<Task> bucket = childrenByEpic.get(task.getEpicId());
                if (bucket == null) {
                    bucket = new ArrayList<Task>();
                    childrenByEpic.put(task.getEpicId(), bucket);
                }
                bucket.add(task);
            } else {
                ungroupedTasks.add(task);
            }
        }
        List<Map<String, Object>> epicRows = new ArrayList<Map<String, Object>>();
        for (Task task : tasks) {
            if (!"epic".equals(task.getItemType())) {
                continue;
            }
            List<Task> children = childrenByEpic.get(task.getId());
            Map<String, Object> row = new LinkedHashMap<String, Object>();
            row.put("id", task.getId());
            row.put("title", task.getTitle());
            row.put("stats", drillGroupStats(children == null ? Collections.<Task>emptyList() : children, today));
            epicRows.add(row);
        }

        Map<String, Object> item = new LinkedHashMap<String, Object>();
        item.put("reqId", requirement.getId());
        item.put("setId", requirement.getSetId());
        item.put("name", requirement.getName());
        item.put("status", requirement.getStatus());
        item.put("health", health);
        item.put("total", counts.total);
        item.put("backlog", counts.backlog);
        item.put("doing", counts.doing);
        item.put("ended", counts.ended);
        item.put("done", counts.done);
        item.put("overdue", counts.overdue);
        item.put("blocked", counts.blocked);
        item.put("progressPct", averageProgress(tasks));
        item.put("estimateMinutes", sumEstimate(tasks));
        item.put("actualMinutes", sumActual(tasks));
        item.put("weekCompleted", completedBetween(tasks, today.minusDays(6), today.plusDays(1)).size());
        item.put("weekCompletedPrev", completedBetween(tasks, today.minusDays(13), today.minusDays(6)).size());
        item.put("weekWorkMinutes", weekWorkMinutes);
        item.put("overdueSamples", overdueSamples);
        item.put("blockedSamples", blockedSamples);
        item.put("overdueEarliestDue", overdueEarliestDue);
        item.put("overdueMaxDays", overdueMaxDays);
        item.put("latestDue", latestTaskDue);
        item.put("epics", epicRows);
        item.put("ungrouped", drillGroupStats(ungroupedTasks, today));
        item.put("lastCompletedAt", lastCompletedAt);
        item.put("stagnantDays", stagnantDays);
        item.put("overloadedMembers", overloadedMembers);
        item.put("members", new ArrayList<String>(ownerNames));
        item.put("memberLoad", compactMemberLoad(members));
        item.put("trend", trend(tasks, today, blockedHistory));
        return item;
    }

    private Map<String, Object> sampleTask(Task task) {
        Map<String, Object> sample = new LinkedHashMap<String, Object>();
        sample.put("id", task.getId());
        sample.put("title", task.getTitle());
        sample.put("dueDate", task.getDueDate());
        sample.put("owner", task.getOwner());
        sample.put("reqId", task.getReqId());
        return sample;
    }

    private Map<String, Object> drillGroupStats(List<Task> tasks, LocalDate today) {
        Counts counts = countTasks(tasks, today);
        Map<String, Object> stats = new LinkedHashMap<String, Object>();
        stats.put("total", counts.total);
        stats.put("backlog", counts.backlog);
        stats.put("doing", counts.doing);
        stats.put("ended", counts.ended);
        stats.put("done", counts.done);
        stats.put("overdue", counts.overdue);
        stats.put("progressPct", averageProgress(tasks));
        stats.put("latestDue", maxDueDate(tasks));
        stats.put("estimateMinutes", sumEstimate(tasks));
        stats.put("actualMinutes", sumActual(tasks));
        return stats;
    }

    /** 7 天环比窗口：当前滚动 7 天 vs 前 7 天，状态对比取 7 天前那天的起点 */
    private static final int TREND_DAYS = 7;

    private BlockedHistory blockedHistory(String workspaceId, LocalDate cutoff) {
        if (taskLogMapper == null) {
            return null;
        }
        List<TaskLog> events;
        try {
            events = emptyIfNull(taskLogMapper.selectBlockedEvents(workspaceId));
        } catch (Exception e) {
            log.warn("读取阻塞事件失败（workspace={}）：{}，趋势退回当前阻塞标记", workspaceId, e.toString());
            return null;
        }
        BlockedHistory history = new BlockedHistory();
        LocalDateTime until = cutoff.atStartOfDay();
        for (TaskLog event : events) {
            if (event == null || !hasText(event.getTaskId())) {
                continue;
            }
            history.touched.add(event.getTaskId());
            if (event.getCreatedAt() == null || !event.getCreatedAt().isBefore(until)) {
                continue;
            }
            String detail = event.getDetail() == null ? "" : event.getDetail();
            if (detail.contains("解除阻塞")) {
                history.stateBefore.put(event.getTaskId(), Boolean.FALSE);
            } else if (detail.contains("标记为被阻塞")) {
                history.stateBefore.put(event.getTaskId(), Boolean.TRUE);
            }
        }
        return history;
    }

    /**
     * 健康趋势 / 环比：当前快照对比 7 天前。
     * 逾期按截止日与创建/完成时间还原 7 天前的状态；阻塞按时间线事件回放；
     * 工时偏差按「近 7 天完成」与「前 7 天完成」两批已完成工作项分别计算（实际−预估）÷预估。
     */
    private Map<String, Object> trend(List<Task> tasks, LocalDate today, BlockedHistory history) {
        LocalDate cutoff = today.minusDays(TREND_DAYS);
        LocalDate weekFrom = today.minusDays(6);
        LocalDate weekTo = today.plusDays(1);
        LocalDate prevFrom = today.minusDays(13);
        int overdueNow = 0, overduePrev = 0;
        int blockedNow = 0, blockedPrev = 0;
        int completedNow = 0, completedPrev = 0;
        int completedEstimateNow = 0, completedActualNow = 0;
        int completedEstimatePrev = 0, completedActualPrev = 0;
        for (Task task : tasks) {
            if (task == null) {
                continue;
            }
            boolean done = isDone(task);
            if (!done && isOverdue(task, today)) {
                overdueNow++;
            }
            if (!done && Boolean.TRUE.equals(task.getBlocked())) {
                blockedNow++;
            }
            LocalDate created = date(task.getCreatedAt());
            boolean existed = created == null || !created.isAfter(cutoff);
            LocalDate completed = date(task.getCompletedAt());
            boolean doneAtCutoff = done && (completed == null || !completed.isAfter(cutoff));
            if (existed && !doneAtCutoff && !"ended".equals(task.getProcessingRule())
                    && task.getDueDate() != null && task.getDueDate().isBefore(cutoff)) {
                overduePrev++;
            }
            if (existed) {
                String taskId = task.getId();
                boolean wasBlocked;
                if (history != null && taskId != null && history.touched.contains(taskId)) {
                    wasBlocked = Boolean.TRUE.equals(history.stateBefore.get(taskId));
                } else {
                    wasBlocked = Boolean.TRUE.equals(task.getBlocked());
                }
                if (wasBlocked) {
                    blockedPrev++;
                }
            }
            if (done && completed != null) {
                boolean inNow = !completed.isBefore(weekFrom) && completed.isBefore(weekTo);
                boolean inPrev = !completed.isBefore(prevFrom) && completed.isBefore(weekFrom);
                if (inNow) {
                    completedNow++;
                    completedEstimateNow += Math.max(0, minutes(task.getEstimateMinutes()));
                    completedActualNow += actual(task);
                } else if (inPrev) {
                    completedPrev++;
                    completedEstimatePrev += Math.max(0, minutes(task.getEstimateMinutes()));
                    completedActualPrev += actual(task);
                }
            }
        }
        Double deviationNow = completedEstimateNow == 0 ? null
                : round1((completedActualNow - completedEstimateNow) * (double) PERCENT / completedEstimateNow);
        Double deviationPrev = completedEstimatePrev == 0 ? null
                : round1((completedActualPrev - completedEstimatePrev) * (double) PERCENT / completedEstimatePrev);
        Double deviationDelta = deviationNow == null || deviationPrev == null ? null
                : round1(deviationNow - deviationPrev);
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("days", TREND_DAYS);
        result.put("since", cutoff);
        result.put("overdueNow", overdueNow);
        result.put("overduePrev", overduePrev);
        result.put("overdueDelta", overdueNow - overduePrev);
        result.put("blockedNow", blockedNow);
        result.put("blockedPrev", blockedPrev);
        result.put("blockedDelta", blockedNow - blockedPrev);
        result.put("completedNow", completedNow);
        result.put("completedPrev", completedPrev);
        result.put("completedDelta", completedNow - completedPrev);
        result.put("completedEstimateNow", completedEstimateNow);
        result.put("completedActualNow", completedActualNow);
        result.put("completedEstimatePrev", completedEstimatePrev);
        result.put("completedActualPrev", completedActualPrev);
        result.put("deviationPctNow", deviationNow);
        result.put("deviationPctPrev", deviationPrev);
        result.put("deviationDelta", deviationDelta);
        return result;
    }

    /* 组合首页成员下钻：每个项目带一份精简负载，前端按成员去重后再算「超载人数」 */
    private List<Map<String, Object>> compactMemberLoad(List<Map<String, Object>> members) {
        List<Map<String, Object>> rows = new ArrayList<Map<String, Object>>();
        for (Map<String, Object> member : members) {
            Map<String, Object> row = new LinkedHashMap<String, Object>();
            row.put("key", member.get("key"));
            row.put("name", member.get("name"));
            row.put("loadPct", member.get("loadPct"));
            row.put("remainingMinutes", member.get("remainingMinutes"));
            row.put("taskCount", member.get("taskCount"));
            row.put("overloaded", member.get("overloaded"));
            rows.add(row);
        }
        return rows;
    }

    private List<Map<String, Object>> projectMembers(List<Task> tasks, List<WorkspaceMember> workspaceMembers,
                                                     List<TimeLog> logs, LocalDate today,
                                                     Map<String, AppUser> users) {
        LinkedHashMap<String, MemberAccumulator> members = memberAccumulators(openTasks(tasks), workspaceMembers);
        LinkedHashMap<String, List<Task>> testTasksByMember = testTasksByMember(tasks, workspaceMembers);
        Set<String> projectTaskIds = taskIds(tasks);
        List<Map<String, Object>> result = new ArrayList<Map<String, Object>>();
        for (MemberAccumulator member : members.values()) {
            List<Task> testTasks = testTasksByMember.containsKey(member.key)
                    ? testTasksByMember.get(member.key) : Collections.<Task>emptyList();
            int testRemainingMinutes = testRemaining(testTasks);
            int remainingMinutes = remaining(member.tasks);
            int loadRemainingMinutes = remainingMinutes + testRemainingMinutes;
            CapacityPlan capacity = capacityPlan(latestDueFor(member.latestDue, testTasks), today,
                    dailyCapacityMinutes(member.userId, users));
            int loadPct = loadPct(loadRemainingMinutes, capacity.adjustedMinutes);
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("key", member.key);
            item.put("name", member.name);
            item.put("remainingMinutes", loadRemainingMinutes);
            item.put("testRemainingMinutes", testRemainingMinutes);
            item.put("actualWeekMinutes", actualMinutes(member.userId, projectTaskIds, logs));
            item.put("taskCount", member.tasks.size());
            item.put("loadPct", loadPct);
            item.put("overloaded", loadPct > PERCENT);
            putCapacity(item, capacity, loadRemainingMinutes);
            result.add(item);
        }
        return result;
    }

    private Map<String, Object> workloadMember(MemberAccumulator member, List<Task> testTasks,
                                               List<TimeLog> logs, LocalDate weekStart, LocalDate today,
                                               Map<String, String> reqNames,
                                               Map<String, Task> tasksById, Map<String, AppUser> users) {
        int dailyCapacityMinutes = dailyCapacityMinutes(member.userId, users);
        int remainingMinutes = remaining(member.tasks);
        int testRemainingMinutes = testRemaining(testTasks);
        int loadRemainingMinutes = remainingMinutes + testRemainingMinutes;
        CapacityPlan capacity = capacityPlan(latestDueFor(member.latestDue, testTasks), today, dailyCapacityMinutes);
        int loadPct = loadPct(loadRemainingMinutes, capacity.adjustedMinutes);
        int weekMinutes = 0;
        int lastWeekMinutes = 0;
        int testWeekMinutes = 0;
        int[] dayMinutes = new int[WEEK_DAYS];
        Set<String> testTaskIds = new HashSet<String>();
        int testWaiting = 0;
        int testDoing = 0;
        List<Map<String, Object>> testTaskRefs = new ArrayList<Map<String, Object>>();
        for (Task task : testTasks) {
            testTaskIds.add(task.getId());
            String column = task.getBoardColumn();
            if (Consts.COL_TEST.equals(column)) {
                testWaiting++;
            } else if (Consts.COL_TESTING.equals(column)) {
                testDoing++;
            } else {
                continue;
            }
            Map<String, Object> ref = new LinkedHashMap<String, Object>();
            ref.put("reqId", task.getReqId());
            ref.put("column", column);
            testTaskRefs.add(ref);
        }
        List<Map<String, Object>> weekLogs = new ArrayList<Map<String, Object>>();
        List<Map<String, Object>> lastWeekLogs = new ArrayList<Map<String, Object>>();
        int[] lastWeekDayMinutes = new int[WEEK_DAYS];
        int[] weekDayCounts = new int[WEEK_DAYS];
        int[] lastWeekDayCounts = new int[WEEK_DAYS];
        String lastLogDate = null;
        if (member.userId != null) {
            for (TimeLog log : logs) {
                if (log == null || !member.userId.equals(log.getUserId()) || log.getStartedAt() == null) {
                    continue;
                }
                LocalDate date = log.getStartedAt().toLocalDate();
                int value = minutes(log.getMinutes());
                if (!date.isBefore(weekStart) && date.isBefore(weekStart.plusWeeks(1))) {
                    weekMinutes += value;
                    int idx = date.getDayOfWeek().getValue() - 1;
                    dayMinutes[idx] += value;
                    weekDayCounts[idx]++;
                    weekLogs.add(weekLogRow(log, tasksById, reqNames));
                    if (lastLogDate == null || date.toString().compareTo(lastLogDate) > 0) {
                        lastLogDate = date.toString();
                    }
                    if (testTaskIds.contains(log.getTaskId())) {
                        testWeekMinutes += value;
                    }
                } else if (!date.isBefore(weekStart.minusWeeks(1)) && date.isBefore(weekStart)) {
                    lastWeekMinutes += value;
                    int idx = date.getDayOfWeek().getValue() - 1;
                    lastWeekDayMinutes[idx] += value;
                    lastWeekDayCounts[idx]++;
                    lastWeekLogs.add(weekLogRow(log, tasksById, reqNames));
                    if (lastLogDate == null || date.toString().compareTo(lastLogDate) > 0) {
                        lastLogDate = date.toString();
                    }
                }
            }
        }
        sortLogsByDateDesc(weekLogs);
        sortLogsByDateDesc(lastWeekLogs);
        int weekLogTotal = weekLogs.size();
        int lastWeekLogTotal = lastWeekLogs.size();
        List<Map<String, Object>> weekLogPage = weekLogTotal > MANAGER_PAGE_LIMIT
                ? new ArrayList<Map<String, Object>>(weekLogs.subList(0, MANAGER_PAGE_LIMIT)) : weekLogs;
        List<Map<String, Object>> lastWeekLogPage = lastWeekLogTotal > MANAGER_PAGE_LIMIT
                ? new ArrayList<Map<String, Object>>(lastWeekLogs.subList(0, MANAGER_PAGE_LIMIT)) : lastWeekLogs;

        LinkedHashMap<String, MemberProject> projectGroups = new LinkedHashMap<String, MemberProject>();
        Map<String, List<Task>> projectTaskBuckets = new HashMap<String, List<Task>>();
        List<Task> ungroupedTasks = new ArrayList<Task>();
        for (Task task : member.tasks) {
            MemberProject group = projectGroup(projectGroups, task.getReqId(), reqNames);
            group.taskCount++;
            group.remainingMinutes += remaining(task);
            String bucketKey = task.getReqId() == null ? "" : task.getReqId();
            List<Task> bucket = projectTaskBuckets.get(bucketKey);
            if (bucket == null) {
                bucket = new ArrayList<Task>();
                projectTaskBuckets.put(bucketKey, bucket);
            }
            bucket.add(task);
            if (!hasText(task.getReqId())) {
                ungroupedTasks.add(task);
            }
        }
        /* 测试身份的项目归属：待测试 / 测试中的项也要能显示参与项目，剩余只算测试预估 */
        for (Task task : testTasks) {
            if (!Consts.COL_TEST.equals(task.getBoardColumn()) && !Consts.COL_TESTING.equals(task.getBoardColumn())) {
                continue;
            }
            MemberProject group = projectGroup(projectGroups, task.getReqId(), reqNames);
            group.testTaskCount++;
            group.testRemainingMinutes += testRemaining(task);
            group.remainingMinutes += testRemaining(task);
        }
        List<Map<String, Object>> projects = new ArrayList<Map<String, Object>>();
        for (MemberProject group : projectGroups.values()) {
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("reqId", group.reqId);
            item.put("name", group.name);
            item.put("remainingMinutes", group.remainingMinutes);
            item.put("taskCount", group.taskCount);
            item.put("testTaskCount", group.testTaskCount);
            item.put("testRemainingMinutes", group.testRemainingMinutes);
            List<Task> bucket = projectTaskBuckets.get(group.reqId == null ? "" : group.reqId);
            List<Task> bucketTasks = bucket == null ? Collections.<Task>emptyList() : bucket;
            List<Task> bucketPub = new ArrayList<Task>();
            List<Task> bucketUnpub = new ArrayList<Task>();
            for (Task task : bucketTasks) {
                if (published(task)) {
                    bucketPub.add(task);
                } else {
                    bucketUnpub.add(task);
                }
            }
            Map<String, Object> bucketCounts = workloadTaskCounts(bucketTasks, today);
            item.put("counts", bucketCounts);
            item.put("countsPublished", workloadTaskCounts(bucketPub, today));
            item.put("countsUnpublished", workloadTaskCounts(bucketUnpub, today));
            /* 跨项目拆分：sharePct 是“占他全部待完成的比例”，capacityPct 是“吃掉他调整后容量的比例”。
               两者都只按剩余工时摊，不做资源预留；超过 100% 说明该项目单独就压满容量。 */
            item.put("sharePct", loadRemainingMinutes > 0
                    ? (int) Math.round(group.remainingMinutes * (double) PERCENT / loadRemainingMinutes) : 0);
            item.put("capacityPct", capacity.adjustedMinutes > 0
                    ? (int) Math.round(group.remainingMinutes * (double) PERCENT / capacity.adjustedMinutes) : 0);
            projects.add(item);
        }

        List<Task> allPub = new ArrayList<Task>();
        List<Task> allUnpub = new ArrayList<Task>();
        for (Task task : member.tasks) {
            if (published(task)) {
                allPub.add(task);
            } else {
                allUnpub.add(task);
            }
        }
        List<Map<String, Object>> allTaskRows = taskMaps(member.tasks, reqNames);
        int taskTotal = allTaskRows.size();
        List<Map<String, Object>> taskPage = taskTotal > MANAGER_PAGE_LIMIT
                ? new ArrayList<Map<String, Object>>(allTaskRows.subList(0, MANAGER_PAGE_LIMIT)) : allTaskRows;

        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("key", member.key);
        result.put("name", member.name);
        result.put("remainingMinutes", remainingMinutes);
        result.put("testRemainingMinutes", testRemainingMinutes);
        result.put("loadRemainingMinutes", loadRemainingMinutes);
        result.put("loadPct", loadPct);
        result.put("overloaded", loadPct > PERCENT);
        putCapacity(result, capacity, loadRemainingMinutes);
        result.put("weekMinutes", weekMinutes);
        result.put("lastWeekMinutes", lastWeekMinutes);
        result.put("testWaiting", testWaiting);
        result.put("testDoing", testDoing);
        result.put("testWeekMinutes", testWeekMinutes);
        result.put("testTaskRefs", testTaskRefs);
        List<Integer> days = new ArrayList<Integer>(WEEK_DAYS);
        List<Integer> lastDays = new ArrayList<Integer>(WEEK_DAYS);
        List<Integer> weekCounts = new ArrayList<Integer>(WEEK_DAYS);
        List<Integer> lastCounts = new ArrayList<Integer>(WEEK_DAYS);
        for (int value : dayMinutes) {
            days.add(value);
        }
        for (int value : lastWeekDayMinutes) {
            lastDays.add(value);
        }
        for (int value : weekDayCounts) {
            weekCounts.add(value);
        }
        for (int value : lastWeekDayCounts) {
            lastCounts.add(value);
        }
        result.put("dayMinutes", days);
        result.put("lastWeekDayMinutes", lastDays);
        result.put("weekDayCounts", weekCounts);
        result.put("lastWeekDayCounts", lastCounts);
        result.put("lastLogDate", lastLogDate);
        result.put("projects", projects);
        result.put("tasks", taskPage);
        result.put("taskTotal", taskTotal);
        result.put("tasksHasMore", taskTotal > taskPage.size());
        result.put("taskCounts", workloadTaskCounts(member.tasks, today));
        result.put("taskCountsPublished", workloadTaskCounts(allPub, today));
        result.put("taskCountsUnpublished", workloadTaskCounts(allUnpub, today));
        result.put("ungroupedCounts", workloadTaskCounts(ungroupedTasks, today));
        result.put("weekLogs", weekLogPage);
        result.put("weekLogTotal", weekLogTotal);
        result.put("weekLogsHasMore", weekLogTotal > weekLogPage.size());
        result.put("lastWeekLogs", lastWeekLogPage);
        result.put("lastWeekLogTotal", lastWeekLogTotal);
        result.put("lastWeekLogsHasMore", lastWeekLogTotal > lastWeekLogPage.size());
        return result;
    }

    /** 成员工作项状态计数：与桌面端 taskCounts 同口径（未完成、分桶、逾期、阻塞、未填预估、最晚截止）。 */
    private Map<String, Object> workloadTaskCounts(List<Task> tasks, LocalDate today) {
        int open = 0, doing = 0, backlog = 0, ended = 0, overdue = 0, blocked = 0, unestimated = 0;
        String latestDue = "";
        for (Task task : tasks == null ? Collections.<Task>emptyList() : tasks) {
            String bucket = TaskCalc.statusBucket(task.getBoardColumn(), task.getProcessingRule());
            if ("done".equals(bucket) || Consts.COL_CANCELED.equals(task.getBoardColumn())) {
                continue;
            }
            open++;
            if ("doing".equals(bucket)) {
                doing++;
            } else if ("backlog".equals(bucket)) {
                backlog++;
            } else if ("ended".equals(bucket)) {
                ended++;
            }
            if (isOverdue(task, today)) {
                overdue++;
            }
            if (Boolean.TRUE.equals(task.getBlocked())) {
                blocked++;
            }
            if (task.getEstimateMinutes() == null || task.getEstimateMinutes() <= 0) {
                unestimated++;
            }
            if (task.getDueDate() != null) {
                String due = task.getDueDate().toString();
                if (due.compareTo(latestDue) > 0) {
                    latestDue = due;
                }
            }
        }
        Map<String, Object> counts = new LinkedHashMap<String, Object>();
        counts.put("open", open);
        counts.put("doing", doing);
        counts.put("backlog", backlog);
        counts.put("ended", ended);
        counts.put("overdue", overdue);
        counts.put("blocked", blocked);
        counts.put("unestimated", unestimated);
        counts.put("latestDue", latestDue);
        return counts;
    }

    private void sortLogsByDateDesc(List<Map<String, Object>> logs) {
        Collections.sort(logs, new Comparator<Map<String, Object>>() {
            @Override
            public int compare(Map<String, Object> a, Map<String, Object> b) {
                return String.valueOf(b.get("date")).compareTo(String.valueOf(a.get("date")));
            }
        });
    }

    private Map<String, Object> weekLogRow(TimeLog log, Map<String, Task> tasksById,
                                           Map<String, String> reqNames) {
        Task task = log.getTaskId() == null ? null : tasksById.get(log.getTaskId());
        Map<String, Object> row = new LinkedHashMap<String, Object>();
        row.put("id", log.getId() == null ? null : String.valueOf(log.getId()));
        row.put("date", log.getStartedAt().toLocalDate().toString());
        row.put("taskId", log.getTaskId());
        row.put("title", task == null ? "未关联工作项" : task.getTitle());
        String reqName = task == null || task.getReqId() == null ? null : reqNames.get(task.getReqId());
        row.put("reqName", reqName == null ? UNCATEGORIZED_NAME : reqName);
        row.put("reqId", reqName == null ? null : task.getReqId());
        row.put("minutes", minutes(log.getMinutes()));
        row.put("origin", log.getOrigin());
        return row;
    }

    private LinkedHashMap<String, MemberAccumulator> memberAccumulators(List<Task> openTasks,
                                                                       List<WorkspaceMember> workspaceMembers) {
        Map<String, WorkspaceMember> membersById = membersById(workspaceMembers);
        Map<String, String> userIdsByName = userIdsByName(workspaceMembers);
        LinkedHashMap<String, MemberAccumulator> result = new LinkedHashMap<String, MemberAccumulator>();
        for (Task task : openTasks) {
            String key;
            String name;
            String userId = null;
            if (hasText(task.getOwnerUserId())) {
                key = task.getOwnerUserId().trim();
                WorkspaceMember workspaceMember = membersById.get(key);
                name = workspaceMember == null ? ownerName(task, membersById) : workspaceMember.getDisplayName();
                if (!hasText(name)) {
                    name = key;
                }
                if (workspaceMember != null) {
                    userId = key;
                }
            } else if (hasText(task.getOwner())) {
                name = task.getOwner().trim();
                userId = userIdsByName.get(name);
                /* 历史文本负责人能解析到成员时并入该账号：否则同一人一半任务按ID、一半按名字，
                   成员负载出现两行，两行又各按账号统计一遍工时（移动端合并后翻倍） */
                key = userId == null ? name : userId;
            } else {
                key = UNASSIGNED_KEY;
                name = UNASSIGNED_NAME;
            }
            MemberAccumulator member = result.get(key);
            if (member == null) {
                member = new MemberAccumulator();
                member.key = key;
                member.name = name;
                member.userId = userId;
                result.put(key, member);
            } else if (member.userId == null) {
                member.userId = userId;
            }
            member.tasks.add(task);
            if (task.getDueDate() != null
                    && (member.latestDue == null || task.getDueDate().isAfter(member.latestDue))) {
                member.latestDue = task.getDueDate();
            }
        }
        return result;
    }

    /** 按「测试负责人」归集工作项：与负责人一样，账号优先、历史姓名唯一时才解析账号 */
    private LinkedHashMap<String, List<Task>> testTasksByMember(List<Task> tasks,
                                                                List<WorkspaceMember> workspaceMembers) {
        Map<String, String> userIdsByName = userIdsByName(workspaceMembers);
        LinkedHashMap<String, List<Task>> result = new LinkedHashMap<String, List<Task>>();
        for (Task task : tasks) {
            String key;
            if (hasText(task.getTestOwnerUserId())) {
                key = task.getTestOwnerUserId().trim();
            } else if (hasText(task.getTestOwner())) {
                String name = task.getTestOwner().trim();
                String resolved = userIdsByName.get(name);
                key = resolved == null ? name : resolved;
            } else {
                continue;
            }
            List<Task> list = result.get(key);
            if (list == null) {
                list = new ArrayList<Task>();
                result.put(key, list);
            }
            list.add(task);
        }
        return result;
    }

    /** 只有「待测试 / 测试中」有在手项的测试负责人才补进名册；已完成的不单独占一行 */
    private void includeTestMembers(LinkedHashMap<String, MemberAccumulator> accumulators,
                                    LinkedHashMap<String, List<Task>> testTasksByMember,
                                    List<WorkspaceMember> workspaceMembers) {
        Map<String, WorkspaceMember> membersById = membersById(workspaceMembers);
        for (Map.Entry<String, List<Task>> entry : testTasksByMember.entrySet()) {
            if (accumulators.containsKey(entry.getKey())) {
                continue;
            }
            boolean hasOpenTest = false;
            for (Task task : entry.getValue()) {
                String column = task.getBoardColumn();
                if (Consts.COL_TEST.equals(column) || Consts.COL_TESTING.equals(column)) {
                    hasOpenTest = true;
                    break;
                }
            }
            if (!hasOpenTest) {
                continue;
            }
            String key = entry.getKey();
            WorkspaceMember workspaceMember = membersById.get(key);
            MemberAccumulator member = new MemberAccumulator();
            member.key = key;
            member.name = workspaceMember != null && hasText(workspaceMember.getDisplayName())
                    ? workspaceMember.getDisplayName() : key;
            member.userId = workspaceMember == null ? null : key;
            accumulators.put(key, member);
        }
    }

    private void includeLoggedMembers(LinkedHashMap<String, MemberAccumulator> accumulators,
                                      List<TimeLog> logs, List<WorkspaceMember> workspaceMembers) {
        Map<String, WorkspaceMember> membersById = membersById(workspaceMembers);
        for (TimeLog log : logs) {
            if (log == null || !hasText(log.getUserId())) {
                continue;
            }
            String userId = log.getUserId().trim();
            WorkspaceMember workspaceMember = membersById.get(userId);
            if (workspaceMember == null || accumulators.containsKey(userId)) {
                continue;
            }
            MemberAccumulator member = new MemberAccumulator();
            member.key = userId;
            member.name = hasText(workspaceMember.getDisplayName()) ? workspaceMember.getDisplayName() : userId;
            member.userId = userId;
            accumulators.put(userId, member);
        }
    }

    private Map<String, Object> burndown(List<Task> tasks, LocalDate today) {
        int totalEstimateMinutes = sumEstimate(tasks);
        LocalDate first = today.minusDays(BURNDOWN_DAYS - 1L);
        List<Map<String, Object>> points = new ArrayList<Map<String, Object>>();
        for (int index = 0; index < BURNDOWN_DAYS; index++) {
            LocalDate date = first.plusDays(index);
            int completedActual = 0;
            for (Task task : tasks) {
                if (isDone(task) && task.getCompletedAt() != null && !date(task.getCompletedAt()).isAfter(date)) {
                    completedActual += actual(task);
                }
            }
            int remainingMinutes = Math.max(0, totalEstimateMinutes - completedActual);
            int idealMinutes = (int) Math.round(totalEstimateMinutes
                    * (double) (BURNDOWN_DAYS - 1 - index) / (BURNDOWN_DAYS - 1));
            Map<String, Object> point = new LinkedHashMap<String, Object>();
            point.put("date", date);
            point.put("remainingMinutes", remainingMinutes);
            point.put("idealMinutes", idealMinutes);
            points.add(point);
        }
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("totalEstimateMinutes", totalEstimateMinutes);
        result.put("remainingMinutes", points.get(points.size() - 1).get("remainingMinutes"));
        result.put("points", points);
        return result;
    }

    private Map<String, Object> velocity(List<Task> tasks, LocalDate today) {
        LocalDate currentWeek = mondayOf(today);
        List<Map<String, Object>> weeks = new ArrayList<Map<String, Object>>();
        int totalMinutes = 0;
        for (int index = VELOCITY_WEEKS - 1; index >= 0; index--) {
            LocalDate start = currentWeek.minusWeeks(index);
            List<Task> completed = completedBetween(tasks, start, start.plusWeeks(1));
            int completedMinutes = 0;
            for (Task task : completed) {
                completedMinutes += actual(task);
            }
            totalMinutes += completedMinutes;
            Map<String, Object> week = new LinkedHashMap<String, Object>();
            week.put("start", start);
            week.put("completedMinutes", completedMinutes);
            week.put("completedCount", completed.size());
            weeks.add(week);
        }
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("averageMinutes", (int) Math.round(totalMinutes / (double) VELOCITY_WEEKS));
        result.put("weeks", weeks);
        return result;
    }

    private Map<String, Object> flow(List<Task> tasks, LocalDate today) {
        LocalDate currentWeek = mondayOf(today);
        List<Map<String, Object>> weeks = new ArrayList<Map<String, Object>>();
        for (int index = FLOW_WEEKS - 1; index >= 0; index--) {
            LocalDate start = currentWeek.minusWeeks(index);
            LocalDate weekEnd = start.plusDays(WEEK_DAYS - 1L);
            int backlog = 0;
            int doing = 0;
            int done = 0;
            int ended = 0;
            for (Task task : tasks) {
                String state = flowState(task, weekEnd);
                if (state == null) {
                    continue;
                }
                if ("done".equals(state)) {
                    done++;
                } else if ("ended".equals(state)) {
                    ended++;
                } else if ("doing".equals(state)) {
                    doing++;
                } else {
                    backlog++;
                }
            }
            Map<String, Object> week = new LinkedHashMap<String, Object>();
            week.put("start", start);
            week.put("backlog", backlog);
            week.put("doing", doing);
            week.put("ended", ended);
            week.put("done", done);
            weeks.add(week);
        }
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("weeks", weeks);
        return result;
    }

    /** 某任务在周末时的累积流状态；尚未创建返回 null（与图表逐周快照同口径）。 */
    private String flowState(Task task, LocalDate weekEnd) {
        LocalDate created = date(task.getCreatedAt());
        if (created != null && created.isAfter(weekEnd)) {
            return null;
        }
        if (isDone(task) && (task.getCompletedAt() == null || !date(task.getCompletedAt()).isAfter(weekEnd))) {
            return "done";
        }
        /* 终态：取消所在周及之后不再计入未完成存量；更早的周仍按取消前所在列还原，
           否则取消一次会把历史每周的存量一起改掉。 */
        if (com.hourglass.common.Consts.COL_CANCELED.equals(task.getBoardColumn())) {
            LocalDate canceled = date(task.getCanceledAt());
            if (canceled != null && !canceled.isAfter(weekEnd)) {
                return null;
            }
            return com.hourglass.common.Consts.COL_BACKLOG.equals(task.getCancelFrom()) ? "backlog" : "doing";
        }
        /* 完成日晚于该周的任务沿用原口径计待处理；其余只有当前列状态，按处理规则归类 */
        String bucket = isDone(task) ? "backlog"
                : TaskCalc.statusBucket(task.getBoardColumn(), task.getProcessingRule());
        if ("ended".equals(bucket)) {
            return "ended";
        }
        if ("doing".equals(bucket)) {
            return "doing";
        }
        return "backlog";
    }

    /** 缺陷趋势：按周统计新增、关闭与周末存量，只看 item_type=bug 的任务。 */
    private Map<String, Object> defects(List<Task> tasks, LocalDate today) {
        LocalDate currentWeek = mondayOf(today);
        List<Map<String, Object>> weeks = new ArrayList<Map<String, Object>>();
        for (int index = DEFECT_WEEKS - 1; index >= 0; index--) {
            LocalDate start = currentWeek.minusWeeks(index);
            LocalDate end = start.plusDays(WEEK_DAYS - 1L);
            int opened = 0;
            int closed = 0;
            int open = 0;
            for (Task task : tasks) {
                if (!"bug".equals(task.getItemType())) {
                    continue;
                }
                /* 已取消缺陷不再视为未关闭存量：否则会永远挂在「未关闭」上 */
                if (com.hourglass.common.Consts.COL_CANCELED.equals(task.getBoardColumn())) {
                    continue;
                }
                LocalDate created = date(task.getCreatedAt());
                LocalDate completed = date(task.getCompletedAt());
                if (created != null && !created.isBefore(start) && !created.isAfter(end)) {
                    opened++;
                }
                if (completed != null && !completed.isBefore(start) && !completed.isAfter(end)) {
                    closed++;
                }
                if (created != null && !created.isAfter(end)
                        && (completed == null || completed.isAfter(end))) {
                    open++;
                }
            }
            Map<String, Object> week = new LinkedHashMap<String, Object>();
            week.put("start", start);
            week.put("opened", opened);
            week.put("closed", closed);
            week.put("open", open);
            weeks.add(week);
        }
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("openCount", weeks.get(weeks.size() - 1).get("open"));
        result.put("weeks", weeks);
        return result;
    }

    private Map<String, Object> delivery(List<Task> tasks) {
        List<Long> durations = new ArrayList<Long>();
        int lessThanOne = 0;
        int oneToThree = 0;
        int threeToSeven = 0;
        int moreThanSeven = 0;
        long totalDays = 0;
        for (Task task : tasks) {
            Long value = deliveryDays(task);
            if (value == null) {
                continue;
            }
            long days = value;
            durations.add(days);
            totalDays += days;
            String label = deliveryBucketLabel(days);
            if ("<1天".equals(label)) {
                lessThanOne++;
            } else if ("1-3天".equals(label)) {
                oneToThree++;
            } else if ("3-7天".equals(label)) {
                threeToSeven++;
            } else {
                moreThanSeven++;
            }
        }
        Collections.sort(durations);
        int count = durations.size();
        List<Map<String, Object>> buckets = new ArrayList<Map<String, Object>>();
        buckets.add(deliveryBucket("<1天", lessThanOne, count));
        buckets.add(deliveryBucket("1-3天", oneToThree, count));
        buckets.add(deliveryBucket("3-7天", threeToSeven, count));
        buckets.add(deliveryBucket(">7天", moreThanSeven, count));

        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("p50Days", percentile(durations, 0.50));
        result.put("p85Days", percentile(durations, 0.85));
        result.put("averageDays", count == 0 ? null : round1(totalDays / (double) count));
        result.put("buckets", buckets);
        return result;
    }

    private Map<String, Object> deliveryBucket(String label, int count, int total) {
        Map<String, Object> bucket = new LinkedHashMap<String, Object>();
        bucket.put("label", label);
        bucket.put("count", count);
        bucket.put("pct", total == 0 ? 0.0 : round1(count * (double) PERCENT / total));
        return bucket;
    }

    /** 交付周期天数：开始日期（空则创建日期）到完成日期；未完成或日期倒挂返回 null。 */
    private Long deliveryDays(Task task) {
        if (!isDone(task) || task.getCompletedAt() == null) {
            return null;
        }
        LocalDate start = task.getStartDate() != null ? task.getStartDate() : date(task.getCreatedAt());
        if (start == null) {
            return null;
        }
        long days = ChronoUnit.DAYS.between(start, date(task.getCompletedAt()));
        return days < 0 ? null : Long.valueOf(days);
    }

    private String deliveryBucketLabel(long days) {
        if (days < 1) {
            return "<1天";
        }
        if (days < 3) {
            return "1-3天";
        }
        if (days <= 7) {
            return "3-7天";
        }
        return ">7天";
    }

    private void sortByCompletedDesc(List<Task> tasks) {
        Collections.sort(tasks, new Comparator<Task>() {
            @Override
            public int compare(Task a, Task b) {
                LocalDateTime left = a.getCompletedAt();
                LocalDateTime right = b.getCompletedAt();
                if (left == null && right == null) {
                    return a.getId().compareTo(b.getId());
                }
                if (left == null) {
                    return 1;
                }
                if (right == null) {
                    return -1;
                }
                int c = right.compareTo(left);
                /* 同一时刻按 id 升序收口：跨项目合并下钻要求全序一致，否则翻页会重行/漏行 */
                return c != 0 ? c : a.getId().compareTo(b.getId());
            }
        });
    }

    private void sortByCreatedDesc(List<Task> tasks) {
        Collections.sort(tasks, new Comparator<Task>() {
            @Override
            public int compare(Task a, Task b) {
                LocalDateTime left = a.getCreatedAt();
                LocalDateTime right = b.getCreatedAt();
                if (left == null && right == null) {
                    return a.getId().compareTo(b.getId());
                }
                if (left == null) {
                    return 1;
                }
                if (right == null) {
                    return -1;
                }
                int c = right.compareTo(left);
                return c != 0 ? c : a.getId().compareTo(b.getId());
            }
        });
    }

    private LocalDate requiredDate(String value, String name) {
        if (!hasText(value)) {
            throw AppException.badRequest("缺少 " + name);
        }
        try {
            return LocalDate.parse(value.trim());
        } catch (java.time.format.DateTimeParseException ex) {
            throw AppException.badRequest(name + " 需为 yyyy-MM-dd");
        }
    }

    private LocalDate optionalDate(String value, String name) {
        if (!hasText(value)) {
            return null;
        }
        try {
            return LocalDate.parse(value.trim());
        } catch (java.time.format.DateTimeParseException ex) {
            throw AppException.badRequest(name + " 需为 yyyy-MM-dd");
        }
    }

    private Long percentile(List<Long> sorted, double quantile) {
        if (sorted.isEmpty()) {
            return null;
        }
        int rank = (int) Math.ceil(quantile * sorted.size());
        return sorted.get(Math.max(0, Math.min(sorted.size() - 1, rank - 1)));
    }

    private List<Map<String, Object>> weekly(List<Task> tasks, LocalDate today) {
        LocalDate currentWeek = mondayOf(today);
        List<Map<String, Object>> weeks = new ArrayList<Map<String, Object>>();
        for (int index = PROJECT_WEEKS - 1; index >= 0; index--) {
            LocalDate start = currentWeek.minusWeeks(index);
            LocalDate before = start.plusWeeks(1);
            int created = 0;
            int completed = 0;
            for (Task task : tasks) {
                LocalDate createdAt = date(task.getCreatedAt());
                if (createdAt != null && !createdAt.isBefore(start) && createdAt.isBefore(before)) {
                    created++;
                }
                if (isDone(task) && task.getCompletedAt() != null
                        && !date(task.getCompletedAt()).isBefore(start) && date(task.getCompletedAt()).isBefore(before)) {
                    completed++;
                }
            }
            Map<String, Object> week = new LinkedHashMap<String, Object>();
            week.put("start", start);
            week.put("created", created);
            week.put("completed", completed);
            weeks.add(week);
        }
        return weeks;
    }

    private List<Map<String, Object>> epics(List<Task> tasks) {
        List<Map<String, Object>> result = new ArrayList<Map<String, Object>>();
        for (Task epic : tasks) {
            if (!"epic".equals(epic.getItemType())) {
                continue;
            }
            int total = 0;
            int done = 0;
            for (Task child : tasks) {
                if (epic.getId() != null && epic.getId().equals(child.getEpicId())) {
                    total++;
                    if (isDone(child)) {
                        done++;
                    }
                }
            }
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("id", epic.getId());
            item.put("title", epic.getTitle());
            item.put("total", total);
            item.put("done", done);
            item.put("progressPct", percent(done, total));
            result.add(item);
        }
        return result;
    }

    private Snapshot load(String workspaceId, LocalDate logFrom, LocalDate logBefore, String userId) {
        Snapshot snapshot = new Snapshot();
        Set<String> hiddenReqs = projectAccess.hiddenProjectIds(workspaceId, userId);
        List<Task> tasks = new ArrayList<Task>();
        for (Task task : emptyIfNull(taskMapper.selectAll(workspaceId))) {
            if (task.getDeletedAt() != null) {
                continue;
            }
            /* 终态「已取消」不进管理端快照：在册任务、负载、按项目/史诗的进度都只看在走的工作项 */
            if (com.hourglass.common.Consts.COL_CANCELED.equals(task.getBoardColumn())) {
                continue;
            }
            if (task.getReqId() == null || !hiddenReqs.contains(task.getReqId())) {
                tasks.add(task);
            }
        }
        snapshot.tasks = tasks;
        if (publications != null) {
            publications.enrichTasks(workspaceId, tasks);
        }
        List<Requirement> requirements = new ArrayList<Requirement>();
        for (Requirement requirement : emptyIfNull(requirementMapper.selectAll(workspaceId))) {
            if (!hiddenReqs.contains(requirement.getId())) {
                requirements.add(requirement);
            }
        }
        snapshot.requirements = requirements;
        snapshot.members = emptyIfNull(memberMapper.selectByWorkspace(workspaceId));
        Set<String> visibleTaskIds = new HashSet<String>();
        for (Task task : tasks) {
            if (task.getId() != null) {
                visibleTaskIds.add(task.getId());
            }
        }
        List<TimeLog> allLogs = logFrom == null ? Collections.<TimeLog>emptyList()
                : emptyIfNull(timeLogMapper.selectByWorkspaceBetween(workspaceId,
                logFrom.atStartOfDay(), logBefore.atStartOfDay()));
        List<TimeLog> visibleLogs = new ArrayList<TimeLog>();
        for (TimeLog log : allLogs) {
            if (log == null) {
                continue;
            }
            if (log.getTaskId() == null || visibleTaskIds.contains(log.getTaskId())) {
                visibleLogs.add(log);
            }
        }
        snapshot.logs = visibleLogs;
        Map<String, TimeAgg> actualByTask = new HashMap<String, TimeAgg>();
        for (TimeAgg aggregate : emptyIfNull(timeLogMapper.sumStageByTaskByWorkspace(workspaceId))) {
            if (aggregate != null && aggregate.getTaskId() != null) {
                actualByTask.put(aggregate.getTaskId(), aggregate);
            }
        }
        for (Task task : snapshot.tasks) {
            TimeAgg aggregate = actualByTask.get(task.getId());
            task.setTotalMinutes(aggregate == null ? 0 : minutes(aggregate.getTotalMinutes()));
            task.setTestMinutes(aggregate == null ? 0 : minutes(aggregate.getTestMinutes()));
        }
        return snapshot;
    }

    private DisplayFilter displayFilter(String reqId, String roleTitle, String companyName) {
        return displayFilter(reqId, roleTitle, companyName, null, null);
    }

    private DisplayFilter displayFilter(String reqId, String roleTitle, String companyName, String versionId) {
        return displayFilter(reqId, roleTitle, companyName, versionId, null);
    }

    private DisplayFilter displayFilter(String reqId, String roleTitle, String companyName, String versionId,
                                        String department) {
        DisplayFilter filter = new DisplayFilter();
        filter.reqId = trimmed(reqId);
        filter.roleUnset = UNSET_FILTER.equals(trimmed(roleTitle));
        filter.companyUnset = UNSET_FILTER.equals(trimmed(companyName));
        filter.departmentUnset = UNSET_FILTER.equals(trimmed(department));
        filter.roleTitle = filterValue(roleTitle, 32, "roleTitle");
        filter.companyName = filterValue(companyName, 64, "companyName");
        filter.department = filterValue(department, 32, "department");
        filter.versionId = filterValue(versionId, 32, "versionId");
        return filter;
    }

    /** 报表按版本筛选需要任务侧绑定；未注入时保留调用方已挂好的数据（单测）。 */
    private void enrichVersions(String workspaceId, List<Task> tasks) {
        if (versionTaskMapper != null) {
            versionTaskMapper.enrichTasks(workspaceId, tasks);
        }
    }

    /** 项目需求一次取回后给工作项补「关联需求」标题，避免清单逐条查库。 */
    private void enrichDemandTitles(String workspaceId, String reqId, List<Task> tasks) {
        if (demandMapper == null || tasks.isEmpty()) {
            return;
        }
        boolean anyDemand = false;
        for (Task task : tasks) {
            if (hasText(task.getDemandId())) {
                anyDemand = true;
                break;
            }
        }
        if (!anyDemand) {
            return;
        }
        Map<String, String> titles = new HashMap<String, String>();
        for (Demand demand : emptyIfNull(demandMapper.selectByReq(workspaceId, reqId))) {
            if (demand != null && hasText(demand.getId())) {
                titles.put(demand.getId(), demand.getTitle());
            }
        }
        /* 存量跨项目关联（sql/106 口径 7）：需求不在本项目范围内，
           按空间批量补齐标题，避免驾驶舱只剩「关联需求」占位；只读，不改任何关联 */
        List<String> missing = new ArrayList<String>();
        for (Task task : tasks) {
            String demandId = hasText(task.getDemandId()) ? task.getDemandId().trim() : null;
            if (demandId != null && task.getDemandTitle() == null && !titles.containsKey(demandId)
                    && !missing.contains(demandId)) {
                missing.add(demandId);
            }
        }
        if (!missing.isEmpty()) {
            for (Demand demand : emptyIfNull(demandMapper.selectByIds(workspaceId, missing))) {
                if (demand != null && hasText(demand.getId())) {
                    titles.put(demand.getId(), demand.getTitle());
                }
            }
            log.debug("跨项目关联需求标题回填：project={} 需求数={}", reqId, missing.size());
        }
        for (Task task : tasks) {
            if (hasText(task.getDemandId()) && task.getDemandTitle() == null) {
                task.setDemandTitle(titles.get(task.getDemandId().trim()));
            }
        }
    }

    private String filterValue(String value, int maxLength, String name) {
        String normalized = trimmed(value);
        if (normalized != null && normalized.startsWith("__label__:")) normalized = normalized.substring(10);
        if (normalized != null && normalized.codePointCount(0, normalized.length()) > maxLength) {
            throw AppException.badRequest(name + " 最多 " + maxLength + " 个字符");
        }
        return normalized;
    }

    private String trimmed(String value) {
        return hasText(value) ? value.trim() : null;
    }

    private List<Requirement> scopedRequirements(Snapshot snapshot, String reqId) {
        return reqId == null ? snapshot.requirements
                : Collections.singletonList(requireProject(snapshot.requirements, reqId));
    }

    /** 只读取经过原有可见性裁剪/requireProject 验证的项目，每个项目一次，不按任务查库。 */
    private RoleContext roleContext(String workspaceId, List<Requirement> requirements,
                                    List<WorkspaceMember> members) {
        RoleContext context = new RoleContext();
        context.members = membersById(members);
        context.userIdsByName = userIdsByName(members);
        for (Requirement requirement : requirements) {
            Map<String, ProjectMemberRole> byUser = new HashMap<String, ProjectMemberRole>();
            if (roleMapper != null) {
                for (ProjectMemberRole role : emptyIfNull(roleMapper.selectByProject(workspaceId, requirement.getId()))) {
                    if (role != null && hasText(role.getUserId())) {
                        byUser.put(role.getUserId().trim(), role);
                    }
                }
            }
            context.projects.put(requirement.getId(), byUser);
        }
        return context;
    }

    private String taskOwnerId(Task task, RoleContext context) {
        return hasText(task.getOwnerUserId()) ? task.getOwnerUserId().trim()
                : context.userIdsByName.get(trimmed(task.getOwner()));
    }

    private String memberUserId(MemberAccumulator member, RoleContext context) {
        if (member.userId != null) {
            return member.userId;
        }
        return member.tasks.isEmpty() ? null : taskOwnerId(member.tasks.get(0), context);
    }

    private MemberLabels memberLabels(RoleContext context, String reqId, String userId) {
        MemberLabels labels = new MemberLabels();
        labels.userId = userId;
        WorkspaceMember member = context.members.get(userId);
        labels.companyName = member == null ? null : trimmed(member.getCompanyName());
        labels.department = member == null ? null : trimmed(member.getDepartment());
        labels.jobTitle = member == null ? null : trimmed(member.getJobTitle());
        Map<String, ProjectMemberRole> project = context.projects.get(reqId);
        ProjectMemberRole role = project == null ? null : project.get(userId);
        labels.effectiveRoleTitle = MemberLabelRules.effectiveRole(
                role == null ? null : role.getRoleTitle(), labels.jobTitle);
        if (role != null) {
            for (String secondary : emptyIfNull(role.getSecondaryRoleTitles())) {
                String title = trimmed(secondary);
                if (title != null && !labels.secondaryRoleTitles.contains(title)) {
                    labels.secondaryRoleTitles.add(title);
                }
            }
        }
        return labels;
    }

    private Set<String> roleTitles(MemberLabels labels) {
        Set<String> titles = new LinkedHashSet<String>();
        if (labels.effectiveRoleTitle != null) {
            titles.add(labels.effectiveRoleTitle);
        }
        titles.addAll(labels.secondaryRoleTitles);
        return titles;
    }

    private List<Task> filterTasks(List<Task> tasks, RoleContext roles, DisplayFilter filter) {
        if (!filter.hasMemberFilter() && filter.versionId == null) {
            return tasks;
        }
        List<Task> result = new ArrayList<Task>();
        for (Task task : tasks) {
            if (filter.versionId != null && !task.getVersionIds().contains(filter.versionId)) {
                continue;
            }
            if (!filter.hasMemberFilter()) {
                result.add(task);
                continue;
            }
            MemberLabels labels = memberLabels(roles, task.getReqId(), taskOwnerId(task, roles));
            Set<String> titles = roleTitles(labels);
            boolean roleMatches = filter.roleTitle == null || (filter.roleUnset
                    ? titles.isEmpty() : titles.contains(filter.roleTitle));
            boolean companyMatches = filter.companyName == null || (filter.companyUnset
                    ? labels.companyName == null : filter.companyName.equals(labels.companyName));
            if (roleMatches && companyMatches && matchesDepartment(labels, filter)) {
                result.add(task);
            }
        }
        return result;
    }

    private List<TimeLog> logsForTasks(List<TimeLog> logs, List<Task> tasks) {
        Set<String> ids = taskIds(tasks);
        List<TimeLog> result = new ArrayList<TimeLog>();
        for (TimeLog log : logs) {
            // 无关联工作项无法确定项目/负责人；仅无筛选的原口径保留这些计时。
            if (log != null && log.getTaskId() != null && ids.contains(log.getTaskId())) {
                result.add(log);
            }
        }
        return result;
    }

    private Map<String, Object> filterOptions(List<Task> tasks, RoleContext roles) {
        Set<String> titles = new LinkedHashSet<String>();
        Set<String> companies = new LinkedHashSet<String>();
        Set<String> departments = new LinkedHashSet<String>();
        Map<String, String> versions = new LinkedHashMap<String, String>();
        for (Task task : tasks) {
            addFilterOptions(memberLabels(roles, task.getReqId(), taskOwnerId(task, roles)), titles, companies,
                    departments);
            for (int index = 0; index < task.getVersionIds().size(); index++) {
                String id = task.getVersionIds().get(index);
                if (id == null || id.trim().isEmpty()) {
                    continue;
                }
                String name = index < task.getVersionNames().size() ? task.getVersionNames().get(index) : id;
                if (!versions.containsKey(id)) {
                    versions.put(id, name == null || name.trim().isEmpty() ? id : name);
                }
            }
        }
        List<Map<String, Object>> versionOptions = new ArrayList<Map<String, Object>>();
        for (Map.Entry<String, String> entry : versions.entrySet()) {
            Map<String, Object> option = new LinkedHashMap<String, Object>();
            option.put("id", entry.getKey());
            option.put("name", entry.getValue());
            versionOptions.add(option);
        }
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("roleTitles", sorted(titles));
        result.put("companyNames", sorted(companies));
        result.put("departmentNames", sorted(departments));
        result.put("versions", versionOptions);
        return result;
    }

    private void addFilterOptions(MemberLabels labels, Set<String> titles, Set<String> companies,
                                  Set<String> departments) {
        Set<String> memberTitles = roleTitles(labels);
        if (memberTitles.isEmpty()) {
            titles.add(UNSET_FILTER);
        } else {
            for (String title : memberTitles) titles.add(labelFilterOption(title));
        }
        companies.add(labels.companyName == null ? UNSET_FILTER : labelFilterOption(labels.companyName));
        departments.add(labels.department == null ? UNSET_FILTER : labelFilterOption(labels.department));
    }

    private String labelFilterOption(String value) {
        return value != null && (UNSET_FILTER.equals(value) || value.startsWith("__label__:"))
                ? "__label__:" + value : value;
    }

    private List<String> sorted(Set<String> values) {
        List<String> result = new ArrayList<String>(values);
        Collections.sort(result);
        return result;
    }

    private void putFilterMetadata(Map<String, Object> result, Map<String, Object> options, DisplayFilter filter) {
        Map<String, Object> scope = new LinkedHashMap<String, Object>();
        scope.put("reqId", filter.reqId);
        scope.put("roleTitle", filter.roleUnset ? UNSET_FILTER : labelFilterOption(filter.roleTitle));
        scope.put("companyName", filter.companyUnset ? UNSET_FILTER : labelFilterOption(filter.companyName));
        scope.put("department", filter.departmentUnset ? UNSET_FILTER : labelFilterOption(filter.department));
        scope.put("versionId", filter.versionId);
        result.put("filterOptions", options);
        result.put("scope", scope);
    }

    private void putMemberLabels(Map<String, Object> row, MemberLabels labels) {
        row.put("userId", labels.userId);
        row.put("companyName", labels.companyName);
        row.put("department", labels.department);
        row.put("jobTitle", labels.jobTitle);
        row.put("effectiveRoleTitle", labels.effectiveRoleTitle);
        row.put("secondaryRoleTitles", labels.secondaryRoleTitles);
    }

    @SuppressWarnings("unchecked")
    private void putWorkloadLabels(Map<String, Object> row, MemberAccumulator member, List<Task> testTasks,
                                    RoleContext roles, String reqId, List<TimeLog> logs, Map<String, Task> tasksById) {
        String userId = memberUserId(member, roles);
        // 跨项目没有单一有效主角色：保留空间职能，项目职能通过 roleTitles 与项目行展示。
        MemberLabels labels = memberLabels(roles, reqId, userId);
        putMemberLabels(row, labels);
        Set<String> projectIds = new LinkedHashSet<String>();
        for (Task task : member.tasks) {
            projectIds.add(task.getReqId());
        }
        for (Task task : testTasks) {
            projectIds.add(task.getReqId());
        }
        for (TimeLog log : logs) {
            if (userId != null && userId.equals(log.getUserId())) {
                Task task = tasksById.get(log.getTaskId());
                projectIds.add(task == null ? null : task.getReqId());
            }
        }
        Set<String> titles = new LinkedHashSet<String>();
        Set<String> secondary = new LinkedHashSet<String>();
        for (String projectId : projectIds) {
            MemberLabels projectLabels = memberLabels(roles, projectId, userId);
            titles.addAll(roleTitles(projectLabels));
            secondary.addAll(projectLabels.secondaryRoleTitles);
        }
        /* 没有任何参与项目（或项目未设角色）时回落空间岗位，否则名册里会显示成「未设角色」 */
        if (titles.isEmpty() && labels.effectiveRoleTitle != null) {
            titles.add(labels.effectiveRoleTitle);
        }
        row.put("roleTitles", sorted(titles));
        row.put("secondaryRoleTitles", sorted(secondary));
        for (Map<String, Object> project : (List<Map<String, Object>>) row.get("projects")) {
            MemberLabels projectLabels = memberLabels(roles, (String) project.get("reqId"), userId);
            project.put("effectiveRoleTitle", projectLabels.effectiveRoleTitle);
            project.put("secondaryRoleTitles", projectLabels.secondaryRoleTitles);
            project.put("roleTitles", sorted(roleTitles(projectLabels)));
        }
    }

    private Requirement requireProject(List<Requirement> requirements, String reqId) {
        for (Requirement requirement : requirements) {
            if (requirement.getId() != null && requirement.getId().equals(reqId)) {
                return requirement;
            }
        }
        throw AppException.notFound("项目不存在或不属于当前空间");
    }

    private List<Task> tasksForReq(List<Task> tasks, String reqId) {
        List<Task> result = new ArrayList<Task>();
        for (Task task : tasks) {
            if (reqId == null ? task.getReqId() == null : reqId.equals(task.getReqId())) {
                result.add(task);
            }
        }
        return result;
    }

    private List<Task> openTasks(List<Task> tasks) {
        List<Task> result = new ArrayList<Task>();
        for (Task task : tasks) {
            /* 终态「已取消」不占在手工作量：既不排负载，也不进成员剩余工时 */
            if (com.hourglass.common.Consts.COL_CANCELED.equals(task.getBoardColumn())) {
                continue;
            }
            if (!isDone(task)) {
                result.add(task);
            }
        }
        return result;
    }

    private Counts countTasks(List<Task> tasks, LocalDate today) {
        Counts counts = new Counts();
        for (Task task : tasks) {
            /* 终态退出完成率分母与全部未完成桶，也不计逾期 / 阻塞 */
            if (com.hourglass.common.Consts.COL_CANCELED.equals(task.getBoardColumn())) {
                continue;
            }
            counts.total++;
            if (isDone(task)) {
                counts.done++;
            } else {
                String bucket = TaskCalc.statusBucket(task.getBoardColumn(), task.getProcessingRule());
                if ("ended".equals(bucket)) {
                    counts.ended++;
                } else if ("doing".equals(bucket)) {
                    counts.doing++;
                } else {
                    counts.backlog++;
                }
                if (isOverdue(task, today)) {
                    counts.overdue++;
                }
                if (Boolean.TRUE.equals(task.getBlocked())) {
                    counts.blocked++;
                }
            }
        }
        return counts;
    }

    private Map<String, Object> countsMap(Counts counts) {
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("backlog", counts.backlog);
        result.put("doing", counts.doing);
        result.put("ended", counts.ended);
        result.put("done", counts.done);
        result.put("overdue", counts.overdue);
        result.put("blocked", counts.blocked);
        return result;
    }

    private List<Task> completedBetween(List<Task> tasks, LocalDate from, LocalDate before) {
        List<Task> result = new ArrayList<Task>();
        for (Task task : tasks) {
            if (isDone(task) && task.getCompletedAt() != null
                    && !date(task.getCompletedAt()).isBefore(from) && date(task.getCompletedAt()).isBefore(before)) {
                result.add(task);
            }
        }
        return result;
    }

    private LocalDate lastCompletedAt(List<Task> tasks) {
        LocalDate latest = null;
        for (Task task : tasks) {
            if (isDone(task) && task.getCompletedAt() != null
                    && (latest == null || date(task.getCompletedAt()).isAfter(latest))) {
                latest = date(task.getCompletedAt());
            }
        }
        return latest;
    }

    private int stagnantDays(List<Task> tasks, LocalDate lastCompletedAt, LocalDate today) {
        if (tasks.isEmpty()) {
            return 0;
        }
        LocalDate baseline = lastCompletedAt;
        if (baseline == null) {
            for (Task task : tasks) {
                LocalDate created = date(task.getCreatedAt());
                if (created != null && (baseline == null || created.isBefore(baseline))) {
                    baseline = created;
                }
            }
        }
        if (baseline == null) {
            return 0;
        }
        return (int) Math.max(0, ChronoUnit.DAYS.between(baseline, today));
    }

    private LocalDate minStartDate(List<Task> tasks) {
        LocalDate result = null;
        for (Task task : tasks) {
            if (task.getStartDate() != null && (result == null || task.getStartDate().isBefore(result))) {
                result = task.getStartDate();
            }
        }
        return result;
    }

    private LocalDate maxDueDate(List<Task> tasks) {
        LocalDate result = null;
        for (Task task : tasks) {
            if (task.getDueDate() != null && (result == null || task.getDueDate().isAfter(result))) {
                result = task.getDueDate();
            }
        }
        return result;
    }

    private int averageProgress(List<Task> tasks) {
        if (tasks.isEmpty()) {
            return 0;
        }
        int total = 0;
        for (Task task : tasks) {
            total += Math.max(0, Math.min(PERCENT, TaskCalc.progressOf(task)));
        }
        return (int) Math.round(total * 1.0 / tasks.size());
    }

    /** 项目级与模块级共用的工时 / 进度口径，保证两边数字可以直接对账 */
    private Map<String, Object> metricTotals(List<Task> tasks) {
        int completedEstimate = 0;
        int completedActual = 0;
        for (Task task : tasks) {
            if (isDone(task)) {
                completedEstimate += Math.max(0, minutes(task.getEstimateMinutes()));
                completedActual += actual(task);
            }
        }
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        int actual = sumActual(tasks);
        int test = sumTest(tasks);
        result.put("estimateMinutes", sumEstimate(tasks));
        result.put("actualMinutes", actual);
        result.put("devMinutes", Math.max(0, actual - test));
        result.put("testMinutes", test);
        result.put("remainingMinutes", sumRemaining(tasks));
        result.put("progressPct", averageProgress(tasks));
        result.put("deviationPct", completedEstimate == 0 ? null
                : round1((completedActual - completedEstimate) * (double) PERCENT / completedEstimate));
        return result;
    }

    private Map<String, Object> bucketMetrics(List<Task> tasks, LocalDate today) {
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("total", tasks.size());
        result.putAll(metricTotals(tasks));
        result.putAll(countsMap(countTasks(tasks, today)));
        return result;
    }

    private int sumEstimate(List<Task> tasks) {
        int result = 0;
        for (Task task : tasks) {
            result += Math.max(0, task.getEstimateMinutes() == null ? 0 : task.getEstimateMinutes());
        }
        return result;
    }

    private int sumActual(List<Task> tasks) {
        int result = 0;
        for (Task task : tasks) {
            result += actual(task);
        }
        return result;
    }

    /** 测试工时合计不超过累计工时，避免脏数据让拆分为负 */
    private int sumTest(List<Task> tasks) {
        int result = 0;
        for (Task task : tasks) {
            result += Math.min(actual(task), Math.max(0, minutes(task.getTestMinutes())));
        }
        return result;
    }

    private int sumRemaining(List<Task> tasks) {
        return remaining(openTasks(tasks));
    }

    private int remaining(List<Task> tasks) {
        int result = 0;
        for (Task task : tasks) {
            result += remaining(task);
        }
        return result;
    }

    private int remaining(Task task) {
        int estimate = task.getEstimateMinutes() == null ? 0 : Math.max(0, task.getEstimateMinutes());
        return Math.max(0, estimate - actual(task));
    }

    /** 测试剩余：只算「待测试 / 测试中」的测试预估扣掉已结算的测试窗口工时，未填按 0 计。 */
    private int testRemaining(List<Task> testTasks) {
        int result = 0;
        if (testTasks == null) {
            return result;
        }
        for (Task task : testTasks) {
            if (Consts.COL_TEST.equals(task.getBoardColumn()) || Consts.COL_TESTING.equals(task.getBoardColumn())) {
                result += testRemaining(task);
            }
        }
        return result;
    }

    private int testRemaining(Task task) {
        int estimate = task.getTestEstimateMinutes() == null ? 0 : Math.max(0, task.getTestEstimateMinutes());
        int tested = Math.max(0, minutes(task.getTestMinutes()));
        return Math.max(0, estimate - Math.min(tested, estimate));
    }

    /** 容量窗口按成员全部在手任务（负责 + 待测试 / 测试中）的最晚截止日折算。 */
    private LocalDate latestDueFor(LocalDate ownerDue, List<Task> testTasks) {
        LocalDate latest = ownerDue;
        if (testTasks == null) {
            return latest;
        }
        for (Task task : testTasks) {
            if (!Consts.COL_TEST.equals(task.getBoardColumn()) && !Consts.COL_TESTING.equals(task.getBoardColumn())) {
                continue;
            }
            LocalDate due = task.getDueDate();
            if (due != null && (latest == null || due.isAfter(latest))) {
                latest = due;
            }
        }
        return latest;
    }

    private MemberProject projectGroup(LinkedHashMap<String, MemberProject> groups, String reqId,
                                       Map<String, String> reqNames) {
        String key = reqId == null ? "" : reqId;
        MemberProject group = groups.get(key);
        if (group == null) {
            group = new MemberProject();
            group.reqId = reqId;
            group.name = reqNames.containsKey(reqId) ? reqNames.get(reqId) : UNCATEGORIZED_NAME;
            groups.put(key, group);
        }
        return group;
    }

    private int actual(Task task) {
        return minutes(task.getTotalMinutes());
    }

    /** 区间规范化：任一缺失即视为不按区间统计（桌面端口径）；起终点反了自动交换；超长时从终点往前截断 */
    private LocalDate[] normalizeRange(LocalDate from, LocalDate to) {
        if (from == null || to == null) {
            return null;
        }
        LocalDate start = from;
        LocalDate end = to;
        if (start.isAfter(end)) {
            LocalDate swap = start;
            start = end;
            end = swap;
        }
        if (end.minusDays(MAX_RANGE_DAYS - 1L).isAfter(start)) {
            start = end.minusDays(MAX_RANGE_DAYS - 1L);
        }
        return new LocalDate[]{start, end};
    }

    /** 成员在区间内的实际计时（snapshot.logs 已按项目可见性裁剪） */
    private int minutesInRange(String userId, List<TimeLog> logs, LocalDate from, LocalDate to) {
        if (userId == null) {
            return 0;
        }
        int result = 0;
        for (TimeLog log : logs) {
            if (log == null || !userId.equals(log.getUserId()) || log.getStartedAt() == null) {
                continue;
            }
            LocalDate date = log.getStartedAt().toLocalDate();
            if (!date.isBefore(from) && !date.isAfter(to)) {
                result += minutes(log.getMinutes());
            }
        }
        return result;
    }

    /** 区间内的真实工作日数（扣除法定节假日、计入调休上班日），负载容量与「区间已计」提示共用 */
    private int countWorkdays(LocalDate from, LocalDate to) {
        return WorkCalendar.workdaysBetween(from, to);
    }

    /**
     * 容量窗口与调整后的容量。
     *
     * <p>基准按周一至周五；调整后扣除窗口内的法定节假日、并计入调休上班日。
     * 扣减原因按假期逐条返回，成员与项目视图直接展示，避免只看到一个变小的容量数。
     */
    private CapacityPlan capacityPlan(LocalDate latestDue, LocalDate today, int dailyMinutes) {
        WorkCalendar.Window window = WorkCalendar.window(today, latestDue, DEFAULT_WORKDAYS, maxWorkdays);
        CapacityPlan plan = new CapacityPlan();
        plan.windowStart = window.from;
        plan.windowEnd = window.to;
        plan.baseWorkdays = window.baseWorkdays;
        plan.workdays = window.workdays;
        plan.holidayWorkdays = window.holidayWorkdays;
        plan.makeupWorkdays = window.makeupWorkdays;
        plan.dailyMinutes = dailyMinutes;
        plan.baseMinutes = window.baseWorkdays * dailyMinutes;
        plan.adjustedMinutes = window.workdays * dailyMinutes;
        plan.adjustments = new ArrayList<Map<String, Object>>();
        for (WorkCalendar.Adjustment adjustment : window.adjustments) {
            Map<String, Object> row = new LinkedHashMap<String, Object>();
            row.put("type", adjustment.type);
            row.put("name", adjustment.name);
            row.put("from", adjustment.from.toString());
            row.put("to", adjustment.to.toString());
            row.put("workdays", adjustment.workdays);
            row.put("minutes", adjustment.workdays * dailyMinutes
                    * ("holiday".equals(adjustment.type) ? -1 : 1));
            plan.adjustments.add(row);
        }
        return plan;
    }

    private void putCapacity(Map<String, Object> target, CapacityPlan plan, int loadRemainingMinutes) {
        target.put("workdays", plan.workdays);
        target.put("capacityMinutes", plan.adjustedMinutes);
        target.put("capacityMinutesPerDay", plan.dailyMinutes);
        target.put("baseWorkdays", plan.baseWorkdays);
        target.put("baseCapacityMinutes", plan.baseMinutes);
        target.put("holidayWorkdays", plan.holidayWorkdays);
        target.put("holidayMinutes", plan.holidayWorkdays * plan.dailyMinutes);
        target.put("makeupWorkdays", plan.makeupWorkdays);
        target.put("makeupMinutes", plan.makeupWorkdays * plan.dailyMinutes);
        target.put("capacityGapMinutes", plan.adjustedMinutes - loadRemainingMinutes);
        target.put("capacityWindowStart", plan.windowStart.toString());
        target.put("capacityWindowEnd", plan.windowEnd.toString());
        target.put("capacityAdjustments", plan.adjustments);
    }

    private int loadPct(int remainingMinutes, int capacityMinutes) {
        return capacityMinutes <= 0 ? 0
                : (int) Math.round(remainingMinutes * (double) PERCENT / capacityMinutes);
    }

    /** 负载容量按成员自己的计时设置（每天最多计入几小时）折算，未设置或测试环境按默认 8h */
    private int dailyCapacityMinutes(String userId, Map<String, AppUser> users) {
        AppUser user = userId == null ? null : users.get(userId);
        Integer maxHours = user == null ? null : user.getWorkMaxHours();
        if (maxHours == null) {
            return DAILY_CAPACITY_MINUTES;
        }
        return Math.max(60, Math.min(24 * 60, maxHours * 60));
    }

    /** 只取当前空间成员的账号设置，一次批量查询；未注入时返回空表，全部按默认容量 */
    private Map<String, AppUser> workloadUsers(List<WorkspaceMember> members) {
        if (userMapper == null) {
            return Collections.emptyMap();
        }
        List<String> ids = new ArrayList<String>();
        for (WorkspaceMember member : members) {
            if (member != null && hasText(member.getUserId())) {
                ids.add(member.getUserId());
            }
        }
        if (ids.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<String, AppUser> result = new HashMap<String, AppUser>();
        for (AppUser user : emptyIfNull(userMapper.selectByIds(ids))) {
            if (user != null && hasText(user.getId())) {
                result.put(user.getId(), user);
            }
        }
        return result;
    }

    /** 系统管理员账号（app_user.role=admin）不占成员负载行；空间管理员是业务成员，照常展示 */
    private boolean isSystemAdmin(AppUser user) {
        return user != null && "admin".equalsIgnoreCase(trimmed(user.getRole()));
    }

    private void removeSystemAdmins(LinkedHashMap<String, MemberAccumulator> accumulators,
                                    Map<String, AppUser> users) {
        for (Map.Entry<String, AppUser> entry : users.entrySet()) {
            if (isSystemAdmin(entry.getValue())) {
                accumulators.remove(entry.getKey());
            }
        }
    }

    /** 名册不按“有没有工作”收口：除系统管理员外，空间成员都占一行，未填预估 / 没有在途项也展示 */
    private void includeWorkspaceMembers(LinkedHashMap<String, MemberAccumulator> accumulators,
                                         List<WorkspaceMember> workspaceMembers,
                                         Map<String, AppUser> users, RoleContext roles, DisplayFilter filter) {
        for (WorkspaceMember workspaceMember : workspaceMembers) {
            if (workspaceMember == null || !hasText(workspaceMember.getUserId())) {
                continue;
            }
            String userId = workspaceMember.getUserId().trim();
            if (accumulators.containsKey(userId) || isSystemAdmin(users.get(userId))) {
                continue;
            }
            if (filter.hasMemberFilter() && !matchesMemberFilter(roles, filter, userId)) {
                continue;
            }
            MemberAccumulator member = new MemberAccumulator();
            member.key = userId;
            member.userId = userId;
            member.name = hasText(workspaceMember.getDisplayName())
                    ? workspaceMember.getDisplayName() : userId;
            accumulators.put(userId, member);
        }
    }

    private boolean matchesMemberFilter(RoleContext roles, DisplayFilter filter, String userId) {
        MemberLabels labels = memberLabels(roles, filter.reqId, userId);
        Set<String> titles = roleTitles(labels);
        boolean roleMatches = filter.roleTitle == null || (filter.roleUnset
                ? titles.isEmpty() : titles.contains(filter.roleTitle));
        boolean companyMatches = filter.companyName == null || (filter.companyUnset
                ? labels.companyName == null : filter.companyName.equals(labels.companyName));
        return roleMatches && companyMatches && matchesDepartment(labels, filter);
    }

    private boolean matchesDepartment(MemberLabels labels, DisplayFilter filter) {
        return filter.department == null || (filter.departmentUnset
                ? labels.department == null : filter.department.equals(labels.department));
    }

    private int actualMinutes(String userId, Set<String> taskIds, List<TimeLog> logs) {
        if (userId == null) {
            return 0;
        }
        int result = 0;
        for (TimeLog log : logs) {
            if (log != null && userId.equals(log.getUserId()) && taskIds.contains(log.getTaskId())) {
                result += minutes(log.getMinutes());
            }
        }
        return result;
    }

    private int sumLogs(List<TimeLog> logs) {
        int result = 0;
        for (TimeLog log : logs) {
            if (log != null) {
                result += minutes(log.getMinutes());
            }
        }
        return result;
    }

    /* 计时按开始日期归窗：[from, before)。与 load() 的查询窗口配合做「近 7 天 / 前 7 天」拆分 */
    private List<TimeLog> logsBetween(List<TimeLog> logs, LocalDate from, LocalDate before) {
        List<TimeLog> result = new ArrayList<TimeLog>();
        for (TimeLog log : logs) {
            if (log == null || log.getStartedAt() == null) {
                continue;
            }
            LocalDate day = log.getStartedAt().toLocalDate();
            if (!day.isBefore(from) && day.isBefore(before)) {
                result.add(log);
            }
        }
        return result;
    }

    private Set<String> taskIds(List<Task> tasks) {
        Set<String> result = new LinkedHashSet<String>();
        for (Task task : tasks) {
            result.add(task.getId());
        }
        return result;
    }

    private List<Map<String, Object>> taskMaps(List<Task> tasks, Map<String, String> reqNames) {
        List<Map<String, Object>> result = new ArrayList<Map<String, Object>>();
        for (Task task : tasks) {
            result.add(taskMap(task, reqNames));
        }
        return result;
    }

    private Map<String, Object> taskMap(Task task, Map<String, String> reqNames) {
        Map<String, Object> item = new LinkedHashMap<String, Object>();
        item.put("id", task.getId());
        item.put("workspaceId", task.getWorkspaceId());
        item.put("title", task.getTitle());
        item.put("description", task.getDescription());
        item.put("priority", task.getPriority());
        item.put("owner", task.getOwner());
        item.put("ownerUserId", task.getOwnerUserId());
        item.put("categoryId", task.getCategoryId());
        item.put("boardColumn", task.getBoardColumn());
        item.put("processingRule", task.getProcessingRule());
        item.put("startDate", task.getStartDate());
        item.put("dueDate", task.getDueDate());
        item.put("reqId", task.getReqId());
        String reqName = reqNames.get(task.getReqId());
        item.put("reqName", reqName == null ? UNCATEGORIZED_NAME : reqName);
        item.put("progress", task.getProgress());
        item.put("estimateMinutes", task.getEstimateMinutes());
        item.put("testEstimateMinutes", task.getTestEstimateMinutes());
        int taskActual = actual(task);
        int taskTest = Math.min(taskActual, Math.max(0, minutes(task.getTestMinutes())));
        item.put("totalMinutes", taskActual);
        item.put("devMinutes", Math.max(0, taskActual - taskTest));
        item.put("testMinutes", taskTest);
        item.put("completedAt", task.getCompletedAt());
        item.put("createdAt", task.getCreatedAt());
        item.put("updatedAt", task.getUpdatedAt());
        item.put("blocked", Boolean.TRUE.equals(task.getBlocked()));
        item.put("blockedReason", task.getBlockedReason());
        item.put("blockedByTaskId", task.getBlockedByTaskId());
        item.put("itemType", task.getItemType());
        item.put("itemNo", task.getItemNo());
        item.put("epicId", task.getEpicId());
        item.put("demandId", task.getDemandId());
        item.put("demandTitle", task.getDemandTitle());
        item.put("severity", task.getSeverity());
        item.put("versionIds", task.getVersionIds());
        item.put("versionNames", task.getVersionNames());
        item.put("isMilestone", task.getIsMilestone());
        item.put("note", task.getNote());
        /* 发布事实：与管理页各表行的「已发布」徽标同源 */
        item.put("publishedAt", task.getPublishedAt());
        item.put("everPublished", task.getEverPublished());
        item.put("publicationState", task.getPublicationState());
        item.put("publicationTargets", task.getPublicationTargets());
        item.put("manualPublished", task.getManualPublished());
        item.put("manualPublishedAt", task.getManualPublishedAt());
        return item;
    }

    /** 与管理页徽标同源：正式发布事实派生或人工补录都算已发布 */
    private static boolean published(Task task) {
        if (task == null) {
            return false;
        }
        if (task.getPublishedAt() != null || Boolean.TRUE.equals(task.getEverPublished())
                || Boolean.TRUE.equals(task.getManualPublished())) {
            return true;
        }
        String state = task.getPublicationState();
        if (state != null && !"unpublished".equals(state)) {
            return true;
        }
        List<String> targets = task.getPublicationTargets();
        return targets != null && !targets.isEmpty();
    }

    private static List<Task> filterByPublication(List<Task> tasks, String pubState) {
        boolean wantPublished = "published".equals(pubState);
        if (!wantPublished && !"unpublished".equals(pubState)) {
            return tasks;
        }
        List<Task> kept = new ArrayList<Task>();
        for (Task task : tasks) {
            if (published(task) == wantPublished) {
                kept.add(task);
            }
        }
        return kept;
    }

    private static List<InvestmentTaskRow> filterTaskRowsByPublication(List<InvestmentTaskRow> rows, String pubState) {
        boolean wantPublished = "published".equals(pubState);
        if (!wantPublished && !"unpublished".equals(pubState)) {
            return rows;
        }
        List<InvestmentTaskRow> kept = new ArrayList<InvestmentTaskRow>();
        for (InvestmentTaskRow row : rows) {
            if (published(row.task) == wantPublished) {
                kept.add(row);
            }
        }
        return kept;
    }

    private Map<String, String> requirementNames(List<Requirement> requirements) {        Map<String, String> result = new LinkedHashMap<String, String>();
        for (Requirement requirement : requirements) {
            result.put(requirement.getId(), requirement.getName());
        }
        return result;
    }

    private Map<String, WorkspaceMember> membersById(List<WorkspaceMember> members) {
        Map<String, WorkspaceMember> result = new HashMap<String, WorkspaceMember>();
        for (WorkspaceMember member : members) {
            if (member != null && member.getUserId() != null) {
                result.put(member.getUserId(), member);
            }
        }
        return result;
    }

    private Map<String, String> userIdsByName(List<WorkspaceMember> members) {
        Map<String, String> result = new HashMap<String, String>();
        Set<String> ambiguous = new HashSet<String>();
        for (WorkspaceMember member : members) {
            if (member != null && hasText(member.getDisplayName()) && hasText(member.getUserId())) {
                String name = member.getDisplayName().trim();
                String previous = result.putIfAbsent(name, member.getUserId());
                if (previous != null && !previous.equals(member.getUserId())) ambiguous.add(name);
            }
        }
        // 历史纯文本负责人只有姓名唯一时才解析账号，不能把同名工作量归给首人。
        for (String name : ambiguous) result.remove(name);
        return result;
    }

    private String memberDisplayName(List<WorkspaceMember> members, String userId) {
        if (!hasText(userId)) {
            return null;
        }
        for (WorkspaceMember member : members) {
            if (member != null && userId.equals(member.getUserId())) {
                return hasText(member.getDisplayName()) ? member.getDisplayName() : userId;
            }
        }
        return userId;
    }

    private String ownerName(Task task, Map<String, WorkspaceMember> membersById) {
        if (hasText(task.getOwnerUserId())) {
            WorkspaceMember member = membersById.get(task.getOwnerUserId().trim());
            if (member != null && hasText(member.getDisplayName())) {
                return member.getDisplayName();
            }
        }
        return task.getOwner();
    }

    private String nudgeBody(Task task, LocalDate today) {
        List<String> reasons = new ArrayList<String>();
        if (isOverdue(task, today)) {
            reasons.add("任务已逾期，截止日期：" + task.getDueDate());
        }
        if (Boolean.TRUE.equals(task.getBlocked())) {
            reasons.add(hasText(task.getBlockedReason())
                    ? "阻塞原因：" + task.getBlockedReason().trim() : "任务当前处于阻塞状态");
        }
        if (reasons.isEmpty()) {
            reasons.add("请及时处理并更新任务进展");
        }
        return String.join("；", reasons) + "。";
    }

    /**
     * 风险清单排序：sort=due 按截止日（默认升序）、其余按紧迫度（默认降序），sortDir 可切换方向。
     * 截止日为空始终靠后，同日按紧迫度降序，再按 id 兜底。
     */
    private void sortRiskTasks(List<Task> tasks, String kind, String sort, String sortDir, LocalDate today) {
        if (tasks == null || tasks.size() < 2) {
            return;
        }
        String s = sort == null ? "" : sort.trim();
        String d = sortDir == null ? "" : sortDir.trim();
        boolean dueSort = "due".equals(s);
        boolean desc = dueSort ? "desc".equalsIgnoreCase(d) : !"asc".equalsIgnoreCase(d);
        if (dueSort) {
            Collections.sort(tasks, riskDueComparator(kind, today, desc));
        } else if (desc) {
            Collections.sort(tasks, new Comparator<Task>() {
                @Override
                public int compare(Task left, Task right) {
                    return Integer.compare(riskSeverity(right, kind, today), riskSeverity(left, kind, today));
                }
            });
        } else {
            Collections.sort(tasks, new Comparator<Task>() {
                @Override
                public int compare(Task left, Task right) {
                    return Integer.compare(riskSeverity(left, kind, today), riskSeverity(right, kind, today));
                }
            });
        }
    }

    /** 风险清单「按截止日期排序」：无截止日始终靠后；同日按紧迫度降序，再按 id（与前端原口径一致） */
    private Comparator<Task> riskDueComparator(final String kind, final LocalDate today, final boolean desc) {
        return new Comparator<Task>() {
            @Override
            public int compare(Task left, Task right) {
                boolean leftMissing = left.getDueDate() == null;
                boolean rightMissing = right.getDueDate() == null;
                if (leftMissing != rightMissing) {
                    return leftMissing ? 1 : -1;
                }
                if (!leftMissing) {
                    int due = left.getDueDate().compareTo(right.getDueDate());
                    if (due != 0) {
                        return desc ? -due : due;
                    }
                }
                int severity = Integer.compare(riskSeverity(right, kind, today), riskSeverity(left, kind, today));
                if (severity != 0) {
                    return severity;
                }
                return compareNullable(left.getId(), right.getId());
            }
        };
    }

    private int riskSeverity(Task task, String kind, LocalDate today) {
        if ("overdue".equals(kind)) {
            return task.getDueDate() == null ? 1
                    : (int) Math.max(1, ChronoUnit.DAYS.between(task.getDueDate(), today));
        }
        if ("stagnant".equals(kind)) {
            LocalDate updated = updatedDate(task);
            return updated == null ? 0 : Math.max(0, (int) ChronoUnit.DAYS.between(updated, today));
        }
        return 1;
    }

    /** 右侧「今天先做」：逾期优先、越久越靠前，再补阻塞与停滞；只给阅读顺序，不改变任何状态 */
    private List<Map<String, Object>> riskTodayTop(Map<String, List<Task>> filteredLists,
                                                   Map<String, String> reqNames, final LocalDate today) {
        final Map<String, Integer> rank = new HashMap<String, Integer>();
        rank.put("overdue", 0);
        rank.put("blocked", 1);
        rank.put("stagnant", 2);
        List<Map<String, Object>> candidates = new ArrayList<Map<String, Object>>();
        for (final String kind : new String[]{"overdue", "blocked", "stagnant"}) {
            List<Task> source = filteredLists.get(kind);
            if (source == null || source.isEmpty()) {
                continue;
            }
            List<Task> sorted = new ArrayList<Task>(source);
            Collections.sort(sorted, new Comparator<Task>() {
                @Override
                public int compare(Task left, Task right) {
                    int sev = Integer.compare(riskSeverity(right, kind, today), riskSeverity(left, kind, today));
                    return sev != 0 ? sev : compareNullable(left.getId(), right.getId());
                }
            });
            for (Task task : sorted) {
                Map<String, Object> row = new LinkedHashMap<String, Object>();
                row.put("kind", kind);
                row.put("sev", riskSeverity(task, kind, today));
                row.put("task", taskMap(task, reqNames));
                candidates.add(row);
            }
        }
        Collections.sort(candidates, new Comparator<Map<String, Object>>() {
            @Override
            public int compare(Map<String, Object> left, Map<String, Object> right) {
                int r = Integer.compare(rank.get(String.valueOf(left.get("kind"))),
                        rank.get(String.valueOf(right.get("kind"))));
                if (r != 0) {
                    return r;
                }
                return Integer.compare(((Integer) right.get("sev")), (Integer) left.get("sev"));
            }
        });
        List<Map<String, Object>> top = new ArrayList<Map<String, Object>>();
        Set<String> seen = new HashSet<String>();
        for (Map<String, Object> row : candidates) {
            Object task = row.get("task");
            String id = String.valueOf(task instanceof Map ? ((Map<?, ?>) task).get("id") : task);
            if (!seen.add(id)) {
                continue;
            }
            top.add(row);
            if (top.size() >= 3) {
                break;
            }
        }
        return top;
    }

    private Comparator<Task> severityDateComparator() {
        return new Comparator<Task>() {
            @Override
            public int compare(Task left, Task right) {
                int severity = Integer.compare(priorityRank(left.getPriority()), priorityRank(right.getPriority()));
                if (severity != 0) {
                    return severity;
                }
                int due = compareNullable(left.getDueDate(), right.getDueDate());
                if (due != 0) {
                    return due;
                }
                int updated = compareNullable(updatedDate(left), updatedDate(right));
                return updated != 0 ? updated : compareNullable(left.getId(), right.getId());
            }
        };
    }

    private int priorityRank(String priority) {
        if ("P0".equals(priority)) {
            return 0;
        }
        if ("P1".equals(priority)) {
            return 1;
        }
        if ("P2".equals(priority)) {
            return 2;
        }
        if ("P3".equals(priority)) {
            return 3;
        }
        return 4;
    }

    private LocalDate updatedDate(Task task) {
        return date(task.getUpdatedAt());
    }

    private boolean isOverdue(Task task, LocalDate today) {
        /* 「执行结束」列不计逾期，与看板 / 列表 / 统计 SQL 同一口径 */
        return !isDone(task) && !"ended".equals(task.getProcessingRule())
                && task.getDueDate() != null && task.getDueDate().isBefore(today);
    }

    private boolean isStagnant(Task task, LocalDate today) {
        LocalDate updated = updatedDate(task);
        return updated != null && ChronoUnit.DAYS.between(updated, today) >= STAGNANT_DAYS;
    }

    private boolean isDone(Task task) {
        return Consts.COL_DONE.equals(task.getBoardColumn());
    }

    private int percent(int value, int total) {
        return total == 0 ? 0 : (int) Math.round(value * (double) PERCENT / total);
    }

    private double round1(double value) {
        return Math.round(value * 10.0) / 10.0;
    }

    private LocalDate mondayOf(LocalDate date) {
        return date.minusDays(date.getDayOfWeek().getValue() - DayOfWeek.MONDAY.getValue());
    }

    private LocalDate today() {
        return LocalDate.now(clock);
    }

    private LocalDate date(LocalDateTime value) {
        return value == null ? null : value.toLocalDate();
    }

    private int minutes(Integer value) {
        return value == null ? 0 : Math.max(0, value);
    }

    private String safe(String value) {
        return value == null ? "" : value;
    }

    private boolean hasText(String value) {
        return value != null && !value.trim().isEmpty();
    }

    private <T> int compareNullable(Comparable<T> left, T right) {
        if (left == null && right == null) {
            return 0;
        }
        if (left == null) {
            return 1;
        }
        if (right == null) {
            return -1;
        }
        return left.compareTo(right);
    }

    private <T> List<T> emptyIfNull(List<T> values) {
        return values == null ? Collections.<T>emptyList() : values;
    }

    private static class DisplayFilter {
        private String reqId;
        private String roleTitle;
        private String companyName;
        private String department;
        private String versionId;
        private boolean roleUnset;
        private boolean companyUnset;
        private boolean departmentUnset;
        /** 圈人筛选：null 表示不限；非空时只保留 memberKey 命中的投入 */
        private Set<String> memberKeys;

        private boolean hasMemberFilter() {
            return roleTitle != null || companyName != null || department != null
                    || (memberKeys != null && !memberKeys.isEmpty());
        }
    }

    private static class InvestmentContext {
        private LocalDate from;
        private LocalDate to;
        private DisplayFilter filter;
        private Map<String, String> reqNames;
        private List<InvestmentItem> items;
        private Map<String, Object> options;
    }

    /** 一条实际计时或一条预估：实际按计时人 / 计时日，预估按负责人 / 计划开始日。 */
    private static class InvestmentItem {
        private Task task;
        private boolean actual;
        private LocalDate date;
        private int minutes;
        private int estimateMinutes;
        private boolean test;
        private String memberKey;
        private String memberName;
        private String companyKey;
        private String companyName;
        private String departmentName;
        private String roleKey;
        private String roleName;
        private String positionKey;
        private String positionName;
        private Set<String> roleFilterTitles;
    }

    private static class InvestBucket {
        private final String key;
        private final String name;
        private final Set<String> memberKeys = new LinkedHashSet<String>();
        private final Set<String> projectIds = new LinkedHashSet<String>();
        private final Set<String> taskIds = new LinkedHashSet<String>();
        private final Set<String> companyNames = new LinkedHashSet<String>();
        private final Set<String> roleNames = new LinkedHashSet<String>();
        private int estimateMinutes;
        private int actualMinutes;
        private int testMinutes;

        private InvestBucket(String key, String name) {
            this.key = key;
            this.name = name;
        }

        private void add(InvestmentItem item) {
            if (item.task.getId() != null) {
                taskIds.add(item.task.getId());
            }
            projectIds.add(item.task.getReqId());
            /* 未指派的预估仍计入工时，但不是一个"人"，不能抬高去重人力 */
            if (!UNASSIGNED_MEMBER_KEY.equals(item.memberKey)) {
                memberKeys.add(item.memberKey);
            }
            if (item.companyName != null) {
                companyNames.add(item.companyName);
            }
            if (item.roleName != null) {
                roleNames.add(item.roleName);
            }
            if (item.actual) {
                actualMinutes += item.minutes;
                if (item.test) {
                    testMinutes += item.minutes;
                }
            } else {
                estimateMinutes += item.estimateMinutes;
            }
        }

        private Map<String, Object> toMap() {
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("key", key);
            item.put("name", name);
            item.put("users", memberKeys.size());
            item.put("projects", projectIds.size());
            item.put("tasks", taskIds.size());
            item.put("estimateMinutes", estimateMinutes);
            item.put("actualMinutes", actualMinutes);
            item.put("devMinutes", Math.max(0, actualMinutes - testMinutes));
            item.put("testMinutes", testMinutes);
            return item;
        }
    }

    private static class InvestmentTaskRow {
        private final Task task;
        private int estimateMinutes;
        private int actualMinutes;
        private int testMinutes;

        private InvestmentTaskRow(Task task) {
            this.task = task;
        }
    }

    private static class RoleContext {
        private Map<String, WorkspaceMember> members;
        private Map<String, String> userIdsByName;
        private final Map<String, Map<String, ProjectMemberRole>> projects =
                new HashMap<String, Map<String, ProjectMemberRole>>();
    }

    private static class MemberLabels {
        private String userId;
        private String companyName;
        private String department;
        private String jobTitle;
        private String effectiveRoleTitle;
        private final List<String> secondaryRoleTitles = new ArrayList<String>();
    }

    private static class BlockedHistory {
        private final Set<String> touched = new HashSet<String>();
        private final Map<String, Boolean> stateBefore = new HashMap<String, Boolean>();
    }

    private static class Snapshot {
        private List<Task> tasks;
        private List<Requirement> requirements;
        private List<WorkspaceMember> members;
        private List<TimeLog> logs;
    }

    private static class Counts {
        private int total;
        private int backlog;
        private int doing;
        private int ended;
        private int done;
        private int overdue;
        private int blocked;
    }

    private static class MemberAccumulator {
        private String key;
        private String name;
        private String userId;
        private LocalDate latestDue;
        private final List<Task> tasks = new ArrayList<Task>();
    }

    private static class MemberProject {
        private String reqId;
        private String name;
        private int remainingMinutes;
        private int taskCount;
        private int testTaskCount;
        private int testRemainingMinutes;
    }

    /** 一次成员容量折算的结果；调整原因保留为可序列化的行，直接给前端做说明。 */
    private static class CapacityPlan {
        private LocalDate windowStart;
        private LocalDate windowEnd;
        private int baseWorkdays;
        private int workdays;
        private int holidayWorkdays;
        private int makeupWorkdays;
        private int dailyMinutes;
        private int baseMinutes;
        private int adjustedMinutes;
        private List<Map<String, Object>> adjustments;
    }
}

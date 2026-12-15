package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.AppLimits;
import com.hourglass.common.Ids;
import com.hourglass.dto.BoardQuery;
import com.hourglass.dto.GanttDepRequest;
import com.hourglass.dto.GanttLoadResponse;
import com.hourglass.dto.GanttQuery;
import com.hourglass.dto.GanttResponse;
import com.hourglass.dto.GanttShareResponse;
import com.hourglass.dto.PublicGanttTask;
import com.hourglass.dto.TaskDependencyView;
import com.hourglass.dto.UserWeekRow;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.GanttShare;
import com.hourglass.entity.Task;
import com.hourglass.entity.TaskBaseline;
import com.hourglass.entity.TaskDependency;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.GanttShareMapper;
import com.hourglass.mapper.TaskBaselineMapper;
import com.hourglass.mapper.TaskDependencyMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TimeLogMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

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
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 甘特图数据服务（V1.4）。
 *
 * 口径与看板保持一致：筛选条件在 SQL 层复刻 TaskQueryService.match()，扩展字段只为本页任务补齐。
 * 这里只负责三件事：稳定分页、依赖图校验、基线与分享。
 */
@Service
public class GanttService {

    private static final int DEFAULT_LIMIT = 100;
    private static final int MAX_LIMIT = 100;
    private static final int BASELINE_DEFAULT_LIMIT = 100;
    private static final int BASELINE_MAX_LIMIT = 500;
    private static final int MAX_DEPS = 5000;
    /** 未排期列表单次最多返回多少条（首屏与「加载更多」共用同一上限） */
    private static final int UNSCHEDULED_LIMIT = 100;
    /** 负载面板一次最多统计多少条排期任务 */
    private static final int LOAD_MAX_TASKS = 20000;
    /** 每人每周容量：5 个工作日 × 8 小时 */
    private static final int WEEK_CAPACITY_MINUTES = 5 * 8 * 60;
    /** 公开分享链接有效期（天）；默认 30，可由 app.share.default-days 覆盖 */
    @Value("${app.share.default-days:" + AppLimits.SHARE_DEFAULT_DAYS + "}")
    private int shareDaysDefault = AppLimits.SHARE_DEFAULT_DAYS;
    /** 平台设置里的分享默认天数优先；脱离 Spring 的单测未注入时退回字段默认值 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlatformSettings platformSettings;

    private int shareDays() {
        return platformSettings == null
                ? shareDaysDefault
                : platformSettings.getInt(PlatformSettingKey.SHARE_DEFAULT_DAYS);
    }

    private final TaskQueryService taskService;
    private final TaskMapper taskMapper;
    private final TaskDependencyMapper dependencyMapper;
    private final TaskBaselineMapper baselineMapper;
    private final GanttShareMapper shareMapper;
    private final TimeLogMapper timeLogMapper;
    private final UserMapper userMapper;
    private final WorkspaceMapper workspaceMapper;
    private final ProjectAccessService projectAccess;
    private final PriorityService priorityService;
    private final ActivityService activityService;

    public GanttService(TaskQueryService taskService, TaskMapper taskMapper,
                        TaskDependencyMapper dependencyMapper, TaskBaselineMapper baselineMapper,
                        GanttShareMapper shareMapper, TimeLogMapper timeLogMapper,
                        UserMapper userMapper, WorkspaceMapper workspaceMapper,
                        ProjectAccessService projectAccess, PriorityService priorityService,
                        ActivityService activityService) {
        this.taskService = taskService;
        this.taskMapper = taskMapper;
        this.dependencyMapper = dependencyMapper;
        this.baselineMapper = baselineMapper;
        this.shareMapper = shareMapper;
        this.timeLogMapper = timeLogMapper;
        this.userMapper = userMapper;
        this.workspaceMapper = workspaceMapper;
        this.projectAccess = projectAccess;
        this.priorityService = priorityService;
        this.activityService = activityService;
    }

    /* ==================== 任务分页 ==================== */

    public GanttResponse gantt(String workspaceId, String userId, BoardQuery query,
                               LocalDate from, LocalDate to,
                               boolean includeDone, int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = limit <= 0 ? DEFAULT_LIMIT : Math.min(limit, MAX_LIMIT);
        GanttQuery gq = GanttQuery.from(query, LocalDate.now(), from, to, includeDone);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        gq.setViewerId(viewerId);

        GanttResponse resp = new GanttResponse();
        int total = taskMapper.countGantt(workspaceId, gq);
        resp.setTotal(total);
        resp.setOffset(safeOffset);
        resp.setLimit(safeLimit);
        List<Task> items = new ArrayList<Task>();
        if (safeOffset < total) {
            items = taskMapper.selectGantt(workspaceId, gq, safeOffset, safeLimit);
            /* 只为本页任务补扩展字段，不再全空间聚合 */
            taskService.mergeGanttExtras(workspaceId, items);
        }
        resp.setItems(items);
        resp.setHasMore(safeOffset + items.size() < total);
        /* 依赖 / 基线按当前页任务裁剪返回，避免整空间全量下发；前端逐页合并去重 */
        List<String> pageIds = new ArrayList<String>(items.size());
        for (Task t : items) {
            pageIds.add(t.getId());
        }
        if (!pageIds.isEmpty()) {
            resp.setDeps(dependencyMapper.selectVisibleByWorkspaceForTasks(workspaceId, viewerId, pageIds));
            resp.setBaseline(baselineMapForTasks(workspaceId, viewerId, pageIds));
        }
        resp.setBaselineAt(baselineMapper.selectCapturedAt(workspaceId));
        /* 未排期 / 计数只随第一页返回 */
        if (safeOffset == 0) {
            resp.setUnscheduledCount(taskMapper.countGanttUnscheduled(workspaceId, gq));
            List<Task> unscheduled = taskMapper.selectGanttUnscheduled(workspaceId, gq, UNSCHEDULED_LIMIT);
            taskService.mergeGanttExtras(workspaceId, unscheduled);
            resp.setUnscheduled(unscheduled);
        }
        return resp;
    }

    /** 未排期列表续页：首屏由 /api/gantt 一并返回，此接口供「加载更多」使用 */
    public com.hourglass.dto.PageResult<Task> unscheduled(
            String workspaceId, String userId, BoardQuery query, LocalDate from, LocalDate to,
            boolean includeDone, int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = limit <= 0 ? DEFAULT_LIMIT : Math.min(limit, MAX_LIMIT);
        GanttQuery gq = GanttQuery.from(query, LocalDate.now(), from, to, includeDone);
        gq.setViewerId(projectAccess.viewerScope(workspaceId, userId));
        int total = taskMapper.countGanttUnscheduled(workspaceId, gq);
        List<Task> items = total <= safeOffset ? new ArrayList<Task>()
                : taskMapper.selectGanttUnscheduledPage(workspaceId, gq, safeOffset, safeLimit);
        taskService.mergeGanttExtras(workspaceId, items);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    private LocalDate effectiveStart(Task t) {
        LocalDate s = t.getStartDate() != null ? t.getStartDate() : t.getDueDate();
        LocalDate e = t.getDueDate() != null ? t.getDueDate() : t.getStartDate();
        return (s != null && e != null && s.isAfter(e)) ? e : s;
    }

    private LocalDate effectiveEnd(Task t) {
        LocalDate s = t.getStartDate() != null ? t.getStartDate() : t.getDueDate();
        LocalDate e = t.getDueDate() != null ? t.getDueDate() : t.getStartDate();
        return (s != null && e != null && s.isAfter(e)) ? s : e;
    }

    /* ==================== 依赖 ==================== */

    public List<TaskDependency> deps(String workspaceId, String userId) {
        return dependencyMapper.selectVisibleByWorkspace(workspaceId,
                projectAccess.viewerScope(workspaceId, userId));
    }

    /** 依赖列表分页：对账 / 影响链等需要完整依赖时逐页拉取 */
    public com.hourglass.dto.PageResult<TaskDependency> depsPage(String workspaceId, String userId,
                                                                 int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = limit <= 0 ? DEFAULT_LIMIT : Math.min(limit, MAX_LIMIT);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        int total = dependencyMapper.countVisibleByWorkspace(workspaceId, viewerId);
        List<TaskDependency> items = safeOffset >= total ? new ArrayList<TaskDependency>()
                : dependencyMapper.selectVisibleByWorkspacePage(workspaceId, viewerId, safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    /**
     * 任务详情用：只返回与当前任务直接相连的依赖，并带出两端任务摘要。
     * 仍按项目可见范围过滤，避免通过依赖关系泄露隐藏项目里的任务标题。
     */
    public List<TaskDependencyView> taskDependencies(String workspaceId, String userId, String taskId) {
        Task current = taskMapper.selectById(taskId);
        if (current == null || current.getDeletedAt() != null
                || !workspaceId.equals(current.getWorkspaceId())) {
            throw AppException.notFound("工作项不存在或已被删除：" + taskId);
        }
        projectAccess.assertViewTask(workspaceId, userId, current);
        List<TaskDependency> edges = dependencyMapper.selectVisibleByTask(workspaceId, taskId,
                projectAccess.viewerScope(workspaceId, userId));
        Map<String, Task> tasks = new HashMap<String, Task>();
        tasks.put(current.getId(), current);
        List<TaskDependencyView> out = new ArrayList<TaskDependencyView>(edges.size());
        for (TaskDependency edge : edges) {
            Task from = taskOf(workspaceId, tasks, edge.getFromTaskId());
            Task to = taskOf(workspaceId, tasks, edge.getToTaskId());
            if (from == null || to == null) {
                continue;
            }
            TaskDependencyView view = new TaskDependencyView();
            view.setId(edge.getId());
            view.setDepType(edge.getDepType());
            view.setLagDays(edge.getLagDays());
            view.setFrom(TaskDependencyView.ref(from));
            view.setTo(TaskDependencyView.ref(to));
            view.setEditable(projectAccess.canWrite(workspaceId, userId, from.getReqId())
                    && projectAccess.canWrite(workspaceId, userId, to.getReqId()));
            out.add(view);
        }
        return out;
    }

    private Task taskOf(String workspaceId, Map<String, Task> cache, String taskId) {
        if (cache.containsKey(taskId)) {
            return cache.get(taskId);
        }
        Task task = taskMapper.selectById(taskId);
        if (task == null || task.getDeletedAt() != null || !workspaceId.equals(task.getWorkspaceId())) {
            task = null;
        }
        cache.put(taskId, task);
        return task;
    }

    @Transactional
    public TaskDependency createDep(String workspaceId, String userId, GanttDepRequest req) {
        String from = req.getFromTaskId();
        String to = req.getToTaskId();
        if (from == null || to == null || from.equals(to)) {
            throw AppException.badRequest("依赖的两端必须是两个不同任务");
        }
        Task a = taskMapper.selectById(from);
        Task b = taskMapper.selectById(to);
        if (a == null || b == null || a.getDeletedAt() != null || b.getDeletedAt() != null
                || !workspaceId.equals(a.getWorkspaceId()) || !workspaceId.equals(b.getWorkspaceId())) {
            throw AppException.badRequest("依赖任务不存在或不属于当前空间");
        }
        /* 依赖两端都必须可写：项目只读成员不能新增连线 */
        projectAccess.assertWrite(workspaceId, userId, a.getReqId());
        projectAccess.assertWrite(workspaceId, userId, b.getReqId());
        if (dependencyMapper.countByWorkspace(workspaceId) >= MAX_DEPS) {
            throw AppException.badRequest("依赖数量已达上限（" + MAX_DEPS + "），请先清理");
        }
        if (dependencyMapper.countEdge(from, to) > 0) {
            throw AppException.badRequest("这两个任务之间已经存在依赖");
        }
        assertNoCycle(workspaceId, from, to);

        TaskDependency dep = new TaskDependency();
        dep.setId(Ids.gen("D"));
        dep.setWorkspaceId(workspaceId);
        dep.setFromTaskId(from);
        dep.setToTaskId(to);
        String depType = req.getDepType() == null ? "FS" : req.getDepType();
        if (!"FS".equals(depType) && !"SS".equals(depType) && !"FF".equals(depType) && !"SF".equals(depType)) {
            throw AppException.badRequest("依赖类型不合法：" + depType);
        }
        dep.setDepType(depType);
        dep.setLagDays(req.getLagDays() == null ? 0 : req.getLagDays());
        dependencyMapper.insert(dep);
        activityService.logConfig(workspaceId, "新增任务依赖：" + taskLabel(a) + " → " + taskLabel(b)
                + "（" + depTypeLabel(dep.getDepType()) + "，" + lagLabel(dep.getLagDays()) + "）");
        return dependencyMapper.selectById(dep.getId());
    }

    @Transactional
    public TaskDependency updateDep(String workspaceId, String userId, String id, GanttDepRequest req) {
        TaskDependency dep = dependencyMapper.selectById(id);
        if (dep == null || !workspaceId.equals(dep.getWorkspaceId())) {
            throw AppException.notFound("依赖不存在：" + id);
        }
        assertDepWritable(workspaceId, userId, dep);
        String type = req.getDepType() == null ? dep.getDepType() : req.getDepType();
        if (!"FS".equals(type) && !"SS".equals(type) && !"FF".equals(type) && !"SF".equals(type)) {
            throw AppException.badRequest("依赖类型不合法：" + type);
        }
        String oldType = dep.getDepType();
        Integer oldLag = dep.getLagDays();
        dep.setDepType(type);
        dep.setLagDays(req.getLagDays() == null ? dep.getLagDays() : req.getLagDays());
        dependencyMapper.update(dep);
        StringBuilder changed = new StringBuilder();
        if (!java.util.Objects.equals(oldType, type)) {
            changed.append("类型 ").append(depTypeLabel(oldType)).append(" → ").append(depTypeLabel(type));
        }
        if (oldLag == null ? dep.getLagDays() != null : !oldLag.equals(dep.getLagDays())) {
            if (changed.length() > 0) {
                changed.append("，");
            }
            changed.append(lagLabel(oldLag)).append(" → ").append(lagLabel(dep.getLagDays()));
        }
        if (changed.length() > 0) {
            activityService.logConfig(workspaceId, "修改任务依赖：" + taskLabel(dep.getFromTaskId())
                    + " → " + taskLabel(dep.getToTaskId()) + "：" + changed);
        }
        return dependencyMapper.selectById(id);
    }

    @Transactional
    public void deleteDep(String workspaceId, String userId, String id) {
        TaskDependency dep = dependencyMapper.selectById(id);
        if (dep == null || !workspaceId.equals(dep.getWorkspaceId())) {
            throw AppException.notFound("依赖不存在：" + id);
        }
        assertDepWritable(workspaceId, userId, dep);
        if (dependencyMapper.deleteById(id, workspaceId) == 0) {
            throw AppException.notFound("依赖不存在：" + id);
        }
        activityService.logConfig(workspaceId, "删除任务依赖：" + taskLabel(dep.getFromTaskId())
                + " → " + taskLabel(dep.getToTaskId())
                + "（" + depTypeLabel(dep.getDepType()) + "，" + lagLabel(dep.getLagDays()) + "）");
    }

    private String taskLabel(String taskId) {
        Task t = taskMapper.selectById(taskId);
        if (t == null) {
            return "已删除任务(" + taskId + ")";
        }
        return "「" + t.getTitle() + "」";
    }

    private String taskLabel(Task t) {
        return "「" + t.getTitle() + "」";
    }

    private static String depTypeLabel(String type) {
        if ("SS".equals(type)) {
            return "开始-开始";
        }
        if ("FF".equals(type)) {
            return "完成-完成";
        }
        if ("SF".equals(type)) {
            return "开始-完成";
        }
        return "完成-开始";
    }

    private static String lagLabel(Integer lag) {
        int n = lag == null ? 0 : lag;
        if (n == 0) {
            return "无延后";
        }
        return n > 0 ? "延后 " + n + " 天" : "提前 " + (-n) + " 天";
    }

    /** 依赖两端都必须是可写项目；任务已被物理清理时不再追溯 */
    private void assertDepWritable(String workspaceId, String userId, TaskDependency dep) {
        for (String taskId : new String[]{dep.getFromTaskId(), dep.getToTaskId()}) {
            Task t = taskMapper.selectById(taskId);
            if (t != null) {
                projectAccess.assertWrite(workspaceId, userId, t.getReqId());
            }
        }
    }

    /** 新增 from → to 时，若 to 已能走到 from，则成环 */
    private void assertNoCycle(String workspaceId, String from, String to) {
        List<TaskDependency> all = dependencyMapper.selectByWorkspace(workspaceId);
        /* 软删除任务上的历史边不参与环检测，否则会挡住正常依赖 */
        Set<String> active = new HashSet<String>();
        for (Task t : taskMapper.selectAll(workspaceId)) {
            if (t.getDeletedAt() == null) {
                active.add(t.getId());
            }
        }
        Map<String, List<String>> adj = new HashMap<String, List<String>>();
        for (TaskDependency d : all) {
            if (!active.contains(d.getFromTaskId()) || !active.contains(d.getToTaskId())) {
                continue;
            }
            List<String> next = adj.get(d.getFromTaskId());
            if (next == null) {
                next = new ArrayList<String>();
                adj.put(d.getFromTaskId(), next);
            }
            next.add(d.getToTaskId());
        }
        Set<String> seen = new HashSet<String>();
        List<String> stack = new ArrayList<String>();
        stack.add(to);
        while (!stack.isEmpty()) {
            String cur = stack.remove(stack.size() - 1);
            if (!seen.add(cur)) {
                continue;
            }
            if (cur.equals(from)) {
                throw AppException.badRequest("会形成循环依赖，已拒绝");
            }
            List<String> next = adj.get(cur);
            if (next != null) {
                stack.addAll(next);
            }
        }
    }

    /* ==================== 基线 ==================== */

    public GanttResponse.BaselinePointMapHolder baselineInfo(String workspaceId, String userId) {
        GanttResponse.BaselinePointMapHolder holder = new GanttResponse.BaselinePointMapHolder();
        holder.setBaseline(baselineMap(workspaceId, projectAccess.viewerScope(workspaceId, userId)));
        holder.setBaselineAt(baselineMapper.selectCapturedAt(workspaceId));
        return holder;
    }

    /** 基线列表分页：按 task_id 稳定分页，响应仍沿用 {baseline, baselineAt} + 分页字段 */
    public GanttResponse.BaselinePointMapHolder baselinePage(String workspaceId, String userId,
                                                              int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = limit <= 0 ? BASELINE_DEFAULT_LIMIT : Math.min(limit, BASELINE_MAX_LIMIT);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        int total = baselineMapper.countVisibleByWorkspace(workspaceId, viewerId);
        List<TaskBaseline> rows = safeOffset >= total ? Collections.<TaskBaseline>emptyList()
                : baselineMapper.selectVisibleByWorkspacePage(workspaceId, viewerId, safeOffset, safeLimit);
        Map<String, GanttResponse.BaselinePoint> map = new LinkedHashMap<String, GanttResponse.BaselinePoint>();
        for (TaskBaseline b : rows) {
            map.put(b.getTaskId(), baselinePoint(b));
        }
        GanttResponse.BaselinePointMapHolder holder = new GanttResponse.BaselinePointMapHolder();
        holder.setBaseline(map);
        holder.setBaselineAt(baselineMapper.selectCapturedAt(workspaceId));
        holder.setTotal(total);
        holder.setOffset(safeOffset);
        holder.setLimit(safeLimit);
        holder.setHasMore(safeOffset + rows.size() < total);
        return holder;
    }

    @Transactional
    public GanttResponse.BaselinePointMapHolder captureBaseline(String workspaceId, String userId) {
        captureBaselineRows(workspaceId);
        return baselineInfo(workspaceId, userId);
    }

    /** 接口用：重拍后只返回第一页基线，避免把整空间基线一次性下发给前端 */
    @Transactional
    public GanttResponse.BaselinePointMapHolder captureBaselinePage(String workspaceId, String userId,
                                                                    int offset, int limit) {
        captureBaselineRows(workspaceId);
        return baselinePage(workspaceId, userId, offset, limit);
    }

    private void captureBaselineRows(String workspaceId) {
        /* 基线只要计划日期，不需要子任务/工时等扩展字段 */
        List<Task> all = taskMapper.selectAll(workspaceId);
        LocalDateTime now = LocalDateTime.now();
        List<TaskBaseline> rows = new ArrayList<TaskBaseline>();
        for (Task t : all) {
            if (t.getDeletedAt() != null) {
                continue;
            }
            if (t.getStartDate() == null && t.getDueDate() == null) {
                continue;
            }
            TaskBaseline b = new TaskBaseline();
            b.setWorkspaceId(workspaceId);
            b.setTaskId(t.getId());
            b.setStartDate(t.getStartDate());
            b.setDueDate(t.getDueDate());
            b.setCapturedAt(now);
            rows.add(b);
        }
        baselineMapper.deleteByWorkspace(workspaceId);
        if (!rows.isEmpty()) {
            baselineMapper.insertBatch(rows);
        }
        activityService.logConfig(workspaceId, "重拍甘特基线：拍下 " + rows.size()
                + " 个工作项的计划起止（覆盖旧基线）");
    }

    @Transactional
    public void clearBaseline(String workspaceId) {
        baselineMapper.deleteByWorkspace(workspaceId);
        activityService.logConfig(workspaceId, "清除甘特基线");
    }

    private Map<String, GanttResponse.BaselinePoint> baselineMap(String workspaceId, String viewerId) {
        Map<String, GanttResponse.BaselinePoint> map = new LinkedHashMap<String, GanttResponse.BaselinePoint>();
        for (TaskBaseline b : baselineMapper.selectVisibleByWorkspace(workspaceId, viewerId)) {
            map.put(b.getTaskId(), baselinePoint(b));
        }
        return map;
    }

    private Map<String, GanttResponse.BaselinePoint> baselineMapForTasks(String workspaceId, String viewerId,
                                                                         List<String> taskIds) {
        Map<String, GanttResponse.BaselinePoint> map = new LinkedHashMap<String, GanttResponse.BaselinePoint>();
        if (taskIds == null || taskIds.isEmpty()) {
            return map;
        }
        for (TaskBaseline b : baselineMapper.selectVisibleByWorkspaceForTasks(workspaceId, viewerId, taskIds)) {
            map.put(b.getTaskId(), baselinePoint(b));
        }
        return map;
    }

    private GanttResponse.BaselinePoint baselinePoint(TaskBaseline b) {
        GanttResponse.BaselinePoint p = new GanttResponse.BaselinePoint();
        p.setStartDate(b.getStartDate());
        p.setDueDate(b.getDueDate());
        return p;
    }

    /* ==================== 资源负载 ==================== */

    public GanttLoadResponse load(String workspaceId, String userId, BoardQuery query,
                                  LocalDate from, LocalDate to) {
        LocalDate rangeFrom = from == null ? LocalDate.now().withDayOfMonth(1) : from;
        LocalDate rangeTo = to == null ? rangeFrom.plusMonths(1).minusDays(1) : to;
        if (rangeTo.isBefore(rangeFrom)) {
            throw AppException.badRequest("负载区间不合法");
        }
        if (ChronoUnit.DAYS.between(rangeFrom, rangeTo) > 366) {
            rangeTo = rangeFrom.plusDays(366);
        }
        List<LocalDate> weeks = new ArrayList<LocalDate>();
        LocalDate cursor = mondayOf(rangeFrom);
        while (!cursor.isAfter(rangeTo)) {
            weeks.add(cursor);
            cursor = cursor.plusWeeks(1);
        }

        Map<String, GanttLoadResponse.Member> members = new LinkedHashMap<String, GanttLoadResponse.Member>();
        Map<String, String> nameByKey = new HashMap<String, String>();
        GanttQuery gq = GanttQuery.from(query, LocalDate.now(), rangeFrom, rangeTo, true);
        gq.setViewerId(projectAccess.viewerScope(workspaceId, userId));
        List<Task> tasks = taskMapper.selectGantt(workspaceId, gq, 0, LOAD_MAX_TASKS);
        for (Task t : tasks) {
            if (t.getEstimateMinutes() == null || t.getEstimateMinutes() <= 0) {
                continue;
            }
            LocalDate s = effectiveStart(t), e = effectiveEnd(t);
            if (s == null || e == null) {
                continue;
            }
            if (s.isBefore(rangeFrom)) s = rangeFrom;
            if (e.isAfter(rangeTo)) e = rangeTo;
            if (e.isBefore(s)) {
                continue;
            }
            /* 估时与工时统一按账号归属；没有账号时回落到负责人文本 */
            String key;
            String name;
            if (t.getOwnerUserId() != null && !t.getOwnerUserId().isEmpty()) {
                key = "u:" + t.getOwnerUserId();
                name = nameOfUser(t.getOwnerUserId(), t.getOwner());
            } else {
                name = t.getOwner() == null || t.getOwner().isEmpty() ? "未分配" : t.getOwner();
                key = "n:" + name;
            }
            nameByKey.put(key, name);
            GanttLoadResponse.Member m = members.get(key);
            if (m == null) {
                m = new GanttLoadResponse.Member();
                m.setName(name);
                members.put(key, m);
            }
            int totalWork = workingDays(t.getStartDate() == null ? s : t.getStartDate(),
                    t.getDueDate() == null ? e : t.getDueDate());
            if (totalWork <= 0) {
                totalWork = 1;
            }
            for (LocalDate week : weeks) {
                LocalDate ws = week, we = week.plusDays(6);
                LocalDate is = s.isAfter(ws) ? s : ws;
                LocalDate ie = e.isBefore(we) ? e : we;
                if (ie.isBefore(is)) {
                    continue;
                }
                int wd = workingDays(is, ie);
                if (wd <= 0) {
                    continue;
                }
                int est = (int) Math.round(t.getEstimateMinutes() * 1.0 * wd / totalWork);
                bucket(m, week).setEstimateMinutes(bucket(m, week).getEstimateMinutes() + est);
            }
        }

        /* 实际工时：只聚合本次任务集合 + 统计区间，按计时人 × 周在 SQL 里 SUM，不再拉原始记录 */
        List<String> taskIds = new ArrayList<String>(tasks.size());
        for (Task t : tasks) {
            taskIds.add(t.getId());
        }
        if (!taskIds.isEmpty()) {
            for (UserWeekRow row : timeLogMapper.sumUserWeeklyMinutes(workspaceId,
                    mondayOf(rangeFrom).atStartOfDay(), rangeTo.plusDays(1).atStartOfDay(), taskIds)) {
                LocalDate week = row.getWeekStart();
                Integer mins = row.getTotalMinutes();
                if (week == null || mins == null) {
                    continue;
                }
                if (week.isBefore(weeks.get(0)) || week.isAfter(weeks.get(weeks.size() - 1))) {
                    continue;
                }
                String uid = row.getUserId();
                String key;
                String name;
                if (uid != null && !uid.isEmpty()) {
                    key = "u:" + uid;
                    name = nameByKey.get(key);
                    if (name == null) {
                        name = nameOfUser(uid, null);
                        /* 账号行不存在时，尝试并到同名文本负责人那一行 */
                        if (members.containsKey("n:" + name)) {
                            key = "n:" + name;
                        }
                    }
                } else {
                    name = "未绑定账号";
                    key = "n:" + name;
                }
                nameByKey.put(key, name);
                GanttLoadResponse.Member m = members.get(key);
                if (m == null) {
                    m = new GanttLoadResponse.Member();
                    m.setName(name);
                    members.put(key, m);
                }
                bucket(m, week).setActualMinutes(bucket(m, week).getActualMinutes() + mins);
            }
        }

        List<GanttLoadResponse.Member> list = new ArrayList<GanttLoadResponse.Member>(members.values());
        /* 估算多的人排前面，便于一眼看到谁最忙 */
        Collections.sort(list, new Comparator<GanttLoadResponse.Member>() {
            @Override
            public int compare(GanttLoadResponse.Member a, GanttLoadResponse.Member b) {
                return sumEstimate(b) - sumEstimate(a);
            }
        });

        GanttLoadResponse resp = new GanttLoadResponse();
        resp.setFrom(rangeFrom.toString());
        resp.setTo(rangeTo.toString());
        resp.setWeeks(weeks);
        resp.setMembers(list);
        return resp;
    }

    /** 负载行的显示名：账号优先，取不到时回落到任务上的负责人文本 */
    private String nameOfUser(String userId, String fallback) {
        AppUser u = userId == null ? null : userMapper.selectById(userId);
        if (u != null) {
            if (u.getDisplayName() != null && !u.getDisplayName().trim().isEmpty()) {
                return u.getDisplayName().trim();
            }
            if (u.getUsername() != null && !u.getUsername().trim().isEmpty()) {
                return u.getUsername().trim();
            }
        }
        return fallback == null || fallback.trim().isEmpty() ? "未绑定账号" : fallback.trim();
    }

    private int sumEstimate(GanttLoadResponse.Member m) {        int sum = 0;
        for (GanttLoadResponse.Bucket b : m.getBuckets()) {
            sum += b.getEstimateMinutes();
        }
        return sum;
    }

    /** 每个成员每个桶只建一次，未访问的桶补空 */
    private GanttLoadResponse.Bucket bucket(GanttLoadResponse.Member m, LocalDate week) {
        for (GanttLoadResponse.Bucket b : m.getBuckets()) {
            if (week.equals(b.getWeekStart())) {
                return b;
            }
        }
        GanttLoadResponse.Bucket b = new GanttLoadResponse.Bucket();
        b.setWeekStart(week);
        b.setCapacityMinutes(WEEK_CAPACITY_MINUTES);
        m.getBuckets().add(b);
        return b;
    }

    private static LocalDate mondayOf(LocalDate d) {
        return d.minusDays(d.getDayOfWeek().getValue() - DayOfWeek.MONDAY.getValue());
    }

    private static int workingDays(LocalDate from, LocalDate to) {
        if (from == null || to == null || to.isBefore(from)) {
            return 0;
        }
        int days = 0;
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
            DayOfWeek w = d.getDayOfWeek();
            if (w != DayOfWeek.SATURDAY && w != DayOfWeek.SUNDAY) {
                days++;
            }
        }
        return days;
    }

    /* ==================== 只读分享 ==================== */

    @Transactional
    public GanttShare createShare(String workspaceId) {
        GanttShare share = new GanttShare();
        share.setWorkspaceId(workspaceId);
        share.setToken(Ids.genToken());
        share.setCreatedAt(LocalDateTime.now());
        share.setExpiresAt(LocalDateTime.now().plusDays(Math.max(1, Math.min(365, shareDays()))));
        shareMapper.upsert(share);
        return shareMapper.selectByWorkspace(workspaceId);
    }

    public GanttShare shareInfo(String workspaceId) {
        GanttShare share = shareMapper.selectByWorkspace(workspaceId);
        if (share != null && share.getExpiresAt() != null && share.getExpiresAt().isBefore(LocalDateTime.now())) {
            return null;
        }
        return share;
    }

    @Transactional
    public void revokeShare(String workspaceId) {
        shareMapper.deleteByWorkspace(workspaceId);
    }

    /** 公开只读：按 token 返回，过滤敏感字段；token 无效或过期一律 404 */
    public GanttShareResponse publicShare(String token) {
        if (token == null || token.trim().isEmpty()) {
            throw AppException.notFound("分享链接无效或已过期");
        }
        GanttShare share = shareMapper.selectByToken(token.trim());
        if (share == null || (share.getExpiresAt() != null && share.getExpiresAt().isBefore(LocalDateTime.now()))) {
            throw AppException.notFound("分享链接无效或已过期");
        }
        Workspace ws = workspaceMapper.selectById(share.getWorkspaceId());
        if (ws == null) {
            throw AppException.notFound("分享链接无效或已过期");
        }
        /* 公开链接没有查看人身份，无法按个人项目范围裁剪；采用最保守口径：
           只要某项目对任一成员显式设为不可见，就不进入公开甘特分享。 */
        Set<String> hiddenAny = projectAccess.projectsHiddenFromAnyMember(share.getWorkspaceId());
        List<Task> all = taskService.allWithExtras(share.getWorkspaceId());
        if (all.size() > LOAD_MAX_TASKS) {
            all = new ArrayList<Task>(all.subList(0, LOAD_MAX_TASKS));
        }
        List<PublicGanttTask> tasks = new ArrayList<PublicGanttTask>(all.size());
        Set<String> visibleIds = new HashSet<String>();
        for (Task t : all) {
            if (t.getReqId() != null && hiddenAny.contains(t.getReqId())) {
                continue;
            }
            PublicGanttTask p = new PublicGanttTask();
            p.setId(t.getId());
            p.setTitle(t.getTitle());
            p.setPriority(t.getPriority());
            p.setOwner(t.getOwner());
            p.setBoardColumn(t.getBoardColumn());
            p.setProcessingRule(t.getProcessingRule());
            p.setStartDate(t.getStartDate());
            p.setDueDate(t.getDueDate());
            p.setProgress(t.getProgress());
            p.setIsMilestone(t.getIsMilestone());
            p.setBlocked(t.getBlocked());
            p.setEstimateMinutes(t.getEstimateMinutes());
            p.setTotalMinutes(t.getTotalMinutes());
            tasks.add(p);
            visibleIds.add(p.getId());
        }
        List<TaskDependency> deps = new ArrayList<TaskDependency>();
        for (TaskDependency d : dependencyMapper.selectByWorkspace(share.getWorkspaceId())) {
            if (visibleIds.contains(d.getFromTaskId()) && visibleIds.contains(d.getToTaskId())) {
                deps.add(d);
            }
        }
        Map<String, GanttResponse.BaselinePoint> baseline = new LinkedHashMap<String, GanttResponse.BaselinePoint>();
        for (Map.Entry<String, GanttResponse.BaselinePoint> e : baselineMap(share.getWorkspaceId(), null).entrySet()) {
            if (visibleIds.contains(e.getKey())) {
                baseline.put(e.getKey(), e.getValue());
            }
        }
        GanttShareResponse resp = new GanttShareResponse();
        resp.setWorkspaceId(share.getWorkspaceId());
        resp.setWorkspaceName(ws.getName());
        resp.setGeneratedAt(LocalDateTime.now());
        resp.setBaselineAt(baselineMapper.selectCapturedAt(share.getWorkspaceId()));
        resp.setTasks(tasks);
        resp.setDeps(deps);
        resp.setBaseline(baseline);
        if (priorityService != null) {
            resp.setPriorities(priorityService.list(share.getWorkspaceId()));
        }
        return resp;
    }


}

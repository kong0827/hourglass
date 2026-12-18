package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Texts;
import com.hourglass.dto.MyDemandQuery;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Demand;
import com.hourglass.entity.ProjectMember;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.MyWorkMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 多角色个人工作台：待我处理 / 我发起的 / 我关注的 / 团队。
 *
 * <p>工作项关系（负责、测试、关注）复用 TaskQueryService 的跨空间口径；
 * 需求关系（发起、评审、关注）限定当前空间，并复用项目可见范围。
 * 计数与列表使用同一 WHERE，避免「页签数字」和「加载行数」对不上。
 */
@Service
public class MyWorkService {

    private static final int MAX_PAGE_SIZE = 100;
    /** 我发起 / 我关注列表默认时间窗（天）：已结束项只保留最近这么多天 */
    public static final int DEFAULT_RECENT_DAYS = 30;
    /** 时间窗上限：0=全部，其余按 1–365 天收敛 */
    private static final int MAX_RECENT_DAYS = 365;
    private static final DateTimeFormatter TIME_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final String[] DEMAND_STATUSES = {"review", "pass", "plan", "done", "closed"};

    private final TaskQueryService taskQuery;
    private final MyWorkMapper myWorkMapper;
    private final ProjectAccessService projectAccess;
    private final WorkspaceMemberMapper memberMapper;
    private final UserMapper userMapper;
    private final ReleasePrepService releasePrep;
    private final RequirementMapper requirementMapper;
    private final RequirementDocMapper docMapper;
    private final VersionTestService versionTestService;
    private final VersionWatchService versionWatch;

    public MyWorkService(TaskQueryService taskQuery, MyWorkMapper myWorkMapper,
                         ProjectAccessService projectAccess, WorkspaceMemberMapper memberMapper,
                         UserMapper userMapper, ReleasePrepService releasePrep,
                         RequirementMapper requirementMapper, RequirementDocMapper docMapper,
                         VersionTestService versionTestService, VersionWatchService versionWatch) {
        this.taskQuery = taskQuery;
        this.myWorkMapper = myWorkMapper;
        this.projectAccess = projectAccess;
        this.memberMapper = memberMapper;
        this.userMapper = userMapper;
        this.releasePrep = releasePrep;
        this.requirementMapper = requirementMapper;
        this.docMapper = docMapper;
        this.versionTestService = versionTestService;
        this.versionWatch = versionWatch;
    }

    /**
     * 页签计数：一次请求返回四项。
     *
     * <p>pending 是工作项并集（同一工作项既负责又测试只算一次）加待评审需求；
     * claimable 是旧口径里「无人认领、我能领取」的部分，只给次级入口提示，不进页签数字。
     */
    public Map<String, Object> counts(String workspaceId, String userId,
                                      int createdRecentDays, int watchedRecentDays) {
        int createdDays = windowDays(createdRecentDays);
        int watchedDays = windowDays(watchedRecentDays);
        String displayName = displayName(userId);
        /* 工作项跨空间：与 /api/my-tasks 同一口径 */
        int pendingTasks = taskQuery.countMyWork(userId, displayName, "pending", false, true);
        int waitingCount = taskQuery.countMyWork(userId, displayName, "waiting", false, true);
        int devCount = taskQuery.countMyWork(userId, displayName, "dev", false, true);
        int testCount = taskQuery.countMyWork(userId, displayName, "test", true, true);
        int claimableBase = taskQuery.countMyWork(userId, displayName, "test", false, true);
        int claimable = Math.max(0, claimableBase - testCount);
        /* 我关注 / 我发起：徽标只算未结束；再按近 30 天窗口反推窗口内已结束数（列表默认口径） */
        int watchedTasks = taskQuery.countMyWork(userId, displayName, "watch", false, true);
        int watchedTasksWindow = taskQuery.countMyWork(userId, displayName, "watch", false, false, watchedDays);
        int watchedTasksRecentClosed = Math.max(0, watchedTasksWindow - watchedTasks);
        /* 我发起的工作项：跨空间，与 /api/my-tasks?view=created 同一口径 */
        int createdTasks = taskQuery.countMyWork(userId, displayName, "created", false, true);
        int createdTasksWindow = taskQuery.countMyWork(userId, displayName, "created", false, false, createdDays);
        int createdTasksRecentClosed = Math.max(0, createdTasksWindow - createdTasks);

        /* 需求限定当前空间 */
        MyDemandQuery created = demandQuery(workspaceId, userId, displayName, "created");
        created.setActiveOnly(true);
        int createdCount = myWorkMapper.countMyDemands(created);
        MyDemandQuery createdWindow = demandQuery(workspaceId, userId, displayName, "created");
        createdWindow.setRecentDays(createdDays);
        int createdRecentClosed = Math.max(0, myWorkMapper.countMyDemands(createdWindow) - createdCount);
        int createdNameOnly = 0;
        if (displayName != null) {
            MyDemandQuery nameOnly = demandQuery(workspaceId, userId, displayName, "created");
            nameOnly.setNameOnlyCount(true);
            nameOnly.setActiveOnly(true);
            createdNameOnly = myWorkMapper.countMyDemands(nameOnly);
        }
        MyDemandQuery watched = demandQuery(workspaceId, userId, displayName, "watch");
        watched.setActiveOnly(true);
        int watchedDemands = myWorkMapper.countMyDemands(watched);
        MyDemandQuery watchedWindow = demandQuery(workspaceId, userId, displayName, "watch");
        watchedWindow.setRecentDays(watchedDays);
        int watchedDemandsRecentClosed = Math.max(0, myWorkMapper.countMyDemands(watchedWindow) - watchedDemands);
        int watchedPlans = releasePrep.countMyWatchedPlans(workspaceId, userId);
        /* 版本关注与任务/需求同口径：进行中全算，已结束只算所选时间窗内的 */
        int watchedVersions = versionWatch.countMyWatched(workspaceId, userId, null);
        int watchedVersionsRecentClosed = Math.max(0,
                versionWatch.countMyWatched(workspaceId, userId, watchedDays) - watchedVersions);
        /* 文档收藏与「我关注的」同属只读关注：可见性口径与文档列表一致 */
        int watchedDocs = docMapper.countFavoriteVisible(workspaceId, null, null, false, null,
                projectAccess.viewerScope(workspaceId, userId), userId,
                ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId)));
        int reviewCount = myWorkMapper.countMyDemands(demandQuery(workspaceId, userId, displayName, "review"));

        /* 待我执行：测试计划执行人是我、未完成；只算当前空间 */
        int planCount = myWorkMapper.countMyTestPlans(workspaceId, userId);

        /* 待我确认：指派给我的人工确认型里程碑（自动型不进待办） */
        int milestoneCount = myWorkMapper.countMyMilestones(workspaceId, userId);

        /* 未归档项目数（按可见范围）：前端据此把空空间的「新建工作项」换成「新建项目」 */
        int projectCount = requirementMapper.countActive(workspaceId,
                projectAccess.viewerScope(workspaceId, userId));

        Map<String, Object> pending = new LinkedHashMap<String, Object>();
        pending.put("tasks", pendingTasks);
        /* 已提测等待中只做提示与折叠列表，不计入 tasks 与页签数字 */
        pending.put("waiting", waitingCount);
        pending.put("dev", devCount);
        pending.put("test", testCount);
        pending.put("review", reviewCount);
        pending.put("plans", planCount);
        pending.put("milestones", milestoneCount);
        /* 待我接收：收件人是我、尚未接收的版本提测单 */
        pending.put("testSubmissions", versionTestService.countMyPending(userId, workspaceId));

        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("pending", pending);
        res.put("created", createdCount);
        res.put("createdRecentClosed", createdRecentClosed);
        res.put("createdTasks", createdTasks);
        res.put("createdTasksRecentClosed", createdTasksRecentClosed);
        res.put("watched", watchedTasks + watchedDemands + watchedPlans + watchedVersions + watchedDocs);
        res.put("watchedRecentClosed", watchedTasksRecentClosed + watchedDemandsRecentClosed
                + watchedVersionsRecentClosed);
        res.put("watchedTasks", watchedTasks);
        res.put("watchedDemands", watchedDemands);
        res.put("watchedPlans", watchedPlans);
        res.put("watchedVersions", watchedVersions);
        res.put("watchedDocs", watchedDocs);
        res.put("claimable", claimable);
        res.put("projectCount", projectCount);
        res.put("reviewAvailable", reviewAvailable(workspaceId, userId));
        res.put("matchedByNameOnly", createdNameOnly);
        res.put("updatedAt", LocalDateTime.now().format(TIME_FORMAT));
        return res;
    }

    /** 待我执行：指派给我的测试计划分页（未完成、项目可见且未归档） */
    public Map<String, Object> testPlans(String workspaceId, String userId, int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(MAX_PAGE_SIZE, limit));
        int total = myWorkMapper.countMyTestPlans(workspaceId, userId);
        List<com.hourglass.dto.MyTestPlanRow> items = total <= safeOffset
                ? new ArrayList<com.hourglass.dto.MyTestPlanRow>()
                : myWorkMapper.selectMyTestPlans(workspaceId, userId, safeOffset, safeLimit);
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("items", items);
        res.put("total", total);
        res.put("offset", safeOffset);
        res.put("limit", safeLimit);
        res.put("hasMore", safeOffset + items.size() < total);
        res.put("updatedAt", LocalDateTime.now().format(TIME_FORMAT));
        return res;
    }

    /** 待我确认：指派给我的人工确认型里程碑分页（未达成、项目可见且未归档） */
    public Map<String, Object> milestones(String workspaceId, String userId, int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(MAX_PAGE_SIZE, limit));
        int total = myWorkMapper.countMyMilestones(workspaceId, userId);
        List<com.hourglass.dto.MyMilestoneRow> items = total <= safeOffset
                ? new ArrayList<com.hourglass.dto.MyMilestoneRow>()
                : myWorkMapper.selectMyMilestones(workspaceId, userId, safeOffset, safeLimit);
        java.time.LocalDate today = java.time.LocalDate.now();
        for (com.hourglass.dto.MyMilestoneRow row : items) {
            if (row.getTargetDate() != null && row.getTargetDate().isBefore(today)) {
                long days = java.time.temporal.ChronoUnit.DAYS.between(row.getTargetDate(), today);
                row.setStatus("overdue");
                row.setGapText("已逾期 " + days + " 天，等待确认或改期");
            } else {
                row.setStatus("pending");
                row.setGapText("等待负责人确认达成");
            }
        }
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("items", items);
        res.put("total", total);
        res.put("offset", safeOffset);
        res.put("limit", safeLimit);
        res.put("hasMore", safeOffset + items.size() < total);
        res.put("updatedAt", LocalDateTime.now().format(TIME_FORMAT));
        return res;
    }

    /** 需求队列分页：我发起的 / 我关注的 / 待我评审 */
    public Map<String, Object> demands(String workspaceId, String userId, MyDemandQuery query) {
        String view = Texts.trimToNull(query.getView());
        if (!"created".equals(view) && !"watch".equals(view) && !"review".equals(view)) {
            throw AppException.badRequest("请选择有效的个人需求视图");
        }
        String displayName = displayName(userId);
        query.setView(view);
        query.setWorkspaceId(workspaceId);
        query.setUserId(userId);
        query.setDisplayName(displayName);
        query.setStatus(normalizeStatus(query.getStatus()));
        query.setViewerId(projectAccess.viewerScope(workspaceId, userId));
        query.setTestWritable(projectAccess.writableTier(workspaceId, ProjectAccessService.ACCESS_TEST));
        query.setOffset(Math.max(0, query.getOffset()));
        query.setLimit(Math.max(1, Math.min(MAX_PAGE_SIZE, query.getLimit())));

        int total = myWorkMapper.countMyDemands(query);
        List<Demand> items = total <= query.getOffset()
                ? new ArrayList<Demand>()
                : myWorkMapper.selectMyDemands(query);
        fillCreatorNames(items);

        int nameOnly = 0;
        if ("created".equals(view) && displayName != null) {
            MyDemandQuery nameOnlyQuery = copyOf(query);
            nameOnlyQuery.setNameOnlyCount(true);
            nameOnly = query.isNameOnlyCount() ? total : myWorkMapper.countMyDemands(nameOnlyQuery);
        }

        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("items", items);
        res.put("total", total);
        res.put("offset", query.getOffset());
        res.put("limit", query.getLimit());
        res.put("hasMore", query.getOffset() + items.size() < total);
        res.put("statusCounts", "created".equals(view) ? statusCounts(query) : null);
        res.put("matchedByNameOnly", nameOnly);
        res.put("updatedAt", LocalDateTime.now().format(TIME_FORMAT));
        return res;
    }

    /** 状态 chips：与列表同一 WHERE，只放开 status */
    private Map<String, Integer> statusCounts(MyDemandQuery query) {
        MyDemandQuery countsQuery = copyOf(query);
        countsQuery.setStatus(null);
        Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
        for (String status : DEMAND_STATUSES) {
            counts.put(status, 0);
        }
        for (Map<String, Object> row : myWorkMapper.countMyDemandStatuses(countsQuery)) {
            Object status = row.get("status");
            Object cnt = row.get("cnt");
            if (status == null) {
                continue;
            }
            String key = String.valueOf(status);
            /* 存量旧状态归一：评审不通过 / 中途取消都归入已关闭 */
            if ("rej".equals(key) || "canceled".equals(key)) {
                key = "closed";
            }
            Integer prev = counts.get(key);
            if (prev != null) {
                counts.put(key, prev + (cnt == null ? 0 : ((Number) cnt).intValue()));
            }
        }
        int all = 0;
        for (String status : DEMAND_STATUSES) {
            all += counts.get(status);
        }
        counts.put("all", all);
        return counts;
    }

    /** 有等待评审的入口才显示分区：管理员，或至少有一个可写项目 */
    private boolean reviewAvailable(String workspaceId, String userId) {
        String role = projectAccess.roleOf(workspaceId, userId);
        if (ProjectAccessService.isPrivileged(role)) {
            return true;
        }
        if (role == null || ProjectAccessService.isViewer(role)) {
            return false;
        }
        WorkspaceMember member = memberMapper.selectMember(workspaceId, userId);
        if (member == null) {
            return false;
        }
        /* 非 assigned 模式默认参与所有项目（默认 write） */
        if (!ProjectAccessService.isAssigned(member)) {
            return true;
        }
        for (ProjectMember grant : projectAccess.grants(workspaceId)) {
            if (userId.equals(grant.getUserId())
                    && projectAccess.writableTier(workspaceId, grant.getAccess())) {
                return true;
            }
        }
        return false;
    }

    private MyDemandQuery demandQuery(String workspaceId, String userId, String displayName, String view) {
        MyDemandQuery q = new MyDemandQuery();
        q.setWorkspaceId(workspaceId);
        q.setUserId(userId);
        q.setDisplayName(displayName);
        q.setView(view);
        q.setViewerId(projectAccess.viewerScope(workspaceId, userId));
        q.setTestWritable(projectAccess.writableTier(workspaceId, ProjectAccessService.ACCESS_TEST));
        return q;
    }

    private MyDemandQuery copyOf(MyDemandQuery src) {
        MyDemandQuery q = new MyDemandQuery();
        q.setWorkspaceId(src.getWorkspaceId());
        q.setUserId(src.getUserId());
        q.setDisplayName(src.getDisplayName());
        q.setView(src.getView());
        q.setStatus(src.getStatus());
        q.setQ(src.getQ());
        q.setPris(new ArrayList<String>(src.getPris()));
        q.setReqs(new ArrayList<String>(src.getReqs()));
        q.setSort(src.getSort());
        q.setOffset(src.getOffset());
        q.setLimit(src.getLimit());
        q.setViewerId(src.getViewerId());
        q.setTestWritable(src.isTestWritable());
        q.setNameOnlyCount(src.isNameOnlyCount());
        q.setRecentDays(src.getRecentDays());
        q.setActiveOnly(src.isActiveOnly());
        return q;
    }

    private String normalizeStatus(String status) {
        String s = Texts.trimToNull(status);
        if ("rej".equals(s) || "canceled".equals(s)) {
            return "closed";
        }
        if (s == null) {
            return null;
        }
        for (String known : DEMAND_STATUSES) {
            if (known.equals(s)) {
                return s;
            }
        }
        return null;
    }

    private String displayName(String userId) {
        AppUser me = userMapper.selectById(userId);
        return me == null ? null : Texts.trimToNull(me.getDisplayName());
    }

    /** 0=全部；非法或过大值收敛到 1–365 天 */
    private static int windowDays(int days) {
        return days <= 0 ? 0 : Math.min(days, MAX_RECENT_DAYS);
    }

    /** 批量回填提交人显示名：created_by 可能是账号 ID，也可能是历史显示名 */
    private void fillCreatorNames(List<Demand> items) {
        if (items == null || items.isEmpty()) {
            return;
        }
        java.util.Set<String> ids = new java.util.LinkedHashSet<String>();
        for (Demand d : items) {
            if (Texts.trimToNull(d.getCreatedBy()) != null) {
                ids.add(d.getCreatedBy());
            }
            if (Texts.trimToNull(d.getReviewerUserId()) != null) {
                ids.add(d.getReviewerUserId());
            }
        }
        if (ids.isEmpty()) {
            return;
        }
        Map<String, String> names = new LinkedHashMap<String, String>();
        for (AppUser user : userMapper.selectByIds(new ArrayList<String>(ids))) {
            if (user != null && user.getId() != null) {
                names.put(user.getId(), user.getDisplayName());
            }
        }
        for (Demand d : items) {
            String name = names.get(d.getCreatedBy());
            d.setCreatedByName(name == null ? null : Texts.cut(name, 32));
            String reviewer = names.get(d.getReviewerUserId());
            d.setReviewerName(reviewer == null ? null : Texts.cut(reviewer, 32));
        }
    }
}

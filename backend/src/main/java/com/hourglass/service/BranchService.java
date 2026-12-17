package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.Texts;
import com.hourglass.dto.BranchBoard;
import com.hourglass.dto.BranchPage;
import com.hourglass.dto.BranchProjectTag;
import com.hourglass.dto.BranchQuery;
import com.hourglass.dto.BranchSaveRequest;
import com.hourglass.dto.BranchStatusRequest;
import com.hourglass.dto.BranchVersionTag;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.DevBranchLog;
import com.hourglass.entity.ProjectRepo;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.mapper.DevBranchMapper;
import com.hourglass.mapper.ProjectRepoMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

/**
 * 分支管理（空间级分支池）。
 *
 * <p><b>状态口径</b>：dev(开发中) → testing(待测试) → merging(待合并) → released(已发布)。
 * 允许任意方向的切换——现实里「待测试被打回开发中」很常见，强行单向会逼人去删分支重建。
 *
 * <p><b>时间口径</b>（两套，各管一件事）：
 * <ul>
 *   <li>分支表上的 devAt / testAt / mergeAt / releasedAt 只记**首次进入**该状态的时间，
 *       用 COALESCE 写入不会被后续回退冲掉 → 用来算「发布周期」「卡在待测试多久」；</li>
 *   <li>dev_branch_log 记**每一次**变更（谁、从哪到哪、什么时候、附带说明）→ 用来在详情页
 *       还原完整时间线，包括被打回的那几次。</li>
 * </ul>
 */
@Service
public class BranchService {

    public static final String ST_DEV = "dev";
    public static final String ST_TESTING = "testing";
    public static final String ST_MERGING = "merging";
    public static final String ST_RELEASED = "released";

    public static final String OUTCOME_OPEN = "open";
    public static final String OUTCOME_DONE = "done";
    public static final String OUTCOME_CANCELED = "canceled";
    public static final String OUTCOME_IGNORED = "ignored";
    public static final String OUTCOME_PENDING = "pending";
    private static final java.util.Set<String> OUTCOMES = new java.util.HashSet<String>(java.util.Arrays.asList(
            OUTCOME_OPEN, OUTCOME_DONE, OUTCOME_CANCELED, OUTCOME_IGNORED, OUTCOME_PENDING));

    /** 状态中文名（日志文案用） */
    private static final Map<String, String> LABELS = new LinkedHashMap<String, String>();

    static {
        LABELS.put(ST_DEV, "开发中");
        LABELS.put(ST_TESTING, "待测试");
        LABELS.put(ST_MERGING, "待合并");
        LABELS.put(ST_RELEASED, "已发布");
    }

    private final DevBranchMapper branchMapper;
    private final ProjectRepoMapper repoMapper;
    private final TaskMapper taskMapper;
    private final UserMapper userMapper;
    private final ProjectAccessService projectAccess;
    private final BranchAccessService branchAccess;
    private final RequirementMapper requirementMapper;
    private final NotificationEventService notificationEvents;
    /** 删除不可逆：分支时间线会一起清掉，必须在删除前写独立墓碑 */
    private final DeletionTraceService deletionTrace;
    /** 远程删除要用解密后的令牌，令牌只在 RepoService 里解 */
    private final RepoService repoService;
    private final com.hourglass.common.GitLabClient gitLab;
    @org.springframework.beans.factory.annotation.Autowired
    private TaskQueryService taskQueries;

    public BranchService(DevBranchMapper branchMapper, ProjectRepoMapper repoMapper, TaskMapper taskMapper,
                         UserMapper userMapper,
                         ProjectAccessService projectAccess, BranchAccessService branchAccess,
                         RequirementMapper requirementMapper,
                         NotificationEventService notificationEvents, DeletionTraceService deletionTrace,
                         RepoService repoService, com.hourglass.common.GitLabClient gitLab) {
        this.branchMapper = branchMapper;
        this.repoMapper = repoMapper;
        this.taskMapper = taskMapper;
        this.userMapper = userMapper;
        this.projectAccess = projectAccess;
        this.branchAccess = branchAccess;
        this.requirementMapper = requirementMapper;
        this.notificationEvents = notificationEvents;
        this.deletionTrace = deletionTrace;
        this.repoService = repoService;
        this.gitLab = gitLab;
    }

    public static String label(String status) {
        String s = LABELS.get(status);
        return s == null ? status : s;
    }

    public List<DevBranch> list(String workspaceId, String userId) {
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        List<DevBranch> branches = listVisibleCore(workspaceId, userId, viewerId, null);
        decorate(workspaceId, viewerId, branches);
        return branches;
    }

    /**
     * 直接归属隐藏项目的分支不返回；共享仓库只要还有任一关联项目可见就保留，
     * 空间级公共分支不受影响。
     */
    private void excludeHiddenProjectBranches(String workspaceId, String userId, List<DevBranch> branches) {
        java.util.Set<String> hidden = projectAccess.hiddenProjectIds(workspaceId, userId);
        if (hidden.isEmpty() || branches.isEmpty()) {
            return;
        }
        Map<String, List<String>> repoProjects = repoProjectsOf(workspaceId, branches);
        java.util.Iterator<DevBranch> it = branches.iterator();
        while (it.hasNext()) {
            DevBranch b = it.next();
            List<String> projectIds = b.getRepoId() == null ? null : repoProjects.get(b.getRepoId());
            if (projectIds != null && !projectIds.isEmpty()) {
                boolean anyVisible = false;
                for (String projectId : projectIds) {
                    if (!hidden.contains(projectId)) {
                        anyVisible = true;
                        break;
                    }
                }
                if (!anyVisible) {
                    it.remove();
                }
            } else if (b.getReqId() != null && hidden.contains(b.getReqId())) {
                it.remove();
            }
        }
    }

    /** 批量取分支所属仓库的关联项目（repoId → projectIds），供可见性与项目筛选复用 */
    private Map<String, List<String>> repoProjectsOf(String workspaceId, List<DevBranch> branches) {
        List<String> repoIds = new ArrayList<String>();
        for (DevBranch b : branches) {
            if (b.getRepoId() != null && !repoIds.contains(b.getRepoId())) {
                repoIds.add(b.getRepoId());
            }
        }
        Map<String, List<String>> map = new LinkedHashMap<String, List<String>>();
        if (repoIds.isEmpty()) {
            return map;
        }
        for (com.hourglass.entity.ProjectRepoProject row : repoMapper.selectProjectsByRepoIds(workspaceId, repoIds)) {
            List<String> list = map.get(row.getRepoId());
            if (list == null) {
                list = new ArrayList<String>();
                map.put(row.getRepoId(), list);
            }
            list.add(row.getProjectId());
        }
        return map;
    }

    /**
     * 按项目筛选的分支列表。
     *
     * <p>优先返回直接归属该项目的分支（reqId = projectId），同时保留空间级公共分支（reqId 为空）
     * 以及通过任务推导归属该项目的分支，保证老数据不消失；尚未关联任何任务的公共分支
     * 对所有项目可见，否则新建后无法挂到任务上。</p>
     */
    public List<DevBranch> list(String workspaceId, String userId, String projectId) {
        if (projectId == null || projectId.isEmpty()) {
            return list(workspaceId, userId);
        }
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        List<DevBranch> branches = listVisibleCore(workspaceId, userId, viewerId, projectId);
        decorate(workspaceId, viewerId, branches);
        return filterByProject(workspaceId, branches, projectId);
    }

    /**
     * 轻量可见分支：套用与分支列表一致的可见范围、隐藏项目过滤与项目筛选，
     * 但不做版本/项目/仓库标签装饰；供关联推荐等只读名称与状态的场景复用。
     */
    public List<DevBranch> listVisibleCore(String workspaceId, String userId, String projectId) {
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        List<DevBranch> branches = listVisibleCore(workspaceId, userId, viewerId, projectId);
        if (projectId != null && !projectId.isEmpty()) {
            branches = filterByProject(workspaceId, branches, projectId);
        }
        return branches;
    }

    private List<DevBranch> listVisibleCore(String workspaceId, String userId, String viewerId, String projectId) {
        List<DevBranch> branches = branchMapper.selectVisibleByWorkspace(workspaceId, viewerId, projectId);
        excludeHiddenProjectBranches(workspaceId, userId, branches);
        return branches;
    }

    private List<DevBranch> filterByProject(String workspaceId, List<DevBranch> branches, String projectId) {
        Map<String, List<String>> repoProjects = repoProjectsOf(workspaceId, branches);
        List<DevBranch> filtered = new ArrayList<DevBranch>();
        for (DevBranch b : branches) {
            if (projectId.equals(b.getReqId())) {
                filtered.add(b);
                continue;
            }
            List<String> repoProjectIds = b.getRepoId() == null ? null : repoProjects.get(b.getRepoId());
            if (repoProjectIds != null && repoProjectIds.contains(projectId)) {
                filtered.add(b);
                continue;
            }
            List<BranchProjectTag> tags = b.getProjects();
            if (tags == null || tags.isEmpty()) {
                /* 尚未关联任何任务的公共手工分支：任何项目都能选 */
                if (b.getRepoId() == null && b.getReqId() == null) {
                    filtered.add(b);
                }
                continue;
            }
            for (BranchProjectTag tag : tags) {
                if (projectId.equals(tag.getProjectId())) {
                    filtered.add(b);
                    break;
                }
            }
        }
        return filtered;
    }

    /* ---------- 分页 ---------- */

    /** 状态分组分页：默认「已发布」等大分组只取一屏，滚动加载走 page() */
    public BranchPage page(String workspaceId, String userId, BranchQuery query) {
        BranchQuery q = normalize(workspaceId, userId, query);
        Map<String, Integer> counts = countsOf(q);
        BranchPage page = new BranchPage();
        page.setStatus(q.getStatus());
        page.setCounts(counts);
        page.setOutcomeCounts(outcomeCountsOf(q));
        page.setAvgCycleDays(avgCycleDays(q));
        int total = q.getStatus() != null ? countOf(counts, q.getStatus()) : sumCounts(counts);
        page.setTotal(total);
        page.setOffset(q.getOffset());
        page.setLimit(q.getLimit());
        if (total > q.getOffset()) {
            List<DevBranch> items = branchMapper.selectPage(q);
            decorate(workspaceId, q.getViewerId(), items);
            page.setItems(items);
        }
        page.setHasMore(q.getOffset() + page.getItems().size() < total);
        return page;
    }

    /** 看板：每个状态先给 limit 条，列内滚动加载走 page(status=...) */
    public BranchBoard board(String workspaceId, String userId, BranchQuery query) {
        BranchQuery base = normalize(workspaceId, userId, query);
        base.setStatus(null);
        Map<String, Integer> counts = countsOf(base);
        BranchBoard board = new BranchBoard();
        board.setCounts(counts);
        board.setOutcomeCounts(outcomeCountsOf(base));
        board.setRepoCounts(repoCountsOf(base));
        board.setAvgCycleDays(avgCycleDays(base));
        board.setCycleCount(cycleCount(base));
        List<DevBranch> all = new ArrayList<DevBranch>();
        for (String status : LABELS.keySet()) {
            BranchBoard.Column col = new BranchBoard.Column();
            int matched = countOf(counts, status);
            col.setMatched(matched);
            if (matched > 0) {
                BranchQuery cq = copyOf(base);
                cq.setStatus(status);
                cq.setOffset(0);
                List<DevBranch> items = branchMapper.selectPage(cq);
                col.setItems(items);
                col.setHasMore(items.size() < matched);
                all.addAll(items);
            }
            board.getColumns().put(status, col);
        }
        decorate(workspaceId, base.getViewerId(), all);
        return board;
    }

    /** 任务抽屉「所属分支」下拉：按项目过滤的轻量选项（不含任务数与标签） */
    public com.hourglass.dto.PageResult<DevBranch> options(String workspaceId, String userId, String projectId,
                                                            int offset, int limit) {
        BranchQuery query = new BranchQuery();
        query.setProjectId(projectId);
        query.setOffset(offset);
        query.setLimit(limit);
        BranchQuery q = normalize(workspaceId, userId, query);
        int total = branchMapper.countOptions(q);
        List<DevBranch> items = total <= q.getOffset() ? new ArrayList<DevBranch>()
                : branchMapper.selectOptions(q);
        return com.hourglass.dto.PageResult.of(items, total, q.getOffset(), q.getLimit());
    }

    /** 版本筛选候选：按项目 / 项目集范围统计，忽略状态/负责人/关键词/版本自身筛选。 */
    public List<BranchVersionTag> versions(String workspaceId, String userId, BranchQuery query) {
        BranchQuery q = normalize(workspaceId, userId, query == null ? new BranchQuery() : query);
        q.setStatus(null);
        q.setVersionId(null);
        return branchMapper.selectVersionFacets(q);
    }

    /** 版本筛选候选分页：COUNT 与明细分离，旧 versions 保留兼容。 */
    public com.hourglass.dto.PageResult<BranchVersionTag> versionsPage(String workspaceId, String userId,
                                                                        BranchQuery query,
                                                                        Integer offset, Integer limit) {
        BranchQuery q = normalize(workspaceId, userId, query == null ? new BranchQuery() : query);
        q.setStatus(null);
        q.setVersionId(null);
        int off = com.hourglass.common.Paging.offset(offset);
        int lim = com.hourglass.common.Paging.limit(limit);
        q.setOffset(off);
        q.setLimit(lim);
        int total = branchMapper.countVersionFacets(q);
        List<BranchVersionTag> items = total <= off ? new ArrayList<BranchVersionTag>()
                : branchMapper.selectVersionFacetsPage(q);
        return com.hourglass.dto.PageResult.of(items, total, off, lim);
    }

    private BranchQuery normalize(String workspaceId, String userId, BranchQuery query) {
        BranchQuery q = query == null ? new BranchQuery() : query;
        q.setWorkspaceId(workspaceId);
        q.setViewerId(projectAccess.viewerScope(workspaceId, userId));
        q.setProjectId(Texts.trimToNull(q.getProjectId()));
        if (q.getProjectIds() != null) {
            /* 同时传单项目与多项目时合并到 projectIds，SQL 只走一个条件分支 */
            List<String> merged = normalizeProjectIds(q.getProjectIds(), q.getProjectId());
            q.setProjectIds(merged);
            if (merged != null) {
                q.setProjectId(null);
            }
        }
        q.setOwnerUserId(Texts.trimToNull(q.getOwnerUserId()));
        q.setVersionId(Texts.trimToNull(q.getVersionId()));
        q.setRepoId(Texts.trimToNull(q.getRepoId()));
        q.setQ(Texts.trimToNull(q.getQ()));
        if (q.getStatus() != null && !LABELS.containsKey(q.getStatus())) {
            q.setStatus(null);
        }
        /* outcome 空 = 不限（兼容旧调用方）；all 也按不限处理；非法值直接忽略 */
        String outcome = Texts.trimToNull(q.getOutcome());
        q.setOutcome(outcome == null || "all".equals(outcome) || !OUTCOMES.contains(outcome) ? null : outcome);
        q.setOffset(Math.max(0, q.getOffset()));
        q.setLimit(Math.max(1, Math.min(100, q.getLimit())));
        return q;
    }

    /** 多项目过滤只保留去重后的有效 ID；有单项目参数时并入，避免两个条件互相 AND */
    static List<String> normalizeProjectIds(List<String> ids, String projectId) {
        LinkedHashSet<String> set = new LinkedHashSet<String>();
        if (ids != null) {
            for (String id : ids) {
                String t = Texts.trimToNull(id);
                if (t != null) {
                    set.add(t);
                }
            }
        }
        if (projectId != null) {
            set.add(projectId);
        }
        return set.isEmpty() ? null : new ArrayList<String>(set);
    }

    private Map<String, Integer> countsOf(BranchQuery q) {
        Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
        for (String status : LABELS.keySet()) {
            counts.put(status, 0);
        }
        BranchQuery cq = copyOf(q);
        cq.setStatus(null);
        for (Map<String, Object> row : branchMapper.countGroupByStatus(cq)) {
            String status = String.valueOf(row.get("status"));
            int cnt = ((Number) row.get("cnt")).intValue();
            counts.put(status, cnt);
        }
        counts.put("all", sumCounts(counts));
        return counts;
    }

    private Map<String, Integer> outcomeCountsOf(BranchQuery q) {
        Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
        for (String outcome : new String[]{OUTCOME_OPEN, OUTCOME_DONE, OUTCOME_CANCELED,
                OUTCOME_IGNORED, OUTCOME_PENDING}) {
            counts.put(outcome, 0);
        }
        /* chips 计数要忽略当前 outcome 选择，否则其它格子永远是 0 */
        BranchQuery cq = copyOf(q);
        cq.setOutcome(null);
        for (Map<String, Object> row : branchMapper.countGroupByOutcome(cq)) {
            String outcome = String.valueOf(row.get("outcome"));
            int cnt = ((Number) row.get("cnt")).intValue();
            counts.put(outcome, cnt);
        }
        counts.put("all", sumCounts(counts));
        return counts;
    }

    private Map<String, Integer> repoCountsOf(BranchQuery q) {
        Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
        /* 仓库条要看到每个仓库各自多少条：忽略仓库自身筛选，状态维度也交给 chips */
        BranchQuery cq = copyOf(q);
        cq.setRepoId(null);
        cq.setStatus(null);
        for (Map<String, Object> row : branchMapper.countGroupByRepo(cq)) {
            Object repoId = row.get("repoId");
            String key = repoId == null ? "__none__" : String.valueOf(repoId);
            int cnt = ((Number) row.get("cnt")).intValue();
            counts.put(key, cnt);
        }
        counts.put("all", sumCounts(counts));
        return counts;
    }

    private Double avgCycleDays(BranchQuery q) {
        return branchMapper.selectAvgCycleDays(cycleQuery(q));
    }

    /** 与 avgCycleDays 完全同口径的样本数：跨项目合并平均周期时按它加权 */
    private Integer cycleCount(BranchQuery q) {
        Integer n = branchMapper.selectCycleCount(cycleQuery(q));
        return n == null ? 0 : n;
    }

    private BranchQuery cycleQuery(BranchQuery q) {
        BranchQuery cq = copyOf(q);
        cq.setStatus(ST_RELEASED);
        /* 平均发布周期按状态统计，不跟随生命周期筛选（否则「只看进行中」会漏掉已判定完成的发布） */
        cq.setOutcome(null);
        return cq;
    }

    private static int countOf(Map<String, Integer> counts, String status) {
        Integer n = counts.get(status);
        return n == null ? 0 : n;
    }

    private static int sumCounts(Map<String, Integer> counts) {
        int sum = 0;
        for (Map.Entry<String, Integer> e : counts.entrySet()) {
            if (!"all".equals(e.getKey()) && e.getValue() != null) {
                sum += e.getValue();
            }
        }
        return sum;
    }

    private static BranchQuery copyOf(BranchQuery src) {
        BranchQuery q = new BranchQuery();
        q.setWorkspaceId(src.getWorkspaceId());
        q.setViewerId(src.getViewerId());
        q.setProjectId(src.getProjectId());
        q.setProjectIds(src.getProjectIds() == null ? null : new ArrayList<String>(src.getProjectIds()));
        q.setOwnerUserId(src.getOwnerUserId());
        q.setVersionId(src.getVersionId());
        q.setRepoId(src.getRepoId());
        q.setOutcome(src.getOutcome());
        q.setStatus(src.getStatus());
        q.setQ(src.getQ());
        q.setOffset(src.getOffset());
        q.setLimit(src.getLimit());
        return q;
    }

    private void decorate(String workspaceId, String viewerId, List<DevBranch> branches) {
        if (branches.isEmpty()) {
            return;
        }
        fillVersions(workspaceId, viewerId, branches);
        fillProjects(workspaceId, viewerId, branches);
        fillRepoProjects(workspaceId, viewerId, branches);
    }

    /** 分支详情（列表 + 抽屉共用实体）：带推导的影响版本标签与归属项目标签 */
    public DevBranch getDetail(String workspaceId, String userId, String id) {
        DevBranch b = get(workspaceId, id);
        branchAccess.assertView(workspaceId, userId, b);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        fillVersions(workspaceId, viewerId, java.util.Collections.singletonList(b));
        fillProjects(workspaceId, viewerId, java.util.Collections.singletonList(b));
        fillRepoProjects(workspaceId, viewerId, java.util.Collections.singletonList(b));
        /* selectById 不带计数：抽屉「关联工作项 x / y」与删除确认里的解除数量都依赖它 */
        DevBranch stats = branchMapper.selectTaskStats(workspaceId, viewerId, b.getId());
        b.setTaskCount(stats != null && stats.getTaskCount() != null ? stats.getTaskCount() : 0);
        b.setDoneCount(stats != null && stats.getDoneCount() != null ? stats.getDoneCount() : 0);
        if (b.getDecidedByUserId() != null) {
            AppUser decider = userMapper.selectById(b.getDecidedByUserId());
            b.setDecidedByName(decider == null ? null : decider.getDisplayName());
        }
        return b;
    }

    /**
     * 影响版本标签：分支本身不绑版本，由「该分支下任务所归的版本」推导。
     * 一条分支的任务可能分散在多个版本（含跨项目），全部并列展示、不强行归一；
     * 排序按版本生命周期 planned → active → released。
     */
    private void fillVersions(String workspaceId, String viewerId, List<DevBranch> branches) {
        if (branches.isEmpty()) {
            return;
        }
        Map<String, List<BranchVersionTag>> byBranch = new LinkedHashMap<String, List<BranchVersionTag>>();
        List<String> ids = new ArrayList<String>();
        for (DevBranch b : branches) {
            ids.add(b.getId());
        }
        for (BranchVersionTag tag : branchMapper.selectVersionTags(workspaceId, viewerId, ids)) {
            List<BranchVersionTag> list = byBranch.get(tag.getBranchId());
            if (list == null) {
                list = new ArrayList<BranchVersionTag>();
                byBranch.put(tag.getBranchId(), list);
            }
            list.add(tag);
        }
        for (DevBranch b : branches) {
            List<BranchVersionTag> tags = byBranch.get(b.getId());
            if (tags == null) {
                continue;
            }
            Collections.sort(tags, (a, c) -> {
                int d = versionRank(a.getStatus()) - versionRank(c.getStatus());
                return d != 0 ? d : String.valueOf(a.getName()).compareTo(String.valueOf(c.getName()));
            });
            b.setVersions(tags);
        }
    }

    private static int versionRank(String status) {
        if ("planned".equals(status)) {
            return 0;
        }
        if ("active".equals(status)) {
            return 1;
        }
        return 2;
    }

    /**
     * 归属项目标签：分支本身不绑项目，由「该分支下任务所在的项目」推导。
     * 只返回查看人可见的项目，避免隐藏项目的项目名外泄。
     */
    private void fillProjects(String workspaceId, String viewerId, List<DevBranch> branches) {
        if (branches.isEmpty()) {
            return;
        }
        Map<String, List<BranchProjectTag>> byBranch = new LinkedHashMap<String, List<BranchProjectTag>>();
        List<String> ids = new ArrayList<String>();
        for (DevBranch b : branches) {
            ids.add(b.getId());
        }
        for (BranchProjectTag tag : branchMapper.selectProjectTags(workspaceId, viewerId, ids)) {
            List<BranchProjectTag> list = byBranch.get(tag.getBranchId());
            if (list == null) {
                list = new ArrayList<BranchProjectTag>();
                byBranch.put(tag.getBranchId(), list);
            }
            list.add(tag);
        }
        for (DevBranch b : branches) {
            List<BranchProjectTag> tags = byBranch.get(b.getId());
            if (tags != null && !tags.isEmpty()) {
                b.setProjects(tags);
            }
        }
    }

    /** 共享仓库角标：只下发查看人可见的关联项目名，数量与名称同源 */
    private void fillRepoProjects(String workspaceId, String viewerId, List<DevBranch> branches) {
        if (branches.isEmpty()) {
            return;
        }
        List<String> repoIds = new ArrayList<String>();
        for (DevBranch b : branches) {
            if (b.getRepoId() != null && !repoIds.contains(b.getRepoId())) {
                repoIds.add(b.getRepoId());
            }
        }
        if (repoIds.isEmpty()) {
            return;
        }
        Map<String, List<com.hourglass.entity.ProjectRepoProject>> byRepo =
                new LinkedHashMap<String, List<com.hourglass.entity.ProjectRepoProject>>();
        for (com.hourglass.entity.ProjectRepoProject row : repoMapper.selectProjectsByRepoIds(workspaceId, repoIds)) {
            List<com.hourglass.entity.ProjectRepoProject> list = byRepo.get(row.getRepoId());
            if (list == null) {
                list = new ArrayList<com.hourglass.entity.ProjectRepoProject>();
                byRepo.put(row.getRepoId(), list);
            }
            list.add(row);
        }
        java.util.Set<String> hidden = projectAccess.hiddenProjectIds(workspaceId, viewerId);
        for (DevBranch b : branches) {
            if (b.getRepoId() == null) {
                continue;
            }
            List<com.hourglass.entity.ProjectRepoProject> list = byRepo.get(b.getRepoId());
            List<String> names = new ArrayList<String>();
            List<String> projectIds = new ArrayList<String>();
            if (list != null) {
                for (com.hourglass.entity.ProjectRepoProject project : list) {
                    if (!hidden.contains(project.getProjectId())) {
                        names.add(project.getProjectName());
                        projectIds.add(project.getProjectId());
                    }
                }
            }
            b.setRepoProjectNames(names);
            b.setRepoProjectIds(projectIds);
            b.setRepoProjectCount(names.size());
        }
    }

    public DevBranch get(String workspaceId, String id) {
        DevBranch b = branchMapper.selectById(id);
        if (b == null || !workspaceId.equals(b.getWorkspaceId())) {
            throw AppException.notFound("分支不存在：" + id);
        }
        return b;
    }

    @Transactional
    public DevBranch create(String userId, String workspaceId, BranchSaveRequest req) {
        String name = normalizeName(req.getName());
        String reqId = normalizeReqId(workspaceId, req.getReqId());
        projectAccess.assertWrite(workspaceId, userId, reqId);
        String repoId = Texts.trimToNull(req.getRepoId());
        if (repoId == null) {
            if (branchMapper.countByName(workspaceId, name, reqId, null) > 0) {
                throw AppException.badRequest("分支「" + name + "」已存在");
            }
        } else {
            ProjectRepo repo = repoMapper.selectById(repoId);
            if (repo == null || !workspaceId.equals(repo.getWorkspaceId())) {
                throw AppException.badRequest("所属仓库不存在：" + repoId);
            }
            /* 仓库分支的归属项目来自仓库绑定的关联项目；对不上说明调用方把两个项目的参数拼错了 */
            List<String> repoProjectIds = repoMapper.selectProjectIds(repoId);
            if (repoProjectIds.isEmpty()) {
                repoProjectIds = Collections.singletonList(repo.getReqId());
            }
            if (reqId == null || !repoProjectIds.contains(reqId)) {
                throw AppException.badRequest("所属仓库不属于所选项目");
            }
            if (branchMapper.selectByRepoAndName(workspaceId, repoId, name) != null) {
                throw AppException.badRequest("该仓库下已存在分支「" + name + "」");
            }
        }
        String status = normalizeStatus(req.getStatus(), ST_DEV);

        DevBranch b = new DevBranch();
        b.setId(Ids.gen("B"));
        b.setWorkspaceId(workspaceId);
        b.setReqId(reqId);
        b.setRepoId(repoId);
        b.setName(name);
        b.setStatus(status);
        applyOwner(b, userId, req.getOwner(), req.getOwnerUserId());
        b.setTargetBranch(normalizeTarget(req.getTargetBranch()));
        b.setNote(Texts.cut(Texts.trimToNull(req.getNote()), 200));
        stampInitial(b, status);

        try {
            branchMapper.insert(b);
        } catch (org.springframework.dao.DuplicateKeyException e) {
            throw AppException.badRequest("分支「" + name + "」已存在");
        }
        log(userId, workspaceId, b.getId(), "create", null, status,
                "创建分支（初始状态：" + label(status) + "）");
        notifyOwner(b, userId, "分支「" + b.getName() + "」已指派给你",
                "你成为该分支的负责人");
        return branchMapper.selectById(b.getId());
    }

    /**
     * 编辑基础信息。改名要重新查重；状态不在这里改（status 字段被忽略，统一走 changeStatus），
     * 否则「改名字顺手把状态也改了」会绕过时间线与时间点。
     */
    @Transactional
    public DevBranch update(String userId, String workspaceId, String id, BranchSaveRequest req) {
        DevBranch b = get(workspaceId, id);
        branchAccess.assertView(workspaceId, userId, b);
        branchAccess.assertWrite(workspaceId, userId, b);
        String name = req.getName() == null ? b.getName() : normalizeName(req.getName());
        String reqId = req.getReqId() == null ? b.getReqId() : normalizeReqId(workspaceId, req.getReqId());
        /* 共享仓库分支的 reqId 只是主项目，维护权限已按「任一关联项目可写」判定；
           只有真的换归属项目时才需要校验目标项目写权限 */
        if (!eq(reqId, b.getReqId())) {
            projectAccess.assertWrite(workspaceId, userId, reqId);
        }
        /* 换仓库等于换一套远程事实与命名空间：不在这里支持，避免同步把两条分支的事实搅在一起 */
        String repoId = Texts.trimToNull(req.getRepoId());
        if (repoId != null && !repoId.equals(b.getRepoId())) {
            throw AppException.badRequest("分支的所属仓库创建后不可修改");
        }
        /* 同步分支的名称/归属来自仓库：本地改名会让下一次同步把它判成「消失 + 新分支」 */
        if (b.getRepoId() != null) {
            if (!name.equals(b.getName())) {
                throw AppException.badRequest("同步分支的名称来自仓库，不能手动改名");
            }
            if (!eq(reqId, b.getReqId())) {
                throw AppException.badRequest("同步分支的所属项目来自仓库绑定，不能手动调整");
            }
        }
        if ((!name.equals(b.getName()) || !eq(reqId, b.getReqId()))
                && branchMapper.countByName(workspaceId, name, reqId, id) > 0) {
            throw AppException.badRequest("分支「" + name + "」已存在");
        }

        List<String> changed = new ArrayList<String>();
        if (!name.equals(b.getName())) {
            changed.add("分支名 " + b.getName() + " → " + name);
        }
        if (!eq(reqId, b.getReqId())) {
            changed.add("所属项目 " + nz(reqIdLabel(b.getReqId())) + " → " + nz(reqIdLabel(reqId)));
        }
        String target = req.getTargetBranch() == null
                ? b.getTargetBranch() : normalizeTarget(req.getTargetBranch());
        if (!eq(target, b.getTargetBranch())) {
            changed.add("目标分支 " + nz(b.getTargetBranch()) + " → " + nz(target));
        }
        String note = req.getNote() == null ? b.getNote() : Texts.cut(Texts.trimToNull(req.getNote()), 200);
        if (!eq(note, b.getNote())) {
            changed.add("备注已更新");
        }
        /* 负责人：只在请求里显式带了 owner / ownerUserId 时才动，
           否则「只改备注」会被当成"清空负责人"处理 */
        boolean ownerGiven = req.getOwner() != null || req.getOwnerUserId() != null;
        String oldOwner = b.getOwner();
        String oldOwnerUserId = b.getOwnerUserId();
        if (ownerGiven) {
            applyOwner(b, userId, req.getOwner(), req.getOwnerUserId());
            if (!eq(oldOwner, b.getOwner())) {
                changed.add("负责人 " + nz(oldOwner) + " → " + nz(b.getOwner()));
            }
        }

        b.setName(name);
        b.setReqId(reqId);
        b.setTargetBranch(target);
        b.setNote(note);
        try {
            branchMapper.update(b);
        } catch (org.springframework.dao.DuplicateKeyException e) {
            throw AppException.badRequest("分支「" + name + "」已存在");
        }
        if (!changed.isEmpty()) {
            log(userId, workspaceId, id, "update", b.getStatus(), b.getStatus(), join(changed));
        }
        if (ownerGiven && !eq(oldOwnerUserId, b.getOwnerUserId())) {
            notifyOwner(b, userId, "分支「" + b.getName() + "」已指派给你",
                    "你成为该分支的负责人");
        }
        return branchMapper.selectById(id);
    }

    /**
     * 改状态：写状态 + 盖首次进入该状态的时间点 + 追加一条时间线。
     * 状态没变时直接返回（不写日志，避免点错一次就多一条噪音）。
     */
    @Transactional
    public DevBranch changeStatus(String userId, String workspaceId, String id, BranchStatusRequest req) {
        DevBranch b = get(workspaceId, id);
        branchAccess.assertView(workspaceId, userId, b);
        branchAccess.assertWrite(workspaceId, userId, b);
        String from = b.getStatus();
        String to = normalizeStatus(req.getStatus(), null);
        if (to == null) {
            throw AppException.badRequest("分支状态不合法");
        }
        if (to.equals(from)) {
            return b;
        }
        branchMapper.updateStatus(workspaceId, id, to,
                ST_DEV.equals(to), ST_TESTING.equals(to), ST_MERGING.equals(to), ST_RELEASED.equals(to));
        String note = Texts.cut(Texts.trimToNull(req.getNote()), 80);
        log(userId, workspaceId, id, "status", from, to,
                note == null
                        ? (label(from) + " → " + label(to))
                        : (label(from) + " → " + label(to) + "：" + note));
        notifyOwner(b, userId, "分支「" + b.getName() + "」状态变更",
                label(from) + " → " + label(to) + (note == null ? "" : "：" + note));
        return branchMapper.selectById(id);
    }

    /**
     * 删除分支：分支负责人、空间主或平台管理员可删。
     *
     * <p>同步分支可选「同时删除 GitLab 远程分支」：必须先远程删除成功再删本地，
     * 远程失败时保留本地记录，避免本地没了远程还在、下次同步又冒出来。
     * 分支时间线、任务关联一并清理，删除前写独立墓碑留痕。
     */
    @Transactional
    public void delete(String userId, String workspaceId, String id, boolean deleteRemote, boolean platformAdmin) {
        DevBranch b = get(workspaceId, id);
        String role = projectAccess.roleOf(workspaceId, userId);
        boolean branchOwner = userId != null && userId.equals(b.getOwnerUserId());
        if (!branchOwner && !"owner".equals(role) && !platformAdmin) {
            /* 无删权限时先按可见性判定：看不到的人不能借报错探知分支是否存在 */
            branchAccess.assertView(workspaceId, userId, b);
            throw new AppException(403, "仅分支负责人、空间主或平台管理员可删除分支");
        }
        int linkCount = b.getRepoId() == null ? 0 : repoMapper.countProjectLinks(b.getRepoId());
        boolean remoteDeleted = false;
        if (deleteRemote) {
            deleteRemoteBranch(workspaceId, b);
            remoteDeleted = true;
        }
        String sharedNote = linkCount > 1 ? "（该仓库由 " + linkCount + " 个项目共用）" : "";
        notifyOwner(b, userId, "分支「" + b.getName() + "」已被删除",
                (remoteDeleted
                        ? "分支及其时间线已被删除，关联任务已解绑；GitLab 远程分支已同步删除"
                        : "分支及其时间线已被删除，关联任务已解绑") + sharedNote);
        deletionTrace.recordDelete(workspaceId, userId, "branch_delete", "branch", id, b.getName(),
                "删除分支「" + b.getName() + "」（"
                        + (b.getReqId() == null ? "空间级公共分支" : "项目 " + b.getReqId())
                        + (linkCount > 1 ? "，共享仓库关联 " + linkCount + " 个项目" : "")
                        + (remoteDeleted ? "，已同步删除 GitLab 远程分支" : "")
                        + "；关联任务已解绑，分支时间线一并清理）");
        java.util.List<String> affectedTaskIds = taskMapper.selectIdsByBranchForCascade(workspaceId, id);
        taskMapper.clearBranchRef(workspaceId, id);
        deletionTrace.logTaskCascade(workspaceId, userId, affectedTaskIds,
                "关联分支「" + b.getName() + "」已删除，自动解除关联");
        branchMapper.deleteLogsByBranch(id);
        branchMapper.deleteById(workspaceId, id);
    }

    /** 远程删除前置校验：手工分支/已解绑仓库直接拒绝；默认分支与受保护分支需先在 GitLab 调整 */
    private void deleteRemoteBranch(String workspaceId, DevBranch b) {
        if (b.getRepoId() == null) {
            throw AppException.badRequest("这是手工维护的分支，没有 GitLab 远程分支可删除");
        }
        ProjectRepo repo = repoMapper.selectById(b.getRepoId());
        if (repo == null || !workspaceId.equals(repo.getWorkspaceId())) {
            throw AppException.badRequest("分支所属仓库已解绑，无法删除远程分支");
        }
        String token = repoService.tokenOf(repo);
        com.hourglass.common.GitLabClient.RemoteBranch remote =
                gitLab.getBranch(repo.getRepoUrl(), repo.getProjectRef(), token, b.getName());
        if (remote != null && Boolean.TRUE.equals(remote.defaultBranch)) {
            throw AppException.badRequest("「" + b.getName() + "」是仓库默认分支，不能在 GitLab 删除；请先更换默认分支");
        }
        if (remote != null && Boolean.TRUE.equals(remote.protectedBranch)) {
            throw AppException.badRequest("「" + b.getName() + "」是受保护分支，请先在 GitLab 解除保护后再删除");
        }
        gitLab.deleteBranch(repo.getRepoUrl(), repo.getProjectRef(), token, b.getName());
    }

    public com.hourglass.dto.PageResult<DevBranchLog> logs(
            String workspaceId, String userId, String id, int offset, int limit) {
        DevBranch b = get(workspaceId, id);
        branchAccess.assertView(workspaceId, userId, b);
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        int total = branchMapper.countLogs(id);
        List<DevBranchLog> items = total <= safeOffset ? new ArrayList<DevBranchLog>()
                : branchMapper.selectLogs(id, safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    /** 分支详情里的「关联任务」：未完成的排前面，同优先级按创建顺序；隐藏项目下的任务不返回 */
    public com.hourglass.dto.PageResult<Task> tasks(
            String workspaceId, String userId, String id, int offset, int limit) {
        DevBranch b = get(workspaceId, id);
        branchAccess.assertView(workspaceId, userId, b);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        int total = taskMapper.countActiveByBranch(workspaceId, id, viewerId);
        List<Task> items = total <= safeOffset ? new ArrayList<Task>()
                : taskMapper.selectByBranchPage(workspaceId, id, viewerId, safeOffset, safeLimit);
        taskQueries.mergeTaskExtras(workspaceId, items);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    /* ==================== 内部 ==================== */

    /** 分支负责人不是操作者时才通知 */
    private void notifyOwner(DevBranch b, String actorId, String title, String body) {
        String owner = Texts.trimToNull(b.getOwnerUserId());
        if (owner == null || owner.equals(actorId)) {
            return;
        }
        notificationEvents.notifyLinkedActor(actorId, owner, b.getWorkspaceId(),
                UserNotificationPreferenceService.DEMAND_STATUS, title, body,
                "branch", b.getId(), b.getReqId());
    }

    /** 新建时按初始状态盖上第一个时间点（其余留空，等真正进入再写） */
    private void stampInitial(DevBranch b, String status) {
        LocalDateTime now = LocalDateTime.now();
        if (ST_DEV.equals(status)) {
            b.setDevAt(now);
        } else if (ST_TESTING.equals(status)) {
            b.setTestAt(now);
        } else if (ST_MERGING.equals(status)) {
            b.setMergeAt(now);
        } else if (ST_RELEASED.equals(status)) {
            b.setReleasedAt(now);
        }
    }

    private void applyOwner(DevBranch b, String userId, String owner, String ownerUserId) {
        String ou = Texts.trimToNull(ownerUserId);
        if (ou != null) {
            AppUser u = userMapper.selectById(ou);
            if (u == null) {
                throw AppException.badRequest("负责人账号不存在：" + ou);
            }
            b.setOwnerUserId(ou);
            b.setOwner(Texts.cut(Texts.trimToNull(owner) == null ? u.getDisplayName() : owner.trim(), 32));
            return;
        }
        String name = Texts.trimToNull(owner);
        if (name == null) {
            /* 不填负责人 = 默认当前用户 */
            AppUser me = userMapper.selectById(userId);
            b.setOwner(me == null ? null : Texts.cut(me.getDisplayName(), 32));
            b.setOwnerUserId(userId);
        } else {
            b.setOwner(Texts.cut(name, 32));
            b.setOwnerUserId(null);
        }
    }

    private void log(String userId, String workspaceId, String branchId, String action,
                     String from, String to, String detail) {
        DevBranchLog l = new DevBranchLog();
        l.setId(Ids.gen("BL"));
        l.setWorkspaceId(workspaceId);
        l.setBranchId(branchId);
        l.setAction(action);
        l.setFromStatus(from);
        l.setToStatus(to);
        l.setDetail(Texts.cut(detail, 200));
        AppUser u = userMapper.selectById(userId);
        l.setActorName(u == null ? null : Texts.cut(u.getDisplayName(), 32));
        l.setActorUserId(userId);
        l.setActorType("user");
        branchMapper.insertLog(l);
    }

    private String normalizeName(String raw) {
        String name = Texts.trimToNull(raw);
        if (name == null) {
            throw AppException.badRequest("请填写分支名");
        }
        if (name.length() > 80) {
            throw AppException.badRequest("分支名不能超过 80 字");
        }
        return name;
    }

    private String normalizeStatus(String raw, String fallback) {
        String s = Texts.trimToNull(raw);
        if (s == null) {
            return fallback;
        }
        if (!LABELS.containsKey(s)) {
            throw AppException.badRequest("分支状态不合法：" + s);
        }
        return s;
    }

    private String normalizeTarget(String raw) {
        String t = Texts.trimToNull(raw);
        if (t == null) {
            return null;
        }
        if (t.length() > 80) {
            throw AppException.badRequest("目标分支不能超过 80 字");
        }
        return t;
    }

    /** 空串统一按 null（空间级公共分支）处理；非空时必须是本空间的项目 */
    private String normalizeReqId(String workspaceId, String raw) {
        String reqId = Texts.trimToNull(raw);
        if (reqId == null) {
            return null;
        }
        Requirement r = requirementMapper.selectById(reqId);
        if (r == null || !workspaceId.equals(r.getWorkspaceId())) {
            throw AppException.badRequest("所属项目不存在：" + reqId);
        }
        return reqId;
    }

    private String reqIdLabel(String reqId) {
        return reqId == null ? "空间级公共" : reqId;
    }

    private static boolean eq(String a, String b) {
        return a == null ? b == null : a.equals(b);
    }

    private static String nz(String v) {
        return v == null || v.isEmpty() ? "（空）" : v;
    }

    private static String join(List<String> parts) {
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (sb.length() > 0) {
                sb.append("；");
            }
            sb.append(p);
        }
        return sb.toString();
    }
}

package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.BoardResponse;
import com.hourglass.dto.ReqProgress;
import com.hourglass.dto.ReviewCountRow;
import com.hourglass.dto.ReviewHourLog;
import com.hourglass.dto.ReviewHourLogPage;
import com.hourglass.dto.ReviewHourLogSummary;
import com.hourglass.dto.ReviewResponse;
import com.hourglass.dto.WorkSumRow;
import com.hourglass.entity.Task;
import com.hourglass.entity.TimeAgg;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TimeLogMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
public class ReviewService {

    /** 回顾页工时下钻单页上限：页面列表统一最多 100 条 */
    private static final int HOUR_LOG_MAX_LIMIT = 100;

    private final TaskMapper taskMapper;
    private final RequirementService requirementService;
    private final TimeLogMapper timeLogMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final ProjectAccessService projectAccess;
    /** 发布事实投影：回顾页的工作项行要与管理页同源显示「已发布」徽标 */
    private final TaskPublicationService publications;
    @org.springframework.beans.factory.annotation.Autowired
    private TaskQueryService taskQueries;

    public ReviewService(TaskMapper taskMapper, RequirementService requirementService, TimeLogMapper timeLogMapper,
                         WorkspaceMemberMapper memberMapper, ProjectAccessService projectAccess,
                         TaskPublicationService publications) {
        this.taskMapper = taskMapper;
        this.requirementService = requirementService;
        this.timeLogMapper = timeLogMapper;
        this.memberMapper = memberMapper;
        this.projectAccess = projectAccess;
        this.publications = publications;
    }

    /** 成员显示名（成员查询已 JOIN 出 display_name，缺省回退登录名/ID） */
    private static String memberDisplayName(WorkspaceMember m) {
        String name = m.getDisplayName() == null ? null : m.getDisplayName().trim();
        if (name == null || name.isEmpty()) {
            name = m.getUsername() == null ? null : m.getUsername().trim();
        }
        return name == null || name.isEmpty() ? m.getUserId() : name;
    }

    /** 兼容旧调用（不带用户时工作区工时的"我的"部分按 0 计） */
    public ReviewResponse review(String workspaceId, Integer weekOffset) {
        return review(workspaceId, null, null, weekOffset, false);
    }

    public ReviewResponse review(String workspaceId, String userId, Integer weekOffset) {
        return review(workspaceId, userId, null, weekOffset, false);
    }

    /** 空间口径（团队周回顾）：完成、进行中与工时覆盖整个空间 */
    public ReviewResponse review(String workspaceId, String userId, String reqId, Integer weekOffset) {
        return review(workspaceId, userId, reqId, weekOffset, false);
    }

    /**
     * 周回顾。reqId 非空时只看该项目（项目维度回顾），否则看整个空间。
     * mine=true 时只算当前用户负责的工作项（页面「我的 → 周回顾」的个人口径）。
     * 项目不在当前用户可见范围内时按"不存在"处理。
     */
    public ReviewResponse review(String workspaceId, String userId, String reqId, Integer weekOffset, boolean mine) {
        return review(workspaceId, userId, reqId, null, weekOffset, null, null, null, mine);
    }

    /**
     * 周期回顾：period=week|month|range 决定窗口，offset 为周/月偏移，from/to 用于自定义区间。
     * 所有聚合都按解析出的 [from, before) 取数；上一窗口等长，供环比使用。
     */
    public ReviewResponse review(String workspaceId, String userId, String reqId, String period,
                                 Integer weekOffset, Integer offset, String from, String to, boolean mine) {
        String scopeReq = normalizeReqId(reqId);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        List<ReqProgress> reqs = requirementService.list(workspaceId, userId);
        ReqProgress scopedReq = scopedRequirement(reqs, scopeReq);
        /* 负责人收敛：账号ID为权威，显示名只兜底未回填账号的历史数据 */
        boolean personal = mine && userId != null;
        String ownerUserId = personal ? userId : null;
        String ownerName = personal ? myDisplayName(workspaceId, userId) : null;
        String meName = personal ? (ownerName == null ? "我" : ownerName) : null;

        LocalDate today = LocalDate.now();
        LocalDate monday = today.minusDays(today.getDayOfWeek().getValue() - 1);

        /* 兼容旧调用：只说周且不带 weekOffset/offset 时，仍按「最近有完成记录的周」定位 */
        boolean weekMode = period == null || period.trim().isEmpty()
                || ReviewPeriod.WEEK.equals(period.trim().toLowerCase());
        Integer resolvedWeekOffset = weekOffset;
        if (weekMode && weekOffset == null && offset == null) {
            resolvedWeekOffset = autoOffset(workspaceId, viewerId, scopeReq, monday, ownerUserId, ownerName);
        }
        ReviewPeriod rp = ReviewPeriod.resolve(period, resolvedWeekOffset, offset, from, to);
        LocalDate start = rp.start;
        LocalDate before = rp.beforeDate;
        /* 历史窗口才需要在 SQL 里收敛「周期内有日志活动」；进行中的周期按当前状态即可 */
        boolean historical = rp.endedBeforeToday();

        ReviewResponse resp = new ReviewResponse();
        resp.setWeekOffset(ReviewPeriod.WEEK.equals(rp.period) ? rp.offset : 0);
        resp.setPeriod(rp.period);
        resp.setOffset(rp.offset);
        resp.setWeekStart(start.toString());
        resp.setWeekEnd(rp.end.toString());
        resp.setLabel(rp.label);
        resp.setPrevLabel(rp.prevLabel);
        resp.setPrevStart(rp.prevStart.toString());
        resp.setPrevEnd(rp.prevEnd.toString());
        resp.setRangeLabel(rp.rangeLabel);
        resp.setReqId(scopedReq == null ? null : scopedReq.getId());
        resp.setReqName(scopedReq == null ? null : scopedReq.getName());

        /* 本周完成：一次查询取回列表，统计量由这份小结果集在内存里汇总 */
        List<Task> completed = taskMapper.selectCompletedBetween(workspaceId, viewerId, scopeReq,
                ownerUserId, ownerName, start, before);
        publications.enrichTasks(workspaceId, completed);
        resp.setCompleted(completed);

        int done = completed.size();
        int withDue = 0;
        int onTime = 0;
        Map<String, Integer> memberCount = new LinkedHashMap<String, Integer>();
        for (Task t : completed) {
            if (t.getDueDate() != null) {
                withDue++;
                if (!t.getCompletedAt().toLocalDate().isAfter(t.getDueDate())) {
                    onTime++;
                }
            }
            memberCount.merge(t.getOwner(), 1, Integer::sum);
        }
        ReviewResponse.Stats stats = new ReviewResponse.Stats();
        stats.setDone(done);
        stats.setWithDue(withDue);
        stats.setOnTime(onTime);
        // 口径：按期率分母=设置有截止日期的完成项；无截止日期的完成项不计入延期
        stats.setLate(withDue - onTime);
        stats.setOnTimeRate(withDue == 0 ? 0 : (int) Math.round(onTime * 100.0 / withDue));
        stats.setMembers(personal ? 1 : memberCount.size());
        resp.setStats(stats);

        /* N-5：成员贡献以空间成员全集为准，工时只取本周期。
           原实现只遍历"本周完成过任务的人"，且工时取全量累计 —— 只计时没完成的在册成员
           会被误并进"已离开成员"，列表上的工时也不是本周值。 */
        List<WorkspaceMember> members = memberMapper.selectByWorkspace(workspaceId);
        Set<String> memberIds = new HashSet<String>();
        for (WorkspaceMember m : members) {
            if (m.getUserId() != null) {
                memberIds.add(m.getUserId());
            }
        }
        Map<String, Integer> weekUserMinutes = new HashMap<String, Integer>();
        int nonMemberMinutes = 0;
        for (TimeAgg a : timeLogMapper.sumBetweenByWorkspaceGroupByUser(workspaceId,
                start.atStartOfDay(), before.atStartOfDay(), viewerId, scopeReq)) {
            int mm = a.getTotalMinutes() == null ? 0 : a.getTotalMinutes();
            if (a.getUserId() != null && memberIds.contains(a.getUserId())) {
                Integer old = weekUserMinutes.get(a.getUserId());
                weekUserMinutes.put(a.getUserId(), (old == null ? 0 : old) + mm);
            } else {
                nonMemberMinutes += mm;
            }
        }
        List<ReviewResponse.MemberStat> memberStats = new ArrayList<ReviewResponse.MemberStat>();
        if (personal) {
            /* 个人口径只返回我自己一行：页面不展示他人，AI 周报也不会把团队数据带出去 */
            ReviewResponse.MemberStat me = new ReviewResponse.MemberStat();
            me.setName(meName);
            me.setCount(done);
            Integer myMinutes = weekUserMinutes.get(userId);
            me.setMinutes(myMinutes == null ? 0 : myMinutes);
            memberStats.add(me);
        } else {
            Map<String, Integer> nameMinutes = new HashMap<String, Integer>();
            for (WorkspaceMember m : members) {
                Integer mm = weekUserMinutes.get(m.getUserId());
                if (mm != null) {
                    String name = memberDisplayName(m);
                    Integer old = nameMinutes.get(name);
                    nameMinutes.put(name, (old == null ? 0 : old) + mm);
                }
            }
            Map<String, Integer> doneLeft = new LinkedHashMap<String, Integer>(memberCount);
            Set<String> seenNames = new HashSet<String>();
            for (WorkspaceMember m : members) {
                String name = memberDisplayName(m);
                if (!seenNames.add(name)) {
                    continue; // 同名成员合并成一行，避免出现两条一样的名字
                }
                ReviewResponse.MemberStat ms = new ReviewResponse.MemberStat();
                ms.setName(name);
                Integer c = doneLeft.remove(name);
                ms.setCount(c == null ? 0 : c);
                Integer mm = nameMinutes.get(name);
                ms.setMinutes(mm == null ? 0 : mm);
                memberStats.add(ms);
            }
            /* 负责人只存了文本（历史值 / 非成员）的任务：保留完成数，工时归不到账号 */
            for (Map.Entry<String, Integer> e : doneLeft.entrySet()) {
                ReviewResponse.MemberStat ms = new ReviewResponse.MemberStat();
                ms.setName(e.getKey());
                ms.setCount(e.getValue());
                ms.setMinutes(0);
                memberStats.add(ms);
            }
        }
        resp.setMembers(memberStats);

        /* N-5：工时（本空间全员 / 我的 / 本周期全空间）一次聚合 */
        WorkSumRow work = timeLogMapper.sumWork(workspaceId, userId,
                start.atStartOfDay(), before.atStartOfDay(), viewerId, scopeReq);
        ReviewResponse.WorkMinutes wm = new ReviewResponse.WorkMinutes();
        if (work != null) {
            /* 个人口径不回传空间总额，避免个人页面带着团队数据 */
            if (!personal) {
                wm.setSpace(work.getTotalAll());
                wm.setSpaceWeek(work.getWeekAll());
            }
            wm.setMine(work.getTotalMine());
            wm.setMineWeek(work.getWeekMine());
        }
        resp.setWorkMinutes(wm);

        /* 成员退出空间（或被删号）后，其工时仍留在空间总额里：本周期内无法归到在册成员的
           部分单独成行，让"成员贡献合计"与"本周全空间"能对上。 */
        if (!personal && nonMemberMinutes > 0) {
            ReviewResponse.MemberStat ms = new ReviewResponse.MemberStat();
            ms.setName("已离开成员 / 未在册");
            ms.setCount(0);
            ms.setMinutes(nonMemberMinutes);
            memberStats.add(ms);
        }

        /* O-10：进度 100% 但未入已完成列 → 单独成组，不静默漏统计 */
        List<Task> pendingDone = taskMapper.selectPendingDone(workspaceId, viewerId, scopeReq,
                ownerUserId, ownerName);
        publications.enrichTasks(workspaceId, pendingDone);
        resp.setPendingDone(pendingDone);

        /* 「进行中」= 已经开工、还没做完的任务 —— 按所在列判断（非「已完成」、非「待处理」）。
           历史周期由 SQL 收敛到「该周期内有日志活动」且「周期结束时已存在」。 */
        List<Task> progressTasks = taskMapper.selectProgressTasks(workspaceId, viewerId, scopeReq,
                ownerUserId, ownerName, start, before, historical);
        publications.enrichTasks(workspaceId, progressTasks);
        resp.setProgressTasks(progressTasks);

        /* 项目维度回顾只展示当前项目；个人回顾只展示本周有我做的工作的项目；空间回顾展示全部可见项目 */
        if (scopedReq != null) {
            List<ReqProgress> only = new ArrayList<ReqProgress>();
            only.add(scopedReq);
            resp.setReqDist(only);
            /* 只看项目时，没有完成/工时的成员不必占位展示 */
            for (int i = memberStats.size() - 1; i >= 0; i--) {
                ReviewResponse.MemberStat ms = memberStats.get(i);
                if (ms.getCount() == 0 && ms.getMinutes() == 0) {
                    memberStats.remove(i);
                }
            }
        } else if (personal) {
            Set<String> touchedReqIds = new HashSet<String>();
            for (Task t : completed) {
                if (t.getReqId() != null) {
                    touchedReqIds.add(t.getReqId());
                }
            }
            for (Task t : pendingDone) {
                if (t.getReqId() != null) {
                    touchedReqIds.add(t.getReqId());
                }
            }
            for (Task t : progressTasks) {
                if (t.getReqId() != null) {
                    touchedReqIds.add(t.getReqId());
                }
            }
            List<ReqProgress> mineReqs = new ArrayList<ReqProgress>();
            for (ReqProgress r : reqs) {
                if (touchedReqIds.contains(r.getId())) {
                    mineReqs.add(r);
                }
            }
            resp.setReqDist(mineReqs);
        } else {
            resp.setReqDist(reqs);
        }

        /* 未完成任务的计数与到期分布：一次条件 SUM，替代对全部任务的三次遍历 */
        ReviewCountRow rc = taskMapper.countReviewStatus(workspaceId, viewerId, scopeReq,
                ownerUserId, ownerName, today);
        BoardResponse.Counts counts = new BoardResponse.Counts();
        if (rc != null) {
            counts.setOver(rc.getOver());
            counts.setToday(rc.getToday());
            counts.setSoon(rc.getSoon());
            resp.setOpenP0(rc.getOpenP0());
            resp.setDoing(rc.getDoing());
            resp.setBacklog(rc.getBacklog());
            resp.setEnded(rc.getEnded());
        }
        resp.setCounts(counts);
        List<Task> returned = new ArrayList<Task>(completed);
        returned.addAll(resp.getPendingDone());
        returned.addAll(resp.getProgressTasks());
        taskQueries.mergeTaskExtras(workspaceId, returned);
        return resp;
    }

    /**
     * 工时下钻：口径与 {@link #review} 的 workMinutes 一致（可见项目 + 项目范围 + 已结束记录）。
     * mine=true 时只取当前用户自己的计时；历史周与本周走同一接口。
     */
    public ReviewHourLogPage hourLogs(String workspaceId, String userId, String reqId, Integer weekOffset,
                                      boolean mine, int offset, int limit) {
        return hourLogs(workspaceId, userId, reqId, null, weekOffset, null, null, null, mine, offset, limit);
    }

    /** 周期版工时下钻：窗口与 /api/review 完全同源，明细按 offset + limit 分页。 */
    public ReviewHourLogPage hourLogs(String workspaceId, String userId, String reqId, String period,
                                      Integer weekOffset, Integer periodOffset, String from, String to,
                                      boolean mine, int offset, int limit) {
        String scopeReq = normalizeReqId(reqId);
        if (scopeReq != null) {
            scopedRequirement(requirementService.list(workspaceId, userId), scopeReq);
        }
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        LocalDate today = LocalDate.now();
        LocalDate monday = today.minusDays(today.getDayOfWeek().getValue() - 1);
        String ownerUserId = mine ? userId : null;
        String ownerName = mine ? myDisplayName(workspaceId, userId) : null;
        /* 未指定周期时与 /api/review 取同一个默认窗口，避免两个接口对不上 */
        boolean weekMode = period == null || period.trim().isEmpty()
                || ReviewPeriod.WEEK.equals(period.trim().toLowerCase());
        Integer resolvedWeekOffset = weekOffset;
        if (weekMode && weekOffset == null && periodOffset == null) {
            resolvedWeekOffset = autoOffset(workspaceId, viewerId, scopeReq, monday, ownerUserId, ownerName);
        }
        ReviewPeriod r = ReviewPeriod.resolve(period, resolvedWeekOffset, periodOffset, from, to);
        LocalDate start = r.start;
        LocalDate before = r.beforeDate;
        int safeOffset = Math.max(0, offset);
        int safeLimit = limit <= 0 ? HOUR_LOG_MAX_LIMIT : Math.min(limit, HOUR_LOG_MAX_LIMIT);
        String scopedUser = mine ? userId : null;

        ReviewHourLogSummary summary = timeLogMapper.summaryReviewHourLogs(workspaceId, viewerId, scopeReq,
                scopedUser, start.atStartOfDay(), before.atStartOfDay());
        List<ReviewHourLog> items = summary.getTotal() <= safeOffset ? new ArrayList<ReviewHourLog>()
                : timeLogMapper.selectReviewHourLogs(workspaceId, viewerId, scopeReq, scopedUser,
                        start.atStartOfDay(), before.atStartOfDay(), safeOffset, safeLimit);

        ReviewHourLogPage page = new ReviewHourLogPage();
        page.setPeriod(r.period);
        page.setLabel(r.label);
        page.setRangeLabel(r.rangeLabel);
        page.setWeekOffset(ReviewPeriod.WEEK.equals(r.period) ? r.offset : 0);
        page.setWeekStart(start.toString());
        page.setWeekEnd(r.end.toString());
        page.setTotal(summary.getTotal());
        page.setOffset(safeOffset);
        page.setLimit(safeLimit);
        page.setHasMore(safeOffset + items.size() < summary.getTotal());
        page.setTotalMinutes(summary.getTotalMinutes());
        page.setItems(items);
        return page;
    }

    /** 项目范围校验：不存在或不可见的项目一律按“不存在”处理，与 /api/review 同口径 */
    private ReqProgress scopedRequirement(List<ReqProgress> reqs, String scopeReq) {
        if (scopeReq == null) {
            return null;
        }
        for (ReqProgress r : reqs) {
            if (scopeReq.equals(r.getId())) {
                return r;
            }
        }
        throw AppException.notFound("项目不存在或你没有访问权限：" + scopeReq);
    }

    /**
     * 未指定周时：从本周往前找最近一个有完成记录的周，都没有则返回上周。
     * ownerUserId 非空时按该用户的完成记录定位（个人回顾不能因为同事完成过就停在本周）。
     */
    private int autoOffset(String workspaceId, String viewerId, String reqId, LocalDate monday,
                           String ownerUserId, String ownerName) {
        java.time.LocalDateTime latest = taskMapper.selectLatestCompletedAt(workspaceId, viewerId, reqId,
                ownerUserId, ownerName);
        if (latest == null) {
            return -1;
        }
        LocalDate weekStart = latest.toLocalDate().minusDays(latest.getDayOfWeek().getValue() - 1);
        int offset = (int) ChronoUnit.WEEKS.between(monday, weekStart);
        return Math.max(-12, Math.min(0, offset));
    }

    /** 当前用户在空间里的显示名（历史任务 owner_user_id 为空时用它兜底）；不在册返回 null */
    private String myDisplayName(String workspaceId, String userId) {
        if (userId == null) {
            return null;
        }
        WorkspaceMember me = memberMapper.selectMember(workspaceId, userId);
        return me == null ? null : memberDisplayName(me);
    }

    private static String normalizeReqId(String reqId) {
        if (reqId == null) {
            return null;
        }
        String s = reqId.trim();
        return s.isEmpty() ? null : s;
    }

}

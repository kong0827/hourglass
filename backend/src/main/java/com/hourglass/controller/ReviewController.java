package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.ReviewHourLogPage;
import com.hourglass.dto.ReviewTeamDetailPage;
import com.hourglass.dto.ReviewTeamMemberPage;
import com.hourglass.dto.ReviewWeeklyDraftRequest;
import com.hourglass.dto.ReviewWeeklyDraftView;
import com.hourglass.entity.Workspace;
import com.hourglass.service.ReviewService;
import com.hourglass.service.ReviewTeamService;
import com.hourglass.service.ReviewWeeklyDraftService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ReviewController {

    private final ReviewService reviewService;
    private final ReviewTeamService reviewTeamService;
    private final ReviewWeeklyDraftService weeklyDraftService;
    private final WorkspaceService workspaceService;

    public ReviewController(ReviewService reviewService, ReviewTeamService reviewTeamService,
                            ReviewWeeklyDraftService weeklyDraftService,
                            WorkspaceService workspaceService) {
        this.reviewService = reviewService;
        this.reviewTeamService = reviewTeamService;
        this.weeklyDraftService = weeklyDraftService;
        this.workspaceService = workspaceService;
    }

    /**
     * 工作回顾：period=week|month|range + offset / from / to 切周期；weekOffset 兼容旧调用。
     * scope=mine（默认）是个人回顾；scope=team 需要空间主 / 管理员，role 只过滤成员类明细。
     */
    @GetMapping("/api/review")
    public ApiResult<?> review(@RequestParam(required = false) String workspace,
                               @RequestParam(required = false) Integer weekOffset,
                               @RequestParam(required = false) String period,
                               @RequestParam(required = false) Integer offset,
                               @RequestParam(required = false) String from,
                               @RequestParam(required = false) String to,
                               @RequestParam(required = false) String reqId,
                               @RequestParam(required = false) Boolean mine,
                               @RequestParam(required = false) String scope,
                               @RequestParam(required = false) String role) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        if ("team".equals(scope)) {
            return ApiResult.ok(reviewTeamService.team(ws.getId(), userId, reqId, period,
                    weekOffset, offset, from, to, role));
        }
        boolean personal = !Boolean.FALSE.equals(mine);
        return ApiResult.ok(reviewService.review(ws.getId(), userId, reqId, period,
                weekOffset, offset, from, to, personal));
    }

    /** 团队统计矩阵子项的就地展开：offset + limit 分页，total 为同口径总数。 */
    @GetMapping("/api/review/team/detail")
    public ApiResult<ReviewTeamDetailPage> teamDetail(@RequestParam(required = false) String workspace,
                                                      @RequestParam(required = false) Integer weekOffset,
                                                      @RequestParam(required = false) String period,
                                                      @RequestParam(required = false) Integer offset,
                                                      @RequestParam(required = false) String from,
                                                      @RequestParam(required = false) String to,
                                                      @RequestParam(required = false) String reqId,
                                                      @RequestParam String key,
                                                      @RequestParam(required = false) Integer rowOffset,
                                                      @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(reviewTeamService.detail(ws.getId(), userId, reqId, period,
                weekOffset, offset, from, to, key, rowOffset, limit));
    }

    /** 成员下钻：tab=done|open|risk|hours，四类都按 offset + limit 分页。 */
    @GetMapping("/api/review/team/member")
    public ApiResult<ReviewTeamMemberPage> teamMember(@RequestParam(required = false) String workspace,
                                                      @RequestParam(required = false) Integer weekOffset,
                                                      @RequestParam(required = false) String period,
                                                      @RequestParam(required = false) Integer offset,
                                                      @RequestParam(required = false) String from,
                                                      @RequestParam(required = false) String to,
                                                      @RequestParam(required = false) String reqId,
                                                      @RequestParam String userId,
                                                      @RequestParam(required = false) String tab,
                                                      @RequestParam(required = false) Integer rowOffset,
                                                      @RequestParam(required = false) Integer limit) {
        String who = CurrentUser.id();
        Workspace ws = workspaceService.resolve(who, workspace);
        return ApiResult.ok(reviewTeamService.member(ws.getId(), who, reqId, period,
                weekOffset, offset, from, to, userId, tab, rowOffset, limit));
    }

    /** 工时下钻：与 /api/review 的 workMinutes 同口径；mine=true 只看自己，分页最多 100 条 */
    @GetMapping("/api/review/hour-logs")
    public ApiResult<ReviewHourLogPage> hourLogs(@RequestParam(required = false) String workspace,
                                                 @RequestParam(required = false) Integer weekOffset,
                                                 @RequestParam(required = false) String period,
                                                 @RequestParam(required = false) Integer offset,
                                                 @RequestParam(required = false) String from,
                                                 @RequestParam(required = false) String to,
                                                 @RequestParam(required = false) String reqId,
                                                 @RequestParam(required = false) Boolean mine,
                                                 @RequestParam(required = false) Integer rowOffset,
                                                 @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(reviewService.hourLogs(ws.getId(), userId, reqId, period,
                weekOffset, offset, from, to, Boolean.TRUE.equals(mine),
                rowOffset == null ? 0 : rowOffset, limit == null ? 0 : limit));
    }

    /** 团队周回顾草稿读取：按周一日期定位该周（含项目范围）已保存的总结与下周关注点。 */
    @GetMapping("/api/review/team/draft")
    public ApiResult<ReviewWeeklyDraftView> teamDraft(@RequestParam(required = false) String workspace,
                                                      @RequestParam(required = false) Integer weekOffset,
                                                      @RequestParam(required = false) String reqId) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(weeklyDraftService.load(userId, ws.getId(), weekOffset, reqId));
    }

    /** 团队周回顾草稿保存：人工编辑后的两段文本按周覆盖写，权限与团队周回顾一致。 */
    @PutMapping("/api/review/team/draft")
    public ApiResult<ReviewWeeklyDraftView> saveTeamDraft(@RequestBody(required = false) ReviewWeeklyDraftRequest req,
                                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(weeklyDraftService.save(userId, ws.getId(), req));
    }
}

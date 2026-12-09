package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.dto.MyDemandQuery;
import com.hourglass.service.MyWorkService;
import com.hourglass.service.VersionTestService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 「我的工作」多角色个人工作台：页签计数与需求队列。
 *
 * <p>工作项仍走 /api/my-tasks（跨空间），这里只补需求侧；
 * 需求与评审按当前空间，关注关系读 demand_watch。
 */
@RestController
public class MyWorkController {

    private final MyWorkService myWorkService;
    private final VersionTestService versionTestService;

    public MyWorkController(MyWorkService myWorkService, VersionTestService versionTestService) {
        this.myWorkService = myWorkService;
        this.versionTestService = versionTestService;
    }

    /** 页签徽标：待我处理（工作项并集 + 待评审）/ 我发起的（需求 + 工作项）/ 我关注的 */
    @GetMapping("/api/my-work/counts")
    public ApiResult<Map<String, Object>> counts(@RequestParam(required = false) Integer createdRecent,
                                                 @RequestParam(required = false) Integer watchedRecent,
                                                 @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(myWorkService.counts(ctx.getWsId(), ctx.getUserId(),
                createdRecent == null ? MyWorkService.DEFAULT_RECENT_DAYS : createdRecent,
                watchedRecent == null ? MyWorkService.DEFAULT_RECENT_DAYS : watchedRecent));
    }

    /** 待我执行：指派给我、未完成的测试计划 */
    @GetMapping("/api/my-work/test-plans")
    public ApiResult<Map<String, Object>> testPlans(@RequestParam(required = false) Integer offset,
                                                    @RequestParam(required = false) Integer limit,
                                                    @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(myWorkService.testPlans(ctx.getWsId(), ctx.getUserId(),
                offset == null ? 0 : offset, limit == null ? 20 : limit));
    }

    /** 待我确认：指派给我的人工确认型里程碑 */
    @GetMapping("/api/my-work/milestones")
    public ApiResult<Map<String, Object>> milestones(@RequestParam(required = false) Integer offset,
                                                     @RequestParam(required = false) Integer limit,
                                                     @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(myWorkService.milestones(ctx.getWsId(), ctx.getUserId(),
                offset == null ? 0 : offset, limit == null ? 20 : limit));
    }

    /** 待我接收：收件人是我、尚未接收的版本提测单 */
    @GetMapping("/api/my-work/test-submissions")
    public ApiResult<Map<String, Object>> testSubmissions(@RequestParam(required = false) Integer offset,
                                                          @RequestParam(required = false) Integer limit,
                                                          @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(versionTestService.myPending(ctx.getUserId(), ctx.getWsId(),
                offset == null ? 0 : offset, limit == null ? 20 : limit));
    }

    /** 我发起的 / 我关注的 / 待我评审：分页、关键词、优先级与项目筛选 */
    @GetMapping("/api/my-demands")
    public ApiResult<Map<String, Object>> demands(@RequestParam(required = false) String view,
                                                  @RequestParam(required = false) String status,
                                                  @RequestParam(required = false) String q,
                                                  @RequestParam(required = false) String pris,
                                                  @RequestParam(required = false) String reqs,
                                                  @RequestParam(required = false) String sort,
                                                  @RequestParam(required = false) Integer recent,
                                                  @RequestParam(required = false) Integer offset,
                                                  @RequestParam(required = false) Integer limit,
                                                  @CurrentWorkspace WorkspaceCtx ctx) {
        MyDemandQuery query = new MyDemandQuery();
        query.setView(view);
        query.setStatus(status);
        query.setRecentDays(recent == null ? 0 : Math.max(0, recent));
        query.setQ(com.hourglass.common.Texts.trimToNull(q));
        query.setPris(splitCsv(pris));
        query.setReqs(splitCsv(reqs));
        query.setSort(sort);
        query.setOffset(offset == null ? 0 : offset);
        query.setLimit(limit == null ? 20 : limit);
        return ApiResult.ok(myWorkService.demands(ctx.getWsId(), ctx.getUserId(), query));
    }

    private static List<String> splitCsv(String v) {
        List<String> list = new ArrayList<String>();
        if (v == null || v.trim().isEmpty()) {
            return list;
        }
        for (String part : v.split(",")) {
            String s = part.trim();
            if (!s.isEmpty()) {
                list.add(s);
            }
        }
        return list;
    }
}

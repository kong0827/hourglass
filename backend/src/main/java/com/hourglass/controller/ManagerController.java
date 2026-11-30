package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.dto.PageResult;
import com.hourglass.service.ManagerService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/** 管理组项目组合、报表、负载、风险与催办。 */
@RestController
@RequestMapping("/api/manager")
public class ManagerController {

    private final ManagerService managerService;

    public ManagerController(ManagerService managerService) {
        this.managerService = managerService;
    }

    @GetMapping("/portfolio")
    public ApiResult<Map<String, Object>> portfolio(@CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(managerService.portfolio(ctx.getWsId(), ctx.getUserId()));
    }

    /** 组合路线图：未来 N 周（默认 8 周）内可见项目的版本与里程碑，按目标日排序。 */
    @GetMapping("/roadmap")
    public ApiResult<Map<String, Object>> roadmap(@RequestParam(required = false) Integer weeks,
                                                  @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(managerService.roadmap(ctx.getWsId(), ctx.getUserId(), weeks));
    }

    @GetMapping("/projects/{reqId}")
    public ApiResult<Map<String, Object>> project(@PathVariable String reqId,
                                                  @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(managerService.project(ctx.getWsId(), reqId, ctx.getUserId()));
    }

    public ApiResult<Map<String, Object>> reports(String reqId, WorkspaceCtx ctx) {
        return ApiResult.ok(managerService.reports(ctx.getWsId(), reqId, ctx.getUserId()));
    }

    @GetMapping("/reports")
    public ApiResult<Map<String, Object>> reports(@RequestParam(required = false) String reqId,
                                                  @RequestParam(required = false) String roleTitle,
                                                  @RequestParam(required = false) String companyName,
                                                  @RequestParam(required = false) String department,
                                                  @RequestParam(required = false) String versionId,
                                                  @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(managerService.reports(ctx.getWsId(), reqId, ctx.getUserId(),
                roleTitle, companyName, versionId, department));
    }

    @GetMapping("/reports/tasks")
    public ApiResult<PageResult<Map<String, Object>>> reportTasks(
            @RequestParam(required = false) String reqId,
            @RequestParam(required = false) String roleTitle,
            @RequestParam(required = false) String companyName,
            @RequestParam(required = false) String chart,
            @RequestParam(required = false) String weekStart,
            @RequestParam(required = false) String state,
            @RequestParam(required = false) String bucket,
            @RequestParam(required = false) String date,
            @RequestParam(required = false) String versionId,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String pub,
            @RequestParam(required = false) String department,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(managerService.reportTasks(ctx.getWsId(), ctx.getUserId(),
                reqId, roleTitle, companyName, chart, weekStart, state, bucket, date,
                versionId, offset, limit, pub, department));
    }

    public ApiResult<Map<String, Object>> workload(WorkspaceCtx ctx) {
        return ApiResult.ok(managerService.workload(ctx.getWsId(), ctx.getUserId()));
    }

    @GetMapping("/workload")
    public ApiResult<Map<String, Object>> workload(@RequestParam(required = false) String from,
                                                   @RequestParam(required = false) String to,
                                                   @RequestParam(required = false) String reqId,
                                                   @RequestParam(required = false) String roleTitle,
                                                   @RequestParam(required = false) String companyName,
                                                   @RequestParam(required = false) String department,
                                                   @CurrentWorkspace WorkspaceCtx ctx) {
        if (from != null || to != null) {
            return ApiResult.ok(managerService.workloadRange(ctx.getWsId(), ctx.getUserId(),
                    from, to, reqId, roleTitle, companyName, department));
        }
        return ApiResult.ok(managerService.workload(ctx.getWsId(), ctx.getUserId(), reqId, roleTitle,
                companyName, department));
    }

    @GetMapping("/risks")
    public ApiResult<Map<String, Object>> risks(@CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(managerService.risks(ctx.getWsId(), ctx.getUserId()));
    }

    @GetMapping("/investment")
    public ApiResult<Map<String, Object>> investment(@RequestParam(required = false) String from,
                                                     @RequestParam(required = false) String to,
                                                     @RequestParam(required = false) String reqId,
                                                     @RequestParam(required = false) String roleTitle,
                                                     @RequestParam(required = false) String companyName,
                                                     @RequestParam(required = false) String department,
                                                     @RequestParam(required = false) List<String> memberUserIds,
                                                     @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(managerService.investment(ctx.getWsId(), ctx.getUserId(),
                from, to, reqId, roleTitle, companyName, memberUserIds, department));
    }

    @GetMapping("/investment/tasks")
    public ApiResult<PageResult<Map<String, Object>>> investmentTasks(
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            @RequestParam(required = false) String reqId,
            @RequestParam(required = false) String roleTitle,
            @RequestParam(required = false) String companyName,
            @RequestParam(required = false) String dimension,
            @RequestParam(required = false) String key,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) List<String> memberUserIds,
            @RequestParam(required = false) String pub,
            @RequestParam(required = false) String department,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(managerService.investmentTasks(ctx.getWsId(), ctx.getUserId(),
                from, to, reqId, roleTitle, companyName, dimension, key, offset, limit, memberUserIds, pub,
                department));
    }

    @PostMapping("/nudges")
    public ApiResult<Map<String, Object>> nudges(@RequestBody NudgeRequest request,
                                                 @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(managerService.nudges(ctx.getWsId(), ctx.getUserId(), request.getTaskIds()));
    }

    public static class NudgeRequest {
        private List<String> taskIds;

        public List<String> getTaskIds() {
            return taskIds;
        }

        public void setTaskIds(List<String> taskIds) {
            this.taskIds = taskIds;
        }
    }
}

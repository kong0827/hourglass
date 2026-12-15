package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.dto.ProjectRiskSaveRequest;
import com.hourglass.dto.ProjectRiskView;
import com.hourglass.service.ProjectRiskService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;
import java.util.Map;

/** 风险 / 问题登记：轻量闭环，不做评分公式、审批流或 ITSM。 */
@RestController
public class ProjectRiskController {

    private final ProjectRiskService riskService;

    public ProjectRiskController(ProjectRiskService riskService) {
        this.riskService = riskService;
    }

    @GetMapping("/api/project-risks")
    public ApiResult<Map<String, Object>> list(@RequestParam(required = false) String reqId,
                                               @RequestParam(required = false) String status,
                                               @RequestParam(required = false) String ownerUserId,
                                               @RequestParam(required = false) Integer offset,
                                               @RequestParam(required = false) Integer limit,
                                               @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(riskService.list(ctx.getWsId(), ctx.getUserId(), reqId, status, ownerUserId,
                offset, limit));
    }

    @GetMapping("/api/project-risks/options")
    public ApiResult<Map<String, Object>> options(@RequestParam String reqId,
                                                  @RequestParam(required = false) Integer offset,
                                                  @RequestParam(required = false) Integer limit,
                                                  @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(riskService.options(ctx.getWsId(), ctx.getUserId(), reqId, offset, limit));
    }

    @GetMapping("/api/project-risks/{id}")
    public ApiResult<ProjectRiskView> detail(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(riskService.detail(ctx.getWsId(), ctx.getUserId(), id));
    }

    @PostMapping("/api/project-risks")
    public ApiResult<ProjectRiskView> create(@Valid @RequestBody ProjectRiskSaveRequest request,
                                             @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(riskService.create(ctx.getUserId(), ctx.getWsId(), request));
    }

    @PutMapping("/api/project-risks/{id}")
    public ApiResult<ProjectRiskView> update(@PathVariable String id, @Valid @RequestBody ProjectRiskSaveRequest request,
                                             @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(riskService.update(ctx.getUserId(), ctx.getWsId(), id, request));
    }

    /** 从逾期 / 阻塞 / 停滞信号一键转入；同一工作项已有未关闭风险时直接返回原条目。 */
    @PostMapping("/api/project-risks/from-task/{taskId}")
    public ApiResult<Map<String, Object>> fromTask(@PathVariable String taskId,
                                                   @RequestParam String kind,
                                                   @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(riskService.fromTask(ctx.getUserId(), ctx.getWsId(), taskId, kind));
    }

    @DeleteMapping("/api/project-risks/{id}")
    public ApiResult<Map<String, Object>> delete(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        riskService.delete(ctx.getUserId(), ctx.getWsId(), id);
        return ApiResult.ok(java.util.Collections.<String, Object>singletonMap("deleted", true));
    }
}
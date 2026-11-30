package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.dto.VersionTestOverviewResponse;
import com.hourglass.dto.VersionTestSubmissionRequest;
import com.hourglass.dto.VersionTestSubmissionView;
import com.hourglass.service.VersionTestService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** 版本级提测：版本测试页签聚合、发起提测、提测单详情与接收回执。 */
@RestController
public class VersionTestController {

    private final VersionTestService service;

    public VersionTestController(VersionTestService service) {
        this.service = service;
    }

    /** 版本详情「测试」页签首屏：范围与计数、提测单、测试计划、通知候选 */
    @GetMapping("/api/versions/{id}/test-overview")
    public ApiResult<VersionTestOverviewResponse> overview(@PathVariable String id,
                                                           @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(service.overview(ctx.getUserId(), ctx.getWsId(), id));
    }

    /** 发起提测：写主表 + 收件人表并投递通知；不改工作项看板列 */
    @PostMapping("/api/versions/{id}/test-submissions")
    public ApiResult<VersionTestSubmissionView> create(@PathVariable String id,
                                                       @RequestBody VersionTestSubmissionRequest req,
                                                       @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(service.create(ctx.getUserId(), ctx.getWsId(), id, req));
    }

    /** 提测单详情：消息中心深链先读这张单，再打开版本测试页签 */
    @GetMapping("/api/test-submissions/{id}")
    public ApiResult<VersionTestSubmissionView> detail(@PathVariable String id,
                                                       @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(service.detail(ctx.getUserId(), ctx.getWsId(), id));
    }

    /** 接收回执：只允许收件人本人；重复接收幂等 */
    @PostMapping("/api/test-submissions/{id}/receive")
    public ApiResult<VersionTestSubmissionView> receive(@PathVariable String id,
                                                        @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(service.receive(ctx.getUserId(), ctx.getWsId(), id));
    }
}

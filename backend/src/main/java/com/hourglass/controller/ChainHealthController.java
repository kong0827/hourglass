package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.ChainHealthResponse;
import com.hourglass.entity.Workspace;
import com.hourglass.service.ChainHealthService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 链路体检：需求 → 工作项 → 用例 → 测试计划 → 发布证据的只读缺口汇总。
 * 不新增一级导航，入口在项目页头与版本发布页。
 */
@RestController
public class ChainHealthController {

    private final ChainHealthService chainHealthService;
    private final WorkspaceService workspaceService;

    public ChainHealthController(ChainHealthService chainHealthService, WorkspaceService workspaceService) {
        this.chainHealthService = chainHealthService;
        this.workspaceService = workspaceService;
    }

    /** reqId 或 versionId 二选一；versionId 优先，范围与发布检查一致 */
    @GetMapping("/api/chain-health")
    public ApiResult<ChainHealthResponse> health(@RequestParam(required = false) String reqId,
                                                 @RequestParam(required = false) String versionId,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(chainHealthService.health(userId, ws.getId(), reqId, versionId));
    }

    /** 缺口明细分页：cat = no-task / no-case / no-plan / no-evidence */
    @GetMapping("/api/chain-health/gaps")
    public ApiResult<Map<String, Object>> gaps(@RequestParam String cat,
                                               @RequestParam(required = false) String reqId,
                                               @RequestParam(required = false) String versionId,
                                               @RequestParam(required = false) Integer offset,
                                               @RequestParam(required = false) Integer limit,
                                               @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(chainHealthService.gaps(userId, ws.getId(), reqId, versionId, cat,
                offset == null ? 0 : offset, limit == null ? 20 : limit));
    }
}

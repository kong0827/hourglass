package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.AiContinueRequest;
import com.hourglass.dto.AiContinueResponse;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiCapabilityGuard;
import com.hourglass.service.AiDescribeContinueService;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 描述续写：只回一句灰字建议，不写库。
 *
 * <p>失败一律静默降级（continuation 为空），前端不出条；用量按 describe.continue 记录。
 */
@RestController
public class AiContinueController {

    private static final String CAPABILITY = "describe.continue";

    private final AiDescribeContinueService continueService;
    private final WorkspaceService workspaceService;
    private final AiUsageService usageService;
    private final AiCapabilityGuard capabilityGuard;

    public AiContinueController(AiDescribeContinueService continueService, WorkspaceService workspaceService,
                                AiUsageService usageService, AiCapabilityGuard capabilityGuard) {
        this.continueService = continueService;
        this.workspaceService = workspaceService;
        this.usageService = usageService;
        this.capabilityGuard = capabilityGuard;
    }

    @PostMapping("/api/ai/describe/continue")
    public ApiResult<AiContinueResponse> continuation(@RequestBody AiContinueRequest req,
                                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String wsId = ws.getId();
        capabilityGuard.check(wsId, CAPABILITY);
        long started = System.currentTimeMillis();
        AiContinueResponse res = continueService.continueText(userId, wsId, req);
        /* 草稿太短 / 未配置时不产生模型调用，也就不记一次；失败记失败，供额度与看板统计 */
        if (res.getUsage() != null || res.isDegraded()) {
            usageService.record(wsId, CAPABILITY, res.getUsage(), !res.isDegraded(),
                    System.currentTimeMillis() - started);
        }
        return ApiResult.ok(res);
    }
}

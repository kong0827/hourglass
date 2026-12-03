package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.AiDocRefreshResponse;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiCapabilityGuard;
import com.hourglass.service.AiCapabilityRegistry;
import com.hourglass.service.AiDocRefreshService;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 文档过时内容修订草稿：只读预览，不写正文。
 *
 * <p>人勾选章节后由前端拼回 Markdown 并走原有保存，历史与撤销复用既有链路。
 * 用量按 reqdoc.refresh 记录。
 */
@RestController
public class AiDocRefreshController {

    private static final String CAPABILITY = "reqdoc.refresh";

    private final AiDocRefreshService refreshService;
    private final WorkspaceService workspaceService;
    private final AiUsageService usageService;
    private final AiCapabilityGuard capabilityGuard;

    public AiDocRefreshController(AiDocRefreshService refreshService, WorkspaceService workspaceService,
                                  AiUsageService usageService, AiCapabilityGuard capabilityGuard) {
        this.refreshService = refreshService;
        this.workspaceService = workspaceService;
        this.usageService = usageService;
        this.capabilityGuard = capabilityGuard;
    }

    @PostMapping("/api/ai/reqdoc/{id}/refresh")
    public ApiResult<AiDocRefreshResponse> refresh(@PathVariable String id,
                                                   @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String wsId = ws.getId();
        capabilityGuard.check(wsId, CAPABILITY);
        String intent = AiCapabilityRegistry.find(CAPABILITY).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiDocRefreshResponse res = refreshService.propose(userId, wsId, id);
            usageService.record(wsId, intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(wsId, intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }
}

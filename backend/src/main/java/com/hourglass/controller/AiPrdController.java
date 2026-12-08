package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.AiPrdRequest;
import com.hourglass.dto.AiPrdResponse;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiCapabilityGuard;
import com.hourglass.service.AiPrdService;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 需求 → 需求文档草稿：只回预览，不落库。
 *
 * <p>确认保存由前端走原有新建文档接口（草稿态），发布仍是独立动作。
 * 重生成时前端把人工编辑并锁定的段放进 locked，服务端原样保留。用量按 demand.prd 记录。
 */
@RestController
public class AiPrdController {

    private static final String CAPABILITY = "demand.prd";

    private final AiPrdService prdService;
    private final WorkspaceService workspaceService;
    private final AiUsageService usageService;
    private final AiCapabilityGuard capabilityGuard;

    public AiPrdController(AiPrdService prdService, WorkspaceService workspaceService,
                           AiUsageService usageService, AiCapabilityGuard capabilityGuard) {
        this.prdService = prdService;
        this.workspaceService = workspaceService;
        this.usageService = usageService;
        this.capabilityGuard = capabilityGuard;
    }

    @PostMapping("/api/ai/demands/{id}/prd")
    public ApiResult<AiPrdResponse> prd(@PathVariable String id,
                                        @RequestBody(required = false) AiPrdRequest req,
                                        @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String wsId = ws.getId();
        capabilityGuard.check(wsId, CAPABILITY);
        long started = System.currentTimeMillis();
        try {
            AiPrdResponse res = prdService.propose(userId, wsId, id,
                    req == null ? null : req.getLocked(),
                    req == null ? null : req.getInstruction());
            /* 六段全部锁定时不调模型，也就不记一次调用 */
            if (res.getUsage() != null) {
                usageService.record(wsId, CAPABILITY, res.getUsage(), true, System.currentTimeMillis() - started);
            }
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(wsId, CAPABILITY, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }
}

package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.AiDocComposeApplyRequest;
import com.hourglass.dto.AiDocComposeApplyResponse;
import com.hourglass.dto.AiDocComposeRequest;
import com.hourglass.dto.AiDocComposeResponse;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiCapabilityGuard;
import com.hourglass.service.AiCapabilityRegistry;
import com.hourglass.service.AiDocComposeService;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 工作项 → 文档：预览只读，确认后落文档草稿。
 *
 * <p>预览按 reqdoc.compose 记录用量；确认保存属于写操作，走能力域档位校验（只建议档拒绝写入），
 * 文档历史、需求编号与逐条回填权限都复用既有链路。
 */
@RestController
public class AiDocComposeController {

    private static final String CAPABILITY = "reqdoc.compose";

    private final AiDocComposeService composeService;
    private final WorkspaceService workspaceService;
    private final AiUsageService usageService;
    private final AiCapabilityGuard capabilityGuard;

    public AiDocComposeController(AiDocComposeService composeService, WorkspaceService workspaceService,
                                  AiUsageService usageService, AiCapabilityGuard capabilityGuard) {
        this.composeService = composeService;
        this.workspaceService = workspaceService;
        this.usageService = usageService;
        this.capabilityGuard = capabilityGuard;
    }

    /** 勾选工作项 → 聚章预览；不落库 */
    @PostMapping("/api/ai/tasks/doc-draft")
    public ApiResult<AiDocComposeResponse> draft(@RequestBody(required = false) AiDocComposeRequest req,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String wsId = ws.getId();
        capabilityGuard.check(wsId, CAPABILITY);
        String intent = AiCapabilityRegistry.find(CAPABILITY).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiDocComposeResponse res = composeService.propose(userId, wsId, req);
            /* 纯规则结果没有模型用量，也要记一次成功调用，额度与用量看板才完整 */
            usageService.record(wsId, intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(wsId, intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    /** 人确认后建文档草稿；可选同时创建需求草稿并回填 demand_id */
    @PostMapping("/api/ai/tasks/doc-apply")
    public ApiResult<AiDocComposeApplyResponse> apply(@RequestBody AiDocComposeApplyRequest req,
                                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        capabilityGuard.checkApply(ws.getId(), CAPABILITY);
        return ApiResult.ok(composeService.apply(userId, ws.getId(), req));
    }
}

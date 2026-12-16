package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.AiDocFormatResponse;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiCapabilityGuard;
import com.hourglass.service.AiDocFormatService;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 全文格式化：只读预览，不写正文。
 *
 * <p>建议由 {@link AiDocFormatService} 生成；人确认后前端走原有文档保存，
 * 历史版本与撤销都复用既有链路。用量按 reqdoc.format 记录。
 */
@RestController
public class AiDocFormatController {

    private static final String CAPABILITY = "reqdoc.format";

    private final AiDocFormatService formatService;
    private final WorkspaceService workspaceService;
    private final AiUsageService usageService;
    private final AiCapabilityGuard capabilityGuard;

    public AiDocFormatController(AiDocFormatService formatService, WorkspaceService workspaceService,
                                 AiUsageService usageService, AiCapabilityGuard capabilityGuard) {
        this.formatService = formatService;
        this.workspaceService = workspaceService;
        this.usageService = usageService;
        this.capabilityGuard = capabilityGuard;
    }

    @PostMapping("/api/ai/reqdoc/{id}/format")
    public ApiResult<AiDocFormatResponse> format(@PathVariable String id,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String wsId = ws.getId();
        capabilityGuard.check(wsId, CAPABILITY);
        long started = System.currentTimeMillis();
        try {
            AiDocFormatResponse res = formatService.propose(userId, wsId, id);
            usageService.record(wsId, CAPABILITY, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(wsId, CAPABILITY, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }
}

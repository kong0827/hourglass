package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.AiReleaseSummaryRequest;
import com.hourglass.dto.AiReleaseSummaryResponse;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiCapabilityGuard;
import com.hourglass.service.AiCapabilityRegistry;
import com.hourglass.service.AiReleaseSummaryService;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;

/**
 * 发布说明 / 变更摘要：以交付说明的系统事实为依据，生成可编辑的 Markdown 草稿。
 *
 * <p>只返回草稿：不落库、不写快照、不改交付说明；是否采用、怎么改由用户决定。
 * 用量记入 ai_usage_daily（feature:release_summary），管理员可看到该入口的花费。
 */
@RestController
public class AiReleaseSummaryController {

    private final AiReleaseSummaryService summaryService;
    private final WorkspaceService workspaceService;
    private final AiUsageService usageService;
    private final AiCapabilityGuard capabilityGuard;

    public AiReleaseSummaryController(AiReleaseSummaryService summaryService,
                                      WorkspaceService workspaceService,
                                      AiUsageService usageService,
                                      AiCapabilityGuard capabilityGuard) {
        this.summaryService = summaryService;
        this.workspaceService = workspaceService;
        this.usageService = usageService;
        this.capabilityGuard = capabilityGuard;
    }

    @PostMapping("/api/ai/release-summary")
    public ApiResult<AiReleaseSummaryResponse> generate(@Valid @RequestBody AiReleaseSummaryRequest req,
                                                        @RequestParam(required = false) String workspace) {
        return run("release.summary", req, workspace);
    }

    /** 发布通知：同一份交付事实写成可直接发群的短通知；只读、不落库 */
    @PostMapping("/api/ai/release-notice")
    public ApiResult<AiReleaseSummaryResponse> notice(@Valid @RequestBody AiReleaseSummaryRequest req,
                                                      @RequestParam(required = false) String workspace) {
        return run("release.notice", req, workspace);
    }

    private ApiResult<AiReleaseSummaryResponse> run(String capabilityId, AiReleaseSummaryRequest req,
                                                    String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiReleaseSummaryResponse res = "release.notice".equals(capabilityId)
                    ? summaryService.notice(userId, ws.getId(), req)
                    : summaryService.generate(userId, ws.getId(), req);
            usageService.record(ws.getId(), intent, res.getUsage(), true,
                    System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false,
                    System.currentTimeMillis() - started);
            throw e;
        }
    }
}

package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.GovernanceApplyRequest;
import com.hourglass.dto.GovernanceApplyResponse;
import com.hourglass.dto.GovernanceDemandView;
import com.hourglass.dto.GovernanceIgnoreRequest;
import com.hourglass.dto.GovernanceOverview;
import com.hourglass.dto.GovernanceSuggestRequest;
import com.hourglass.dto.GovernanceSuggestResponse;
import com.hourglass.dto.GovernanceUndoRequest;
import com.hourglass.dto.GovernanceUndoResponse;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiCapabilityGuard;
import com.hourglass.service.AiCapabilityRegistry;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.GovernanceService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 关联治理：缺口清单、归因建议、批量写入与撤销。
 *
 * <p>清单与规则建议不依赖模型；只有 /suggest 会按用户 AI 配置尝试复核，
 * 未配置或上游失败时返回 degraded，界面照常可用。写入只在人工确认后执行。
 */
@RestController
public class GovernanceController {

    private static final String CAPABILITY_ID = "governance.attribute";

    private final GovernanceService governanceService;
    private final WorkspaceService workspaceService;
    private final AiCapabilityGuard capabilityGuard;
    private final AiUsageService usageService;

    public GovernanceController(GovernanceService governanceService, WorkspaceService workspaceService,
                                AiCapabilityGuard capabilityGuard, AiUsageService usageService) {
        this.governanceService = governanceService;
        this.workspaceService = workspaceService;
        this.capabilityGuard = capabilityGuard;
        this.usageService = usageService;
    }

    @GetMapping("/api/governance/overview")
    public ApiResult<GovernanceOverview> overview(@RequestParam(required = false) String workspace,
                                                  @RequestParam(required = false) String kind,
                                                  @RequestParam(required = false) String projectId,
                                                  @RequestParam(required = false) Boolean includeIgnored) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(governanceService.overview(CurrentUser.id(), ws.getId(), kind, projectId,
                Boolean.TRUE.equals(includeIgnored)));
    }

    @PostMapping("/api/governance/suggest")
    public ApiResult<GovernanceSuggestResponse> suggest(@RequestBody GovernanceSuggestRequest req,
                                                        @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        capabilityGuard.check(ws.getId(), CAPABILITY_ID);
        String intent = AiCapabilityRegistry.find(CAPABILITY_ID).getUsageIntent();
        long started = System.currentTimeMillis();
        GovernanceSuggestResponse res = governanceService.suggest(userId, ws.getId(), req);
        if (res.getUsage() != null) {
            usageService.record(ws.getId(), intent, res.getUsage(), true,
                    System.currentTimeMillis() - started);
        }
        return ApiResult.ok(res);
    }

    @PostMapping("/api/governance/apply")
    public ApiResult<GovernanceApplyResponse> apply(@RequestBody GovernanceApplyRequest req,
                                                    @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(governanceService.apply(CurrentUser.id(), ws.getId(), req));
    }

    @PostMapping("/api/governance/undo")
    public ApiResult<GovernanceUndoResponse> undo(@RequestBody GovernanceUndoRequest req,
                                                  @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(governanceService.undo(CurrentUser.id(), ws.getId(),
                req == null ? null : req.getBatchId()));
    }

    @PostMapping("/api/governance/ignore")
    public ApiResult<Void> ignore(@RequestBody GovernanceIgnoreRequest req,
                                  @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        governanceService.ignore(CurrentUser.id(), ws.getId(), req == null ? null : req.getKind(),
                req == null ? null : req.getTargetId(), req != null && req.isIgnored(),
                req == null ? null : req.getReason());
        return ApiResult.ok();
    }

    @GetMapping("/api/governance/demand/{id}")
    public ApiResult<GovernanceDemandView> demand(@PathVariable String id,
                                                  @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(governanceService.demandView(CurrentUser.id(), ws.getId(), id));
    }
}

package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.AppException;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.GovernanceApplyRequest;
import com.hourglass.dto.GovernanceApplyResponse;
import com.hourglass.dto.GovernanceDemandView;
import com.hourglass.dto.GovernanceIgnoreBatchRequest;
import com.hourglass.dto.GovernanceIgnoreBatchResponse;
import com.hourglass.dto.GovernanceIgnoreRequest;
import com.hourglass.dto.GovernanceOverview;
import com.hourglass.dto.GovernanceScanState;
import com.hourglass.dto.GovernanceScanToggleRequest;
import com.hourglass.dto.GovernanceSuggestRequest;
import com.hourglass.dto.GovernanceSuggestResponse;
import com.hourglass.dto.GovernanceUndoRequest;
import com.hourglass.dto.GovernanceUndoResponse;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiCapabilityGuard;
import com.hourglass.service.AiCapabilityRegistry;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.GovernanceScanService;
import com.hourglass.service.GovernanceService;
import com.hourglass.service.WorkspaceService;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;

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
    private final GovernanceScanService scanService;
    private final WorkspaceService workspaceService;
    private final AiCapabilityGuard capabilityGuard;
    private final AiUsageService usageService;

    public GovernanceController(GovernanceService governanceService, GovernanceScanService scanService,
                                WorkspaceService workspaceService,
                                AiCapabilityGuard capabilityGuard, AiUsageService usageService) {
        this.governanceService = governanceService;
        this.scanService = scanService;
        this.workspaceService = workspaceService;
        this.capabilityGuard = capabilityGuard;
        this.usageService = usageService;
    }

    @GetMapping("/api/governance/overview")
    public ApiResult<GovernanceOverview> overview(@RequestParam(required = false) String workspace,
                                                  @RequestParam(required = false) String kind,
                                                  @RequestParam(required = false) String projectId,
                                                  @RequestParam(required = false) String ownerId,
                                                  @RequestParam(required = false) Boolean includeIgnored,
                                                  @RequestParam(required = false) Integer page,
                                                  @RequestParam(required = false) Integer pageSize) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(governanceService.overview(CurrentUser.id(), ws.getId(), kind, projectId, ownerId,
                Boolean.TRUE.equals(includeIgnored), page == null ? 1 : page,
                pageSize == null ? GovernanceService.PAGE_SIZE : pageSize));
    }

    /** 导出当前筛选的清单（CSV，UTF-8 BOM，Excel 可直接打开）。 */
    @GetMapping("/api/governance/export")
    public ResponseEntity<byte[]> export(@RequestParam(required = false) String workspace,
                                         @RequestParam(required = false) String kind,
                                         @RequestParam(required = false) String projectId,
                                         @RequestParam(required = false) String ownerId,
                                         @RequestParam(required = false) Boolean includeIgnored) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        String csv = governanceService.exportCsv(CurrentUser.id(), ws.getId(), kind, projectId, ownerId,
                Boolean.TRUE.equals(includeIgnored));
        byte[] body = ("\uFEFF" + csv).getBytes(StandardCharsets.UTF_8);
        String safeKind = kind == null ? "" : kind.replaceAll("[^A-Za-z0-9_-]", "");
        String filename = "governance-" + (safeKind.isEmpty() ? "task_unlinked" : safeKind)
                + "-" + LocalDate.now() + ".csv";
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"")
                .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                .body(body);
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
        capabilityGuard.checkApply(ws.getId(), CAPABILITY_ID);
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

    /** 跨页全选后的批量忽略 / 恢复：逐项校验，返回失败项；一次最多 500 项。 */
    @PostMapping("/api/governance/ignore-batch")
    public ApiResult<GovernanceIgnoreBatchResponse> ignoreBatch(@RequestBody GovernanceIgnoreBatchRequest req,
                                                               @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(governanceService.ignoreBatch(CurrentUser.id(), ws.getId(), req));
    }

    @GetMapping("/api/governance/scan")
    public ApiResult<GovernanceScanState> scan(@RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(scanService.state(CurrentUser.id(), ws.getId()));
    }

    @PostMapping("/api/governance/scan/toggle")
    public ApiResult<GovernanceScanState> toggleScan(@RequestBody(required = false) GovernanceScanToggleRequest req,
                                                     @RequestParam(required = false) String workspace) {
        if (req == null || req.getEnabled() == null) {
            throw AppException.badRequest("请指定周扫开关状态");
        }
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(scanService.setEnabled(CurrentUser.id(), ws.getId(), req.getEnabled()));
    }

    /** 立即扫描：只刷新统计，不补发通知；不改变开启状态的排期。 */
    @PostMapping("/api/governance/scan/run")
    public ApiResult<GovernanceScanState> runScan(@RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(scanService.runNow(CurrentUser.id(), ws.getId()));
    }

    @GetMapping("/api/governance/demand/{id}")
    public ApiResult<GovernanceDemandView> demand(@PathVariable String id,
                                                  @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(governanceService.demandView(CurrentUser.id(), ws.getId(), id));
    }
}

package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiProactiveService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * AI 主动推荐（第一批）只读接口：对象页建议条、缺陷修复后回归建议、版本页预检、新建需求推荐关联候选。
 * 只做规则计算与聚合，不写库、不发通知；采纳与写入都走既有业务接口并由人确认。
 */
@RestController
public class AiProactiveController {

    private final AiProactiveService service;
    private final WorkspaceService workspaceService;

    public AiProactiveController(AiProactiveService service, WorkspaceService workspaceService) {
        this.service = service;
        this.workspaceService = workspaceService;
    }

    @GetMapping("/api/ai/demand-suggestions")
    public ApiResult<Map<String, Object>> demandSuggestions(@RequestParam(required = false) String demandId,
                                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.demandSuggestions(userId, ws.getId(), demandId));
    }

    @GetMapping("/api/ai/defect-suggestions")
    public ApiResult<Map<String, Object>> defectSuggestions(@RequestParam(required = false) String taskId,
                                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.defectSuggestions(userId, ws.getId(), taskId));
    }

    @GetMapping("/api/ai/version-precheck")
    public ApiResult<Map<String, Object>> versionPrecheck(@RequestParam(required = false) String versionId,
                                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.versionPrecheck(userId, ws.getId(), versionId));
    }

    @GetMapping("/api/ai/link-candidates")
    public ApiResult<Map<String, Object>> linkCandidates(@RequestParam(required = false) String projectId,
                                                         @RequestParam(required = false) String title,
                                                         @RequestParam(required = false) String description,
                                                         @RequestParam(required = false) String excludeId,
                                                         @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.linkCandidates(userId, ws.getId(), projectId, title, description, excludeId));
    }
}

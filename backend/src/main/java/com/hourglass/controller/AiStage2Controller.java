package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiStage1Service;
import com.hourglass.service.AiStage2Service;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Collections;
import java.util.Map;

/**
 * AI 阶段 2 接口：洞察收件箱、防打扰偏好、定时简报订阅与一键退订。
 * 只读生成洞察，忽略/稍后/转任务需用户显式调用。
 */
@RestController
public class AiStage2Controller {

    private final AiStage2Service service;
    private final AiStage1Service stage1;
    private final WorkspaceService workspaceService;

    public AiStage2Controller(AiStage2Service service, AiStage1Service stage1, WorkspaceService workspaceService) {
        this.service = service;
        this.stage1 = stage1;
        this.workspaceService = workspaceService;
    }

    @GetMapping("/api/ai/insights")
    public ApiResult<Map<String, Object>> insights(@RequestParam(required = false) String kind,
                                                   @RequestParam(required = false, defaultValue = "0") int offset,
                                                   @RequestParam(required = false, defaultValue = "20") int limit,
                                                   @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.insights(userId, ws.getId(), kind, offset, limit));
    }

    @PostMapping("/api/ai/insights/prefs")
    public ApiResult<Map<String, Object>> insightPrefs(@RequestBody(required = false) Map<String, Object> body,
                                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.insightPrefsSave(userId, ws.getId(), body == null ? Collections.emptyMap() : body));
    }

    @PostMapping("/api/ai/insights/action/{action}")
    public ApiResult<Map<String, Object>> insightAction(@PathVariable String action,
                                                        @RequestBody(required = false) Map<String, Object> body,
                                                        @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.insightAction(userId, ws.getId(), action, body == null ? Collections.emptyMap() : body));
    }

    @PostMapping("/api/ai/brief/unsubscribe")
    public ApiResult<Map<String, Object>> briefUnsubscribe(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(stage1.briefUnsubscribe(userId, ws.getId()));
    }
}

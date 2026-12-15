package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiAutomationRuleService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Collections;
import java.util.Map;

/**
 * 阶段 3：自然语言自动化规则。规则只做提醒，不写业务数据；启用前必须先试运行。
 */
@RestController
public class AiAutomationController {

    private final AiAutomationRuleService service;
    private final WorkspaceService workspaceService;

    public AiAutomationController(AiAutomationRuleService service, WorkspaceService workspaceService) {
        this.service = service;
        this.workspaceService = workspaceService;
    }

    @GetMapping("/api/ai/automation/rules")
    public ApiResult<Map<String, Object>> list(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.view(userId, ws.getId()));
    }

    @PostMapping("/api/ai/automation/rules/parse")
    public ApiResult<Map<String, Object>> parse(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Collections.<String, Object>emptyMap() : body;
        Object text = b.get("text");
        if (text == null) text = b.get("nlText");
        return ApiResult.ok(service.parse(text == null ? null : String.valueOf(text)));
    }

    @PostMapping("/api/ai/automation/rules")
    public ApiResult<Map<String, Object>> create(@RequestBody(required = false) Map<String, Object> body,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.create(userId, ws.getId(), body == null ? Collections.<String, Object>emptyMap() : body));
    }

    @PutMapping("/api/ai/automation/rules/{id}")
    public ApiResult<Map<String, Object>> update(@PathVariable String id,
                                                 @RequestBody(required = false) Map<String, Object> body,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.update(userId, ws.getId(), id, body == null ? Collections.<String, Object>emptyMap() : body));
    }

    @DeleteMapping("/api/ai/automation/rules/{id}")
    public ApiResult<Map<String, Object>> delete(@PathVariable String id,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.delete(userId, ws.getId(), id));
    }

    @PostMapping("/api/ai/automation/rules/{id}/dry-run")
    public ApiResult<Map<String, Object>> dryRun(@PathVariable String id,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.dryRun(userId, ws.getId(), id));
    }

    @PostMapping("/api/ai/automation/rules/{id}/enable")
    public ApiResult<Map<String, Object>> enable(@PathVariable String id,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.enable(userId, ws.getId(), id));
    }

    @PostMapping("/api/ai/automation/rules/{id}/disable")
    public ApiResult<Map<String, Object>> disable(@PathVariable String id,
                                                  @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.disable(userId, ws.getId(), id));
    }

    @PostMapping("/api/ai/automation/rules/{id}/run")
    public ApiResult<Map<String, Object>> run(@PathVariable String id,
                                              @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.run(userId, ws.getId(), id));
    }
}

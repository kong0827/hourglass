package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.common.Texts;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiStage1Service;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Collections;
import java.util.Map;

/**
 * AI 阶段 1 接口：今日简报 / 需求预审 / 失败初判 / 提测起草 / 消息摘要 / 下一步动作。
 * 全部只读生成建议，不自动写入业务表。
 */
@RestController
public class AiStage1Controller {

    private final AiStage1Service service;
    private final WorkspaceService workspaceService;

    public AiStage1Controller(AiStage1Service service, WorkspaceService workspaceService) {
        this.service = service;
        this.workspaceService = workspaceService;
    }

    @GetMapping("/api/ai/brief")
    public ApiResult<Map<String, Object>> brief(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.brief(userId, ws.getId()));
    }

    @PostMapping("/api/ai/brief/prefs")
    public ApiResult<Map<String, Object>> briefPrefs(@RequestBody(required = false) Map<String, Object> body,
                                                     @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.briefPrefsSave(userId, ws.getId(), body == null ? Collections.emptyMap() : body));
    }

    @PostMapping("/api/ai/demand-precheck")
    public ApiResult<Map<String, Object>> demandPrecheck(@RequestBody(required = false) Map<String, Object> body,
                                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.demandPrecheck(userId, ws.getId(), body == null ? Collections.emptyMap() : body));
    }

    @PostMapping("/api/ai/failure-triage")
    public ApiResult<Map<String, Object>> failureTriage(@RequestBody(required = false) Map<String, Object> body,
                                                        @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.failureTriage(userId, ws.getId(), body == null ? Collections.emptyMap() : body));
    }

    @GetMapping("/api/ai/test-request-draft")
    public ApiResult<Map<String, Object>> testRequestDraft(@RequestParam String versionId,
                                                           @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.testRequestDraftGet(userId, ws.getId(), versionId));
    }

    @PostMapping("/api/ai/test-request-draft")
    public ApiResult<Map<String, Object>> testRequestDraftSave(@RequestBody(required = false) Map<String, Object> body,
                                                               @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.testRequestDraftSave(userId, ws.getId(), body == null ? Collections.emptyMap() : body));
    }

    @GetMapping("/api/ai/message-digest")
    public ApiResult<Map<String, Object>> messageDigest(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.messageDigest(userId, ws.getId()));
    }

    @PostMapping("/api/ai/message-digest/snooze")
    public ApiResult<Map<String, Object>> digestSnooze(@RequestBody(required = false) Map<String, Object> body,
                                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.digestSnooze(userId, ws.getId(), body == null ? Collections.emptyMap() : body));
    }

    @GetMapping("/api/ai/next-actions")
    public ApiResult<Map<String, Object>> nextActions(@RequestParam(required = false) String objectType,
                                                      @RequestParam(required = false) String objectId,
                                                      @RequestParam(required = false) String after,
                                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        if (Texts.trimToNull(objectType) == null || Texts.trimToNull(objectId) == null) {
            return ApiResult.ok(service.nextActions(userId, ws.getId(), "none", "", after));
        }
        return ApiResult.ok(service.nextActions(userId, ws.getId(), objectType, objectId, after));
    }
}

package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiTrustService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * AI 信任层接口：上下文包 / 草稿架 / 会话 / 台账与撤销 / 指标。
 * 空间与登录人一律由服务端解析，不接受客户端传入 userId 冒充他人。
 */
@RestController
public class AiTrustController {

    private final AiTrustService service;
    private final WorkspaceService workspaceService;

    public AiTrustController(AiTrustService service, WorkspaceService workspaceService) {
        this.service = service;
        this.workspaceService = workspaceService;
    }

    @GetMapping("/api/ai/context")
    public ApiResult<Map<String, Object>> context(@RequestParam(required = false) String objectType,
                                                  @RequestParam(required = false) String objectId,
                                                  @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.context(userId, ws.getId(), objectType, objectId));
    }

    @GetMapping("/api/ai/shelf")
    public ApiResult<Map<String, Object>> shelfList(@RequestParam(required = false) String objectType,
                                                    @RequestParam(required = false) String objectId,
                                                    @RequestParam(required = false) String status,
                                                    @RequestParam(required = false) Integer offset,
                                                    @RequestParam(required = false) Integer limit,
                                                    @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.shelfList(userId, ws.getId(), objectType, objectId, status,
                offset == null ? 0 : offset, limit == null ? 20 : limit));
    }

    @PostMapping("/api/ai/shelf")
    public ApiResult<Map<String, Object>> shelfSave(@RequestBody(required = false) Map<String, Object> body,
                                                    @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.saveDraft(userId, ws.getId(), body));
    }

    @GetMapping("/api/ai/shelf/{id}")
    public ApiResult<Map<String, Object>> shelfGet(@PathVariable String id,
                                                   @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.shelfGet(userId, ws.getId(), id));
    }

    @DeleteMapping("/api/ai/shelf/{id}")
    public ApiResult<Map<String, Object>> shelfDelete(@PathVariable String id,
                                                      @RequestParam(required = false) Boolean all,
                                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.shelfDelete(userId, ws.getId(), id, Boolean.TRUE.equals(all)));
    }

    @PostMapping("/api/ai/shelf/{id}/restore")
    public ApiResult<Map<String, Object>> shelfRestore(@PathVariable String id,
                                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.shelfRestore(userId, ws.getId(), id));
    }

    @PostMapping("/api/ai/shelf/{id}/feedback")
    public ApiResult<Map<String, Object>> shelfFeedback(@PathVariable String id,
                                                        @RequestBody(required = false) Map<String, Object> body,
                                                        @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.shelfFeedback(userId, ws.getId(), id, body));
    }

    @GetMapping("/api/ai/sessions")
    public ApiResult<Map<String, Object>> sessions(@RequestParam(required = false) Integer offset,
                                                   @RequestParam(required = false) Integer limit,
                                                   @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.sessionList(userId, ws.getId(),
                offset == null ? 0 : offset, limit == null ? 20 : limit));
    }

    @GetMapping("/api/ai/sessions/{id}")
    public ApiResult<Map<String, Object>> sessionGet(@PathVariable String id,
                                                     @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.sessionGet(userId, ws.getId(), id));
    }

    @PostMapping("/api/ai/sessions")
    public ApiResult<Map<String, Object>> sessionCreate(@RequestBody(required = false) Map<String, Object> body,
                                                        @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.sessionSave(userId, ws.getId(), null, body));
    }

    @PutMapping("/api/ai/sessions/{id}")
    public ApiResult<Map<String, Object>> sessionUpdate(@PathVariable String id,
                                                        @RequestBody(required = false) Map<String, Object> body,
                                                        @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.sessionSave(userId, ws.getId(), id, body));
    }

    @DeleteMapping("/api/ai/sessions/{id}")
    public ApiResult<Void> sessionDelete(@PathVariable String id,
                                         @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        service.sessionDelete(userId, ws.getId(), id);
        return ApiResult.ok();
    }

    @GetMapping("/api/ai/ledger")
    public ApiResult<Map<String, Object>> ledger(@RequestParam(required = false) String userId,
                                                 @RequestParam(required = false) String projectId,
                                                 @RequestParam(required = false) String action,
                                                 @RequestParam(required = false) String status,
                                                 @RequestParam(required = false) Integer offset,
                                                 @RequestParam(required = false) Integer limit,
                                                 @RequestParam(required = false) String workspace) {
        String uid = CurrentUser.id();
        Workspace ws = workspaceService.resolve(uid, workspace);
        return ApiResult.ok(service.ledgerList(uid, ws.getId(), userId, projectId, action, status,
                offset == null ? 0 : offset, limit == null ? 20 : limit));
    }

    @GetMapping("/api/ai/ledger/{id}")
    public ApiResult<Map<String, Object>> ledgerGet(@PathVariable String id,
                                                    @RequestParam(required = false) String workspace) {
        String uid = CurrentUser.id();
        Workspace ws = workspaceService.resolve(uid, workspace);
        return ApiResult.ok(service.ledgerGet(uid, ws.getId(), id));
    }

    @PostMapping("/api/ai/ledger/{id}/undo")
    public ApiResult<Map<String, Object>> ledgerUndo(@PathVariable String id,
                                                     @RequestParam(required = false) String workspace) {
        String uid = CurrentUser.id();
        Workspace ws = workspaceService.resolve(uid, workspace);
        return ApiResult.ok(service.ledgerUndo(uid, ws.getId(), id, "manual"));
    }

    @GetMapping("/api/ai/metrics")
    public ApiResult<Map<String, Object>> metrics(@RequestParam(required = false) Integer days,
                                                  @RequestParam(required = false) String workspace) {
        String uid = CurrentUser.id();
        Workspace ws = workspaceService.resolve(uid, workspace);
        return ApiResult.ok(service.metrics(uid, ws.getId(), days == null ? 14 : days));
    }
}

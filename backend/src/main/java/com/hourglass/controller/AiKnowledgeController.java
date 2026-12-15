package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiKnowledgeService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Collections;
import java.util.Map;

/**
 * 语义检索 / RAG 知识库：索引状态与重建、本地混合检索、带引用的问答。
 * 索引与检索不写业务数据；重建仅空间 owner/admin 可触发。
 */
@RestController
public class AiKnowledgeController {

    private final AiKnowledgeService service;
    private final WorkspaceService workspaceService;

    public AiKnowledgeController(AiKnowledgeService service, WorkspaceService workspaceService) {
        this.service = service;
        this.workspaceService = workspaceService;
    }

    @GetMapping("/api/ai/knowledge/status")
    public ApiResult<Map<String, Object>> status(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.status(userId, ws.getId()));
    }

    @PostMapping("/api/ai/knowledge/reindex")
    public ApiResult<Map<String, Object>> reindex(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.reindex(userId, ws.getId()));
    }

    @PostMapping("/api/ai/knowledge/search")
    public ApiResult<Map<String, Object>> search(@RequestBody(required = false) Map<String, Object> body,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        Map<String, Object> b = body == null ? Collections.<String, Object>emptyMap() : body;
        return ApiResult.ok(service.search(userId, ws.getId(), str(b.get("q")), intOf(b.get("limit"))));
    }

    @PostMapping("/api/ai/knowledge/ask")
    public ApiResult<Map<String, Object>> ask(@RequestBody(required = false) Map<String, Object> body,
                                              @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        Map<String, Object> b = body == null ? Collections.<String, Object>emptyMap() : body;
        return ApiResult.ok(service.ask(userId, ws.getId(), str(b.get("q")), intOf(b.get("limit"))));
    }

    private static String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    private static int intOf(Object o) {
        if (o instanceof Number) {
            return ((Number) o).intValue();
        }
        try {
            return o == null ? 0 : Integer.parseInt(String.valueOf(o));
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}

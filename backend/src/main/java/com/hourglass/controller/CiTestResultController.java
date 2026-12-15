package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.entity.Workspace;
import com.hourglass.service.CiTestResultService;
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
 * CI / 自动化测试结果回传与按版本查询。
 * 上报接口支持个人访问令牌（已加入写令牌白名单），方便流水线直接推送。
 */
@RestController
public class CiTestResultController {

    private final CiTestResultService service;
    private final WorkspaceService workspaceService;

    public CiTestResultController(CiTestResultService service, WorkspaceService workspaceService) {
        this.service = service;
        this.workspaceService = workspaceService;
    }

    @PostMapping("/api/ci/test-results")
    public ApiResult<Map<String, Object>> submit(@RequestBody(required = false) Map<String, Object> body,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.submit(userId, ws.getId(), body == null
                ? Collections.<String, Object>emptyMap() : body));
    }

    @GetMapping("/api/versions/{versionId}/ci-test-results")
    public ApiResult<Map<String, Object>> list(@PathVariable String versionId,
                                               @RequestParam(required = false, defaultValue = "0") int offset,
                                               @RequestParam(required = false, defaultValue = "20") int limit,
                                               @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.listByVersion(userId, ws.getId(), versionId, offset, limit));
    }
}

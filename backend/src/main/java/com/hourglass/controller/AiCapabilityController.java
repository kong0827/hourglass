package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.AiCapabilitiesView;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiCapabilityRegistry;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 能力注册表：按当前用户、空间与额度下发可用能力。
 *
 * <p>前端据此渲染各页 AI 菜单，后续助手也按同一份能力路由；这里没有请求参数决定能力，
 * 可见性与权限一律由服务端按成员身份重新计算。
 */
@RestController
public class AiCapabilityController {

    private final AiCapabilityRegistry registry;
    private final WorkspaceService workspaceService;

    public AiCapabilityController(AiCapabilityRegistry registry, WorkspaceService workspaceService) {
        this.registry = registry;
        this.workspaceService = workspaceService;
    }

    @GetMapping("/api/ai/capabilities")
    public ApiResult<AiCapabilitiesView> list(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(registry.view(userId, ws.getId()));
    }
}

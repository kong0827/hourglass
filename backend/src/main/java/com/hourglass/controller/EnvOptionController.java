package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.WorkspaceEnvOptionRequest;
import com.hourglass.service.EnvOptionService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** 空间级执行环境候选：成员可读可加，空间主 / 管理员可删。 */
@RestController
public class EnvOptionController {

    private final EnvOptionService envOptionService;

    public EnvOptionController(EnvOptionService envOptionService) {
        this.envOptionService = envOptionService;
    }

    @GetMapping("/api/workspaces/{id}/env-options")
    public ApiResult<List<String>> list(@PathVariable String id) {
        return ApiResult.ok(envOptionService.list(CurrentUser.id(), id));
    }

    @PostMapping("/api/workspaces/{id}/env-options")
    public ApiResult<List<String>> add(@PathVariable String id,
                                       @RequestBody WorkspaceEnvOptionRequest req) {
        String name = req == null ? null : req.getName();
        return ApiResult.ok(envOptionService.add(CurrentUser.id(), id, name));
    }

    @DeleteMapping("/api/workspaces/{id}/env-options")
    public ApiResult<List<String>> remove(@PathVariable String id, @RequestParam String name) {
        return ApiResult.ok(envOptionService.remove(CurrentUser.id(), id, name));
    }
}

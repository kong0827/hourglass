package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.DocTabSettingsDto;
import com.hourglass.entity.Workspace;
import com.hourglass.service.DocTabSettingService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 全空间文档页签：所有人可读，空间主 / 管理员可改。 */
@RestController
public class DocTabSettingController {

    private final DocTabSettingService service;
    private final WorkspaceService workspaceService;

    public DocTabSettingController(DocTabSettingService service, WorkspaceService workspaceService) {
        this.service = service;
        this.workspaceService = workspaceService;
    }

    @GetMapping("/api/workspace-doc-tabs")
    public ApiResult<DocTabSettingsDto> view(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.view(userId, ws.getId()));
    }

    @PutMapping("/api/workspace-doc-tabs")
    public ApiResult<DocTabSettingsDto> save(@RequestBody DocTabSettingsDto req,
                                             @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.save(userId, ws.getId(), req == null ? null : req.getTabs()));
    }

    @PostMapping("/api/workspace-doc-tabs/reset")
    public ApiResult<DocTabSettingsDto> reset(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.reset(userId, ws.getId()));
    }
}

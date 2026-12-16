package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.DocFormatSettingsDto;
import com.hourglass.entity.Workspace;
import com.hourglass.service.DocFormatSettingService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 全空间新建文档格式：所有人可读，空间主 / 管理员可改。 */
@RestController
public class DocFormatSettingController {

    private final DocFormatSettingService service;
    private final WorkspaceService workspaceService;

    public DocFormatSettingController(DocFormatSettingService service, WorkspaceService workspaceService) {
        this.service = service;
        this.workspaceService = workspaceService;
    }

    @GetMapping("/api/workspace-doc-formats")
    public ApiResult<DocFormatSettingsDto> view(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.view(userId, ws.getId()));
    }

    @PutMapping("/api/workspace-doc-formats")
    public ApiResult<DocFormatSettingsDto> save(@RequestBody DocFormatSettingsDto req,
                                                @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.save(userId, ws.getId(), req == null ? null : req.getFormats()));
    }

    @PostMapping("/api/workspace-doc-formats/reset")
    public ApiResult<DocFormatSettingsDto> reset(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(service.reset(userId, ws.getId()));
    }
}

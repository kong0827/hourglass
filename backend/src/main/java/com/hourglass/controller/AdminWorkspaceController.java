package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.AppException;
import com.hourglass.common.CurrentUser;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.UserMapper;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 平台管理员的空间清单（仅管理员）
 * 双重校验：SecurityConfig 的 ROLE_ADMIN + 每次请求按数据库当前角色复核。
 */
@RestController
public class AdminWorkspaceController {

    private final WorkspaceService workspaceService;
    private final UserMapper userMapper;

    public AdminWorkspaceController(WorkspaceService workspaceService, UserMapper userMapper) {
        this.workspaceService = workspaceService;
        this.userMapper = userMapper;
    }

    private void requireAdmin() {
        AppUser me = userMapper.selectById(CurrentUser.id());
        if (me == null || !"admin".equals(me.getRole())) {
            throw new AppException(403, "没有权限执行该操作");
        }
    }

    @GetMapping("/api/admin/workspaces")
    public ApiResult<List<Workspace>> sharedWorkspaces() {
        requireAdmin();
        return ApiResult.ok(workspaceService.sharedWorkspacesForPlatformAdmin(CurrentUser.id()));
    }
}

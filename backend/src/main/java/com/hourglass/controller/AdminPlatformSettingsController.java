package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.AppException;
import com.hourglass.common.CurrentUser;
import com.hourglass.entity.AppUser;
import com.hourglass.mapper.UserMapper;
import com.hourglass.service.AuditService;
import com.hourglass.service.PlatformSettings;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 平台运行参数（出站超时、分享默认天数、API 令牌与限流、各类保留天数）。
 * SecurityConfig 与数据库实时角色双重校验管理员权限。
 */
@RestController
public class AdminPlatformSettingsController {

    private final PlatformSettings settings;
    private final AuditService auditService;
    private final UserMapper userMapper;

    public AdminPlatformSettingsController(PlatformSettings settings, AuditService auditService,
                                           UserMapper userMapper) {
        this.settings = settings;
        this.auditService = auditService;
        this.userMapper = userMapper;
    }

    @GetMapping("/api/admin/platform-settings")
    public ApiResult<Map<String, Object>> get() {
        requireAdmin();
        return ApiResult.ok(settings.view());
    }

    /** 只处理请求里出现的键；null 表示不修改，值等于部署默认值时回到默认 */
    @PutMapping("/api/admin/platform-settings")
    public ApiResult<Map<String, Object>> update(@RequestBody(required = false) Map<String, Integer> body) {
        AppUser me = requireAdmin();
        Map<String, Object> before = settings.view();
        Map<String, Object> after = settings.save(body, displayName(me));
        List<String> changed = PlatformSettings.changedLabels(before, after);
        if (!changed.isEmpty()) {
            auditService.recordCurrent(null, "platform_setting_update", "platform_setting", "platform",
                    "运行与限制", true, "修改平台运行参数：" + String.join("、", changed), null);
        }
        return ApiResult.ok(after);
    }

    private AppUser requireAdmin() {
        AppUser me = userMapper.selectById(CurrentUser.id());
        if (me == null || !"admin".equals(me.getRole())) {
            throw new AppException(403, "没有权限执行该操作");
        }
        return me;
    }

    private static String displayName(AppUser u) {
        String name = u.getDisplayName();
        return name == null || name.trim().isEmpty() ? u.getUsername() : name;
    }
}

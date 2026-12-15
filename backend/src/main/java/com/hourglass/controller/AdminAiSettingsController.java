package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.AppException;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.SharedAiSettingsRequest;
import com.hourglass.dto.SharedAiSettingsView;
import com.hourglass.entity.AppUser;
import com.hourglass.mapper.UserMapper;
import com.hourglass.service.AiQualityService;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.SharedAiSettingService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;
import java.util.Map;

/** 团队 AI 管理。SecurityConfig 与数据库实时角色双重校验管理员权限。 */
@RestController
public class AdminAiSettingsController {

    private final SharedAiSettingService settingService;
    private final UserMapper userMapper;
    private final WorkspaceService workspaceService;
    private final AiUsageService usageService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private AiQualityService qualityService;

    public AdminAiSettingsController(SharedAiSettingService settingService, UserMapper userMapper,
                                     WorkspaceService workspaceService, AiUsageService usageService) {
        this.settingService = settingService;
        this.userMapper = userMapper;
        this.workspaceService = workspaceService;
        this.usageService = usageService;
    }

    @GetMapping("/api/admin/ai-settings")
    public ApiResult<SharedAiSettingsView> get() {
        requireAdmin();
        return ApiResult.ok(settingService.view());
    }

    @PutMapping("/api/admin/ai-settings")
    public ApiResult<SharedAiSettingsView> update(@Valid @RequestBody SharedAiSettingsRequest req) {
        AppUser me = requireAdmin();
        return ApiResult.ok(settingService.update(req, displayName(me)));
    }

    /** 助手用量看板：按当前空间聚合最近 N 天，只给管理员看计数与 token。 */
    @GetMapping("/api/admin/ai-usage")
    public ApiResult<Map<String, Object>> usage(@RequestParam(required = false) Integer days,
                                                @RequestParam(required = false) String workspace) {
        requireAdmin();
        String wsId = workspaceService.resolve(CurrentUser.id(), workspace).getId();
        return ApiResult.ok(usageService.dashboard(wsId, days));
    }

    /** AI 质量看板：采纳率、点踩原因、失败率、台账改动幅度与自动化规则状态，按空间聚合最近 N 天。 */
    @GetMapping("/api/admin/ai-quality")
    public ApiResult<Map<String, Object>> quality(@RequestParam(required = false) Integer days,
                                                  @RequestParam(required = false) String workspace) {
        requireAdmin();
        String wsId = workspaceService.resolve(CurrentUser.id(), workspace).getId();
        if (qualityService == null) {
            throw new AppException(503, "AI 质量看板暂未启用");
        }
        return ApiResult.ok(qualityService.overview(wsId, days));
    }

    /** 用表单当前值测一次，不落库；确认可用再保存。 */
    @PostMapping("/api/admin/ai-settings/test")
    public ApiResult<Map<String, Object>> test(@RequestBody(required = false) SharedAiSettingsRequest req) {
        requireAdmin();
        return ApiResult.ok(settingService.test(req));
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

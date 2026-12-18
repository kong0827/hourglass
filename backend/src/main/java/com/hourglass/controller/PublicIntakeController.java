package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.dto.PublicLeadRequest;
import com.hourglass.dto.PublicRegistrationRequest;
import com.hourglass.service.LeadIntakeService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;
import java.util.Map;

/**
 * 公开线索收集页接口（无需登录，见 SecurityConfig /api/public/** permitAll；写接口仍受 CSRF 保护）：
 * 只暴露共享空间的名称、匿名提交线索、发起注册申请，不返回任何空间配置或成员数据。
 */
@RestController
public class PublicIntakeController {

    private final LeadIntakeService intakeService;

    public PublicIntakeController(LeadIntakeService intakeService) {
        this.intakeService = intakeService;
    }

    /** 收集页展示的目标空间（仅 id / name） */
    @GetMapping("/api/public/intake/workspaces/{workspaceId}")
    public ApiResult<Map<String, Object>> workspace(@PathVariable String workspaceId) {
        return ApiResult.ok(intakeService.workspaceInfo(workspaceId));
    }

    /** 匿名提交线索，可同时申请账号 */
    @PostMapping("/api/public/intake/workspaces/{workspaceId}/leads")
    public ApiResult<Map<String, Object>> submitLead(@PathVariable String workspaceId,
                                                     @Valid @RequestBody PublicLeadRequest req) {
        return ApiResult.ok(intakeService.submitLead(workspaceId, req));
    }

    /** 单独申请账号（不随线索） */
    @PostMapping("/api/public/intake/workspaces/{workspaceId}/registrations")
    public ApiResult<Map<String, Object>> applyRegistration(@PathVariable String workspaceId,
                                                            @Valid @RequestBody PublicRegistrationRequest req) {
        return ApiResult.ok(intakeService.applyRegistration(workspaceId, req));
    }
}

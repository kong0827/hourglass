package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.AiCaseIntentRequest;
import com.hourglass.dto.AiCaseIntentResponse;
import com.hourglass.dto.AiCaseStepsRequest;
import com.hourglass.dto.AiCaseStepsResponse;
import com.hourglass.dto.AiDemandFromCaseRequest;
import com.hourglass.dto.AiDemandFromTaskRequest;
import com.hourglass.dto.AiDemandIntentRequest;
import com.hourglass.dto.AiDemandIntentResponse;
import com.hourglass.dto.AiDocIntentRequest;
import com.hourglass.dto.AiDocIntentResponse;
import com.hourglass.dto.AiDraftRequest;
import com.hourglass.dto.AiDraftResponse;
import com.hourglass.dto.AiFormDraftRequest;
import com.hourglass.dto.AiFormDraftResponse;
import com.hourglass.dto.AiReleaseFixRequest;
import com.hourglass.dto.AiReleaseFixResponse;
import com.hourglass.dto.AiTaskIntentRequest;
import com.hourglass.dto.AiTaskIntentResponse;
import com.hourglass.dto.AiVersionDescRequest;
import com.hourglass.dto.AiVersionDescResponse;
import com.hourglass.dto.AiVersionIntentRequest;
import com.hourglass.dto.AiVersionIntentResponse;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiCapabilityGuard;
import com.hourglass.service.AiCapabilityRegistry;
import com.hourglass.service.AiDemandIntentService;
import com.hourglass.service.AiDrawerService;
import com.hourglass.service.AiDraftService;
import com.hourglass.service.AiReleaseFixService;
import com.hourglass.service.AiTaskIntentService;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;

/**
 * 字段级 AI 草稿（验收标准 / 完成标准）。
 *
 * <p>和拆单一样只返回草稿：不落库、不自动保存，采用与否由用户在表单里决定。
 * 用量按 intent 记入 ai_usage_daily，管理员看得到每个入口花了多少。
 */
@RestController
public class AiDraftController {

    private final AiDraftService draftService;
    private final AiDemandIntentService demandIntentService;
    private final AiTaskIntentService taskIntentService;
    private final AiDrawerService drawerService;
    private final AiReleaseFixService releaseFixService;
    private final WorkspaceService workspaceService;
    private final AiUsageService usageService;
    private final AiCapabilityGuard capabilityGuard;

    public AiDraftController(AiDraftService draftService, AiDemandIntentService demandIntentService,
                             AiTaskIntentService taskIntentService, AiDrawerService drawerService,
                             AiReleaseFixService releaseFixService,
                             WorkspaceService workspaceService,
                             AiUsageService usageService, AiCapabilityGuard capabilityGuard) {
        this.draftService = draftService;
        this.demandIntentService = demandIntentService;
        this.taskIntentService = taskIntentService;
        this.drawerService = drawerService;
        this.releaseFixService = releaseFixService;
        this.workspaceService = workspaceService;
        this.usageService = usageService;
        this.capabilityGuard = capabilityGuard;
    }

    @PostMapping("/api/ai/drafts/acceptance")
    public ApiResult<AiDraftResponse> acceptance(@Valid @RequestBody AiDraftRequest req,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(userId, ws, "field.acceptance", AiDraftService.KIND_ACCEPTANCE, req));
    }

    @PostMapping("/api/ai/drafts/task-done")
    public ApiResult<AiDraftResponse> taskDone(@Valid @RequestBody AiDraftRequest req,
                                               @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(userId, ws, "field.task_done", AiDraftService.KIND_TASK_DONE, req));
    }

    @PostMapping("/api/ai/drafts/form")
    public ApiResult<AiFormDraftResponse> form(@Valid @RequestBody AiFormDraftRequest req,
                                               @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String capabilityId = "field.form_draft";
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiFormDraftResponse res = draftService.generateForm(userId, ws.getId(), req);
            usageService.record(ws.getId(), intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    /** 一句话填需求：解析结果只回给表单，不落库、不自动保存 */
    @PostMapping("/api/ai/drafts/demand-intent")
    public ApiResult<AiDemandIntentResponse> demandIntent(@Valid @RequestBody AiDemandIntentRequest req,
                                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String capabilityId = "demand.intent";
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiDemandIntentResponse res = demandIntentService.parse(userId, ws.getId(), req);
            usageService.record(ws.getId(), intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    /** 按工作项起草关联需求：起草结果只回给新建表单，用户确认提交后才创建并关联 */
    @PostMapping("/api/ai/drafts/demand-from-task")
    public ApiResult<AiDemandIntentResponse> demandFromTask(@Valid @RequestBody AiDemandFromTaskRequest req,
                                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String capabilityId = "demand.from_task";
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiDemandIntentResponse res = demandIntentService.draftFromTask(userId, ws.getId(), req);
            usageService.record(ws.getId(), intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    /** 按测试用例起草关联需求：起草结果只回给新建表单，用户确认提交后才创建并关联 */
    @PostMapping("/api/ai/drafts/demand-from-case")
    public ApiResult<AiDemandIntentResponse> demandFromCase(@Valid @RequestBody AiDemandFromCaseRequest req,
                                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String capabilityId = "demand.from_case";
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiDemandIntentResponse res = demandIntentService.draftFromCase(userId, ws.getId(), req);
            usageService.record(ws.getId(), intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    /** 一句话填工作项：解析结果只回给表单，不落库、不自动保存 */
    @PostMapping("/api/ai/drafts/task-intent")
    public ApiResult<AiTaskIntentResponse> taskIntent(@Valid @RequestBody AiTaskIntentRequest req,
                                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String capabilityId = "task.intent";
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiTaskIntentResponse res = taskIntentService.parse(userId, ws.getId(), req);
            usageService.record(ws.getId(), intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    /** 一句话新建文档：解析结果只回给表单，不落库、不自动保存 */
    @PostMapping("/api/ai/drafts/doc-intent")
    public ApiResult<AiDocIntentResponse> docIntent(@Valid @RequestBody AiDocIntentRequest req,
                                                     @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String capabilityId = "doc.intent";
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiDocIntentResponse res = drawerService.parseDoc(userId, ws.getId(), req);
            usageService.record(ws.getId(), intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    /** 一句话新建版本：解析结果只回给表单，不落库、不自动保存 */
    @PostMapping("/api/ai/drafts/version-intent")
    public ApiResult<AiVersionIntentResponse> versionIntent(@Valid @RequestBody AiVersionIntentRequest req,
                                                             @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String capabilityId = "version.intent";
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiVersionIntentResponse res = drawerService.parseVersion(userId, ws.getId(), req);
            usageService.record(ws.getId(), intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    /** 一句话新建用例：解析结果只回给表单，不落库、不自动保存 */
    @PostMapping("/api/ai/drafts/case-intent")
    public ApiResult<AiCaseIntentResponse> caseIntent(@Valid @RequestBody AiCaseIntentRequest req,
                                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String capabilityId = "case.intent";
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiCaseIntentResponse res = drawerService.parseCase(userId, ws.getId(), req);
            usageService.record(ws.getId(), intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    /** 版本说明润色 / 精简 / 扩写：只回给表单，不自动保存 */
    @PostMapping("/api/ai/drafts/version-desc")
    public ApiResult<AiVersionDescResponse> versionDesc(@Valid @RequestBody AiVersionDescRequest req,
                                                         @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String capabilityId = "version.desc";
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiVersionDescResponse res = drawerService.versionDesc(userId, ws.getId(), req);
            usageService.record(ws.getId(), intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    /** 按用例标题生成执行步骤：只回给表单，不自动保存 */
    @PostMapping("/api/ai/drafts/case-steps")
    public ApiResult<AiCaseStepsResponse> caseSteps(@Valid @RequestBody AiCaseStepsRequest req,
                                                     @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String capabilityId = "case.steps";
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiCaseStepsResponse res = drawerService.caseSteps(userId, ws.getId(), req);
            usageService.record(ws.getId(), intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    /** 发布记录 / 工作台被校验拦住时给出字段修正建议：只回给表单，用户在弹层里勾选后才写入，不自动保存 */
    @PostMapping("/api/ai/release-fix")
    public ApiResult<AiReleaseFixResponse> releaseFix(@Valid @RequestBody AiReleaseFixRequest req,
                                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String capabilityId = "release.fix";
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiReleaseFixResponse res = releaseFixService.generate(userId, ws.getId(), req);
            usageService.record(ws.getId(), intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    private AiDraftResponse run(String userId, Workspace ws, String capabilityId, String kind, AiDraftRequest req) {
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            AiDraftResponse res = draftService.generate(userId, ws.getId(), kind, req);
            usageService.record(ws.getId(), intent, res.getUsage(), true, System.currentTimeMillis() - started);
            return res;
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }
}

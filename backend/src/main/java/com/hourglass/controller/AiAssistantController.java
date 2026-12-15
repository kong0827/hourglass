package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.AppException;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.AiAssistantBootstrapView;
import com.hourglass.dto.AiAssistantConfirmRequest;
import com.hourglass.dto.AiAssistantConfirmResponse;
import com.hourglass.dto.AiAssistantFeedbackRequest;
import com.hourglass.dto.AiAssistantPlanConfirmRequest;
import com.hourglass.dto.AiAssistantPlanConfirmResponse;
import com.hourglass.dto.AiAssistantPreview;
import com.hourglass.dto.AiAssistantRequest;
import com.hourglass.dto.AiAssistantResponse;
import com.hourglass.dto.AiAssistantRunView;
import com.hourglass.dto.AiDemandTaskDraftRequest;
import com.hourglass.dto.AiDomainSettingsRequest;
import com.hourglass.dto.AiTaskBatchConfirmRequest;
import com.hourglass.dto.AiTaskBatchConfirmResponse;
import com.hourglass.dto.AiTaskBatchPreviewRequest;
import com.hourglass.dto.AiTaskBatchPreviewResponse;
import com.hourglass.dto.PageResult;
import com.hourglass.entity.Workspace;
import com.hourglass.dto.AiAssistantPlanStep;
import com.hourglass.dto.AiAssistantPlanStepEdit;
import com.hourglass.entity.AiAgentGrant;
import com.hourglass.entity.AiAgentPolicy;
import com.hourglass.entity.AiAgentTrigger;
import com.hourglass.service.AiAgentGovernanceService;
import com.hourglass.service.AiAgentTriggerService;
import com.hourglass.service.AiAssistantService;
import com.hourglass.service.AiTrustService;
import com.hourglass.dto.AiAssistantDraft;
import com.hourglass.service.AiDomainSettingService;
import com.hourglass.service.AiRuntimeSettings;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.AuditService;
import com.hourglass.service.WorkspaceService;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import javax.validation.Valid;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;
import java.util.function.Consumer;

/**
 * 产品内助手：问答、入口建议、任务草稿与确认创建。
 *
 * <p>空间一律由 {@link WorkspaceService#resolve} 解析并校验成员身份；
 * 助手不会读取请求里的任意项目 ID，所有项目都在服务层按可见范围重新过滤。
 */
@RestController
public class AiAssistantController {

    private static final DateTimeFormatter STATS_TS = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    /** 流式回答单独两条线程：与 AiClient 的 2 个并发槽对齐，不占 Tomcat 请求线程 */
    private static final ExecutorService STREAM_POOL = Executors.newFixedThreadPool(2, new ThreadFactory() {
        @Override
        public Thread newThread(Runnable r) {
            Thread t = new Thread(r, "ai-chat-stream");
            t.setDaemon(true);
            return t;
        }
    });

    private final AiAssistantService assistantService;
    private final WorkspaceService workspaceService;
    private final AuditService audit;
    private final AiUsageService usageService;
    private final AiAgentGovernanceService governance;
    private final AiAgentTriggerService triggers;
    private final AiDomainSettingService domainSettings;
    /** 流式回答的 SseEmitter 超时由「设置 → 团队 AI」控制，且不要超过 nginx 的读超时 */
    private final AiRuntimeSettings runtime;
    private final AiTrustService trustService;

    public AiAssistantController(AiAssistantService assistantService, WorkspaceService workspaceService,
                                 AuditService audit, AiUsageService usageService,
                                 AiAgentGovernanceService governance, AiAgentTriggerService triggers,
                                 AiDomainSettingService domainSettings, AiRuntimeSettings runtime,
                                 AiTrustService trustService) {
        this.assistantService = assistantService;
        this.workspaceService = workspaceService;
        this.audit = audit;
        this.usageService = usageService;
        this.governance = governance;
        this.triggers = triggers;
        this.domainSettings = domainSettings;
        this.runtime = runtime;
        this.trustService = trustService;
    }

    @GetMapping("/api/ai/assistant/bootstrap")
    public ApiResult<AiAssistantBootstrapView> bootstrap(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(assistantService.bootstrap(userId, ws.getId(), ws.getName()));
    }

    @PostMapping("/api/ai/assistant/chat")
    public ApiResult<AiAssistantResponse> chat(@Valid @RequestBody AiAssistantRequest req,
                                               @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        AiAssistantResponse res = assistantService.chat(userId, ws.getId(), ws.getName(), req);
        fillProvenance(res);
        return ApiResult.ok(res);
    }

    /** 需求缺口候选勾选后生成批量新建工作项确认草稿；只出草稿，确认仍走 /tasks/confirm */
    @PostMapping("/api/ai/assistant/demand-tasks/draft")
    public ApiResult<AiAssistantResponse> demandTasksDraft(@Valid @RequestBody AiDemandTaskDraftRequest req,
                                                           @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        AiAssistantResponse res = assistantService.demandTasksDraft(userId, ws.getId(),
                req.getDemandIds(), req.getOwnerUserId());
        fillProvenance(res);
        return ApiResult.ok(res);
    }

    /**
     * 流式回答：先发 open，正文边生成边发 delta，完整结构化结果最后以 final 一次下发。
     * 服务端错误通过 error 帧返回，由客户端决定是否重试。
     */
    @PostMapping("/api/ai/assistant/chat/stream")
    public SseEmitter chatStream(@Valid @RequestBody final AiAssistantRequest req,
                                 @RequestParam(required = false) String workspace,
                                 HttpServletResponse response) {
        final String userId = CurrentUser.id();
        final Workspace ws = workspaceService.resolve(userId, workspace);
        /* 让 nginx 不缓冲：否则 token 会攒到结束才一次性到达 */
        response.setHeader("X-Accel-Buffering", "no");
        response.setHeader("Cache-Control", "no-cache, no-transform");
        final SseEmitter emitter = new SseEmitter((long) runtime.streamTimeoutMs());
        final long[] lastSentAt = { 0L };
        final String[] lastText = { "" };
        STREAM_POOL.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    emitter.send(SseEmitter.event().name("open").data("ok"));
                    AiAssistantResponse res = assistantService.chat(userId, ws.getId(), ws.getName(), req,
                            new Consumer<String>() {
                                @Override
                                public void accept(String text) {
                                    long now = System.currentTimeMillis();
                                    /* 60ms 节流：JSON 抽取是累计文本，重复帧不再发 */
                                    if (now - lastSentAt[0] < 60 || text.equals(lastText[0])) {
                                        return;
                                    }
                                    lastSentAt[0] = now;
                                    lastText[0] = text;
                                    try {
                                        emitter.send(SseEmitter.event().name("delta")
                                                .data(Collections.singletonMap("text", text),
                                                        MediaType.APPLICATION_JSON));
                                    } catch (Exception ignored) {
                                        /* 客户端断开不终止模型调用，完成后仍记录用量 */
                                    }
                                }
                            });
                    fillProvenance(res);
                    try {
                        emitter.send(SseEmitter.event().name("final")
                                .data(res, MediaType.APPLICATION_JSON));
                    } catch (Exception ignored) {
                        /* 客户端已断开：回答算完成，仍然记用量 */
                    }
                    emitter.complete();
                } catch (StreamClosedException e) {
                    emitter.completeWithError(e.getCause());
                } catch (Throwable e) {
                    try {
                        Map<String, Object> err = new LinkedHashMap<String, Object>();
                        err.put("code", e instanceof AppException ? ((AppException) e).getCode() : 500);
                        err.put("message", e instanceof AppException
                                ? e.getMessage() : "助手暂时不可用，请稍后重试");
                        emitter.send(SseEmitter.event().name("error")
                                .data(err, MediaType.APPLICATION_JSON));
                    } catch (Exception ignored) {
                        /* 连接已断，事件发不出去 */
                    }
                    emitter.complete();
                }
            }
        });
        return emitter;
    }

    @PostMapping("/api/ai/assistant/feedback")
    public ApiResult<Void> feedback(@Valid @RequestBody AiAssistantFeedbackRequest req,
                                    @RequestParam(required = false) String workspace,
                                    HttpServletRequest request) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        /* 只留评价与回答类型，不落用户原话或回答正文 */
        audit.recordCurrent(ws.getId(), "ai_assistant_feedback", "assistant",
                req.getQueryType(), req.getIntent(), req.getHelpful() == 1,
                req.getHelpful() == 1 ? "AI 助手回答被评价为有用" : "AI 助手回答被评价为没用", request);
        return ApiResult.ok(null);
    }

    @PostMapping("/api/ai/assistant/tasks/confirm")
    public ApiResult<AiAssistantConfirmResponse> confirm(@Valid @RequestBody AiAssistantConfirmRequest req,
                                                         @RequestParam(required = false) String workspace,
                                                         HttpServletRequest request) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        /* 业务留痕（task_log / demand_log）由复用的服务写入；这里另记一条系统审计，并写入统一 AI 操作台账（变更 diff + 可撤销基线） */
        AiAssistantDraft draft = null;
        try {
            draft = assistantService.peekDraft(userId, ws.getId(), req.getRequestId());
        } catch (Exception ignored) {
            /* 草稿读取失败交由 confirm 给出明确错误 */
        }
        String ledgerAction = draft == null ? null : draft.getAction();
        AiAssistantPreview preview = null;
        if (draft != null) {
            try {
                preview = assistantService.preview(userId, ws.getId(), req);
            } catch (Exception ignored) {
                /* 预检失败不阻塞确认；台账仍记录结果但无 diff */
            }
        }
        AiTrustService.LedgerCapture cap = trustService.captureBefore(userId, ws.getId(), ledgerAction, draft, req);
        AiAssistantConfirmResponse out;
        try {
            out = assistantService.confirm(userId, ws.getId(), req);
        } catch (AppException e) {
            audit.recordCurrent(ws.getId(), "ai_assistant_exec", "assistant", req.getRequestId(), null, false,
                    "AI 助手确认执行被拒绝（" + e.getCode() + "）：" + e.getMessage(), request);
            trustService.recordConfirmFailure(userId, ws.getId(), req.getRequestId(), preview, draft, req, cap,
                    e.getCode() + "：" + e.getMessage());
            throw e;
        }
        String ledgerId = trustService.recordConfirmSuccess(userId, ws.getId(), req.getRequestId(), preview, draft, req, out, cap, "assistant");
        if (out != null && ledgerId != null) {
            out.setLedgerId(ledgerId);
        }
        String targetId = "demand".equals(out.getKind()) ? out.getDemandId()
                : "version".equals(out.getKind()) ? out.getVersionId() : out.getTaskId();
        audit.recordCurrent(ws.getId(), "ai_assistant_exec", out.getKind(), targetId, out.getTitle(), true,
                "AI 助手确认执行：" + out.getMessage(), request);
        return ApiResult.ok(out);
    }

    @PostMapping("/api/ai/assistant/plans/confirm")
    public ApiResult<AiAssistantPlanConfirmResponse> confirmPlan(@Valid @RequestBody AiAssistantPlanConfirmRequest req,
                                                                 @RequestParam(required = false) String workspace,
                                                                 HttpServletRequest request) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        /* 每步业务留痕由复用的服务写入；这里另记一条系统审计，标明计划整体结果，失败也留痕 */
        AiAssistantPlanConfirmResponse out;
        try {
            out = assistantService.confirmPlan(userId, ws.getId(), req);
        } catch (AppException e) {
            audit.recordCurrent(ws.getId(), "ai_assistant_plan_exec", "ai_assistant_plan", req.getRequestId(), null, false,
                    "AI 助手执行计划失败（" + e.getCode() + "）：" + e.getMessage(), request);
            throw e;
        }
        audit.recordCurrent(ws.getId(), "ai_assistant_plan_exec", "ai_assistant_plan", req.getRequestId(), null,
                !out.isFailed(), "AI 助手执行计划：" + out.getSummary(), request);
        return ApiResult.ok(out);
    }

    @GetMapping("/api/ai/assistant/plans/{id}")
    public ApiResult<AiAssistantPlanConfirmResponse> planStatus(@org.springframework.web.bind.annotation.PathVariable String id,
                                                                @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(assistantService.planStatus(userId, ws.getId(), id));
    }

    @PostMapping("/api/ai/assistant/preview")
    public ApiResult<AiAssistantPreview> preview(@Valid @RequestBody AiAssistantConfirmRequest req,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        /* 只读预检：不写库、不调用模型，与确认执行共用同一份服务端草稿与目标解析规则 */
        return ApiResult.ok(assistantService.preview(userId, ws.getId(), req));
    }

    /** 列表多选：一句话调整的预览（调用模型，但不写库） */
    @PostMapping("/api/ai/tasks/batch/preview")
    public ApiResult<AiTaskBatchPreviewResponse> batchPreview(@Valid @RequestBody AiTaskBatchPreviewRequest req,
                                                              @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(assistantService.batchPreview(userId, ws.getId(), req));
    }

    /** 列表多选：按预览逐条写入，单项失败不影响其他 */
    @PostMapping("/api/ai/tasks/batch/confirm")
    public ApiResult<AiTaskBatchConfirmResponse> batchConfirm(@Valid @RequestBody AiTaskBatchConfirmRequest req,
                                                              @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(assistantService.batchConfirm(userId, ws.getId(), req));
    }

    @GetMapping("/api/ai/assistant/runs")
    public ApiResult<PageResult<AiAssistantRunView>> runs(@RequestParam(required = false) Integer offset,
                                                          @RequestParam(required = false) Integer limit,
                                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(assistantService.runsPage(userId, ws.getId(), offset, limit));
    }

    @PostMapping("/api/ai/assistant/plans/{id}/cancel")
    public ApiResult<AiAssistantPlanConfirmResponse> cancelPlan(@org.springframework.web.bind.annotation.PathVariable String id,
                                                                @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        assistantService.cancelPlan(userId, ws.getId(), id);
        return ApiResult.ok(assistantService.planStatus(userId, ws.getId(), id));
    }

    @PostMapping("/api/ai/assistant/plans/{id}/queue")
    public ApiResult<AiAssistantPlanConfirmResponse> queuePlan(@org.springframework.web.bind.annotation.PathVariable String id,
                                                               @Valid @RequestBody AiAssistantPlanConfirmRequest req,
                                                               @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        req.setRequestId(id);
        return ApiResult.ok(assistantService.queuePlan(userId, ws.getId(), req));
    }

    @PostMapping("/api/ai/assistant/plans/{id}/revise")
    public ApiResult<AiAssistantResponse> revisePlan(@org.springframework.web.bind.annotation.PathVariable String id,
                                                     @RequestBody Map<String, String> body,
                                                     @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        AiAssistantResponse res = assistantService.revisePlan(userId, ws.getId(), id, body.get("feedback"));
        fillProvenance(res);
        return ApiResult.ok(res);
    }

    @PostMapping("/api/ai/assistant/plans/{id}/stream")
    public SseEmitter planStream(@org.springframework.web.bind.annotation.PathVariable String id,
                                 @Valid @RequestBody AiAssistantPlanConfirmRequest req,
                                 @RequestParam(required = false) String workspace,
                                 HttpServletResponse response) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        req.setRequestId(id);
        response.setHeader("X-Accel-Buffering", "no");
        response.setHeader("Cache-Control", "no-cache, no-transform");
        final SseEmitter emitter = new SseEmitter((long) runtime.streamTimeoutMs());
        STREAM_POOL.execute(() -> {
            try {
                emitter.send(SseEmitter.event().name("open").data("ok"));
                AiAssistantPlanConfirmResponse out = assistantService.confirmPlan(userId, ws.getId(), req, row -> {
                    try {
                        emitter.send(SseEmitter.event().name("step").data(row, MediaType.APPLICATION_JSON));
                    } catch (Exception e) {
                        throw new StreamClosedException(e);
                    }
                });
                emitter.send(SseEmitter.event().name("final").data(out, MediaType.APPLICATION_JSON));
                emitter.complete();
            } catch (Throwable e) {
                try {
                    Map<String, Object> err = new LinkedHashMap<String, Object>();
                    err.put("message", e instanceof AppException ? e.getMessage() : "计划执行失败");
                    emitter.send(SseEmitter.event().name("error").data(err, MediaType.APPLICATION_JSON));
                } catch (Exception ignored) { }
                emitter.complete();
            }
        });
        return emitter;
    }

    @GetMapping("/api/ai/assistant/governance")
    public ApiResult<Map<String, Object>> governance(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(governance.view(userId, ws.getId()));
    }

    @PostMapping("/api/ai/assistant/governance/policy")
    public ApiResult<AiAgentPolicy> policy(@RequestBody Map<String, Object> body,
                                           @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(governance.savePolicy(userId, ws.getId(), Boolean.TRUE.equals(body.get("killSwitch")),
                ((Number) body.getOrDefault("dailyCallBudget", 100)).intValue(),
                ((Number) body.getOrDefault("dailyTokenBudget", 200000)).intValue()));
    }

    @PostMapping("/api/ai/assistant/governance/grants")
    public ApiResult<AiAgentGrant> grant(@RequestBody AiAgentGrant body,
                                         @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(governance.saveGrant(userId, ws.getId(), body.getAction(), body.getProjectId(), body.getMode()));
    }

    @PostMapping("/api/ai/assistant/governance/preferences")
    public ApiResult<Void> preference(@RequestBody Map<String, String> body,
                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        governance.savePreference(userId, ws.getId(), body.get("key"), body.get("value"));
        return ApiResult.ok(null);
    }

    @DeleteMapping("/api/ai/assistant/governance/preferences")
    public ApiResult<Void> deletePreference(@RequestParam String key,
                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        governance.deletePreference(userId, ws.getId(), key);
        return ApiResult.ok(null);
    }

    /** 团队 AI 能力域开关与授权档位（空间级，全成员共用；查看不需特权，修改需空间主/管理员） */
    @GetMapping("/api/ai/assistant/governance/domains")
    public ApiResult<Map<String, Object>> domains(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(domainSettings.view(userId, ws.getId()));
    }

    @PostMapping("/api/ai/assistant/governance/domains")
    public ApiResult<Map<String, Object>> saveDomains(@RequestBody AiDomainSettingsRequest body,
                                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(domainSettings.save(userId, ws.getId(),
                body == null ? null : body.getDomains()));
    }

    @GetMapping("/api/ai/assistant/triggers")
    public ApiResult<PageResult<AiAgentTrigger>> triggers(@RequestParam(required = false) Integer offset,
                                                          @RequestParam(required = false) Integer limit,
                                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(triggers.listPage(userId, ws.getId(), offset, limit));
    }

    @PostMapping("/api/ai/assistant/triggers")
    public ApiResult<AiAgentTrigger> saveTrigger(@Valid @RequestBody AiAgentTrigger body,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(triggers.save(userId, ws.getId(), body));
    }

    @PostMapping("/api/ai/assistant/triggers/{id}/delete")
    public ApiResult<Void> deleteTrigger(@org.springframework.web.bind.annotation.PathVariable String id,
                                         @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        triggers.delete(userId, ws.getId(), id);
        return ApiResult.ok(null);
    }

    /** 查询结果由工具层标注；其余路径在这里补上「数据是什么时候的、从哪来的」 */
    private static void fillProvenance(AiAssistantResponse res) {
        if (res == null) {
            return;
        }
        if (res.getAsOf() == null) {
            res.setAsOf(LocalDateTime.now().format(STATS_TS));
        }
        if (res.getSourceLabel() == null) {
            if ("query".equals(res.getIntent())) {
                res.setSourceLabel("只读查询");
            } else if (res.isDegraded()) {
                res.setSourceLabel("帮助与站内规则");
            } else {
                res.setSourceLabel("AI 归纳");
            }
        }
    }

    private static String usageIntent(AiAssistantResponse res) {
        if (res == null) {
            return "error";
        }
        String q = res.getQueryType();
        if (q != null && !q.trim().isEmpty()) {
            return "query:" + q;
        }
        String intent = res.getIntent();
        return intent == null || intent.trim().isEmpty() ? "unknown" : intent;
    }

    private static long elapsed(long started) {
        return Math.max(0, System.currentTimeMillis() - started);
    }

    /** 客户端断开时从 delta 回调里抛出，终止上游读取并安静收尾 */
    private static class StreamClosedException extends RuntimeException {
        StreamClosedException(Throwable cause) {
            super(cause);
        }
    }
}

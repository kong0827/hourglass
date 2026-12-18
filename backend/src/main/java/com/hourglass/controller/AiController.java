package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.AppException;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.AiApplyRequest;
import com.hourglass.dto.AiApplyResult;
import com.hourglass.dto.AiAuditResponse;
import com.hourglass.dto.AiCaseApplyRequest;
import com.hourglass.dto.AiCaseImportRequest;
import com.hourglass.dto.AiCaseAuditResponse;
import com.hourglass.dto.AiDefectAssignRequest;
import com.hourglass.dto.AiDefectAssignResponse;
import com.hourglass.dto.AiDefectOwnerSuggestRequest;
import com.hourglass.dto.AiDefectOwnerSuggestResponse;
import com.hourglass.dto.AiPlanAuditResponse;
import com.hourglass.dto.CaseQuery;
import com.hourglass.dto.AiCommentConclusionApplyRequest;
import com.hourglass.dto.AiCommentConclusionApplyResponse;
import com.hourglass.dto.AiCommentConclusionRequest;
import com.hourglass.dto.AiCommentConclusionResponse;
import com.hourglass.dto.AiCommentConclusionUndoRequest;
import com.hourglass.dto.AiCommentSummaryRequest;
import com.hourglass.dto.AiCommentSummaryResponse;
import com.hourglass.dto.AiConfigRequest;
import com.hourglass.dto.AiConfigView;
import com.hourglass.dto.AiDocAskRequest;
import com.hourglass.dto.AiDraftAdjustRequest;
import com.hourglass.dto.AiDraftAdjustResponse;
import com.hourglass.dto.AiDocAskResponse;
import com.hourglass.dto.AiDocSummaryRequest;
import com.hourglass.dto.AiDocSummaryResponse;
import com.hourglass.dto.AiInvestmentSummaryRequest;
import com.hourglass.dto.AiInvestmentSummaryResponse;
import com.hourglass.dto.AiMessageDigestChatRequest;
import com.hourglass.dto.AiMessageDigestChatResponse;
import com.hourglass.dto.AiPortfolioSummaryRequest;
import com.hourglass.dto.AiPortfolioSummaryResponse;
import com.hourglass.dto.AiReviewChatRequest;
import com.hourglass.dto.AiReviewChatResponse;
import com.hourglass.dto.AiReviewRequest;
import com.hourglass.dto.AiReviewResponse;
import com.hourglass.dto.AiSelectionRequest;
import com.hourglass.dto.AiSelectionResponse;
import com.hourglass.dto.AiSplitResponse;
import com.hourglass.dto.AiTeamDraftResponse;
import com.hourglass.dto.AiTableImportApplyRequest;
import com.hourglass.dto.AiTestCaseRequest;
import com.hourglass.dto.AiTestCaseResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiCapabilityGuard;
import com.hourglass.service.AiCapabilityRegistry;
import com.hourglass.service.AiCaseAuditService;
import com.hourglass.service.AiDefectAssignService;
import com.hourglass.service.AiPlanAuditService;
import com.hourglass.service.AiCommentInsightService;
import com.hourglass.service.AiConfigService;
import com.hourglass.service.AiDemandSplitService;
import com.hourglass.service.AiDocConclusionService;
import com.hourglass.service.AiDraftAdjustService;
import com.hourglass.service.AiDocInsightService;
import com.hourglass.service.AiInvestmentService;
import com.hourglass.service.AiMessageDigestChatService;
import com.hourglass.service.AiPortfolioService;
import com.hourglass.service.AiReqDocService;
import com.hourglass.service.AiReviewService;
import com.hourglass.service.AiSelectionService;
import com.hourglass.service.AiTableImportService;
import com.hourglass.service.AiTestCaseService;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;
import java.util.Map;
import java.util.function.Function;
import java.util.function.Supplier;

/**
 * AI 辅助需求。
 *
 * <p>额度来源由 {@link AiConfigService} 统一解析：团队 AI → 空间 AI（预留）→ 个人 Key。
 * 同一个共享空间里，成员默认共用团队额度；选择「我的 API Key」的成员走自己的额度。
 *
 * <p>注意：拆需求/体检是**长请求**（模型生成通常 20-60 秒），
 * nginx 的 proxy_read_timeout 必须大于这个值，否则前端会拿到 504。
 */
@RestController
public class AiController {

    private final AiConfigService configService;
    private final AiReqDocService reqDocService;
    private final AiDemandSplitService demandSplitService;
    private final AiDraftAdjustService draftAdjustService;
    private final AiReviewService reviewService;
    private final AiTestCaseService testCaseService;
    private final AiCaseAuditService caseAuditService;
    private final AiDefectAssignService defectAssignService;
    private final AiPlanAuditService planAuditService;
    private final AiInvestmentService investmentService;
    private final AiPortfolioService portfolioService;
    private final AiSelectionService selectionService;
    private final AiDocInsightService insightService;
    private final AiCommentInsightService commentInsightService;
    private final AiDocConclusionService conclusionService;
    private final WorkspaceService workspaceService;
    private final AiUsageService usageService;
    private final AiCapabilityGuard capabilityGuard;
    private final AiMessageDigestChatService messageDigestChatService;
    /** 通用表格语义导入：可能由旧测试手动构造控制器时为 null */
    private AiTableImportService tableImportService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setTableImportService(AiTableImportService tableImportService) {
        this.tableImportService = tableImportService;
    }

    public AiController(AiConfigService configService, AiReqDocService reqDocService,
                        AiDemandSplitService demandSplitService, AiDraftAdjustService draftAdjustService,
                        AiReviewService reviewService, AiTestCaseService testCaseService,
                        AiCaseAuditService caseAuditService, AiDefectAssignService defectAssignService,
                        AiPlanAuditService planAuditService,
                        AiInvestmentService investmentService, AiPortfolioService portfolioService,
                        AiSelectionService selectionService, AiDocInsightService insightService,
                        AiCommentInsightService commentInsightService,
                        AiDocConclusionService conclusionService,
                        WorkspaceService workspaceService, AiUsageService usageService,
                        AiCapabilityGuard capabilityGuard,
                        AiMessageDigestChatService messageDigestChatService) {
        this.configService = configService;
        this.reqDocService = reqDocService;
        this.demandSplitService = demandSplitService;
        this.draftAdjustService = draftAdjustService;
        this.reviewService = reviewService;
        this.testCaseService = testCaseService;
        this.caseAuditService = caseAuditService;
        this.defectAssignService = defectAssignService;
        this.planAuditService = planAuditService;
        this.investmentService = investmentService;
        this.portfolioService = portfolioService;
        this.selectionService = selectionService;
        this.insightService = insightService;
        this.commentInsightService = commentInsightService;
        this.conclusionService = conclusionService;
        this.workspaceService = workspaceService;
        this.usageService = usageService;
        this.capabilityGuard = capabilityGuard;
        this.messageDigestChatService = messageDigestChatService;
    }

    /** 我的 AI 配置（key 只回掩码；带 workspace 用于解析团队 / 空间共享来源） */
    @GetMapping("/api/ai/config")
    public ApiResult<AiConfigView> getConfig(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(configService.view(userId, ws.getId()));
    }

    @PutMapping("/api/ai/config")
    public ApiResult<AiConfigView> saveConfig(@Valid @RequestBody AiConfigRequest req,
                                              @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(configService.save(userId, req, ws.getId()));
    }

    /** 用实际来源发一次极小请求，验证 key / 地址 / 模型名都对 */
    @PostMapping("/api/ai/config/test")
    public ApiResult<Map<String, Object>> testConfig(@RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(configService.test(userId, ws.getId()));
    }

    /** 把需求拆成任务草稿（不落库） */
    @PostMapping("/api/ai/reqdoc/{id}/split")
    public ApiResult<AiSplitResponse> split(@PathVariable String id,
                                            @RequestParam(required = false) Integer maxTasks,
                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "reqdoc.split",
                () -> reqDocService.split(userId, ws.getId(), id, maxTasks), AiSplitResponse::getUsage));
    }

    /** 把需求池需求拆成工作项草稿（不落库）；来源是需求描述 + 验收标准 */
    @PostMapping("/api/ai/demands/{id}/split")
    public ApiResult<AiSplitResponse> splitDemand(@PathVariable String id,
                                                  @RequestParam(required = false) Integer maxTasks,
                                                  @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "demand.split",
                () -> demandSplitService.split(userId, ws.getId(), id, maxTasks), AiSplitResponse::getUsage));
    }

    /** 把勾选的需求拆分草稿创建成工作项（逐条处理，单条失败不影响其它） */
    @PostMapping("/api/ai/demands/{id}/tasks")
    public ApiResult<AiApplyResult> applyDemandTasks(@PathVariable String id,
                                                     @Valid @RequestBody AiApplyRequest req,
                                                     @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        capabilityGuard.checkApply(ws.getId(), "demand.split");
        return ApiResult.ok(demandSplitService.applyTasks(userId, ws.getId(), id, req.getTasks()));
    }

    /** 体检这个需求做完了没有 */
    @PostMapping("/api/ai/reqdoc/{id}/audit")
    public ApiResult<AiAuditResponse> audit(@PathVariable String id,
                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "reqdoc.audit",
                () -> reqDocService.audit(userId, ws.getId(), id), AiAuditResponse::getUsage));
    }

    /** 把勾选的草稿创建成任务（逐条处理，单条失败不影响其它） */
    @PostMapping("/api/ai/reqdoc/{id}/tasks")
    public ApiResult<AiApplyResult> apply(@PathVariable String id,
                                          @Valid @RequestBody AiApplyRequest req,
                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        capabilityGuard.checkApply(ws.getId(), "reqdoc.split");
        return ApiResult.ok(reqDocService.applyTasks(userId, ws.getId(), id, req.getTasks()));
    }

    /**
     * 文档选区处理：改写 / 缩写 / 解释。
     *
     * <p>只返回建议，不写文档。用户点「替换」后由前端写回编辑器并走正常保存，
     * 保存时服务端自动留历史版本，可在「历史版本」里恢复。
     */
    @PostMapping("/api/ai/reqdoc/{id}/selection")
    public ApiResult<AiSelectionResponse> selection(@PathVariable String id,
                                                    @Valid @RequestBody AiSelectionRequest req,
                                                    @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "reqdoc.selection",
                () -> selectionService.transform(userId, ws.getId(), id, req), AiSelectionResponse::getUsage));
    }

    /** 生成文档摘要：按章节分块后拼接，只读草稿，不写正文；可选补充要求只影响本次整理方式 */
    @PostMapping("/api/ai/reqdoc/{id}/summary")
    public ApiResult<AiDocSummaryResponse> summary(@PathVariable String id,
                                                   @RequestParam(required = false) String workspace,
                                                   @RequestBody(required = false) AiDocSummaryRequest req) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "reqdoc.summary",
                () -> insightService.summary(userId, ws.getId(), id,
                        req == null ? null : req.getInstruction()), AiDocSummaryResponse::getUsage));
    }

    /** 文档评论总结：结论、未决、待办与风险、逐条建议；只读，不写评论 */
    @PostMapping("/api/ai/reqdoc/{id}/comments/summary")
    public ApiResult<AiCommentSummaryResponse> commentSummary(@PathVariable String id,
                                                              @RequestParam(required = false) String workspace,
                                                              @RequestBody(required = false) AiCommentSummaryRequest req) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "reqdoc.comment_summary",
                () -> commentInsightService.commentSummary(userId, ws.getId(), id, instructionOf(req)),
                AiCommentSummaryResponse::getUsage));
    }

    /** 需求池评论总结：与文档评论同一套整理与校验，只读不写 */
    @PostMapping("/api/ai/demands/{id}/comments/summary")
    public ApiResult<AiCommentSummaryResponse> demandCommentSummary(@PathVariable String id,
                                                                    @RequestParam(required = false) String workspace,
                                                                    @RequestBody(required = false) AiCommentSummaryRequest req) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "demand.comment_summary",
                () -> commentInsightService.demandSummary(userId, ws.getId(), id, instructionOf(req)),
                AiCommentSummaryResponse::getUsage));
    }

    /** 工作项评论总结：只整理讨论评论，任务日志与附件不进入提示词 */
    @PostMapping("/api/ai/tasks/{id}/comments/summary")
    public ApiResult<AiCommentSummaryResponse> taskCommentSummary(@PathVariable String id,
                                                                  @RequestParam(required = false) String workspace,
                                                                  @RequestBody(required = false) AiCommentSummaryRequest req) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "task.comment_summary",
                () -> commentInsightService.taskSummary(userId, ws.getId(), id, instructionOf(req)),
                AiCommentSummaryResponse::getUsage));
    }

    private static String instructionOf(AiCommentSummaryRequest req) {
        return req == null ? null : req.getInstruction();
    }

    /** 提炼单条划线讨论的结论草稿（只读该线程，不写正文、不改评论） */
    @PostMapping("/api/ai/reqdoc/{id}/comments/conclusion")
    public ApiResult<AiCommentConclusionResponse> commentConclusion(
            @PathVariable String id,
            @Valid @RequestBody AiCommentConclusionRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "reqdoc.comment_conclusion",
                () -> conclusionService.extract(userId, ws.getId(), id, req.getCommentId(), req.getInstruction()),
                AiCommentConclusionResponse::getUsage));
    }

    /** 把讨论结论写入正文（文末「结论与决策」区或引用段落下方）；确认后才保存新版本，不自动解决评论 */
    @PostMapping("/api/ai/reqdoc/{id}/comments/conclusion/apply")
    public ApiResult<AiCommentConclusionApplyResponse> applyCommentConclusion(
            @PathVariable String id,
            @Valid @RequestBody AiCommentConclusionApplyRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        capabilityGuard.checkApply(ws.getId(), "reqdoc.comment_conclusion");
        return ApiResult.ok(conclusionService.apply(userId, ws.getId(), id, req));
    }

    /** 撤销一次结论写入（按结论块标识移除），同样留历史版本；不走 AI 额度 */
    @PostMapping("/api/ai/reqdoc/{id}/comments/conclusion/undo")
    public ApiResult<AiCommentConclusionApplyResponse> undoCommentConclusion(
            @PathVariable String id,
            @Valid @RequestBody AiCommentConclusionUndoRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(conclusionService.undo(userId, ws.getId(), id, req));
    }

    /** 单文档问答：只在本篇章节里检索，回答引用可点回具体章节 */
    @PostMapping("/api/ai/reqdoc/{id}/ask")
    public ApiResult<AiDocAskResponse> ask(@PathVariable String id,
                                           @Valid @RequestBody AiDocAskRequest req,
                                           @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "reqdoc.ask",
                () -> insightService.ask(userId, ws.getId(), id, req.getQuestion()),
                AiDocAskResponse::getUsage));
    }

    /** 把选中的一段文字提为工作项草稿（不落库；勾选确认后复用创建接口） */
    @PostMapping("/api/ai/reqdoc/{id}/selection/tasks")
    public ApiResult<AiSplitResponse> selectionTasks(@PathVariable String id,
                                                     @Valid @RequestBody AiSelectionRequest req,
                                                     @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "reqdoc.selection_tasks",
                () -> selectionService.tasks(userId, ws.getId(), id, req), AiSplitResponse::getUsage));
    }

    /** 从需求文档或需求池条目生成测试用例草稿（不落库） */
    @PostMapping("/api/ai/testcases/generate")
    public ApiResult<AiTestCaseResponse> generateCases(@Valid @RequestBody AiTestCaseRequest req,
                                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "reqdoc.testcases",
                () -> testCaseService.generate(userId, ws.getId(), req), AiTestCaseResponse::getUsage));
    }

    /** 把勾选的用例草稿创建成正式用例（逐条处理，同名跳过） */
    @PostMapping("/api/ai/testcases/apply")
    public ApiResult<AiApplyResult> applyCases(@Valid @RequestBody AiCaseApplyRequest req,
                                               @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        capabilityGuard.checkApply(ws.getId(), "reqdoc.testcases");
        return ApiResult.ok(testCaseService.applyCases(userId, ws.getId(), req));
    }

    /**
     * 测试用例页直接上传表格转草稿（xlsx / xls / csv）：按表头确定性解析，不调用模型、不占 AI 额度；
     * 权限与直接导入一致（CAP_MANAGE_CASE）。草稿不落库，确认台勾选/批量调整后再走 apply 接口创建。
     */
    @PostMapping("/api/ai/testcases/import-file")
    public ApiResult<AiTestCaseResponse> importCaseFile(@Valid @RequestBody AiCaseImportRequest req,
                                                        @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String raw = req.getData() == null ? "" : req.getData().trim();
        if (raw.startsWith("data:")) {
            int comma = raw.indexOf(',');
            if (comma >= 0) {
                raw = raw.substring(comma + 1);
            }
        }
        if (raw.length() > 12_000_000) {
            throw new AppException(400, "文件过大（约 8MB 上限），请拆分文件");
        }
        byte[] bytes;
        try {
            bytes = java.util.Base64.getDecoder().decode(raw.replaceAll("\\s+", ""));
        } catch (IllegalArgumentException e) {
            throw new AppException(400, "文件内容解析失败，请重新选择文件");
        }
        if (bytes.length == 0) {
            throw new AppException(400, "文件内容为空");
        }
        if (bytes.length > 8 * 1024 * 1024) {
            throw new AppException(400, "文件过大（约 8MB 上限），请拆分文件");
        }
        String fileName = req.getFileName() == null ? "" : req.getFileName().trim();
        String ext = "";
        int dot = fileName.lastIndexOf('.');
        if (dot >= 0 && dot < fileName.length() - 1) {
            ext = fileName.substring(dot + 1).toLowerCase(java.util.Locale.ROOT);
        }
        if (!"xlsx".equals(ext) && !"xls".equals(ext) && !"csv".equals(ext)) {
            throw new AppException(400, "仅支持 .xlsx / .xls / .csv 表格文件");
        }
        AiTestCaseResponse res = testCaseService.importTable(userId, ws.getId(), req.getReqId(), fileName, ext, bytes);
        if (res.getCases().isEmpty()) {
            String msg = res.getWarnings().isEmpty() ? "没有从表格里识别出可导入的用例"
                    : res.getWarnings().get(res.getWarnings().size() - 1);
            throw new AppException(400, msg);
        }
        return ApiResult.ok(res);
    }

    /**
     * 通用表格语义导入确认台落库：把勾选/修改后的缺陷、需求或文档草稿逐条创建。
     * 不做外层事务，单条失败不影响其余；权限、编号、通知与审计沿用各自领域服务。
     */
    @PostMapping("/api/ai/table-import/apply")
    public ApiResult<AiApplyResult> applyTableImport(@Valid @RequestBody AiTableImportApplyRequest req,
                                                     @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        if (tableImportService == null) {
            throw new AppException(503, "表格导入暂不可用，请稍后再试");
        }
        return ApiResult.ok(tableImportService.apply(userId, ws.getId(), req.getReqId(), req.getTarget(),
                req.getItems()));
    }

    /**
     * 确认台自然语言调整：把当前草稿与一句话要求交给模型，只回字段补丁。
     * 不写任何数据；用户看过「AI 改」标记后仍走各自 apply 接口创建。
     */
    @PostMapping("/api/ai/drafts/adjust")
    public ApiResult<AiDraftAdjustResponse> adjustDrafts(@Valid @RequestBody AiDraftAdjustRequest req,
                                                         @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "draft.adjust",
                () -> draftAdjustService.adjust(userId, ws.getId(), req), AiDraftAdjustResponse::getUsage));
    }

    /**
     * 用例完整性检查：按当前筛选（项目 / 需求 / 关键字，最多 100 条）读用例与关联需求、工作项，
     * 只给覆盖结论与补充建议，不改任何数据。
     */
    @PostMapping("/api/ai/test-cases/audit")
    public ApiResult<AiCaseAuditResponse> auditCases(@RequestBody(required = false) CaseQuery query,
                                                     @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        CaseQuery q = query == null ? new CaseQuery() : query;
        return ApiResult.ok(run(ws.getId(), "case.audit",
                () -> caseAuditService.audit(userId, ws.getId(), q), AiCaseAuditResponse::getUsage));
    }

    /** 测试计划检查：发布前看必测、失败、阻塞与执行进度是否够格；只读不落库 */
    @PostMapping("/api/ai/test-plans/audit")
    public ApiResult<AiPlanAuditResponse> auditPlan(@RequestParam(required = false) String planId,
                                                    @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "plan.audit",
                () -> planAuditService.audit(userId, ws.getId(), planId), AiPlanAuditResponse::getUsage));
    }

    /** 缺陷改派建议：规则出候选（需求评审人/创建人、同模块历史指派），模型只复核；只读不落库，改派仍走单条保存 */
    @PostMapping("/api/ai/defects/assign-suggest")
    public ApiResult<AiDefectAssignResponse> defectAssignSuggest(@RequestBody(required = false) AiDefectAssignRequest req,
                                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        AiDefectAssignRequest body = req == null ? new AiDefectAssignRequest() : req;
        return ApiResult.ok(run(ws.getId(), "defect.assign",
                () -> defectAssignService.suggest(userId, ws.getId(), body),
                AiDefectAssignResponse::getUsage));
    }

    /**
     * 单缺陷负责人建议（转缺陷弹窗 caseId / 待领取缺陷详情 taskId）：规则信号出候选，
     * 模型只复核候选内的人；只读不落库，采纳仍走创建缺陷或工作项保存接口。
     * 能力域关闭或额度用尽时不阻断业务，回落规则结果并标记 degraded。
     */
    @GetMapping("/api/ai/defects/owner-suggest")
    public ApiResult<AiDefectOwnerSuggestResponse> defectOwnerSuggest(@RequestParam(required = false) String caseId,
                                                                      @RequestParam(required = false) String taskId,
                                                                      @RequestParam(required = false) String title,
                                                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        AiDefectOwnerSuggestRequest body = new AiDefectOwnerSuggestRequest();
        body.setCaseId(caseId);
        body.setTaskId(taskId);
        body.setTitle(title);
        try {
            return ApiResult.ok(run(ws.getId(), "defect.assign",
                    () -> defectAssignService.suggestOwner(userId, ws.getId(), body),
                    AiDefectOwnerSuggestResponse::getUsage));
        } catch (AppException e) {
            if (e.getCode() == 403 || e.getCode() == 429) {
                return ApiResult.ok(defectAssignService.suggestOwnerRuleOnly(
                        userId, ws.getId(), body, e.getMessage()));
            }
            throw e;
        }
    }

    /**
     * 把某一周的回顾数据润色成一份可以直接发出去的周报。
     *
     * <p>不改任何数据、不落库：输出只回给当前这个页面，用户复制走就结束。
     * 所以不需要 SSE 广播（{@code ChangeBroadcastFilter} 会因为请求里没有写操作而不触发）。
     */
    @PostMapping("/api/ai/review/polish")
    public ApiResult<AiReviewResponse> polishReview(@RequestBody(required = false) AiReviewRequest req,
                                                    @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        AiReviewRequest body = req == null ? new AiReviewRequest() : req;
        return ApiResult.ok(run(ws.getId(), "report.weekly",
                () -> reviewService.polish(userId, ws.getId(), body.getWeekOffset(), body.getReqId(), body.getNote()),
                AiReviewResponse::getUsage));
    }

    /**
     * 把投入结构报表当前周期与筛选下的事实写成一份团队工作总结。
     * 只读、不落库：数字服务端算好，模型只引用，输出回给当前页面供导出。
     */
    @PostMapping("/api/ai/investment/summary")
    public ApiResult<AiInvestmentSummaryResponse> investmentSummary(
            @RequestBody(required = false) AiInvestmentSummaryRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "report.investment",
                () -> investmentService.summarize(userId, ws.getId(), req), AiInvestmentSummaryResponse::getUsage));
    }

    /**
     * 组合概览 AI 分析：把跨项目统计写成结论、主要风险与建议动作。
     * 只读、不落库；超载成员在服务端按人去重，模型只引用给定事实。
     */
    @PostMapping("/api/ai/portfolio/summary")
    public ApiResult<AiPortfolioSummaryResponse> portfolioSummary(
            @RequestBody(required = false) AiPortfolioSummaryRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(run(ws.getId(), "report.portfolio",
                () -> portfolioService.summarize(userId, ws.getId(), req), AiPortfolioSummaryResponse::getUsage));
    }

    /**
     * 团队周回顾「AI 起草」：按本周团队流转/测试/文档事实出「总结」与「下周关注点」。
     * 只回草稿、不落库；人工编辑后走 {@code PUT /api/review/team/draft} 保存。
     */
    @PostMapping("/api/ai/review/team-draft")
    public ApiResult<AiTeamDraftResponse> teamDraft(@RequestBody(required = false) AiReviewRequest req,
                                                    @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        AiReviewRequest body = req == null ? new AiReviewRequest() : req;
        return ApiResult.ok(run(ws.getId(), "report.team_draft",
                () -> reviewService.teamDraft(userId, ws.getId(), body.getWeekOffset(), body.getReqId()),
                AiTeamDraftResponse::getUsage));
    }

    /**
     * 周期回顾 AI 对话：整体 / 按成员总结，支持继续追问调整；只读、不落库。
     * 事实由服务端按周期与范围重算，历史对话只作为追问上下文。
     */
    @PostMapping("/api/ai/review/chat")
    public ApiResult<AiReviewChatResponse> reviewChat(@RequestBody(required = false) AiReviewChatRequest req,
                                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        AiReviewChatRequest body = req == null ? new AiReviewChatRequest() : req;
        return ApiResult.ok(run(ws.getId(), "report.review_chat",
                () -> reviewService.chat(userId, ws.getId(), body), AiReviewChatResponse::getUsage));
    }

    /**
     * 通知中心页面内 AI 解读：未读消息与到期工作项由服务端实时重算事实，只读生成总结并支持追问调整。
     * 不改变消息已读状态，也不写入通知。
     */
    @PostMapping("/api/ai/message-digest/chat")
    public ApiResult<AiMessageDigestChatResponse> messageDigestChat(
            @RequestBody(required = false) AiMessageDigestChatRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        AiMessageDigestChatRequest body = req == null ? new AiMessageDigestChatRequest() : req;
        return ApiResult.ok(run(ws.getId(), "message.digest_chat",
                () -> messageDigestChatService.chat(userId, ws.getId(), body),
                AiMessageDigestChatResponse::getUsage));
    }

    /** 统一校验额度、计时并写入用量：失败也记一条，管理员能看到哪类能力出错 */
    private <T> T run(String wsId, String capabilityId, Supplier<T> body, Function<T, AiUsage> usageOf) {
        capabilityGuard.check(wsId, capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        long started = System.currentTimeMillis();
        try {
            T res = body.get();
            usageService.record(wsId, intent, usageOf.apply(res), true, System.currentTimeMillis() - started);
            return res;
        } catch (RuntimeException e) {
            usageService.record(wsId, intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }
}

package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.dto.AiAssistantDemandAssignCandidate;
import com.hourglass.dto.DemandMergeSuggestResponse;
import com.hourglass.dto.DocLinkSuggestResponse;
import com.hourglass.dto.RelevanceSuggestResponse;
import com.hourglass.service.AiAssistantInsightService;
import com.hourglass.service.RelevanceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 关联推荐的只读查询（字面匹配，不调用模型），以及缺陷关联来源用例的写入。
 *
 * <p>只读接口挂在 GET 上，不触发 ChangeBroadcastFilter 广播；
 * 唯一写接口 POST /api/test-cases/by-bug/{bugTaskId}/links 按用例写路径放行广播。
 */
@RestController
public class RelevanceController {

    private final RelevanceService relevanceService;
    private final AiAssistantInsightService insightService;

    public RelevanceController(RelevanceService relevanceService, AiAssistantInsightService insightService) {
        this.relevanceService = relevanceService;
        this.insightService = insightService;
    }

    /** 缺陷抽屉 / 建缺陷：按标题与描述推荐相近用例 */
    @GetMapping("/api/test-cases/link-suggestions")
    public ApiResult<RelevanceSuggestResponse> caseSuggestions(
            @RequestParam(required = false) String title,
            @RequestParam(required = false) String description,
            @RequestParam(required = false) String projectId,
            @RequestParam(required = false) String excludeIds,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(relevanceService.suggestCasesForDefect(
                ctx.getWsId(), ctx.getUserId(), title, description, projectId, excludeIds));
    }

    /** 缺陷抽屉：把推荐用例关联为来源用例（幂等） */
    @PostMapping("/api/test-cases/by-bug/{bugTaskId}/links")
    public ApiResult<Void> linkCaseToBug(@PathVariable String bugTaskId,
                                         @RequestBody(required = false) Map<String, String> body,
                                         @CurrentWorkspace WorkspaceCtx ctx) {
        String caseId = body == null ? null : body.get("caseId");
        relevanceService.linkCaseToBug(ctx.getWsId(), ctx.getUserId(), bugTaskId, caseId);
        return ApiResult.ok(null);
    }

    /** 文档阅读页：推荐可关联的需求与工作项 */
    @GetMapping("/api/req-docs/{id}/link-suggestions")
    public ApiResult<DocLinkSuggestResponse> docSuggestions(@PathVariable String id,
                                                            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(relevanceService.suggestForDoc(ctx.getWsId(), ctx.getUserId(), id));
    }

    /** 依赖选择器：推荐同需求 / 同项目 / 标题相近的工作项 */
    @GetMapping("/api/tasks/link-suggestions")
    public ApiResult<RelevanceSuggestResponse> taskSuggestions(
            @RequestParam(required = false) String title,
            @RequestParam(required = false) String description,
            @RequestParam(required = false) String projectId,
            @RequestParam(required = false) String demandId,
            @RequestParam(required = false) String excludeId,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(relevanceService.suggestTasksForLink(
                ctx.getWsId(), ctx.getUserId(), title, description, projectId, demandId, excludeId));
    }

    /** 任务抽屉「所属分支」选择器：按分支名与标题推荐分支 */
    @GetMapping("/api/branches/bind-suggestions")
    public ApiResult<RelevanceSuggestResponse> branchSuggestions(
            @RequestParam(required = false) String title,
            @RequestParam(required = false) String reqId,
            @RequestParam(required = false) String excludeId,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(relevanceService.suggestBranches(
                ctx.getWsId(), ctx.getUserId(), title, reqId, excludeId));
    }

    /** 批量改版本：按选中工作项的所属需求 / 截止日期推荐版本 */
    @GetMapping("/api/versions/bulk-suggestions")
    public ApiResult<RelevanceSuggestResponse> bulkVersionSuggestions(
            @RequestParam(required = false) String taskIds,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(relevanceService.suggestVersionsForTasks(
                ctx.getWsId(), ctx.getUserId(), taskIds));
    }

    /** 版本「管理工作项」：推荐尚未纳入本版本的工作项及原因 */
    @GetMapping("/api/versions/{id}/scope-suggestions")
    public ApiResult<RelevanceSuggestResponse> versionScopeSuggestions(
            @PathVariable String id,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(relevanceService.suggestVersionScope(
                ctx.getWsId(), ctx.getUserId(), id));
    }

    /** 人员选择器：按待填标题 / 项目 / 分类推荐负责人（owner）、评审人（reviewer）、执行人（executor / tester）或关注/提醒人（watcher），只提示不自动指派 */
    @GetMapping("/api/people/suggestions")
    public ApiResult<List<AiAssistantDemandAssignCandidate>> peopleSuggestions(
            @RequestParam(required = false) String role,
            @RequestParam(required = false) String title,
            @RequestParam(required = false) String projectId,
            @RequestParam(required = false) String categoryId,
            @RequestParam(required = false) String excludeId,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(insightService.suggestPeople(
                ctx.getWsId(), ctx.getUserId(), role, title, projectId, categoryId, excludeId));
    }

    /** 需求池 / 治理页：同项目内可合并的相似活跃需求对 */
    @GetMapping("/api/demands/merge-suggestions")
    public ApiResult<DemandMergeSuggestResponse> mergeSuggestions(
            @RequestParam(required = false) String projectId,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(relevanceService.suggestMergeableDemands(
                ctx.getWsId(), ctx.getUserId(), projectId));
    }
}

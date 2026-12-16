package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.EntityTimelineItem;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.PlanBatchRequest;
import com.hourglass.dto.PlanBatchRunResult;
import com.hourglass.dto.RegressionJoinRequest;
import com.hourglass.dto.RegressionSuggestionResponse;
import com.hourglass.dto.TestPlanSaveRequest;
import com.hourglass.dto.TestPlanView;
import com.hourglass.entity.Workspace;
import com.hourglass.service.RegressionSuggestionService;
import com.hourglass.service.TestPlanBatchService;
import com.hourglass.service.TestPlanService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;
import java.util.List;
import java.util.Map;

/**
 * 测试计划（A2 测试最小闭环）。
 * 层级：空间 → 项目(/api/reqs) → 计划(/api/test-plans) → 圈选用例 → 批量执行。
 */
@RestController
public class TestPlanController {

    private final TestPlanService planService;
    private final TestPlanBatchService batchService;
    private final RegressionSuggestionService regressionService;
    private final WorkspaceService workspaceService;

    public TestPlanController(TestPlanService planService, TestPlanBatchService batchService,
                              RegressionSuggestionService regressionService,
                              WorkspaceService workspaceService) {
        this.planService = planService;
        this.batchService = batchService;
        this.regressionService = regressionService;
        this.workspaceService = workspaceService;
    }

    /** 批量关联版本：逐项校验所属项目与版本覆盖关系，允许部分成功 */
    @PostMapping("/api/test-plans/batch-version")
    public ApiResult<com.hourglass.dto.PlanBatchActionResult> batchVersion(
            @Valid @RequestBody com.hourglass.dto.PlanBatchActionRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(batchService.linkVersion(userId, ws.getId(), req.getIds(), req.getVersionId()));
    }

    /** 批量改状态：从已完成回退需带原因；逐项返回结果 */
    @PostMapping("/api/test-plans/batch-status")
    public ApiResult<com.hourglass.dto.PlanBatchActionResult> batchStatus(
            @Valid @RequestBody com.hourglass.dto.PlanBatchActionRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(batchService.setStatus(userId, ws.getId(), req.getIds(), req.getStatus(), req.getReason()));
    }

    /** 批量删除计划：逐项权限校验，失败项保留 */
    @PostMapping("/api/test-plans/batch-delete")
    public ApiResult<com.hourglass.dto.PlanBatchActionResult> batchDelete(
            @Valid @RequestBody com.hourglass.dto.PlanBatchActionRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(batchService.delete(userId, ws.getId(), req.getIds()));
    }

    /** 详情页批量标记/取消发布必测 */
    @PostMapping("/api/test-plans/{id}/cases/batch-required")
    public ApiResult<com.hourglass.dto.PlanBatchActionResult> batchRequired(
            @PathVariable String id,
            @Valid @RequestBody com.hourglass.dto.PlanBatchActionRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(batchService.setRequired(userId, ws.getId(), id, req.getCaseIds(),
                Boolean.TRUE.equals(req.getRequired())));
    }

    /** 详情页批量移出计划 */
    @PostMapping("/api/test-plans/{id}/cases/batch-remove")
    public ApiResult<com.hourglass.dto.PlanBatchActionResult> batchRemove(
            @PathVariable String id,
            @Valid @RequestBody com.hourglass.dto.PlanBatchActionRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(batchService.removeCases(userId, ws.getId(), id, req.getCaseIds()));
    }

    /** 报告发布证据：最近更新的已完成计划与发布必测统计（聚合返回，避免全量拉取） */
    @GetMapping("/api/test-plans/evidence")
    public ApiResult<Map<String, Object>> evidence(@RequestParam String reqId,
                                                   @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.evidence(ws.getId(), userId, reqId));
    }

    @GetMapping("/api/test-plans")
    public ApiResult<PageResult<TestPlanView>> list(@RequestParam String reqId,
                                                    @RequestParam(required = false) String versionId,
                                                    @RequestParam(required = false) String status,
                                                    @RequestParam(required = false) String workspace,
                                                    @RequestParam(required = false) Integer offset,
                                                    @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.page(ws.getId(), userId, reqId, versionId, status,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    /** 计划详情：plan + passRate；用例行通过 cases 分页接口读取 */
    @GetMapping("/api/test-plans/{id}")
    public ApiResult<Map<String, Object>> detail(@PathVariable String id,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.detail(ws.getId(), userId, id));
    }

    /** 变更记录（最近在前，分页）：计划本体、状态、圈选、必测与批量执行同一条线 */
    @GetMapping("/api/test-plans/{id}/timeline")
    public ApiResult<PageResult<EntityTimelineItem>> timeline(
            @PathVariable String id,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.timelinePage(ws.getId(), userId, id, offset, limit));
    }

    @GetMapping("/api/test-plans/{id}/cases")
    public ApiResult<PageResult<com.hourglass.dto.TestPlanCaseView>> cases(
            @PathVariable String id,
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.cases(ws.getId(), userId, id,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    @PostMapping("/api/test-plans")
    public ApiResult<TestPlanView> create(@Valid @RequestBody TestPlanSaveRequest req,
                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.create(userId, ws.getId(), req));
    }

    @PutMapping("/api/test-plans/{id}")
    public ApiResult<TestPlanView> update(@PathVariable String id,
                                          @Valid @RequestBody TestPlanSaveRequest req,
                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.update(userId, ws.getId(), id, req));
    }

    /** 状态流转：draft/running/done；从已完成回退到未完成必须带 reason */
    @PutMapping("/api/test-plans/{id}/status")
    public ApiResult<TestPlanView> setStatus(@PathVariable String id,
                                             @RequestParam String status,
                                             @RequestParam(required = false) String reason,
                                             @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.setStatus(userId, ws.getId(), id, status, reason));
    }

    @DeleteMapping("/api/test-plans/{id}")
    public ApiResult<Void> delete(@PathVariable String id,
                                  @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        planService.delete(userId, ws.getId(), id);
        return ApiResult.ok(null);
    }

    /** 圈选用例加入计划（已在计划内的静默跳过，返回实际新增数） */
    @PostMapping("/api/test-plans/{id}/cases")
    public ApiResult<Integer> addCases(@PathVariable String id,
                                       @Valid @RequestBody PlanBatchRequest req,
                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.addCases(userId, ws.getId(), id, req));
    }

    /** 按当前筛选圈选入计划（含未加载的行）：dryRun 只回报命中/重复/将新增条数 */
    @PostMapping("/api/test-plans/{id}/cases/by-filter")
    public ApiResult<java.util.Map<String, Object>> addCasesByFilter(
            @PathVariable String id,
            @Valid @RequestBody com.hourglass.dto.PlanFilterRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.addCasesByFilter(userId, ws.getId(), id, req));
    }

    @DeleteMapping("/api/test-plans/{id}/cases/{caseId}")
    public ApiResult<Void> removeCase(@PathVariable String id,
                                      @PathVariable String caseId,
                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        planService.removeCase(userId, ws.getId(), id, caseId);
        return ApiResult.ok(null);
    }

    /** 发布必测：逐条切换，发布检查据此判断必测用例是否通过 */
    @PutMapping("/api/test-plans/{id}/cases/{caseId}/required")
    public ApiResult<Void> setRequired(@PathVariable String id,
                                       @PathVariable String caseId,
                                       @RequestParam boolean required,
                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        planService.setRequired(userId, ws.getId(), id, caseId, required);
        return ApiResult.ok(null);
    }

    /** 计划内用例分派：一批用例预分配给同一执行人；assigneeUserId 为空表示取消分派 */
    @PostMapping("/api/test-plans/{id}/cases/assign")
    public ApiResult<Integer> assignCases(@PathVariable String id,
                                          @Valid @RequestBody com.hourglass.dto.PlanCaseAssignRequest req,
                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.assignCases(userId, ws.getId(), id, req));
    }

    /** 分派给我的计划内用例（跨计划；默认只看未执行） */
    @GetMapping("/api/test-plans/my-cases")
    public ApiResult<PageResult<com.hourglass.dto.MyTestTaskRow>> myCases(
            @RequestParam(required = false) Boolean pendingOnly,
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.myCases(ws.getId(), userId,
                pendingOnly == null || pendingOnly,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    /** 按版本带入用例预览：新候选 / 已在计划 / 工作项暂无关联用例（三类列表按 offset/limit 分页） */
    @GetMapping("/api/test-plans/{id}/version-cases")
    public ApiResult<Map<String, Object>> versionCases(@PathVariable String id,
                                                       @RequestParam(required = false) Integer offset,
                                                       @RequestParam(required = false) Integer limit,
                                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.versionCasesPreview(userId, ws.getId(), id, offset, limit));
    }

    /** 按版本带入用例：不传 caseIds 带入全部新候选；P0/P1 自动标记发布必测 */
    @PostMapping("/api/test-plans/{id}/version-cases")
    public ApiResult<Map<String, Object>> addVersionCases(@PathVariable String id,
                                                          @RequestBody(required = false) com.hourglass.dto.VersionCaseImportRequest req,
                                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.addVersionCases(userId, ws.getId(), id,
                req == null ? null : req.getCaseIds()));
    }

    /** 批量执行：一次录入多例结果（status=passed/failed/blocked），流水带计划归属 */
    @PostMapping("/api/test-plans/{id}/runs")
    public ApiResult<PlanBatchRunResult> batchRun(@PathVariable String id,
                                                 @Valid @RequestBody PlanBatchRequest req,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(planService.batchRun(userId, ws.getId(), id, req));
    }

    /** 智能回归范围推荐：变更直连 / 同模块历史失败 / 版本需求覆盖缺口；只读生成候选 */
    @GetMapping("/api/test-plans/{id}/regression-suggestions")
    public ApiResult<RegressionSuggestionResponse> regressionSuggestions(
            @PathVariable String id,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(regressionService.suggest(userId, ws.getId(), id));
    }

    /** 把勾选的回归候选加入计划：重复跳过，P0/P1 自动标记发布必测 */
    @PostMapping("/api/test-plans/{id}/regression-cases")
    public ApiResult<Map<String, Object>> addRegressionCases(
            @PathVariable String id,
            @Valid @RequestBody RegressionJoinRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(regressionService.addCases(userId, ws.getId(), id, req.getCaseIds()));
    }
}

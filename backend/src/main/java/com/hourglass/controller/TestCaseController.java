package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.dto.CaseDefectRequest;
import com.hourglass.dto.CaseQuery;
import com.hourglass.dto.CaseReviewRequest;
import com.hourglass.dto.CaseSelection;
import com.hourglass.dto.CaseRunRequest;
import com.hourglass.dto.CaseRunView;
import com.hourglass.dto.CaseStatsView;
import com.hourglass.dto.EntityTimelineItem;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.TestCasePage;
import com.hourglass.dto.TestCaseBatchRequest;
import com.hourglass.dto.TestCaseSaveRequest;
import com.hourglass.dto.TestCaseView;
import com.hourglass.entity.Attachment;
import com.hourglass.entity.Task;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.TestCaseRun;
import com.hourglass.entity.Workspace;
import com.hourglass.service.CaseReviewService;
import com.hourglass.service.TestCaseService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import javax.validation.Valid;
import java.util.List;

/**
 * 测试用例。
 * 层级：空间 → 项目(/api/reqs) → 用例(/api/test-cases) → 缺陷任务(task)。
 */
@RestController
public class TestCaseController {

    private final TestCaseService caseService;
    private final CaseReviewService reviewService;
    private final WorkspaceService workspaceService;

    public TestCaseController(TestCaseService caseService, CaseReviewService reviewService,
                              WorkspaceService workspaceService) {
        this.caseService = caseService;
        this.reviewService = reviewService;
        this.workspaceService = workspaceService;
    }

    /**
     * 项目用例分页列表：筛选 / 排序 / 分页都在服务端，含最近执行结果与转出缺陷标题。
     * 查询参数按 CaseQuery 字段名绑定（bugOnly / searchWide / moduleId / moduleSub / demandId / setId / sort / sortDir）。
     */
    @GetMapping("/api/test-cases")
    public ApiResult<TestCasePage> list(@ModelAttribute CaseQuery query,
                                        @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.page(ws.getId(), userId, query));
    }

    /** 分组段头：当前筛选范围内按维度聚合条数与结果分布（零用例的段也返回，便于发现覆盖缺口） */
    @GetMapping("/api/test-cases/groups")
    public ApiResult<List<com.hourglass.dto.CaseGroupCount>> groups(@ModelAttribute CaseQuery query,
                                                                    @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.groups(ws.getId(), userId, query));
    }

    /** 项目用例执行概览（总数/通过/失败/阻塞/未执行） */
    @GetMapping("/api/test-cases/stats")
    public ApiResult<CaseStatsView> stats(@RequestParam String reqId,
                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.stats(ws.getId(), userId, reqId));
    }

    /** 用例有效性：概览计数 + 转出过缺陷的用例 / 缺陷转出次数 / 长期未执行用例 */
    @GetMapping("/api/test-cases/effectiveness")
    public ApiResult<com.hourglass.dto.CaseEffectivenessView> effectiveness(@RequestParam String reqId,
                                                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.effectiveness(ws.getId(), userId, reqId));
    }

    /** 载入示例用例包（新手引导）：一个事务建 20 条合成用例 + pack 分组，可整包删除 */
    @PostMapping("/api/test-cases/sample-pack")
    public ApiResult<java.util.Map<String, Object>> samplePack(@RequestBody java.util.Map<String, String> body,
                                                               @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String reqId = body == null ? null : body.get("reqId");
        return ApiResult.ok(caseService.samplePack(userId, ws.getId(), reqId));
    }

    /* ---------- 用例评审（可选启用） ---------- */

    /** 项目评审状态：是否启用、待评审数、当前人能否管理 */
    @GetMapping("/api/projects/{reqId}/case-review")
    public ApiResult<java.util.Map<String, Object>> reviewState(@PathVariable String reqId,
                                                                @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reviewService.state(ctx.getUserId(), ctx.getWsId(), reqId));
    }

    /** 开关项目用例评审：启用时历史用例转草稿，建立一致的评审队列 */
    @PutMapping("/api/projects/{reqId}/case-review")
    public ApiResult<java.util.Map<String, Object>> toggleReview(@PathVariable String reqId,
                                                                 @RequestParam boolean enabled,
                                                                 @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reviewService.setEnabled(ctx.getUserId(), ctx.getWsId(), reqId, enabled));
    }

    /** 提交评审：草稿 / 已驳回 / 未启用 → 评审中，通知项目负责人 */
    @PostMapping("/api/test-cases/{id}/review-submit")
    public ApiResult<TestCase> submitReview(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reviewService.submit(ctx.getUserId(), ctx.getWsId(), id));
    }

    /** 评审结论：通过 / 驳回（驳回必填原因） */
    @PostMapping("/api/test-cases/{id}/review-decision")
    public ApiResult<TestCase> decideReview(@PathVariable String id, @Valid @RequestBody CaseReviewRequest req,
                                            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reviewService.decide(ctx.getUserId(), ctx.getWsId(), id,
                req.getAction(), req.getNote()));
    }

    /** 批量通过评审：圈选口径与批量操作一致，仅 pending 生效，其余逐条跳过并返回原因 */
    @PostMapping("/api/test-cases/review-approve-batch")
    public ApiResult<java.util.Map<String, Object>> reviewApproveBatch(
            @Valid @RequestBody TestCaseBatchRequest req, @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        CaseSelection selection = new CaseSelection();
        selection.setIds(req.getIds());
        selection.setAllFiltered(req.isAllFiltered());
        selection.setFilter(req.getFilter());
        selection.setExcludeIds(req.getExcludeIds());
        List<String> ids = caseService.selectionIds(userId, ws.getId(), selection);
        return ApiResult.ok(reviewService.approveBatch(userId, ws.getId(), ids));
    }

    /** 执行流水聚合：按执行人 / 环境 / 轮次的结果分布与通过率 */
    @GetMapping("/api/test-cases/run-stats")
    public ApiResult<com.hourglass.dto.CaseRunStatsView> runStats(@RequestParam String reqId,
                                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.runStats(ws.getId(), userId, reqId));
    }

    /** 执行统计下钻：某桶（执行人 / 环境 / 轮次）内的执行流水明细（分页） */
    @GetMapping("/api/test-cases/run-stats/drill")
    public ApiResult<PageResult<com.hourglass.dto.CaseRunDrillRow>> runStatsDrill(
            @RequestParam String reqId,
            @RequestParam String dim,
            @RequestParam String key,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.runDrillPage(ws.getId(), userId, reqId, dim, key, offset, limit));
    }

    /** 需求—用例—缺陷覆盖矩阵（服务端分页 + 标题/覆盖分层/指定需求筛选；单项目或逗号分隔多项目） */
    @GetMapping("/api/test-cases/coverage")
    public ApiResult<PageResult<com.hourglass.dto.CaseCoverageRow>> coverage(
            @RequestParam(required = false) String reqId,
            @RequestParam(required = false) String reqIds,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String scope,
            @RequestParam(required = false) String demandId,
            @RequestParam(required = false) String demandIds,
            @RequestParam(required = false) Boolean includeUnlinked,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.coveragePage(ws.getId(), userId, reqId, reqIds, q, scope,
                demandId, demandIds, offset, limit, !Boolean.FALSE.equals(includeUnlinked)));
    }

    /** 需求覆盖率汇总：有用例 / 已执行 / 全通过，直接读聚合结果而非遍历需求行 */
    @GetMapping("/api/test-cases/coverage/summary")
    public ApiResult<com.hourglass.dto.CaseCoverageSummary> coverageSummary(
            @RequestParam(required = false) String reqId,
            @RequestParam(required = false) String reqIds,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.coverageSummary(ws.getId(), userId, reqId, reqIds));
    }

    /** 覆盖矩阵展开：指定需求下的用例行（分页，含关联工作项），替代按项目拉全量用例 */
    @GetMapping("/api/test-cases/coverage/cases")
    public ApiResult<PageResult<TestCaseView>> coverageCases(
            @RequestParam String demandId,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.coverageCasesPage(ws.getId(), userId, demandId, offset, limit));
    }

    /** 用例编辑器的工作项候选：必须先有主需求，只返回该需求下的工作项（分页） */
    @GetMapping("/api/test-cases/task-options")
    public ApiResult<PageResult<com.hourglass.dto.CaseTaskLink>> taskOptions(
            @RequestParam String reqId,
            @RequestParam String demandId,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.taskOptionsPage(ws.getId(), userId, reqId, demandId, q, offset, limit));
    }

    /** 工作项级覆盖：需求详情用它回答「哪项工作项有验证用例」（分页） */
    @GetMapping("/api/test-cases/task-coverage")
    public ApiResult<PageResult<com.hourglass.dto.TaskCoverageRow>> taskCoverage(
            @RequestParam String demandId,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.taskCoveragePage(ws.getId(), userId, demandId, offset, limit));
    }

    /** 缺陷 tab：反查执行流水记录过的缺陷任务 → 用例（分页） */
    @GetMapping("/api/test-cases/linked-bugs")
    public ApiResult<PageResult<com.hourglass.dto.CaseBugLink>> linkedBugs(
            @RequestParam(required = false) String reqId,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.linkedBugsPage(ws.getId(), userId, reqId, offset, limit));
    }

    /** 缺陷详情：反查来源用例（跨项目，只返回可见项目的用例） */
    @GetMapping("/api/test-cases/by-bug/{taskId}")
    public ApiResult<List<com.hourglass.dto.CaseBugLink>> byBugTask(@PathVariable String taskId,
                                                                   @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.byBugTask(ws.getId(), userId, taskId));
    }

    @PostMapping("/api/test-cases")
    public ApiResult<com.hourglass.dto.TestCaseView> create(@Valid @RequestBody TestCaseSaveRequest req,
                                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        TestCase created = caseService.create(userId, ws.getId(), req);
        return ApiResult.ok(caseService.view(ws.getId(), userId, created.getId()));
    }

    @PutMapping("/api/test-cases/{id}")
    public ApiResult<com.hourglass.dto.TestCaseView> update(@PathVariable String id,
                                                            @Valid @RequestBody TestCaseSaveRequest req,
                                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        TestCase updated = caseService.update(userId, ws.getId(), id, req);
        return ApiResult.ok(caseService.view(ws.getId(), userId, updated.getId()));
    }

    @DeleteMapping("/api/test-cases/{id}")
    public ApiResult<Void> delete(@PathVariable String id,
                                  @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        caseService.delete(userId, ws.getId(), id);
        return ApiResult.ok(null);
    }

    /** 复制用例：保留类型/阶段/标签/步骤等资产，不带执行结果与缺陷 */
    @PostMapping("/api/test-cases/{id}/copy")
    public ApiResult<TestCase> copy(@PathVariable String id,
                                    @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.copy(userId, ws.getId(), id));
    }

    /** 批量设置目录归属 / 优先级：范围支持勾选或「全选筛选结果」 */
    @PutMapping("/api/test-cases/batch")
    public ApiResult<java.util.Map<String, Object>> batchUpdate(@Valid @RequestBody TestCaseBatchRequest req,
                                                                @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.batchUpdate(userId, ws.getId(), req));
    }

    /** 批量删除（执行流水、计划圈选、分组成员与证据一并清理） */
    @PostMapping("/api/test-cases/batch-delete")
    public ApiResult<java.util.Map<String, Object>> batchDelete(@Valid @RequestBody TestCaseBatchRequest req,
                                                                @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.batchDelete(userId, ws.getId(), req));
    }

    /** 拖拽归类：目录单归属，移动即从原节点移出；返回移动前归属供撤销 */
    @PostMapping("/api/test-cases/move-module")
    public ApiResult<java.util.Map<String, Object>> moveModule(@Valid @RequestBody com.hourglass.dto.CaseMoveRequest req,
                                                               @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.moveModule(userId, ws.getId(), req));
    }

    /** 撤销归类：一次事务恢复到移动前的目录归属 */
    @PostMapping("/api/test-cases/restore-module")
    public ApiResult<java.util.Map<String, Object>> restoreModule(@Valid @RequestBody com.hourglass.dto.CaseRestoreRequest req,
                                                                  @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.restoreModule(userId, ws.getId(), req));
    }

    /** 手动排序的当前顺序（目录内 / 未归类 / 整个项目） */
    @GetMapping("/api/test-cases/order")
    public ApiResult<List<String>> orderIds(@RequestParam String reqId,
                                            @RequestParam(required = false) String moduleId,
                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.orderIds(userId, ws.getId(), reqId, moduleId));
    }

    /** 手动排序：整体提交当前目录的用例顺序，按数组下标重写序号 */
    @PutMapping("/api/test-cases/order")
    public ApiResult<java.util.Map<String, Object>> reorder(@Valid @RequestBody com.hourglass.dto.CaseOrderRequest req,
                                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.reorder(userId, ws.getId(), req));
    }

    /** 记录一次执行结果（passed / failed / blocked） */
    @PostMapping("/api/test-cases/{id}/runs")
    public ApiResult<TestCaseRun> run(@PathVariable String id,
                                      @Valid @RequestBody CaseRunRequest req,
                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.run(userId, ws.getId(), id, req, req.getPlanId()));
    }

    /** 单条用例详情：计划行内标记等未加载用例列表的场景按 ID 取完整用例（含执行步骤） */
    @GetMapping("/api/test-cases/{id}")
    public ApiResult<com.hourglass.dto.TestCaseView> view(@PathVariable String id,
                                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.view(ws.getId(), userId, id));
    }

    /** 覆盖版本（派生只读）：通过用例关联的工作项反查所在版本（分页） */
    @GetMapping("/api/test-cases/{id}/versions")
    public ApiResult<PageResult<com.hourglass.dto.CaseVersionRow>> versions(
            @PathVariable String id,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.versionsPage(ws.getId(), userId, id, offset, limit));
    }

    /** 执行历史与失败证据（最近在前） */
    @GetMapping("/api/test-cases/{id}/runs")
    public ApiResult<com.hourglass.dto.PageResult<CaseRunView>> runs(
            @PathVariable String id,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.runs(ws.getId(), userId, id,
                offset == null ? 0 : offset, limit == null ? 30 : limit));
    }

    /** 执行记录详情：失败处理按 runId 精确取证，不跟随用例最新一轮 */
    @GetMapping("/api/test-cases/{id}/runs/{runId}")
    public ApiResult<CaseRunView> runDetail(@PathVariable String id,
                                            @PathVariable String runId,
                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.runDetail(ws.getId(), userId, id, runId));
    }

    /** 变更记录（最近在前，分页）：新建/编辑/删除等留痕，执行结果另见 runs */
    @GetMapping("/api/test-cases/{id}/timeline")
    public ApiResult<PageResult<EntityTimelineItem>> timeline(
            @PathVariable String id,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.timelinePage(ws.getId(), userId, id, offset, limit));
    }

    /** 上传失败证据（截图/日志/录屏文件），挂在本轮执行记录下 */
    @PostMapping("/api/test-cases/{id}/runs/{runId}/attachments")
    public ApiResult<Attachment> uploadEvidence(@PathVariable String id,
                                                @PathVariable String runId,
                                                @RequestParam("file") MultipartFile file,
                                                @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.uploadEvidence(userId, ws.getId(), id, runId, file));
    }

    /** 执行失败转出缺陷（生成 bug 任务，回填用例缺陷引用） */
    @PostMapping("/api/test-cases/{id}/defect")
    public ApiResult<Task> fileDefect(@PathVariable String id,
                                      @Valid @RequestBody CaseDefectRequest req,
                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(caseService.fileDefect(userId, ws.getId(), id, req));
    }

    /* ==================== CSV / Excel 导入导出（A3 存量迁移） ==================== */

    /** 导入模板（表头 + 示例行，UTF-8 BOM，Excel 直接打开） */
    @GetMapping("/api/test-cases/template.csv")
    public org.springframework.http.ResponseEntity<byte[]> templateCsv() {
        return csvResponse(caseService.templateCsv(), "test-case-template.csv");
    }

    /** Excel 模板：样式化表头 + 示例行 + 填写说明页，优先级带下拉 */
    @GetMapping("/api/test-cases/template.xlsx")
    public org.springframework.http.ResponseEntity<byte[]> templateXlsx() {
        return xlsxResponse(caseService.templateXlsx(), "test-case-template.xlsx");
    }

    /** 导出 Excel：scope 口径与 CSV 相同（all / filter / ids） */
    @GetMapping("/api/test-cases/export.xlsx")
    public org.springframework.http.ResponseEntity<byte[]> exportXlsx(@ModelAttribute CaseQuery query,
                                                                      @RequestParam(required = false) String workspace,
                                                                      @RequestParam(required = false) String scope,
                                                                      @RequestParam(required = false) List<String> ids) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        if ("ids".equals(scope)) {
            return xlsxResponse(caseService.exportXlsxByIds(ws.getId(), userId, ids), "test-cases-selected.xlsx");
        }
        if ("filter".equals(scope)) {
            return xlsxResponse(caseService.exportXlsxByFilter(ws.getId(), userId, query), "test-cases-filtered.xlsx");
        }
        return xlsxResponse(caseService.exportXlsx(ws.getId(), userId, query.getReqId()), "test-cases.xlsx");
    }

    /** 导入 Excel（.xlsx / .xls，body 为 base64），逐行口径与 CSV 一致 */
    @PostMapping("/api/test-cases/import.xlsx")
    public ApiResult<java.util.Map<String, Object>> importXlsx(@RequestBody java.util.Map<String, String> body,
                                                               @RequestParam String reqId,
                                                               @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String encoded = body == null ? null : body.get("file");
        if (encoded == null || encoded.trim().isEmpty()) {
            throw new com.hourglass.common.AppException(400, "导入内容为空");
        }
        if (encoded.length() > 12_000_000) {
            throw new com.hourglass.common.AppException(400, "Excel 文件过大（约 8MB 上限），请拆分文件");
        }
        byte[] bytes;
        try {
            bytes = java.util.Base64.getDecoder().decode(encoded);
        } catch (IllegalArgumentException ex) {
            throw new com.hourglass.common.AppException(400, "文件内容无效，请上传 .xlsx 或 .xls 文件");
        }
        if (bytes.length > 8 * 1024 * 1024) {
            throw new com.hourglass.common.AppException(400, "Excel 文件过大（约 8MB 上限），请拆分文件");
        }
        return ApiResult.ok(caseService.importExcel(userId, ws.getId(), reqId, bytes));
    }

    /** 导出：scope=all（项目全部，默认）/ filter（当前筛选，含未加载行）/ ids（勾选的行） */
    @GetMapping("/api/test-cases/export.csv")
    public org.springframework.http.ResponseEntity<byte[]> exportCsv(@ModelAttribute CaseQuery query,
                                                                     @RequestParam(required = false) String workspace,
                                                                     @RequestParam(required = false) String scope,
                                                                     @RequestParam(required = false) List<String> ids) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        if ("ids".equals(scope)) {
            return csvResponse(caseService.exportCsvByIds(ws.getId(), userId, ids), "test-cases-selected.csv");
        }
        if ("filter".equals(scope)) {
            return csvResponse(caseService.exportCsvByFilter(ws.getId(), userId, query), "test-cases-filtered.csv");
        }
        return csvResponse(caseService.exportCsv(ws.getId(), userId, query.getReqId()), "test-cases.csv");
    }

    /** 导入用例（整份 CSV 文本），逐行创建，单行失败不影响其余行 */
    @PostMapping("/api/test-cases/import")
    public ApiResult<java.util.Map<String, Object>> importCsv(@RequestBody java.util.Map<String, String> body,
                                                              @RequestParam String reqId,
                                                              @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String csv = body == null ? null : body.get("csv");
        if (csv == null || csv.trim().isEmpty()) {
            throw new com.hourglass.common.AppException(400, "导入内容为空");
        }
        if (csv.length() > 2_000_000) {
            throw new com.hourglass.common.AppException(400, "导入内容过大（约 2MB 上限），请拆分文件");
        }
        return ApiResult.ok(caseService.importCsv(userId, ws.getId(), reqId, csv));
    }

    private static org.springframework.http.ResponseEntity<byte[]> csvResponse(byte[] body, String filename) {
        return org.springframework.http.ResponseEntity.ok()
                .header(org.springframework.http.HttpHeaders.CONTENT_DISPOSITION,
                        "attachment; filename=\"" + filename + "\"")
                .contentType(new org.springframework.http.MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8))
                .body(body);
    }

    private static org.springframework.http.ResponseEntity<byte[]> xlsxResponse(byte[] body, String filename) {
        return org.springframework.http.ResponseEntity.ok()
                .header(org.springframework.http.HttpHeaders.CONTENT_DISPOSITION,
                        "attachment; filename=\"" + filename + "\"")
                .contentType(org.springframework.http.MediaType.parseMediaType(
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                .body(body);
    }
}

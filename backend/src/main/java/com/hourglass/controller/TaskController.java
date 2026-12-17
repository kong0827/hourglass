package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.BoardFilter;
import com.hourglass.common.CurrentUser;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.common.RequireRole;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.dto.BoardQuery;
import com.hourglass.dto.BoardResponse;
import com.hourglass.dto.CalendarResponse;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.TaskBulkMoveRequest;
import com.hourglass.dto.TaskCancelRequest;
import com.hourglass.dto.TaskCanceledPage;
import com.hourglass.dto.TaskListResponse;
import com.hourglass.dto.TaskMoveRequest;
import com.hourglass.dto.TaskReopenRequest;
import com.hourglass.dto.TaskRestoreRequest;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.dto.TaskWatcherRequest;
import com.hourglass.entity.Task;
import com.hourglass.entity.TaskLog;
import com.hourglass.service.TaskCommandService;
import com.hourglass.service.TaskQueryService;
import com.hourglass.service.TaskTrashService;
import com.hourglass.service.TaskWatchService;
import com.hourglass.service.TaskWorkflowService;
import com.hourglass.service.WorkspaceVersionService;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

/**
 * 任务看板接口。
 * BE-ARCH-2：空间解析与筛选参数改由参数解析器统一处理（@CurrentWorkspace / @BoardFilter），
 * 方法体只保留业务调用；HTTP 契约（路径 / 参数 / 返回）不变。
 */
@RestController
public class TaskController {

    /* BE-ARCH-1：查询 / 新建编辑 / 流程 / 回收站四个服务各管一段，避免再回到一个 1400 行的上帝类 */
    private final TaskQueryService queryService;
    private final TaskCommandService commandService;
    private final TaskWorkflowService workflowService;
    private final TaskTrashService trashService;
    private final WorkspaceVersionService versionService;
    private final TaskWatchService watchService;

    public TaskController(TaskQueryService queryService, TaskCommandService commandService,
                          TaskWorkflowService workflowService, TaskTrashService trashService,
                          WorkspaceVersionService versionService, TaskWatchService watchService) {
        this.queryService = queryService;
        this.commandService = commandService;
        this.workflowService = workflowService;
        this.trashService = trashService;
        this.versionService = versionService;
        this.watchService = watchService;
    }

    /** 看板聚合：列数据 + 列定义 + 提醒计数 + 筛选元数据 */
    @GetMapping("/api/board")
    public ResponseEntity<ApiResult<BoardResponse>> board(@CurrentWorkspace WorkspaceCtx ctx,
                                          @BoardFilter BoardQuery query,
                                          @RequestHeader(value = HttpHeaders.IF_NONE_MATCH, required = false) String inm,
                                          HttpServletRequest request) {
        String wsId = ctx.getWsId();
        String etag = versionService.etag(wsId, ctx.getUserId(), request.getQueryString(), versionService.version(wsId));
        if (etag.equals(inm)) {
            return ResponseEntity.status(304).header(HttpHeaders.ETAG, etag)
                    .header(HttpHeaders.CACHE_CONTROL, "private, no-cache").build();
        }
        return ResponseEntity.ok().header(HttpHeaders.ETAG, etag)
                .header(HttpHeaders.CACHE_CONTROL, "private, no-cache")
                .body(ApiResult.ok(queryService.board(wsId, ctx.getUserId(), query)));
    }

    /** 已完成列分页（「加载更多」） */
    @GetMapping("/api/tasks/done")
    public ApiResult<BoardResponse.ColumnData> done(@CurrentWorkspace WorkspaceCtx ctx,
                                                    @BoardFilter BoardQuery query) {
        return ApiResult.ok(queryService.donePage(ctx.getWsId(), ctx.getUserId(), query));
    }

    /** 已取消终态：按原因筛选、分页；默认视图不显示已取消，只从这个入口进 */
    @GetMapping("/api/tasks/canceled")
    public ApiResult<TaskCanceledPage> canceled(@CurrentWorkspace WorkspaceCtx ctx,
                                                @RequestParam(required = false) String reason,
                                                @RequestParam(required = false) Integer offset,
                                                @RequestParam(required = false) Integer limit) {
        /* 省略 limit 时给一页的默认量；服务层再夹到 1..100，避免默认值落成「只返回 1 条」 */
        return ApiResult.ok(queryService.canceledPage(ctx.getWsId(), ctx.getUserId(), reason,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    /** 未完成列分页（「加载更多」）：col 为看板列 id */
    @GetMapping("/api/tasks/column")    public ApiResult<BoardResponse.ColumnData> column(@CurrentWorkspace WorkspaceCtx ctx,
                                                      @BoardFilter BoardQuery query,
                                                      @RequestParam String col,
                                                      @RequestParam(required = false) Integer offset,
                                                      @RequestParam(required = false) Integer limit) {
        return ApiResult.ok(queryService.columnPage(ctx.getWsId(), ctx.getUserId(), query, col,
                offset == null ? 0 : offset, limit == null ? 0 : limit));
    }

    /**
     * 列状态工作页：列 tab 计数 + 时间窗 + 服务端聚合指标 + 单页明细（≤100）。
     * range: week(默认) / month / quarter / all；sort: completed / due / priority / updated。
     */
    @GetMapping("/api/tasks/workpage")
    public ApiResult<com.hourglass.dto.TaskWorkpageResponse> workpage(@CurrentWorkspace WorkspaceCtx ctx,
                                                                     @BoardFilter BoardQuery query,
                                                                     @RequestParam String col,
                                                                     @RequestParam(required = false) String range,
                                                                     @RequestParam(required = false) String sort,
                                                                     @RequestParam(required = false) String sortDir,
                                                                     @RequestParam(required = false) Integer offset,
                                                                     @RequestParam(required = false) Integer limit) {
        return ApiResult.ok(queryService.workpage(ctx.getWsId(), ctx.getUserId(), query, col, range, sort, sortDir,
                offset == null ? 0 : offset, limit == null ? 0 : limit));
    }

    /** 列表视图：筛选后的分页任务，sort: due/priority/updated/column；open=true 只取未完成（团队成员下钻） */
    @GetMapping("/api/tasks/list")
    public ResponseEntity<ApiResult<TaskListResponse>> list(@CurrentWorkspace WorkspaceCtx ctx,
                                            @BoardFilter BoardQuery query,
                                            @RequestParam(required = false) String sort,
                                            @RequestParam(required = false) String sortDir,
                                            @RequestParam(required = false) Integer offset,
                                            @RequestParam(required = false) Integer limit,
                                            @RequestParam(required = false) Boolean open,
                                            @RequestHeader(value = HttpHeaders.IF_NONE_MATCH, required = false) String inm,
                                            HttpServletRequest request) {
        String wsId = ctx.getWsId();
        String etag = versionService.etag(wsId, ctx.getUserId(), request.getQueryString(), versionService.version(wsId));
        if (etag.equals(inm)) {
            return ResponseEntity.status(304).header(HttpHeaders.ETAG, etag)
                    .header(HttpHeaders.CACHE_CONTROL, "private, no-cache").build();
        }
        return ResponseEntity.ok().header(HttpHeaders.ETAG, etag)
                .header(HttpHeaders.CACHE_CONTROL, "private, no-cache")
                .body(ApiResult.ok(queryService.list(wsId, ctx.getUserId(), query, sort, sortDir,
                        offset == null ? 0 : offset, limit == null ? 0 : limit, !Boolean.TRUE.equals(open))));
    }

    /**
     * 任务深链读取（O-3）。
     * 路径刻意用单数 /api/task/{id}：与 /api/tasks/list、/api/tasks/done 等字面量路径零歧义。
     * 只在「我参与的空间」内查找；不存在与无权限返回同样的 404（不泄露存在性）；
     * 回收站中的任务照常返回，由前端提示"已被删除，可在回收站查看"。
     */
    @GetMapping("/api/task/{id}")
    public ApiResult<Task> taskById(@PathVariable String id) {
        Task t = queryService.forDeepLink(CurrentUser.id(), id);
        if (t == null) {
            throw com.hourglass.common.AppException.notFound("任务不存在或你没有访问权限：" + id);
        }
        return ApiResult.ok(t);
    }

    /** 回收站：支持关键词 / 项目 / 删除人 / 最近 N 天筛选，默认每页 20 条 */
    @GetMapping("/api/trash")
    public ApiResult<PageResult<Task>> trash(@CurrentWorkspace WorkspaceCtx ctx,
                                             @RequestParam(required = false) String q,
                                             @RequestParam(required = false) String reqId,
                                             @RequestParam(required = false) String deletedBy,
                                             @RequestParam(required = false) Integer days,
                                             @RequestParam(required = false) Integer offset,
                                             @RequestParam(required = false) Integer limit) {
        com.hourglass.dto.TaskRecycleQuery query = new com.hourglass.dto.TaskRecycleQuery();
        query.setQ(q);
        query.setReqId(reqId);
        query.setDeletedByUserId(deletedBy);
        query.setDays(days);
        query.setOffset(offset == null ? 0 : offset);
        query.setLimit(limit == null ? 20 : limit);
        return ApiResult.ok(trashService.trash(ctx.getWsId(), ctx.getUserId(), query));
    }

    /** 删除确认：关联规模（子任务 / 附件 / 评论 / 工时 / 依赖 / 用例 / 关注人）只读预览 */
    @GetMapping("/api/tasks/{id}/delete-preview")
    public ApiResult<java.util.Map<String, Object>> deletePreview(@PathVariable String id,
                                                                  @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(trashService.deletePreview(ctx.getWsId(), ctx.getUserId(), id));
    }

    @PostMapping("/api/tasks/{id}/restore")
    public ApiResult<Void> restore(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        trashService.restore(ctx.getUserId(), ctx.getWsId(), id);
        return ApiResult.ok();
    }

    /** 彻底删除不可恢复：仅空间主可执行（移到回收站仍是成员操作） */
    @RequireRole
    @DeleteMapping("/api/tasks/{id}/purge")
    public ApiResult<Void> purge(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        trashService.purge(ctx.getUserId(), ctx.getWsId(), id);
        return ApiResult.ok();
    }

    @PostMapping("/api/tasks")
    public ApiResult<Task> create(@Valid @RequestBody TaskSaveRequest req,
                                  @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(commandService.create(ctx.getUserId(), ctx.getWsId(), req));
    }

    @PutMapping("/api/tasks/{id}")
    public ApiResult<Task> update(@PathVariable String id, @Valid @RequestBody TaskSaveRequest req,
                                  @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(commandService.update(ctx.getUserId(), ctx.getWsId(), id, req));
    }

    /** 复制工作项：复用字段与关联，流转状态/进度/子记录不复制，新项从待处理开始 */
    @PostMapping("/api/tasks/{id}/copy")
    public ApiResult<Task> copy(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(commandService.copy(ctx.getUserId(), ctx.getWsId(), id));
    }

    @PostMapping("/api/tasks/{id}/move")
    public ApiResult<Map<String, Object>> move(@PathVariable String id, @Valid @RequestBody TaskMoveRequest req,
                                               @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(workflowService.move(ctx.getUserId(), ctx.getWsId(), id, req));
    }

    /**
     * 取消工作项：进入终态「已取消」，原因 + 说明必填。
     * 路径用 /cancel 与 /uncancel，避免与回收站的 /restore 混淆。
     */
    @PostMapping("/api/tasks/{id}/cancel")
    public ApiResult<Map<String, Object>> cancel(@PathVariable String id,
                                                 @RequestBody(required = false) TaskCancelRequest body,
                                                 @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(workflowService.cancel(ctx.getUserId(), ctx.getWsId(), id, body));
    }

    /** 恢复已取消的工作项：回到取消前所在列，说明必填 */
    @PostMapping("/api/tasks/{id}/uncancel")
    public ApiResult<Map<String, Object>> uncancel(@PathVariable String id,
                                                   @RequestBody(required = false) TaskRestoreRequest body,
                                                   @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(workflowService.restore(ctx.getUserId(), ctx.getWsId(), id, body));
    }

    /** 认领测试负责人：批量移入「测试中」后仍待领取的工作项 */
    @PostMapping("/api/tasks/{id}/test-claim")
    public ApiResult<Map<String, Object>> claimTest(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(workflowService.claimTest(ctx.getUserId(), ctx.getWsId(), id));
    }

    /** 领取缺陷：未分配开发负责人的缺陷一键认领给当前操作者 */
    @PostMapping("/api/tasks/{id}/claim")
    public ApiResult<Map<String, Object>> claimOwner(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(workflowService.claimOwner(ctx.getUserId(), ctx.getWsId(), id));
    }

    /** 列表页批量改列：统一走 move 语义 */
    @PostMapping("/api/tasks/bulk-move")
    public ApiResult<Map<String, Object>> bulkMove(@Valid @RequestBody TaskBulkMoveRequest req,
                                                   @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(workflowService.bulkMove(ctx.getUserId(), ctx.getWsId(), req));
    }

    /** 取消完成：回到完成前所在列 */
    @PostMapping("/api/tasks/{id}/reopen")
    public ApiResult<Map<String, Object>> reopen(@PathVariable String id,
                                                 @RequestBody(required = false) TaskReopenRequest body,
                                                 @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(workflowService.reopen(ctx.getUserId(), ctx.getWsId(), id, body));
    }

    /** 缺陷重开次数：按项目范围聚合（缺陷专项度量）；只返回调用者可查看项目的数据 */
    @GetMapping("/api/tasks/defect-reopen-counts")
    public ApiResult<List<com.hourglass.dto.TaskReopenCount>> defectReopenCounts(
            @RequestParam(name = "reqIds", required = false) List<String> reqIds,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(workflowService.defectReopenCounts(ctx.getUserId(), ctx.getWsId(), reqIds));
    }

    /** 软删除：进回收站（保留期由 app.trash.retain-days 决定），撤销走 restore */
    @DeleteMapping("/api/tasks/{id}")
    public ApiResult<Void> delete(@PathVariable String id,
                                  @RequestParam(required = false) String reason,
                                  @CurrentWorkspace WorkspaceCtx ctx) {
        trashService.delete(ctx.getUserId(), ctx.getWsId(), id, reason);
        return ApiResult.ok();
    }

    /** 任务关注状态（任何能查看该任务的人都可以关注） */
    @GetMapping("/api/tasks/{id}/watch")
    public ApiResult<Map<String, Object>> watchStatus(@CurrentWorkspace WorkspaceCtx ctx,
                                                      @PathVariable String id) {
        return ApiResult.ok(watchService.status(ctx.getUserId(), ctx.getWsId(), id));
    }

    @PostMapping("/api/tasks/{id}/watch")
    public ApiResult<Map<String, Object>> watch(@CurrentWorkspace WorkspaceCtx ctx,
                                                @PathVariable String id) {
        return ApiResult.ok(watchService.watch(ctx.getUserId(), ctx.getWsId(), id));
    }

    @DeleteMapping("/api/tasks/{id}/watch")
    public ApiResult<Map<String, Object>> unwatch(@CurrentWorkspace WorkspaceCtx ctx,
                                                  @PathVariable String id) {
        return ApiResult.ok(watchService.unwatch(ctx.getUserId(), ctx.getWsId(), id));
    }

    /** 项目可写者代他人加入关注人名单 */
    @PostMapping("/api/tasks/{id}/watchers")
    public ApiResult<Map<String, Object>> addWatcher(@PathVariable String id,
                                                     @Valid @RequestBody TaskWatcherRequest body,
                                                     @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(watchService.addWatcher(ctx.getUserId(), ctx.getWsId(), id, body.getUserId()));
    }

    /** 本人取消关注或项目可写者移除他人 */
    @DeleteMapping("/api/tasks/{id}/watchers/{userId}")
    public ApiResult<Map<String, Object>> removeWatcher(@PathVariable String id,
                                                        @PathVariable String userId,
                                                        @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(watchService.removeWatcher(ctx.getUserId(), ctx.getWsId(), id, userId));
    }

    /** 任务操作时间线（含操作人） */
    @GetMapping("/api/tasks/{id}/logs")
    public ApiResult<com.hourglass.dto.PageResult<TaskLog>> logs(
            @PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        return ApiResult.ok(queryService.logs(ctx.getWsId(), ctx.getUserId(), id,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    /** 任务操作时间线 CSV（含来源与结构化变更前后值） */
    @GetMapping("/api/tasks/{id}/logs.csv")
    public ResponseEntity<byte[]> logsCsv(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        byte[] bytes = queryService.exportLogsCsv(ctx.getWsId(), ctx.getUserId(), id);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        "attachment; filename=\"task-" + id + "-logs.csv\"")
                .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                .body(bytes);
    }

    /** 日历视图：按 [开始日, 实际结束日] 取整月任务（IA-4：接入与看板相同的筛选） */
    @GetMapping("/api/calendar")
    public ApiResult<CalendarResponse> calendar(@CurrentWorkspace WorkspaceCtx ctx,
                                                @BoardFilter BoardQuery query,
                                                @RequestParam(required = false) Integer year,
                                                @RequestParam(required = false) Integer month) {
        return ApiResult.ok(queryService.calendar(ctx.getWsId(), ctx.getUserId(), year, month, query));
    }
}

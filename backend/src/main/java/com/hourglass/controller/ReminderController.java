package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReminderAnchorView;
import com.hourglass.dto.ReminderCandidateView;
import com.hourglass.dto.ReminderCreateRequest;
import com.hourglass.dto.ReminderOptionView;
import com.hourglass.dto.ReminderPage;
import com.hourglass.dto.ReminderSuggestionView;
import com.hourglass.dto.ReminderTypeView;
import com.hourglass.dto.ReminderUpdateRequest;
import com.hourglass.dto.ReminderView;
import com.hourglass.service.ReminderService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;
import java.util.List;

@RestController
public class ReminderController {

    private final ReminderService reminderService;

    public ReminderController(ReminderService reminderService) {
        this.reminderService = reminderService;
    }

    @PostMapping("/api/reminders")
    public ApiResult<ReminderView> create(@Valid @RequestBody ReminderCreateRequest request,
                                         @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reminderService.create(ctx.getUserId(), ctx.getWsId(), request));
    }

    /** 分页：scope=created（我设置的）| received（提醒我的）；status 缺省取 scheduled；objectType 可筛类型。
     *  status=sent 时 recent 可限最近 N 天（缺省/0=全部）。 */
    @GetMapping("/api/reminders")
    public ApiResult<ReminderPage> list(@RequestParam(required = false) String scope,
                                       @RequestParam(required = false) String status,
                                       @RequestParam(required = false) String objectType,
                                       @RequestParam(required = false) Integer recent,
                                       @RequestParam(required = false) Integer offset,
                                       @RequestParam(required = false) Integer limit,
                                       @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reminderService.listMine(ctx.getUserId(), ctx.getWsId(), scope, status,
                objectType, recent, offset == null ? 0 : offset, limit == null ? 20 : limit));
    }

    /** 可选类型：个人 + 各业务注册的目标类型；前端页签据此生成 */
    @GetMapping("/api/reminders/types")
    public ApiResult<List<ReminderTypeView>> types() {
        return ApiResult.ok(reminderService.types());
    }

    @GetMapping("/api/reminders/object")
    public ApiResult<PageResult<ReminderView>> listByObject(@RequestParam String objectType,
                                                      @RequestParam String objectId,
                                                      @RequestParam(required = false) String status,
                                                      @RequestParam(required = false) Integer offset,
                                                      @RequestParam(required = false) Integer limit,
                                                      @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reminderService.listObjectPage(ctx.getUserId(), ctx.getWsId(), objectType, objectId,
                status, offset, limit));
    }

    /** 临期建议：打开对象时问一句要不要设提醒；只给建议，不落库。 */
    @GetMapping("/api/reminders/suggestion")
    public ApiResult<ReminderSuggestionView> suggestion(@RequestParam String objectType,
                                                        @RequestParam String objectId,
                                                        @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reminderService.suggest(ctx.getUserId(), ctx.getWsId(), objectType, objectId));
    }

    /** AI 卡片按类型找对象：objectType 取 demand|task|doc，q 为标题关键词 */
    @GetMapping("/api/reminders/object-search")
    public ApiResult<PageResult<ReminderOptionView>> searchObjects(@RequestParam String objectType,
                                                             @RequestParam(required = false) String q,
                                                             @RequestParam(required = false) Integer offset,
                                                             @RequestParam(required = false) Integer limit,
                                                             @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reminderService.searchObjectsPage(ctx.getUserId(), ctx.getWsId(), objectType, q,
                offset, limit));
    }

    @PatchMapping("/api/reminders/{id}")
    public ApiResult<ReminderView> update(@PathVariable String id, @Valid @RequestBody ReminderUpdateRequest request,
                                         @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reminderService.update(ctx.getUserId(), ctx.getWsId(), id, request));
    }

    /** 深链解析：按提醒 ID 取对象与锚点（设置人 / 在册收件人，且对象仍可见）。 */
    @GetMapping("/api/reminders/{id}/anchor")
    public ApiResult<ReminderAnchorView> anchor(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reminderService.anchorDetail(ctx.getUserId(), ctx.getWsId(), id));
    }

    /** 设置人取消整条；收件人调用时只把自己从提醒里移除。 */
    @DeleteMapping("/api/reminders/{id}")
    public ApiResult<ReminderView> cancel(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reminderService.cancel(ctx.getUserId(), ctx.getWsId(), id));
    }

    @GetMapping("/api/reminders/candidates")
    public ApiResult<PageResult<ReminderCandidateView>> candidates(@RequestParam String objectType,
                                                             @RequestParam String objectId,
                                                             @RequestParam(required = false) Integer offset,
                                                             @RequestParam(required = false) Integer limit,
                                                             @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(reminderService.candidatesPage(ctx.getUserId(), ctx.getWsId(), objectType, objectId,
                offset, limit));
    }
}

package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.WorkSnoozeCreateRequest;
import com.hourglass.service.WorkSnoozeService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 我的工作：一键稍后。
 *
 * <p>只记录「谁在什么时候回来」，不碰对象本身；列表接口返回当前有效的稍后条目，
 * 到期条目由服务端在读取时清理并自动回到待我处理队列。
 */
@RestController
public class WorkSnoozeController {

    private final WorkSnoozeService service;

    public WorkSnoozeController(WorkSnoozeService service) {
        this.service = service;
    }

    @GetMapping("/api/work-snooze")
    public ApiResult<PageResult<com.hourglass.dto.WorkSnoozeRow>> list(
            @org.springframework.web.bind.annotation.RequestParam(required = false) Integer offset,
            @org.springframework.web.bind.annotation.RequestParam(required = false) Integer limit,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(service.activePage(ctx.getWsId(), ctx.getUserId(), offset, limit));
    }

    @PostMapping("/api/work-snooze")
    public ApiResult<Map<String, Object>> create(@RequestBody(required = false) WorkSnoozeCreateRequest req,
                                                 @CurrentWorkspace WorkspaceCtx ctx) {
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("item", service.create(ctx.getWsId(), ctx.getUserId(), req));
        return ApiResult.ok(res);
    }

    @DeleteMapping("/api/work-snooze/{id}")
    public ApiResult<Void> restore(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        service.restore(ctx.getUserId(), id);
        return ApiResult.ok();
    }
}

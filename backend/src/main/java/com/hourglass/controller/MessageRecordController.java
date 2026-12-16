package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.common.Paging;
import com.hourglass.dto.MessageRecord;
import com.hourglass.dto.PageResult;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.MessageRecordMapper;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.List;

/** 设置 → 消息记录：按空间合并分页查看企业微信消息与事件邮件。 */
@RestController
public class MessageRecordController {

    private final WorkspaceService workspaceService;
    private final MessageRecordMapper recordMapper;

    public MessageRecordController(WorkspaceService workspaceService, MessageRecordMapper recordMapper) {
        this.workspaceService = workspaceService;
        this.recordMapper = recordMapper;
    }

    @GetMapping("/api/message-records")
    public ApiResult<PageResult<MessageRecord>> list(@RequestParam(required = false) String workspace,
                                                     @RequestParam(required = false) String channel,
                                                     @RequestParam(required = false) Integer offset,
                                                     @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        workspaceService.requireManager(userId, ws.getId());
        String ch = "wecom".equals(channel) || "email".equals(channel) ? channel : null;
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        int total = recordMapper.count(ws.getId(), ch);
        List<MessageRecord> rows = total > 0 && off < total
                ? recordMapper.selectPage(ws.getId(), ch, off, lim)
                : new ArrayList<MessageRecord>();
        return ApiResult.ok(PageResult.of(rows, total, off, lim));
    }
}

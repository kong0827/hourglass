package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.dto.PageResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.CaseCommentRequest;
import com.hourglass.entity.CaseComment;
import com.hourglass.entity.Workspace;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.service.CaseCommentService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;
import java.util.List;

/** 用例评论 / @ 协作 */
@RestController
public class CaseCommentController {

    private final CaseCommentService commentService;
    private final WorkspaceService workspaceService;

    public CaseCommentController(CaseCommentService commentService, WorkspaceService workspaceService) {
        this.commentService = commentService;
        this.workspaceService = workspaceService;
    }

    @GetMapping("/api/test-cases/{id}/comments")
    public ApiResult<com.hourglass.dto.PageResult<CaseComment>> list(
            @PathVariable String id,
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(commentService.list(ws.getId(), CurrentUser.id(), id,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    @PostMapping("/api/test-cases/{id}/comments")
    public ApiResult<CaseComment> create(@PathVariable String id,
                                         @Valid @RequestBody CaseCommentRequest req,
                                         @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(commentService.create(userId, ws.getId(), id, req.getContent(),
                req.getMentionUserIds()));
    }

    /** @提及候选：只返回对该用例所在项目可见的空间成员 */
    @GetMapping("/api/test-cases/{id}/mention-candidates")
    public ApiResult<PageResult<WorkspaceMember>> mentionCandidates(@PathVariable String id,
                                                              @RequestParam(required = false) String workspace,
                                                              @RequestParam(required = false) Integer offset,
                                                              @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(commentService.mentionCandidatesPage(userId, ws.getId(), id, offset, limit));
    }

    @DeleteMapping("/api/case-comments/{id}")
    public ApiResult<Void> delete(@PathVariable Long id, @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        commentService.delete(userId, ws.getId(), id);
        return ApiResult.ok();
    }
}

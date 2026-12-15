package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.dto.PageResult;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.dto.VersionCommentEditRequest;
import com.hourglass.dto.VersionCommentRequest;
import com.hourglass.dto.VersionCommentResolveRequest;
import com.hourglass.dto.VersionCommentView;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.service.VersionCommentService;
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

/** 版本评论：一层回复、解决、@提及 */
@RestController
public class VersionCommentController {

    private final VersionCommentService commentService;

    public VersionCommentController(VersionCommentService commentService) {
        this.commentService = commentService;
    }

    @GetMapping("/api/versions/{versionId}/comments")
    public ApiResult<com.hourglass.dto.PageResult<VersionCommentView>> list(
            @PathVariable String versionId,
            @RequestParam(required = false) Boolean unresolved,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(commentService.list(ctx.getWsId(), ctx.getUserId(), versionId,
                Boolean.TRUE.equals(unresolved), offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    @GetMapping("/api/versions/{versionId}/comments/counts")
    public ApiResult<Map<String, Integer>> counts(@PathVariable String versionId,
                                                  @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(commentService.counts(ctx.getWsId(), ctx.getUserId(), versionId));
    }

    @PostMapping("/api/versions/{versionId}/comments")
    public ApiResult<VersionCommentView> create(@PathVariable String versionId,
                                                @Valid @RequestBody VersionCommentRequest req,
                                                @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(commentService.create(ctx.getUserId(), ctx.getWsId(), versionId, req));
    }

    @PutMapping("/api/versions/{versionId}/comments/{commentId}")
    public ApiResult<VersionCommentView> edit(@PathVariable String versionId,
                                              @PathVariable String commentId,
                                              @Valid @RequestBody VersionCommentEditRequest req,
                                              @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(commentService.edit(ctx.getUserId(), ctx.getWsId(), versionId, commentId, req));
    }

    @PutMapping("/api/versions/{versionId}/comments/{commentId}/resolve")
    public ApiResult<VersionCommentView> resolve(@PathVariable String versionId,
                                                 @PathVariable String commentId,
                                                 @RequestBody VersionCommentResolveRequest req,
                                                 @CurrentWorkspace WorkspaceCtx ctx) {
        boolean resolved = req != null && Boolean.TRUE.equals(req.getResolved());
        return ApiResult.ok(commentService.resolve(ctx.getUserId(), ctx.getWsId(), versionId, commentId, resolved));
    }

    @GetMapping("/api/versions/{versionId}/mention-candidates")
    public ApiResult<PageResult<WorkspaceMember>> mentionCandidates(@PathVariable String versionId,
                                                              @CurrentWorkspace WorkspaceCtx ctx,
                                                              @RequestParam(required = false) Integer offset,
                                                              @RequestParam(required = false) Integer limit) {
        return ApiResult.ok(commentService.mentionCandidatesPage(ctx.getUserId(), ctx.getWsId(), versionId, offset, limit));
    }

    @DeleteMapping("/api/versions/{versionId}/comments/{commentId}")
    public ApiResult<Void> delete(@PathVariable String versionId,
                                  @PathVariable String commentId,
                                  @CurrentWorkspace WorkspaceCtx ctx) {
        commentService.delete(ctx.getUserId(), ctx.getWsId(), versionId, commentId);
        return ApiResult.ok(null);
    }
}

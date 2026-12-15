package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.BranchSaveRequest;
import com.hourglass.dto.BranchStatusRequest;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.DevBranchLog;
import com.hourglass.entity.Workspace;
import com.hourglass.service.BranchService;
import com.hourglass.service.GitSyncService;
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

/**
 * 分支管理（空间级）。
 *
 * <p>状态：dev(开发中) / testing(待测试) / merging(待合并) / released(已发布)。
 * 改状态走 POST /api/branches/{id}/status —— 它要同时写时间线与状态时间点，
 * 和「改名字/改负责人」这类基础信息编辑分开，避免一次 PUT 悄悄改了状态却没过时间线。
 */
@RestController
public class BranchController {

    private final BranchService branchService;
    private final GitSyncService gitSyncService;
    private final WorkspaceService workspaceService;

    public BranchController(BranchService branchService, GitSyncService gitSyncService,
                            WorkspaceService workspaceService) {
        this.branchService = branchService;
        this.gitSyncService = gitSyncService;
        this.workspaceService = workspaceService;
    }

    /** 分支看板：各状态先给一屏 + 状态计数；列内滚动加载走 /api/branches/page */
    @GetMapping("/api/branches/board")
    public ApiResult<com.hourglass.dto.BranchBoard> board(@RequestParam(required = false) String workspace,
                                                          @RequestParam(required = false) String project,
                                                          @RequestParam(required = false) String projects,
                                                          @RequestParam(required = false) String ownerUserId,
                                                          @RequestParam(required = false) String version,
                                                          @RequestParam(required = false) String repo,
                                                          @RequestParam(required = false) String outcome,
                                                          @RequestParam(required = false) String q,
                                                          @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        com.hourglass.dto.BranchQuery query = new com.hourglass.dto.BranchQuery();
        query.setProjectId(project);
        query.setProjectIds(splitProjects(projects));
        query.setOwnerUserId(ownerUserId);
        query.setVersionId(version);
        query.setRepoId(repo);
        query.setOutcome(outcome);
        query.setQ(q);
        if (limit != null) {
            query.setLimit(limit);
        }
        return ApiResult.ok(branchService.board(ws.getId(), userId, query));
    }

    /** 分支分页列表（含关联任务数 / 已完成数 / 归属项目；只统计查看人可见项目） */
    @GetMapping({"/api/branches", "/api/branches/page"})
    public ApiResult<com.hourglass.dto.BranchPage> page(@RequestParam(required = false) String workspace,
                                                        @RequestParam(required = false) String status,
                                                        @RequestParam(required = false) String project,
                                                        @RequestParam(required = false) String projects,
                                                        @RequestParam(required = false) String ownerUserId,
                                                        @RequestParam(required = false) String version,
                                                        @RequestParam(required = false) String repo,
                                                        @RequestParam(required = false) String outcome,
                                                        @RequestParam(required = false) String q,
                                                        @RequestParam(required = false) Integer offset,
                                                        @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        com.hourglass.dto.BranchQuery query = new com.hourglass.dto.BranchQuery();
        query.setStatus(status);
        query.setProjectId(project);
        query.setProjectIds(splitProjects(projects));
        query.setOwnerUserId(ownerUserId);
        query.setVersionId(version);
        query.setRepoId(repo);
        query.setOutcome(outcome);
        query.setQ(q);
        if (offset != null) {
            query.setOffset(offset);
        }
        if (limit != null) {
            query.setLimit(limit);
        }
        return ApiResult.ok(branchService.page(ws.getId(), userId, query));
    }

    /** 轻量分支选项：任务抽屉下拉、看板卡片分支名映射用 */
    @GetMapping("/api/branches/options")
    public ApiResult<com.hourglass.dto.PageResult<DevBranch>> options(
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) String project,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(branchService.options(ws.getId(), userId, project,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    /** 版本筛选候选：当前项目/可见范围内分支的影响版本及分支数 */
    @GetMapping("/api/branches/versions")
    public ApiResult<com.hourglass.dto.PageResult<com.hourglass.dto.BranchVersionTag>> versions(
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) String project,
            @RequestParam(required = false) String projects,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        com.hourglass.dto.BranchQuery query = new com.hourglass.dto.BranchQuery();
        query.setProjectId(project);
        query.setProjectIds(splitProjects(projects));
        return ApiResult.ok(branchService.versionsPage(ws.getId(), userId, query, offset, limit));
    }

    /** 待确认队列：按仓库分组，条数与「待确认」chips 同口径 */
    @GetMapping("/api/branches/pending")
    public ApiResult<com.hourglass.dto.PageResult<com.hourglass.dto.BranchPendingGroup>> pending(
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) String project,
            @RequestParam(required = false) String projects,
            @RequestParam(required = false) String repo,
            @RequestParam(required = false) String ownerUserId,
            @RequestParam(required = false) String version,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        com.hourglass.dto.BranchQuery query = new com.hourglass.dto.BranchQuery();
        query.setProjectId(project);
        query.setProjectIds(splitProjects(projects));
        query.setRepoId(repo);
        query.setOwnerUserId(ownerUserId);
        query.setVersionId(version);
        query.setQ(q);
        return ApiResult.ok(gitSyncService.pendingGroupsPage(ws.getId(), userId, query, offset, limit));
    }

    /** 人工判定：done / canceled / ignored；decision 为空串 = 撤销判定并按远程事实重算 */
    @PostMapping("/api/branches/{id}/outcome")
    public ApiResult<DevBranch> decide(@PathVariable String id,
                                       @Valid @RequestBody com.hourglass.dto.BranchOutcomeRequest req,
                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        workspaceService.requireWriter(userId, ws.getId());
        return ApiResult.ok(gitSyncService.decide(userId, ws.getId(), id, req));
    }

    /** 批量人工判定：逐条校验项目写权限，单条失败不中断整批，返回逐条结果 */
    @PostMapping("/api/branches/outcomes/batch")
    public ApiResult<List<com.hourglass.dto.BranchOutcomeResult>> decideBatch(
            @Valid @RequestBody com.hourglass.dto.BranchOutcomeBatchRequest req,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        workspaceService.requireWriter(userId, ws.getId());
        return ApiResult.ok(gitSyncService.decideBatch(userId, ws.getId(), req));
    }

    @GetMapping("/api/branches/{id}")
    public ApiResult<DevBranch> get(@PathVariable String id,
                                    @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(branchService.getDetail(ws.getId(), CurrentUser.id(), id));
    }

    /** 状态变更时间线（倒序：最近的在前） */
    @GetMapping("/api/branches/{id}/logs")
    public ApiResult<com.hourglass.dto.PageResult<DevBranchLog>> logs(
            @PathVariable String id,
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(branchService.logs(ws.getId(), CurrentUser.id(), id,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    /** 分支详情里的关联任务列表 */
    @GetMapping("/api/branches/{id}/tasks")
    public ApiResult<com.hourglass.dto.PageResult<com.hourglass.entity.Task>> tasks(
            @PathVariable String id,
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(branchService.tasks(ws.getId(), userId, id,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    @PostMapping("/api/branches")
    public ApiResult<DevBranch> create(@Valid @RequestBody BranchSaveRequest req,
                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        workspaceService.requireWriter(userId, ws.getId());
        return ApiResult.ok(branchService.create(userId, ws.getId(), req));
    }

    @PutMapping("/api/branches/{id}")
    public ApiResult<DevBranch> update(@PathVariable String id,
                                       @Valid @RequestBody BranchSaveRequest req,
                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        workspaceService.requireWriter(userId, ws.getId());
        return ApiResult.ok(branchService.update(userId, ws.getId(), id, req));
    }

    /** 改状态（唯一入口：会写状态时间点与时间线） */
    @PostMapping("/api/branches/{id}/status")
    public ApiResult<DevBranch> changeStatus(@PathVariable String id,
                                             @Valid @RequestBody BranchStatusRequest req,
                                             @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        workspaceService.requireWriter(userId, ws.getId());
        return ApiResult.ok(branchService.changeStatus(userId, ws.getId(), id, req));
    }

    @DeleteMapping("/api/branches/{id}")
    public ApiResult<Void> delete(@PathVariable String id,
                                  @RequestParam(required = false) String workspace,
                                  @RequestParam(required = false, defaultValue = "false") boolean remote) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        /* 删除权限在服务层判定：分支负责人 / 空间主 / 平台管理员；remote=true 时同步删除 GitLab 远程分支 */
        boolean platformAdmin = "admin".equals(CurrentUser.get().getRole());
        branchService.delete(userId, ws.getId(), id, remote, platformAdmin);
        return ApiResult.ok(null);
    }

    /** projects=id1,id2：项目集范围一次请求，服务端按多项目过滤，避免前端逐项目合并导致重复与计数虚高 */
    private static List<String> splitProjects(String projects) {
        if (projects == null || projects.trim().isEmpty()) {
            return null;
        }
        List<String> ids = new java.util.ArrayList<String>();
        for (String part : projects.split(",")) {
            String id = part.trim();
            if (!id.isEmpty()) {
                ids.add(id);
            }
        }
        return ids.isEmpty() ? null : ids;
    }
}

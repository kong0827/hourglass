package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.ProjectSetOrderRequest;
import com.hourglass.dto.ProjectSetSaveRequest;
import com.hourglass.dto.ProjectSetVersionReleaseResponse;
import com.hourglass.entity.ProjectSet;
import com.hourglass.entity.Workspace;
import com.hourglass.service.ProjectSetAggregationService;
import com.hourglass.service.ProjectSetService;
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
 * 项目集：项目之上的可选归组。查询对所有空间成员开放（按项目可见性过滤），
 * 增删改仅空间主/管理员（服务层校验）。
 */
@RestController
public class ProjectSetController {

    private final ProjectSetService projectSetService;
    private final ProjectSetAggregationService aggregationService;
    private final WorkspaceService workspaceService;

    public ProjectSetController(ProjectSetService projectSetService,
                                ProjectSetAggregationService aggregationService,
                                WorkspaceService workspaceService) {
        this.projectSetService = projectSetService;
        this.aggregationService = aggregationService;
        this.workspaceService = workspaceService;
    }

    @GetMapping("/api/project-sets")
    public ApiResult<com.hourglass.dto.PageResult<ProjectSet>> list(
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(projectSetService.listPage(ws.getId(), userId, offset, limit));
    }

    /**
     * 项目集「版本与发布」聚合（方案 A）：版本仍归各子项目，
     * 本接口只汇总集内可见项目、版本与包含这些版本的发布计划；两个列表独立分页。
     */
    @GetMapping("/api/project-sets/{id}/version-release")
    public ApiResult<ProjectSetVersionReleaseResponse> versionRelease(
            @PathVariable String id,
            @RequestParam(required = false) Integer versionOffset,
            @RequestParam(required = false) Integer versionLimit,
            @RequestParam(required = false) Integer planOffset,
            @RequestParam(required = false) Integer planLimit,
            @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(aggregationService.versionRelease(ws.getId(), CurrentUser.id(), id,
                versionOffset, versionLimit, planOffset, planLimit));
    }

    @PostMapping("/api/project-sets")
    public ApiResult<ProjectSet> create(@Valid @RequestBody ProjectSetSaveRequest req,
                                        @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(projectSetService.create(ws.getId(), CurrentUser.id(), req));
    }

    @PutMapping("/api/project-sets/{id}")
    public ApiResult<ProjectSet> update(@PathVariable String id,
                                        @Valid @RequestBody ProjectSetSaveRequest req,
                                        @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(projectSetService.update(ws.getId(), CurrentUser.id(), id, req));
    }

    /** 项目集手动排序：ids 为空间内全部项目集的新顺序 */
    @PutMapping("/api/project-sets/order")
    public ApiResult<Void> reorder(@Valid @RequestBody ProjectSetOrderRequest body,
                                   @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        projectSetService.reorder(ws.getId(), CurrentUser.id(), body.getIds());
        return ApiResult.ok();
    }

    /** 删除只解绑项目；项目本身与工作项、需求、权限全部保留。 */
    @DeleteMapping("/api/project-sets/{id}")
    public ApiResult<Void> delete(@PathVariable String id,
                                  @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        projectSetService.delete(ws.getId(), CurrentUser.id(), id);
        return ApiResult.ok();
    }
}

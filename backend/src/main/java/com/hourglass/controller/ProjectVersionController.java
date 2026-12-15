package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.common.RequireRole;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.dto.PhaseMemberTaskPage;
import com.hourglass.dto.PhaseStatsResponse;
import com.hourglass.dto.CrossProjectVersionRow;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ProjectVersionSaveRequest;
import com.hourglass.dto.ReleaseNoteResponse;
import com.hourglass.dto.ReleasePlanOptions;
import com.hourglass.dto.ReleasePlanRequest;
import com.hourglass.dto.ReleasePlanRow;
import com.hourglass.dto.ReleasePreviewRequest;
import com.hourglass.dto.ReleasePreviewResponse;
import com.hourglass.dto.ReleaseConfirmRequest;
import com.hourglass.entity.VersionReleasePlan;
import com.hourglass.entity.VersionRelease;
import com.hourglass.service.VersionReleaseService;
import java.util.Map;
import com.hourglass.dto.VersionEndRequest;
import com.hourglass.dto.VersionMemberAddRequest;
import com.hourglass.dto.VersionMembersResponse;
import com.hourglass.dto.VersionOverviewResponse;
import com.hourglass.dto.VersionStatsResponse;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Task;
import com.hourglass.service.ProjectVersionService;
import com.hourglass.service.VersionMemberService;
import com.hourglass.service.VersionPhaseService;
import com.hourglass.service.VersionWatchService;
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

@RestController
public class ProjectVersionController {

    private final ProjectVersionService versionService;
    private final VersionPhaseService phaseService;
    private final VersionReleaseService releaseService;
    private final VersionMemberService memberService;
    private final VersionWatchService watchService;

    public ProjectVersionController(ProjectVersionService versionService, VersionPhaseService phaseService,
                                    VersionReleaseService releaseService, VersionMemberService memberService,
                                    VersionWatchService watchService) {
        this.versionService = versionService;
        this.phaseService = phaseService;
        this.releaseService = releaseService;
        this.memberService = memberService;
        this.watchService = watchService;
    }

    @GetMapping("/api/versions")
    public ApiResult<PageResult<ProjectVersion>> list(@RequestParam String reqId,
                                                      @RequestParam(required = false) Boolean includeCovering,
                                                      @RequestParam(required = false) Integer offset,
                                                      @RequestParam(required = false) Integer limit,
                                                      @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(versionService.page(ctx.getWsId(), reqId, ctx.getUserId(),
                Boolean.TRUE.equals(includeCovering), offset, limit));
    }

    /** 跨项目版本候选（轻量）：测试计划「全部项目」版本筛选用；只取 id/名称/宿主项目，不做任务与覆盖聚合 */
    @GetMapping("/api/versions/options")
    public ApiResult<PageResult<com.hourglass.dto.VersionOptionView>> options(
            @RequestParam(required = false) String reqIds,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @CurrentWorkspace WorkspaceCtx ctx) {
        List<String> ids = new java.util.ArrayList<String>();
        if (reqIds != null) {
            for (String id : reqIds.split(",")) {
                if (!id.trim().isEmpty()) {
                    ids.add(id.trim());
                }
            }
        }
        return ApiResult.ok(versionService.optionsPage(ctx.getWsId(), ctx.getUserId(), ids, offset, limit));
    }

    /** 跨项目发布日程：from/to 为计划时间区间（yyyy-MM-dd），project 为项目 ID，env/status 可选。 */
    @GetMapping("/api/release-plans")
    public ApiResult<PageResult<ReleasePlanRow>> planSchedule(@RequestParam(required = false) String from,
                                                              @RequestParam(required = false) String to,
                                                              @RequestParam(required = false) String project,
                                                              @RequestParam(required = false) String env,
                                                              @RequestParam(required = false) String status,
                                                              @RequestParam(required = false) Integer offset,
                                                              @RequestParam(required = false) Integer limit,
                                                              @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.planSchedulePage(ctx.getUserId(), ctx.getWsId(), from, to, project, env,
                status, offset, limit));
    }

    /** T1.3：版本聚合统计（版本卡三态口径 + 待规划任务桶） */
    @GetMapping("/api/versions/stats")
    public ApiResult<VersionStatsResponse> versionStats(@RequestParam String reqId,
                                                        @RequestParam(required = false) Boolean includeCovering,
                                                        @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(phaseService.versionStats(ctx.getWsId(), reqId, ctx.getUserId(),
                Boolean.TRUE.equals(includeCovering)));
    }

    /** T1.4：首版/迭代阶段双统计（成员阶段工时 + 新增需求/缺陷维护拆分） */
    @GetMapping("/api/phase/stats")
    public ApiResult<PhaseStatsResponse> phaseStats(@RequestParam String reqId, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(phaseService.phaseStats(ctx.getWsId(), reqId, ctx.getUserId()));
    }

    /** 成员阶段工时下钻：该成员自己的计时按「任务 × 阶段」聚合（汇总 + 明细分页） */
    @GetMapping("/api/phase/member-tasks")
    public ApiResult<PhaseMemberTaskPage> memberTasks(@RequestParam String reqId, @RequestParam String userId,
                                                      @RequestParam(required = false) Integer offset,
                                                      @RequestParam(required = false) Integer limit,
                                                      @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(phaseService.memberTasks(ctx.getWsId(), reqId, userId, ctx.getUserId(),
                offset == null ? 0 : offset, limit == null ? 0 : limit));
    }

    /** 跨项目版本清单：全部可见项目的版本，勾选后进入现有发布计划。 */
    @GetMapping("/api/versions/cross-project")
    public ApiResult<PageResult<CrossProjectVersionRow>> crossProjectVersions(
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(phaseService.crossProjectVersionsPage(ctx.getWsId(), ctx.getUserId(), null, offset, limit));
    }

    /** 管理端总览：全部项目的首版/迭代工时对比、版本节奏与准时率 */
    @GetMapping("/api/versions/overview")
    public ApiResult<VersionOverviewResponse> overview(@CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(phaseService.overview(ctx.getWsId(), ctx.getUserId()));
    }

    /** T1.6：发布说明（版本任务 + 需求清单） */
    @GetMapping("/api/versions/{id}/release-note")
    public ApiResult<ReleaseNoteResponse> releaseNote(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(phaseService.releaseNote(ctx.getWsId(), id, ctx.getUserId()));
    }

    @GetMapping("/api/versions/task-options")
    public ApiResult<PageResult<Task>> taskOptions(@RequestParam String reqId,
                                                   @RequestParam(required = false) List<String> projectIds,
                                                   @RequestParam(required = false) Integer offset,
                                                   @RequestParam(required = false) Integer limit,
                                                   @CurrentWorkspace WorkspaceCtx ctx) {
        if (projectIds == null || projectIds.isEmpty()) {
            return ApiResult.ok(versionService.taskOptionsPage(ctx.getWsId(), reqId, ctx.getUserId(), offset, limit));
        }
        return ApiResult.ok(versionService.taskOptionsForProjectsPage(ctx.getWsId(), reqId, projectIds,
                ctx.getUserId(), offset, limit));
    }

    /** 版本详情的工作项清单：按版本覆盖范围取，避免集级版本只能看到宿主容器的工作项 */
    @GetMapping("/api/versions/{id}/task-options")
    public ApiResult<PageResult<Task>> taskOptionsByVersion(@PathVariable String id,
                                                            @RequestParam(required = false) Integer offset,
                                                            @RequestParam(required = false) Integer limit,
                                                            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(versionService.taskOptionsForVersionPage(ctx.getWsId(), id, ctx.getUserId(),
                offset, limit));
    }

    /** 版本详情「关联文档」：需求排入该版本、工作项引用过或版本级显式挂载的文档，按覆盖范围与可见性过滤 */
    @GetMapping("/api/versions/{id}/docs")
    public ApiResult<PageResult<com.hourglass.dto.ReqDocView>> docsByVersion(
            @PathVariable String id,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(versionService.docsForVersionPage(ctx.getWsId(), id, ctx.getUserId(), offset, limit));
    }

    /** 版本级显式挂载文档：只补派生不出来的交付文档，文档仍归所属项目 */
    @PostMapping("/api/versions/{id}/docs")
    public ApiResult<Void> linkDoc(@PathVariable String id,
                                   @Valid @RequestBody com.hourglass.dto.DemandDocLinkRequest req,
                                   @CurrentWorkspace WorkspaceCtx ctx) {
        versionService.linkDoc(ctx.getUserId(), ctx.getWsId(), id, req.getDocId());
        return ApiResult.ok(null);
    }

    @DeleteMapping("/api/versions/{id}/docs/{docId}")
    public ApiResult<Void> unlinkDoc(@PathVariable String id, @PathVariable String docId,
                                     @CurrentWorkspace WorkspaceCtx ctx) {
        versionService.unlinkDoc(ctx.getUserId(), ctx.getWsId(), id, docId);
        return ApiResult.ok(null);
    }

    @PostMapping("/api/versions")
    public ApiResult<ProjectVersion> create(@Valid @RequestBody ProjectVersionSaveRequest req,
                                            @CurrentWorkspace WorkspaceCtx ctx) {
        ProjectVersion created = versionService.create(ctx.getUserId(), ctx.getWsId(), req);
        return ApiResult.ok(versionService.detail(ctx.getWsId(), created.getId(), ctx.getUserId()));
    }

    /** 单版本详情：活动流/通知按版本 ID 直达（列表页之外的读入口）。 */
    @GetMapping("/api/versions/{id}")
    public ApiResult<ProjectVersion> detail(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(versionService.detail(ctx.getWsId(), id, ctx.getUserId()));
    }

    @PutMapping("/api/versions/{id}")
    public ApiResult<ProjectVersion> update(@PathVariable String id,
                                            @Valid @RequestBody ProjectVersionSaveRequest req,
                                            @CurrentWorkspace WorkspaceCtx ctx) {
        ProjectVersion updated = versionService.update(ctx.getUserId(), ctx.getWsId(), id, req);
        return ApiResult.ok(versionService.detail(ctx.getWsId(), updated.getId(), ctx.getUserId()));
    }

    /** 版本相关人员：手动名单 + 工作项负责人 + 测试收件人（后两者只读）。 */
    @GetMapping("/api/versions/{id}/members")
    public ApiResult<VersionMembersResponse> members(@PathVariable String id,
                                                     @RequestParam(required = false) Integer offset,
                                                     @RequestParam(required = false) Integer limit,
                                                     @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(memberService.listPage(ctx.getWsId(), id, ctx.getUserId(), offset, limit));
    }

    @PostMapping("/api/versions/{id}/members")
    public ApiResult<VersionMembersResponse> addMembers(@PathVariable String id,
                                                        @RequestBody VersionMemberAddRequest request,
                                                        @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(memberService.add(ctx.getUserId(), ctx.getWsId(), id,
                request == null ? null : request.getUserIds()));
    }

    @DeleteMapping("/api/versions/{id}/members/{userId}")
    public ApiResult<VersionMembersResponse> removeMember(@PathVariable String id, @PathVariable String userId,
                                                          @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(memberService.remove(ctx.getUserId(), ctx.getWsId(), id, userId));
    }

    /** 手动提醒当前相关人：返回实际投递人数，便于如实提示「部分成员关闭了通知」。 */
    @PostMapping("/api/versions/{id}/members/remind")
    public ApiResult<Map<String, Object>> remindMembers(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(memberService.remind(ctx.getUserId(), ctx.getWsId(), id));
    }

    /** 版本自关注：只影响本人，不进入相关人员名单。 */
    @GetMapping("/api/versions/{id}/watch")
    public ApiResult<Map<String, Object>> watchStatus(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(watchService.status(ctx.getWsId(), ctx.getUserId(), id));
    }

    @PostMapping("/api/versions/{id}/watch")
    public ApiResult<Map<String, Object>> watch(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(watchService.watch(ctx.getWsId(), ctx.getUserId(), id));
    }

    @DeleteMapping("/api/versions/{id}/watch")
    public ApiResult<Map<String, Object>> unwatch(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(watchService.unwatch(ctx.getWsId(), ctx.getUserId(), id));
    }

    /** 我的工作 → 我的关注：版本分页（view=watch）。 */
    @GetMapping("/api/my-work/versions")
    public ApiResult<Map<String, Object>> myWatchedVersions(@RequestParam(required = false) String view,
                                                            @RequestParam(required = false) Integer recentDays,
                                                            @RequestParam(required = false) Integer offset,
                                                            @RequestParam(required = false) Integer limit,
                                                            @CurrentWorkspace WorkspaceCtx ctx) {
        if (view != null && !"watch".equals(view)) {
            throw com.hourglass.common.AppException.badRequest("版本只支持 view=watch");
        }
        return ApiResult.ok(watchService.myWatched(ctx.getWsId(), ctx.getUserId(), recentDays,
                offset == null ? 0 : offset, limit == null ? 20 : limit));
    }

    /** 计划编辑器：当前用户可管理的项目/版本选项；实际记录仍按单个版本提交。 */
    @GetMapping("/api/release-plan-options")
    public ApiResult<PageResult<com.hourglass.dto.ReleasePlanOptionRow>> planOptions(
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit,
            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.planOptionsPage(ctx.getUserId(), ctx.getWsId(), offset, limit));
    }

    @GetMapping("/api/release-plan-tasks")
    public ApiResult<PageResult<Task>> planTasks(@RequestParam List<String> versionIds,
                                                 @RequestParam(required = false) Integer offset,
                                                 @RequestParam(required = false) Integer limit,
                                                 @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.planTaskOptionsPage(ctx.getUserId(), ctx.getWsId(), versionIds,
                offset, limit));
    }

    @GetMapping("/api/versions/{id}/release-plans")
    public ApiResult<PageResult<VersionReleasePlan>> releasePlans(@PathVariable String id,
                                                                  @RequestParam(required = false) Integer offset,
                                                                  @RequestParam(required = false) Integer limit,
                                                                  @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.plansPage(ctx.getUserId(), ctx.getWsId(), id, offset, limit));
    }

    @PostMapping("/api/versions/{id}/release-plans")
    public ApiResult<VersionReleasePlan> createReleasePlan(@PathVariable String id,
                                                          @Valid @RequestBody ReleasePlanRequest request,
                                                          @CurrentWorkspace WorkspaceCtx ctx) {
        if (request.getId() != null) throw com.hourglass.common.AppException.badRequest("新建计划不能提供id");
        return ApiResult.ok(releaseService.savePlan(ctx.getUserId(), ctx.getWsId(), id, request));
    }

    @PutMapping("/api/versions/{id}/release-plan")
    public ApiResult<VersionReleasePlan> saveReleasePlan(@PathVariable String id,
                                                        @Valid @RequestBody ReleasePlanRequest request,
                                                        @CurrentWorkspace WorkspaceCtx ctx) {
        if (request.getId() == null) throw com.hourglass.common.AppException.badRequest("更新必须指定独立计划id");
        return ApiResult.ok(releaseService.savePlan(ctx.getUserId(), ctx.getWsId(), id, request));
    }

    /** 删除发布计划：草稿 / 已取消可直接删，就绪需先取消，已完成保留历史。 */
    @DeleteMapping("/api/versions/{id}/release-plans/{planId}")
    public ApiResult<Void> deleteReleasePlan(@PathVariable String id, @PathVariable String planId,
                                             @RequestParam(required = false) String reason,
                                             @CurrentWorkspace WorkspaceCtx ctx) {
        releaseService.deletePlan(ctx.getUserId(), ctx.getWsId(), id, planId, reason);
        return ApiResult.ok();
    }

    /** 重开已完成计划：回滚后仍可补发时使用，必须说明原因。 */
    @PostMapping("/api/versions/{id}/release-plans/{planId}/reopen")
    public ApiResult<VersionReleasePlan> reopenReleasePlan(@PathVariable String id, @PathVariable String planId,
                                                           @RequestParam(required = false) String reason,
                                                           @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.reopenPlan(ctx.getUserId(), ctx.getWsId(), id, planId, reason));
    }

    /** 按已成立事实收口：计划内版本都已按覆盖项目完成发布、但计划仍停在就绪时使用。 */
    @PostMapping("/api/versions/{id}/release-plans/{planId}/complete")
    public ApiResult<VersionReleasePlan> completeReleasePlanFromFacts(@PathVariable String id, @PathVariable String planId,
                                                                     @RequestParam(required = false) String reason,
                                                                     @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.completeFromFacts(ctx.getUserId(), ctx.getWsId(), id, planId, reason));
    }

    @GetMapping("/api/versions/{id}/release-check")
    public ApiResult<com.hourglass.dto.ReleaseCheckResponse> releaseCheck(@PathVariable String id,
                                                                         @RequestParam(required = false) String planId,
                                                                         @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.releaseCheck(ctx.getUserId(), ctx.getWsId(), id, planId));
    }

    @GetMapping("/api/projects/{reqId}/release-policy")
    public ApiResult<String> releasePolicy(@PathVariable String reqId, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.releasePolicy(ctx.getUserId(), ctx.getWsId(), reqId));
    }

    @PutMapping("/api/projects/{reqId}/release-policy")
    public ApiResult<String> saveReleasePolicy(@PathVariable String reqId, @RequestParam String policy,
                                               @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.saveReleasePolicy(ctx.getUserId(), ctx.getWsId(), reqId, policy));
    }

    @PostMapping("/api/versions/{id}/release-preview")
    public ApiResult<ReleasePreviewResponse> releasePreview(@PathVariable String id,
                                                            @Valid @RequestBody ReleasePreviewRequest request,
                                                            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.preview(ctx.getUserId(), ctx.getWsId(), id, request));
    }

    @PostMapping("/api/versions/{id}/release")
    public ApiResult<VersionRelease> publish(@PathVariable String id,
                                            @Valid @RequestBody ReleaseConfirmRequest request,
                                            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.confirm(ctx.getUserId(), ctx.getWsId(), id, request));
    }

    @GetMapping("/api/versions/{id}/release-records")
    public ApiResult<PageResult<VersionRelease>> releaseRecords(@PathVariable String id,
                                                                @RequestParam(required = false) String key,
                                                                @RequestParam(required = false) Integer offset,
                                                                @RequestParam(required = false) Integer limit,
                                                                @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.recordsPage(ctx.getUserId(), ctx.getWsId(), id, key, offset, limit));
    }

    @GetMapping("/api/versions/{id}/release-history")
    public ApiResult<PageResult<Map<String, Object>>> releaseHistory(@PathVariable String id,
                                                                     @RequestParam(required = false) Integer offset,
                                                                     @RequestParam(required = false) Integer limit,
                                                                     @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(releaseService.historyPage(ctx.getUserId(), ctx.getWsId(), id, offset, limit));
    }

    @PostMapping("/api/versions/{id}/start")
    public ApiResult<ProjectVersion> start(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(versionService.start(ctx.getUserId(), ctx.getWsId(), id));
    }

    /** 关闭版本：本轮交付结束但未发布，保留历史与统计口径。 */
    @PostMapping("/api/versions/{id}/close")
    public ApiResult<ProjectVersion> close(@PathVariable String id,
                                           @Valid @RequestBody VersionEndRequest request,
                                           @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(versionService.end(ctx.getUserId(), ctx.getWsId(), id, "closed", request.getReason()));
    }

    /** 取消版本：本轮作废，历史保留但排除在交付统计与发布范围外。 */
    @PostMapping("/api/versions/{id}/cancel")
    public ApiResult<ProjectVersion> cancel(@PathVariable String id,
                                            @Valid @RequestBody VersionEndRequest request,
                                            @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(versionService.end(ctx.getUserId(), ctx.getWsId(), id, "canceled", request.getReason()));
    }

    @RequireRole
    @DeleteMapping("/api/versions/{id}")
    public ApiResult<Void> delete(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        versionService.delete(ctx.getUserId(), ctx.getWsId(), id);
        return ApiResult.ok();
    }
}

package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.common.RequireRole;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.dto.LeadConvertRequest;
import com.hourglass.dto.LeadCreateRequest;
import com.hourglass.dto.LeadMergeRequest;
import com.hourglass.dto.LeadRejectRequest;
import com.hourglass.dto.LeadRegistrationApproval;
import com.hourglass.dto.LeadRegistrationRejectRequest;
import com.hourglass.dto.LeadSummary;
import com.hourglass.dto.PageResult;
import com.hourglass.entity.DemandLead;
import com.hourglass.entity.DemandLeadLog;
import com.hourglass.entity.LeadRegistration;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AuditService;
import com.hourglass.service.LeadIntakeService;
import com.hourglass.service.LeadService;
import com.hourglass.service.ProjectAccessService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import java.util.Map;

/**
 * 业务线索池：登记、查重提示、转需求 / 关联已有需求、合并、不采纳；
 * 线索与需求双向可跳转（线索带 linkedDemand 摘要，需求侧按 linked_demand_id 反查）。
 * 注册申请审批仅空间主 / 管理员（ADMIN 角色）。
 */
@RestController
public class LeadController {

    private final LeadService leadService;
    private final LeadIntakeService intakeService;
    private final AuditService auditService;

    public LeadController(LeadService leadService, LeadIntakeService intakeService, AuditService auditService) {
        this.leadService = leadService;
        this.intakeService = intakeService;
        this.auditService = auditService;
    }

    /** 线索池分页：status 缺省为全部；q 支持标题/说明/客户/提交人/来源人/场景，以及 XS-001 编号 */
    @GetMapping("/api/leads")
    public ApiResult<PageResult<DemandLead>> list(@RequestParam(required = false) String status,
                                                  @RequestParam(required = false) String q,
                                                  @RequestParam(required = false) String sourceType,
                                                  @RequestParam(required = false) Boolean mine,
                                                  @RequestParam(required = false) String demandId,
                                                  @RequestParam(required = false) Integer offset,
                                                  @RequestParam(required = false) Integer limit,
                                                  @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(leadService.list(ctx.getWsId(), ctx.getUserId(), status, q, sourceType,
                Boolean.TRUE.equals(mine), demandId, offset, limit));
    }

    /** 顶部计数：各状态数量、我的线索、今日新增；空间主/管理员额外带待审批注册申请数 */
    @GetMapping("/api/leads/summary")
    public ApiResult<LeadSummary> summary(@CurrentWorkspace WorkspaceCtx ctx) {
        LeadSummary summary = leadService.summary(ctx.getWsId(), ctx.getUserId());
        Workspace ws = ctx.getWorkspace();
        if (ws != null && ProjectAccessService.isPrivileged(ws.getMyRole())) {
            summary.setPendingRegistrations(intakeService.countPending(ctx.getWsId()));
        }
        return ApiResult.ok(summary);
    }

    /** 注册申请列表（空间主 / 管理员），分页 */
    @GetMapping("/api/leads/registrations")
    @RequireRole(RequireRole.ADMIN)
    public ApiResult<PageResult<LeadRegistration>> registrations(@RequestParam(required = false) String status,
                                                                 @RequestParam(required = false) Integer offset,
                                                                 @RequestParam(required = false) Integer limit,
                                                                 @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(intakeService.listRegistrations(ctx.getUserId(), ctx.getWsId(), status, offset, limit));
    }

    /** 审批通过注册申请（空间主 / 管理员）：建号 + 入空间 + 初始密码邮件回告 */
    @PostMapping("/api/leads/registrations/{id}/approve")
    @RequireRole(RequireRole.ADMIN)
    public ApiResult<LeadRegistrationApproval> approveRegistration(@PathVariable String id,
                                                                   @CurrentWorkspace WorkspaceCtx ctx,
                                                                   HttpServletRequest request) {
        LeadRegistrationApproval res = intakeService.approve(ctx.getUserId(), ctx.getWsId(), id);
        LeadRegistration reg = res.getRegistration();
        String detail = "通过注册申请 " + (reg == null ? "" : reg.getEmail())
                + " → 登录名 " + res.getUsername()
                + (res.isNewAccount() ? "（新建账号）" : "（已有账号）")
                + (res.isMailSent() ? "，账号邮件已发送" : "，账号邮件未发出（初始密码仅本次展示）");
        auditService.recordCurrent(ctx.getWsId(), "lead_registration_approve", "lead_registration", id,
                reg == null ? null : reg.getEmail(), true, detail, request);
        return ApiResult.ok(res);
    }

    /** 拒绝注册申请（空间主 / 管理员） */
    @PostMapping("/api/leads/registrations/{id}/reject")
    @RequireRole(RequireRole.ADMIN)
    public ApiResult<Map<String, Object>> rejectRegistration(@PathVariable String id,
                                                             @RequestBody(required = false) LeadRegistrationRejectRequest req,
                                                             @CurrentWorkspace WorkspaceCtx ctx,
                                                             HttpServletRequest request) {
        Map<String, Object> res = intakeService.reject(ctx.getUserId(), ctx.getWsId(), id, req);
        LeadRegistration reg = (LeadRegistration) res.get("registration");
        auditService.recordCurrent(ctx.getWsId(), "lead_registration_reject", "lead_registration", id,
                reg == null ? null : reg.getEmail(), true,
                "拒绝注册申请 " + (reg == null ? "" : reg.getEmail())
                        + (Boolean.TRUE.equals(res.get("mailSent")) ? "，已邮件告知" : ""), request);
        return ApiResult.ok(res);
    }

    /** 线索详情（含查重提示、关联需求、合并目标） */
    @GetMapping("/api/leads/{id}")
    public ApiResult<DemandLead> detail(@PathVariable String id, @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(leadService.detail(ctx.getWsId(), ctx.getUserId(), id));
    }

    /** 处理记录分页 */
    @GetMapping("/api/leads/{id}/logs")
    public ApiResult<PageResult<DemandLeadLog>> logs(@PathVariable String id,
                                                     @RequestParam(required = false) Integer offset,
                                                     @RequestParam(required = false) Integer limit,
                                                     @CurrentWorkspace WorkspaceCtx ctx) {
        return ApiResult.ok(leadService.logs(ctx.getWsId(), ctx.getUserId(), id, offset, limit));
    }

    /** 登记线索 */
    @PostMapping("/api/leads")
    public ApiResult<DemandLead> create(@Valid @RequestBody LeadCreateRequest req,
                                        @CurrentWorkspace WorkspaceCtx ctx,
                                        HttpServletRequest request) {
        DemandLead lead = leadService.create(ctx.getUserId(), ctx.getWsId(), req);
        auditService.recordCurrent(ctx.getWsId(), "lead_create", "demand_lead", lead.getId(),
                lead.getTitle(), true, "登记线索 " + lead.getLeadCode(), request);
        return ApiResult.ok(lead);
    }

    /** 线索转需求 / 关联已有需求 */
    @PostMapping("/api/leads/{id}/convert")
    public ApiResult<DemandLead> convert(@PathVariable String id,
                                         @Valid @RequestBody LeadConvertRequest req,
                                         @CurrentWorkspace WorkspaceCtx ctx,
                                         HttpServletRequest request) {
        DemandLead lead = leadService.convert(ctx.getUserId(), ctx.getWsId(), id, req);
        String demandCode = lead.getLinkedDemand() == null ? "" : " → 需求 " + lead.getLinkedDemand().getCode();
        auditService.recordCurrent(ctx.getWsId(), "lead_convert", "demand_lead", id,
                lead.getTitle(), true, "处理线索 " + lead.getLeadCode() + demandCode, request);
        return ApiResult.ok(lead);
    }

    /** 批量合并重复线索 */
    @PostMapping("/api/leads/merge")
    @SuppressWarnings("unchecked")
    public ApiResult<Map<String, Object>> merge(@Valid @RequestBody LeadMergeRequest req,
                                                @CurrentWorkspace WorkspaceCtx ctx,
                                                HttpServletRequest request) {
        Map<String, Object> res = leadService.merge(ctx.getUserId(), ctx.getWsId(), req);
        DemandLead target = (DemandLead) res.get("target");
        String targetCode = target == null ? "" : target.getLeadCode();
        auditService.recordCurrent(ctx.getWsId(), "lead_merge", "demand_lead",
                target == null ? null : target.getId(), target == null ? null : target.getTitle(), true,
                "合并 " + res.get("merged") + " 条线索到 " + targetCode, request);
        return ApiResult.ok(res);
    }

    /** 线索标为不采纳 */
    @PostMapping("/api/leads/{id}/reject")
    public ApiResult<DemandLead> reject(@PathVariable String id,
                                        @Valid @RequestBody(required = false) LeadRejectRequest req,
                                        @CurrentWorkspace WorkspaceCtx ctx,
                                        HttpServletRequest request) {
        DemandLead lead = leadService.reject(ctx.getUserId(), ctx.getWsId(), id, req);
        auditService.recordCurrent(ctx.getWsId(), "lead_reject", "demand_lead", id,
                lead.getTitle(), true,
                "不采纳线索 " + lead.getLeadCode() + "：" + (lead.getRejectReason() == null ? "" : lead.getRejectReason()),
                request);
        return ApiResult.ok(lead);
    }
}

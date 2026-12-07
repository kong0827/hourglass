package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.CurrentUser;
import com.hourglass.common.Texts;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.TestCase;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TestCaseMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 用例评审（可选启用）。
 * 按项目开关：requirement.case_review_enabled=1 时启用，用例在执行前经过「草稿 → 评审中 → 通过 / 驳回」。
 * 关闭时用例行为完全不变（review_status 保持 none，前端不展示评审控件）。
 *
 * 权限口径：
 *   提交评审 —— 沿用用例编辑能力（CAP_MANAGE_CASE），与谁能改用例一致；
 *   通过 / 驳回、开关评审 —— 项目级管理（空间主 / 管理员 / 项目负责人且具备「维护项目资料」）。
 */
@Service
public class CaseReviewService {

    public static final String STATUS_NONE = "none";
    public static final String STATUS_DRAFT = "draft";
    public static final String STATUS_PENDING = "pending";
    public static final String STATUS_APPROVED = "approved";
    public static final String STATUS_REJECTED = "rejected";

    private final TestCaseMapper caseMapper;
    private final RequirementMapper reqMapper;
    private final ProjectAccessService projectAccess;
    private final ReleasePermissionService releasePermission;
    private final NotificationEventService notificationEvents;
    private final AuditService auditService;

    public CaseReviewService(TestCaseMapper caseMapper, RequirementMapper reqMapper,
                             ProjectAccessService projectAccess, ReleasePermissionService releasePermission,
                             NotificationEventService notificationEvents, AuditService auditService) {
        this.caseMapper = caseMapper;
        this.reqMapper = reqMapper;
        this.projectAccess = projectAccess;
        this.releasePermission = releasePermission;
        this.notificationEvents = notificationEvents;
        this.auditService = auditService;
    }

    /** 项目评审状态：是否启用、待评审数、当前人能否管理评审 */
    public Map<String, Object> state(String userId, String workspaceId, String reqId) {
        projectAccess.assertView(workspaceId, userId, reqId);
        Requirement req = requireProject(workspaceId, reqId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("enabled", Integer.valueOf(1).equals(req.getCaseReviewEnabled()));
        out.put("pendingCount", Integer.valueOf(1).equals(req.getCaseReviewEnabled())
                ? caseMapper.countPendingReview(workspaceId, reqId) : 0);
        out.put("canManage", releasePermission.canManageProject(userId, workspaceId, reqId));
        return out;
    }

    /** 提交评审：draft / rejected / none → pending，通知项目负责人 */
    @Transactional
    public TestCase submit(String userId, String workspaceId, String caseId) {
        TestCase c = requireCase(workspaceId, caseId);
        projectAccess.assertCapability(workspaceId, userId, c.getReqId(), AccessPolicyService.CAP_MANAGE_CASE);
        requireEnabled(workspaceId, c.getReqId());
        String status = normalize(c.getReviewStatus());
        if (STATUS_PENDING.equals(status)) {
            throw AppException.badRequest("该用例已在评审中，无需重复提交");
        }
        if (STATUS_APPROVED.equals(status)) {
            throw AppException.badRequest("该用例已通过评审；如需重新评审请先编辑用例内容");
        }
        String actor = currentName();
        caseMapper.submitReview(workspaceId, c.getId(), actor);
        auditService.recordCurrent(workspaceId, "test_case_review_submit", "test_case", c.getId(), c.getTitle(),
                true, actor + " 将用例「" + c.getTitle() + "」提交评审", null);
        notifyOwner(workspaceId, c, actor);
        return caseMapper.selectById(c.getId());
    }

    /** 评审结论：pending → approved / rejected；驳回必须填写原因 */
    @Transactional
    public TestCase decide(String userId, String workspaceId, String caseId, String action, String note) {
        TestCase c = requireCase(workspaceId, caseId);
        releasePermission.assertManageProject(userId, workspaceId, c.getReqId());
        requireEnabled(workspaceId, c.getReqId());
        if (!STATUS_PENDING.equals(normalize(c.getReviewStatus()))) {
            throw AppException.badRequest("该用例当前不在评审中");
        }
        boolean approve;
        if ("approve".equalsIgnoreCase(action)) {
            approve = true;
        } else if ("reject".equalsIgnoreCase(action)) {
            approve = false;
        } else {
            throw AppException.badRequest("未知的评审动作：" + action);
        }
        String trimmed = Texts.trimToNull(note);
        if (!approve && trimmed == null) {
            throw AppException.badRequest("驳回用例时必须填写原因");
        }
        String actor = currentName();
        caseMapper.decideReview(workspaceId, c.getId(), approve ? STATUS_APPROVED : STATUS_REJECTED,
                trimmed == null ? null : Texts.cut(trimmed, 500), actor, userId);
        auditService.recordCurrent(workspaceId, approve ? "test_case_review_approve" : "test_case_review_reject",
                "test_case", c.getId(), c.getTitle(), true,
                actor + (approve ? " 通过用例「" : " 驳回用例「") + c.getTitle() + "」的评审"
                        + (trimmed == null ? "" : "：" + trimmed), null);
        notifyCreator(workspaceId, c, approve, trimmed);
        return caseMapper.selectById(c.getId());
    }

    /**
     * 批量通过评审：仅 pending 用例生效，其余逐条跳过并返回原因。
     * 权限（项目级管理）与审计、通知口径与单条 decide 完全一致，不做半途失败回滚。
     */
    @Transactional
    public Map<String, Object> approveBatch(String userId, String workspaceId, List<String> ids) {
        if (ids == null || ids.isEmpty()) {
            throw AppException.badRequest("请先勾选用例");
        }
        String actor = currentName();
        Map<String, Boolean> manageCache = new HashMap<String, Boolean>();
        Map<String, Requirement> reqCache = new HashMap<String, Requirement>();
        List<Map<String, Object>> skipped = new ArrayList<Map<String, Object>>();
        int approved = 0;
        for (String id : ids) {
            TestCase c = caseMapper.selectById(id);
            if (c == null || !workspaceId.equals(c.getWorkspaceId())) {
                skipped.add(skip(id, "", "用例不存在"));
                continue;
            }
            String reqId = c.getReqId();
            Boolean manage = reqId == null ? Boolean.FALSE : manageCache.get(reqId);
            if (manage == null) {
                manage = Boolean.valueOf(releasePermission.canManageProject(userId, workspaceId, reqId));
                manageCache.put(reqId, manage);
            }
            if (!manage.booleanValue()) {
                skipped.add(skip(c.getId(), c.getTitle(), "无评审管理权限"));
                continue;
            }
            Requirement req = reqCache.get(reqId);
            if (!reqCache.containsKey(reqId)) {
                req = reqMapper.selectById(reqId);
                if (req != null && !workspaceId.equals(req.getWorkspaceId())) {
                    req = null;
                }
                reqCache.put(reqId, req);
            }
            if (req == null) {
                skipped.add(skip(c.getId(), c.getTitle(), "项目不存在"));
                continue;
            }
            if (!Integer.valueOf(1).equals(req.getCaseReviewEnabled())) {
                skipped.add(skip(c.getId(), c.getTitle(), "项目未开启评审"));
                continue;
            }
            if (!STATUS_PENDING.equals(normalize(c.getReviewStatus()))) {
                skipped.add(skip(c.getId(), c.getTitle(), "不在评审中"));
                continue;
            }
            caseMapper.decideReview(workspaceId, c.getId(), STATUS_APPROVED, null, actor, userId);
            auditService.recordCurrent(workspaceId, "test_case_review_approve", "test_case", c.getId(),
                    c.getTitle(), true, actor + " 通过用例「" + c.getTitle() + "」的评审", null);
            notifyCreator(workspaceId, c, true, null);
            approved++;
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("approved", Integer.valueOf(approved));
        out.put("skipped", skipped);
        out.put("total", Integer.valueOf(ids.size()));
        return out;
    }

    /** 开关评审：启用时把历史 none 用例批量转 draft，建立一致的评审队列 */
    @Transactional
    public Map<String, Object> setEnabled(String userId, String workspaceId, String reqId, boolean enabled) {
        releasePermission.assertManageProject(userId, workspaceId, reqId);
        Requirement req = requireProject(workspaceId, reqId);
        int flag = enabled ? 1 : 0;
        reqMapper.updateCaseReviewEnabled(workspaceId, reqId, flag);
        int drafted = 0;
        if (enabled) {
            drafted = caseMapper.markDraftForAllNone(workspaceId, reqId);
        }
        String actor = currentName();
        auditService.recordCurrent(workspaceId,
                enabled ? "case_review_enable" : "case_review_disable", "requirement", reqId, req.getName(),
                true, actor + (enabled ? " 开启" : " 关闭") + "项目「" + req.getName() + "」的用例评审"
                        + (enabled && drafted > 0 ? "，历史 " + drafted + " 条用例转为待评审草稿" : ""), null);
        return state(userId, workspaceId, reqId);
    }

    private static Map<String, Object> skip(String id, String title, String reason) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("id", id);
        m.put("title", title);
        m.put("reason", reason);
        return m;
    }

    private void notifyOwner(String workspaceId, TestCase c, String actor) {
        Requirement req = reqMapper.selectById(c.getReqId());
        String owner = req == null ? null : Texts.trimToNull(req.getOwnerUserId());
        if (owner == null) {
            return;
        }
        notificationEvents.notifyLinkedAs(owner, workspaceId,
                UserNotificationPreferenceService.CASE_REVIEW, UserNotificationPreferenceService.CASE_REVIEW,
                "用例「" + c.getTitle() + "」待评审", actor + " 提交了一条用例评审，点击查看并评审",
                "case", c.getId(), c.getReqId());
    }

    private void notifyCreator(String workspaceId, TestCase c, boolean approved, String note) {
        String creator = Texts.trimToNull(c.getCreatedByUserId());
        String actorId = CurrentUser.id();
        if (creator == null || creator.equals(actorId)) {
            return;
        }
        String body = approved ? "评审通过，可以进入执行"
                : "评审被驳回" + (note == null ? "" : "：" + note);
        notificationEvents.notifyLinkedAsActor(actorId, creator, workspaceId,
                UserNotificationPreferenceService.CASE_REVIEW, UserNotificationPreferenceService.CASE_REVIEW,
                "用例「" + c.getTitle() + "」" + (approved ? "已通过评审" : "被驳回"),
                body, "case", c.getId(), c.getReqId());
    }

    private Requirement requireProject(String workspaceId, String reqId) {
        Requirement req = reqId == null ? null : reqMapper.selectById(reqId);
        if (req == null || !workspaceId.equals(req.getWorkspaceId())) {
            throw AppException.notFound("项目不存在：" + reqId);
        }
        return req;
    }

    private TestCase requireCase(String workspaceId, String caseId) {
        TestCase c = caseMapper.selectById(caseId);
        if (c == null || !workspaceId.equals(c.getWorkspaceId())) {
            throw AppException.notFound("用例不存在：" + caseId);
        }
        return c;
    }

    private void requireEnabled(String workspaceId, String reqId) {
        Requirement req = requireProject(workspaceId, reqId);
        if (!Integer.valueOf(1).equals(req.getCaseReviewEnabled())) {
            throw AppException.badRequest("该项目未开启用例评审");
        }
    }

    private static String normalize(String status) {
        return status == null || status.isEmpty() ? STATUS_NONE : status;
    }

    private static String currentName() {
        try {
            return CurrentUser.get().getDisplayName();
        } catch (Exception e) {
            return "未知";
        }
    }
}

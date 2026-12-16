package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.CurrentUser;
import com.hourglass.common.Ids;
import com.hourglass.common.Texts;
import com.hourglass.dto.EntityTimelineItem;
import com.hourglass.dto.PlanBatchRequest;
import com.hourglass.dto.PlanBatchRunResult;
import com.hourglass.dto.TestPlanCaseView;
import com.hourglass.dto.TestPlanSaveRequest;
import com.hourglass.dto.TestPlanView;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.TestPlan;
import com.hourglass.entity.TestPlanCase;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.TestPlanCaseMapper;
import com.hourglass.mapper.TestPlanMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 测试计划（A2 测试最小闭环）：项目下的回归/迭代容器。
 * 圈选用例 → 计划内批量执行（结果写 test_plan_case + 追加 test_case_run 流水并同步用例最近结果）
 * → 汇总（执行进度/通过率/缺陷数）由 SQL 聚合一次带回。
 * 状态：draft（未开跑）→ running（首次批量执行自动流转，也可手动）→ done（归档快照）。
 */
@Service
public class TestPlanService {

    private final TestPlanMapper planMapper;
    private final TestPlanCaseMapper planCaseMapper;
    private final TestCaseMapper caseMapper;
    private final TestCaseService caseService;
    private final ProjectAccessService projectAccess;
    private final com.hourglass.mapper.ProjectVersionMapper versionMapper;
    /** 计划删除与状态流转影响交付判断，需独立审计 */
    private final AuditService auditService;
    /** 计划用例行带出验证的工作项，供需求范围与覆盖追溯 */
    private final com.hourglass.mapper.TestCaseTaskMapper caseTaskMapper;
    /** 执行人必须是空间成员且对该项目可测试 */
    private final com.hourglass.mapper.WorkspaceMemberMapper memberMapper;
    private final NotificationEventService notificationEvents;
    private final PlanBatchRunService batchRunService;
    /** 项目集级版本：覆盖范围内的项目都能把计划关联到该版本。 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.VersionProjectMapper versionProjects;

    public TestPlanService(TestPlanMapper planMapper, TestPlanCaseMapper planCaseMapper,
                           TestCaseMapper caseMapper, TestCaseService caseService,
                           ProjectAccessService projectAccess,
                           com.hourglass.mapper.ProjectVersionMapper versionMapper,
                           AuditService auditService,
                           com.hourglass.mapper.TestCaseTaskMapper caseTaskMapper,
                           com.hourglass.mapper.WorkspaceMemberMapper memberMapper,
                           NotificationEventService notificationEvents,
                           PlanBatchRunService batchRunService) {
        this.planMapper = planMapper;
        this.planCaseMapper = planCaseMapper;
        this.caseMapper = caseMapper;
        this.caseService = caseService;
        this.projectAccess = projectAccess;
        this.versionMapper = versionMapper;
        this.auditService = auditService;
        this.caseTaskMapper = caseTaskMapper;
        this.memberMapper = memberMapper;
        this.notificationEvents = notificationEvents;
        this.batchRunService = batchRunService;
    }

    /* ---------- 查询 ---------- */

    public com.hourglass.dto.PageResult<TestPlanView> page(String workspaceId, String userId, String reqId,
                                                            String versionId, int offset, int limit) {
        return page(workspaceId, userId, reqId, versionId, null, offset, limit);
    }

    public com.hourglass.dto.PageResult<TestPlanView> page(String workspaceId, String userId, String reqId,
                                                            String versionId, String status, int offset, int limit) {
        projectAccess.assertView(workspaceId, userId, reqId);
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        String version = Texts.trimToNull(versionId);
        String st = Texts.trimToNull(status);
        int total = planMapper.countByReq(workspaceId, reqId, version, st);
        List<TestPlanView> items = total <= safeOffset ? new ArrayList<TestPlanView>()
                : planMapper.selectViewByReq(workspaceId, reqId, version, st, safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    /** 报告发布证据：最近更新的已完成计划 + 发布必测聚合（不拉全量计划与计划内用例） */
    public Map<String, Object> evidence(String workspaceId, String userId, String reqId) {
        projectAccess.assertView(workspaceId, userId, reqId);
        int planCount = planMapper.countByReq(workspaceId, reqId, null, null);
        TestPlanView plan = planMapper.selectLatestDoneByReq(workspaceId, reqId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("plan", plan);
        out.put("planCount", planCount);
        com.hourglass.dto.TestPlanRequiredStats stats = plan == null ? null
                : planCaseMapper.selectRequiredStats(plan.getId());
        out.put("total", stats == null ? 0 : stats.getTotal());
        out.put("passed", stats == null ? 0 : stats.getPassed());
        out.put("failed", stats == null ? 0 : stats.getFailed());
        out.put("untested", stats == null ? 0 : stats.getUntested());
        return out;
    }

    /** 计划详情：本体与执行汇总；用例行通过独立分页接口读取 */
    public Map<String, Object> detail(String workspaceId, String userId, String id) {
        TestPlan plan = requirePlan(workspaceId, id);
        projectAccess.assertView(workspaceId, userId, plan.getReqId());
        TestPlanView view = planMapper.selectViewById(id);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("plan", view);
        /* 通过率分母排除跳过的用例：跳过表示本次不适用，不该拉低通过率 */
        int rateBase = view == null ? 0 : view.getExecutedCount() - view.getSkippedCount();
        out.put("passRate", rateBase <= 0
                ? null : Math.round(view.getPassedCount() * 1000.0 / rateBase) / 10.0);
        /* 预分配口径：分给谁、各执行多少，在执行前就能看到，未分配归最后一行 */
        out.put("assigneeStats", planCaseMapper.selectAssigneeStats(id));
        return out;
    }

    /** 变更记录（最近在前）：新建/编辑/状态、圈选、必测与批量执行都来自该计划自身的审计行 */
    public List<EntityTimelineItem> timeline(String workspaceId, String userId, String id) {
        TestPlan plan = requirePlan(workspaceId, id);
        projectAccess.assertView(workspaceId, userId, plan.getReqId());
        return auditService.timeline(workspaceId, "test_plan", id, 100);
    }

    /** 变更记录分页（最近在前）：默认每页 20，最大 100。 */
    public com.hourglass.dto.PageResult<EntityTimelineItem> timelinePage(
            String workspaceId, String userId, String id, Integer offset, Integer limit) {
        TestPlan plan = requirePlan(workspaceId, id);
        projectAccess.assertView(workspaceId, userId, plan.getReqId());
        return auditService.timelinePage(workspaceId, "test_plan", id, offset, limit);
    }

    public com.hourglass.dto.PageResult<TestPlanCaseView> cases(
            String workspaceId, String userId, String id, int offset, int limit) {
        TestPlan plan = requirePlan(workspaceId, id);
        projectAccess.assertView(workspaceId, userId, plan.getReqId());
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        int total = planCaseMapper.countByPlan(id);
        List<TestPlanCaseView> items = total <= safeOffset ? new ArrayList<TestPlanCaseView>()
                : planCaseMapper.selectViewByPlan(id, safeOffset, safeLimit);
        attachCaseTasks(plan.getWorkspaceId(), items);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    /** 一次取完本页用例的工作项关联，避免逐行查询 */
    private void attachCaseTasks(String workspaceId, List<TestPlanCaseView> items) {
        List<String> caseIds = new ArrayList<String>();
        for (TestPlanCaseView item : items) {
            if (item.getCaseId() != null) {
                caseIds.add(item.getCaseId());
            }
        }
        Map<String, List<com.hourglass.dto.CaseTaskLink>> byCase =
                new LinkedHashMap<String, List<com.hourglass.dto.CaseTaskLink>>();
        if (!caseIds.isEmpty()) {
            for (com.hourglass.dto.CaseTaskLink link : caseTaskMapper.selectByCaseIds(workspaceId, caseIds)) {
                List<com.hourglass.dto.CaseTaskLink> list = byCase.get(link.getCaseId());
                if (list == null) {
                    list = new ArrayList<com.hourglass.dto.CaseTaskLink>();
                    byCase.put(link.getCaseId(), list);
                }
                list.add(link);
            }
        }
        for (TestPlanCaseView item : items) {
            List<com.hourglass.dto.CaseTaskLink> list = byCase.get(item.getCaseId());
            item.setTasks(list == null ? new ArrayList<com.hourglass.dto.CaseTaskLink>() : list);
        }
    }

    /* ---------- 写入 ---------- */

    @Transactional
    public TestPlanView create(String userId, String workspaceId, TestPlanSaveRequest req) {
        /* 测试链路走「可测试」：项目测试人员无需工作项写权限即可建计划与执行 */
        projectAccess.assertCapability(workspaceId, userId, req.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        checkDates(req);
        TestPlan p = new TestPlan();
        p.setId(Ids.gen("TP"));
        p.setWorkspaceId(workspaceId);
        p.setReqId(req.getReqId());
        p.setName(Texts.cut(req.getName().trim(), 100));
        p.setVersionId(checkVersion(workspaceId, req.getReqId(), req.getVersionId()));
        p.setPlannedStart(req.getPlannedStart());
        p.setPlannedEnd(req.getPlannedEnd());
        /* 新计划一律从草稿开始：running / done 只能走 setStatus（done 需先圈选用例） */
        p.setStatus("draft");
        p.setNote(Texts.trimToNull(req.getNote()));
        p.setExecutorUserId(checkExecutor(workspaceId, req.getReqId(), req.getExecutorUserId()));
        p.setCreatedBy(CurrentUser.get().getDisplayName());
        p.setCreatedByUserId(userId);
        planMapper.insert(p);
        auditService.recordCurrent(workspaceId, "test_plan_create", "test_plan", p.getId(), p.getName(), true,
                "新建测试计划「" + p.getName() + "」（草稿）"
                        + (p.getExecutorUserId() == null ? "" : "，执行人：" + executorName(workspaceId, p.getExecutorUserId())),
                null);
        notifyExecutor(p, null, userId);
        return planMapper.selectViewById(p.getId());
    }

    @Transactional
    public TestPlanView update(String userId, String workspaceId, String id, TestPlanSaveRequest req) {
        TestPlan p = requirePlan(workspaceId, id);
        projectAccess.assertCapability(workspaceId, userId, p.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        assertEditable(p);
        /* 计划圈选的用例都属于原项目：所属项目不可改，否则计划与用例跨项目错位 */
        if (req.getReqId() != null && !req.getReqId().equals(p.getReqId())) {
            throw AppException.badRequest("测试计划的所属项目不可修改");
        }
        checkDates(req);
        String oldName = p.getName();
        String oldVersionId = p.getVersionId();
        java.time.LocalDate oldStart = p.getPlannedStart();
        java.time.LocalDate oldEnd = p.getPlannedEnd();
        String oldExecutor = p.getExecutorUserId();
        String oldNote = p.getNote();
        p.setName(Texts.cut(req.getName().trim(), 100));
        String keepVersion = Texts.trimToNull(req.getVersionId());
        if (keepVersion != null && keepVersion.equals(p.getVersionId()) && versionMapper.selectById(keepVersion) == null) {
            /* 历史悬空引用（版本已删）：保存时顺手解除，而不是让整个计划无法保存 */
            keepVersion = null;
        }
        p.setVersionId(checkVersion(workspaceId, p.getReqId(), keepVersion));
        p.setPlannedStart(req.getPlannedStart());
        p.setPlannedEnd(req.getPlannedEnd());
        p.setNote(Texts.trimToNull(req.getNote()));
        p.setExecutorUserId(checkExecutor(workspaceId, p.getReqId(), req.getExecutorUserId()));
        /* 可选乐观锁：带上打开编辑时的 updatedAt 时，已被他人改过就拒绝覆盖 */
        p.setUpdatedAt(req.getUpdatedAt());
        if (planMapper.update(p) != 1) {
            throw new AppException(409, "测试计划已被其他人修改，请刷新后重试");
        }
        StringBuilder planDetail = new StringBuilder(java.util.Objects.equals(oldName, p.getName())
                ? "编辑测试计划「" + p.getName() + "」"
                : "编辑测试计划「" + oldName + "」→「" + p.getName() + "」");
        if (!java.util.Objects.equals(oldVersionId, p.getVersionId())) {
            planDetail.append("，关联版本由「").append(versionName(oldVersionId)).append("」改为「")
                    .append(versionName(p.getVersionId())).append("」");
        }
        if (!java.util.Objects.equals(oldStart, p.getPlannedStart())
                || !java.util.Objects.equals(oldEnd, p.getPlannedEnd())) {
            planDetail.append("，计划时间 ").append(dateText(oldStart)).append(" → ").append(dateText(oldEnd))
                    .append(" 改为 ").append(dateText(p.getPlannedStart())).append(" → ").append(dateText(p.getPlannedEnd()));
        }
        if (!java.util.Objects.equals(oldNote, p.getNote())) {
            planDetail.append("，修改备注");
        }
        if (!java.util.Objects.equals(oldExecutor, p.getExecutorUserId())) {
            planDetail.append("，执行人 ").append(oldExecutor == null ? "未指派" : executorName(workspaceId, oldExecutor))
                    .append(" → ").append(p.getExecutorUserId() == null ? "未指派" : executorName(workspaceId, p.getExecutorUserId()));
        }
        auditService.recordCurrent(workspaceId, "test_plan_update", "test_plan", id, p.getName(), true,
                planDetail.toString(), null);
        notifyExecutor(p, oldExecutor, userId);
        return planMapper.selectViewById(id);
    }

    private String versionName(String versionId) {
        if (versionId == null || versionId.isEmpty()) {
            return "未关联";
        }
        com.hourglass.entity.ProjectVersion v = versionMapper.selectById(versionId);
        return v == null ? versionId : v.getName();
    }

    private static String dateText(java.time.LocalDate date) {
        return date == null ? "未设置" : date.toString();
    }

    /** 关联版本必须属于本空间，且计划项目在版本覆盖范围内；空值表示不关联 */
    private String checkVersion(String workspaceId, String reqId, String versionId) {
        String id = Texts.trimToNull(versionId);
        if (id == null) {
            return null;
        }
        com.hourglass.entity.ProjectVersion v = versionMapper.selectById(id);
        if (v == null || !workspaceId.equals(v.getWorkspaceId())) {
            throw AppException.badRequest("关联版本不存在或不属于该项目");
        }
        if (!java.util.Objects.equals(reqId, v.getReqId()) && !coveredBy(workspaceId, id, reqId)) {
            throw AppException.badRequest("关联版本不存在或不属于该项目");
        }
        return id;
    }

    private boolean coveredBy(String workspaceId, String versionId, String reqId) {
        return versionProjects != null && versionProjects.selectProjectIds(workspaceId, versionId).contains(reqId);
    }

    /** 状态流转：done 前必须已圈选用例；done 后禁止再改内容（快照口径）。回退到未完成必须说明原因并留痕 */
    @Transactional
    public TestPlanView setStatus(String userId, String workspaceId, String id, String status, String reason) {
        if (!status.matches("^(draft|running|done)$")) {
            throw AppException.badRequest("计划状态不合法");
        }
        TestPlan p = requirePlan(workspaceId, id);
        projectAccess.assertCapability(workspaceId, userId, p.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        if ("done".equals(status)) {
            TestPlanView v = planMapper.selectViewById(id);
            if (v == null || v.getCaseCount() == 0) {
                throw AppException.badRequest("计划还没有圈选用例，无法标记完成");
            }
        }
        String oldStatus = p.getStatus();
        String rollbackReason = null;
        if ("done".equals(oldStatus) && !"done".equals(status)) {
            rollbackReason = Texts.trimToNull(reason);
            if (rollbackReason == null) {
                throw AppException.badRequest("从已完成回退到未完成必须填写原因");
            }
            rollbackReason = Texts.cut(rollbackReason, 200);
        }
        planMapper.updateStatus(id, status);
        if (!status.equals(oldStatus)) {
            auditService.recordCurrent(workspaceId, "test_plan_status", "test_plan", id, p.getName(), true,
                    "测试计划「" + p.getName() + "」状态：" + oldStatus + " → " + status
                            + (rollbackReason == null ? "" : "；回退原因：" + rollbackReason), null);
        }
        return planMapper.selectViewById(id);
    }

    /** 只调整关联版本（批量关联版本用）：版本仍须属于本项目或覆盖本项目。 */
    @Transactional
    public void setVersion(String userId, String workspaceId, String id, String versionId) {
        TestPlan p = requirePlan(workspaceId, id);
        projectAccess.assertCapability(workspaceId, userId, p.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        assertEditable(p);
        String next = checkVersion(workspaceId, p.getReqId(), versionId);
        if (java.util.Objects.equals(next, p.getVersionId())) {
            return;
        }
        com.hourglass.entity.ProjectVersion oldV =
                p.getVersionId() == null ? null : versionMapper.selectById(p.getVersionId());
        com.hourglass.entity.ProjectVersion newV = next == null ? null : versionMapper.selectById(next);
        String oldName = p.getVersionId() == null ? "未关联" : (oldV == null ? "已删除版本" : oldV.getName());
        String newName = next == null ? "未关联" : (newV == null ? next : newV.getName());
        planMapper.updateVersionId(id, next);
        auditService.recordCurrent(workspaceId, "test_plan_version", "test_plan", id, p.getName(), true,
                "测试计划「" + p.getName() + "」关联版本：" + oldName + " → " + newName, null);
    }

    @Transactional
    public void delete(String userId, String workspaceId, String id) {
        TestPlan p = requirePlan(workspaceId, id);
        /* 删除计划属于计划维护：随「维护测试计划」能力放开 */
        projectAccess.assertCapability(workspaceId, userId, p.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        batchRunService.deleteByPlan(id);
        planCaseMapper.deleteByPlan(id);
        planMapper.deleteById(workspaceId, id);
        auditService.recordCurrent(workspaceId, "test_plan_delete", "test_plan", id, p.getName(), true,
                "删除测试计划「" + p.getName() + "」", null);
    }

    /* ---------- 圈选与批量执行 ---------- */

    /** 加入计划：只接受同项目的用例，已在计划内的静默跳过，返回实际新增数 */
    @Transactional
    public int addCases(String userId, String workspaceId, String planId, PlanBatchRequest req) {
        TestPlan p = requirePlan(workspaceId, planId);
        projectAccess.assertCapability(workspaceId, userId, p.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        assertEditable(p);
        Set<String> exists = new HashSet<String>(planCaseMapper.selectCaseIds(planId));
        boolean required = Boolean.TRUE.equals(req.getRequired());
        int added = 0;
        for (String caseId : req.getCaseIds()) {
            if (caseId == null || exists.contains(caseId)) {
                continue;
            }
            TestCase c = caseMapper.selectById(caseId);
            if (c == null || !workspaceId.equals(c.getWorkspaceId()) || !p.getReqId().equals(c.getReqId())) {
                throw AppException.badRequest("用例不属于该项目或已不存在：" + caseId);
            }
            TestPlanCase row = new TestPlanCase();
            row.setId(Ids.gen("PC"));
            row.setPlanId(planId);
            row.setCaseId(caseId);
            row.setRequired(required);
            planCaseMapper.insert(row);
            exists.add(caseId);
            added++;
        }
        if (added > 0) {
            auditService.recordCurrent(workspaceId, "test_plan_cases_add", "test_plan", planId, p.getName(), true,
                    "向测试计划「" + p.getName() + "」加入 " + added + " 条用例"
                            + (required ? "，标记为发布必测" : ""), null);
        }
        return added;
    }

    /**
     * 按筛选圈选入计划：筛选条件即范围（含未加载的行），已在计划内的跳过。
     * dryRun 只回报命中 / 重复 / 将新增条数，供确认弹窗展示，不写入。
     */
    @Transactional
    public Map<String, Object> addCasesByFilter(String userId, String workspaceId, String planId,
                                                com.hourglass.dto.PlanFilterRequest req) {
        TestPlan p = requirePlan(workspaceId, planId);
        projectAccess.assertCapability(workspaceId, userId, p.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        assertEditable(p);
        if (req.getFilter() == null) {
            throw AppException.badRequest("按筛选加入时必须带上筛选条件");
        }
        /* 计划强归属项目：范围锁定在计划所属项目，避免把别的项目用例圈进来 */
        req.getFilter().setReqId(p.getReqId());
        com.hourglass.dto.CaseSelection selection = new com.hourglass.dto.CaseSelection();
        selection.setAllFiltered(true);
        selection.setFilter(req.getFilter());
        selection.setExcludeIds(req.getExcludeIds());
        List<String> matched = caseService.selectionIds(userId, workspaceId, selection);
        Set<String> exists = new HashSet<String>(planCaseMapper.selectCaseIds(planId));
        List<String> fresh = new ArrayList<String>();
        for (String caseId : matched) {
            if (!exists.contains(caseId)) {
                fresh.add(caseId);
            }
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("matched", matched.size());
        out.put("already", matched.size() - fresh.size());
        out.put("added", fresh.size());
        out.put("dryRun", req.isDryRun());
        if (req.isDryRun()) {
            return out;
        }
        boolean required = Boolean.TRUE.equals(req.getRequired());
        for (String caseId : fresh) {
            TestPlanCase row = new TestPlanCase();
            row.setId(Ids.gen("PC"));
            row.setPlanId(planId);
            row.setCaseId(caseId);
            row.setRequired(required);
            planCaseMapper.insert(row);
        }
        if (!fresh.isEmpty()) {
            auditService.recordCurrent(workspaceId, "test_plan_cases_add", "test_plan", planId, p.getName(), true,
                    "按筛选向测试计划「" + p.getName() + "」加入 " + fresh.size() + " 条用例（命中 "
                            + matched.size() + " 条，跳过 " + (matched.size() - fresh.size()) + " 条重复）"
                            + (required ? "，标记为发布必测" : ""), null);
        }
        return out;
    }

    @Transactional
    public void removeCase(String userId, String workspaceId, String planId, String caseId) {
        removeCases(userId, workspaceId, planId, java.util.Collections.singletonList(caseId));
    }

    /** 批量移出计划用例（助手按标题关键词匹配后使用）：不存在的跳过，全部未命中时报错。 */
    @Transactional
    public int removeCases(String userId, String workspaceId, String planId, List<String> caseIds) {
        TestPlan p = requirePlan(workspaceId, planId);
        projectAccess.assertCapability(workspaceId, userId, p.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        assertEditable(p);
        Set<String> inPlan = new HashSet<String>(planCaseMapper.selectCaseIds(planId));
        Set<String> seen = new LinkedHashSet<String>();
        List<String> removedTitles = new ArrayList<String>();
        for (String raw : caseIds) {
            String caseId = Texts.trimToNull(raw);
            if (caseId == null || !inPlan.contains(caseId) || !seen.add(caseId)) {
                continue;
            }
            planCaseMapper.deleteByPlanAndCase(planId, caseId);
            if (removedTitles.size() < 3) {
                removedTitles.add(caseTitle(caseId));
            }
        }
        if (seen.isEmpty()) {
            throw AppException.badRequest("勾选的用例都不在该计划中");
        }
        int removed = seen.size();
        auditService.recordCurrent(workspaceId, "test_plan_cases_remove", "test_plan", planId, p.getName(), true,
                "从测试计划「" + p.getName() + "」移出 " + removed + " 条用例："
                        + String.join("、", removedTitles) + (removed > removedTitles.size() ? " 等" : ""), null);
        return removed;
    }

    /**
     * 复制测试计划：圈选用例、发布必测标记与分派一并复制，新计划从草稿开始、不带执行结果。
     * 名称缺省为「原名（副本）」；起止缺省沿用原计划；关联版本已删除时自动置空。
     */
    @Transactional
    public TestPlanView copy(String userId, String workspaceId, String planId, String name,
                             java.time.LocalDate plannedStart, java.time.LocalDate plannedEnd) {
        TestPlan source = requirePlan(workspaceId, planId);
        projectAccess.assertCapability(workspaceId, userId, source.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        String copyName = Texts.trimToNull(name);
        if (copyName == null) {
            copyName = source.getName() + "（副本）";
        }
        TestPlanSaveRequest req = new TestPlanSaveRequest();
        req.setReqId(source.getReqId());
        req.setName(copyName);
        String versionId = Texts.trimToNull(source.getVersionId());
        if (versionId != null && versionMapper.selectById(versionId) == null) {
            versionId = null;
        }
        req.setVersionId(versionId);
        req.setPlannedStart(plannedStart != null ? plannedStart : source.getPlannedStart());
        req.setPlannedEnd(plannedEnd != null ? plannedEnd : source.getPlannedEnd());
        req.setNote(source.getNote());
        req.setExecutorUserId(source.getExecutorUserId());
        TestPlanView created = create(userId, workspaceId, req);
        List<TestPlanCase> rows = planCaseMapper.selectAllByPlan(planId);
        int copied = 0;
        int assigned = 0;
        for (TestPlanCase row : rows) {
            TestPlanCase link = new TestPlanCase();
            link.setId(Ids.gen("PC"));
            link.setPlanId(created.getId());
            link.setCaseId(row.getCaseId());
            link.setRequired(Boolean.TRUE.equals(row.getRequired()));
            planCaseMapper.insert(link);
            copied++;
            if (Texts.trimToNull(row.getAssigneeUserId()) != null) {
                planCaseMapper.updateAssignee(created.getId(), row.getCaseId(),
                        row.getAssigneeUserId(), row.getAssignee());
                assigned++;
            }
        }
        if (copied > 0) {
            auditService.recordCurrent(workspaceId, "test_plan_copy", "test_plan", created.getId(),
                    created.getName(), true,
                    "复制测试计划「" + source.getName() + "」为「" + created.getName() + "」，带入 " + copied
                            + " 条用例" + (assigned > 0 ? "（保留分派 " + assigned + " 条）" : ""), null);
        }
        return planMapper.selectViewById(created.getId());
    }

    /** 发布必测标记：发布检查按此判断必测用例是否执行通过 */
    @Transactional
    public void setRequired(String userId, String workspaceId, String planId, String caseId, boolean required) {
        TestPlan p = requirePlan(workspaceId, planId);
        projectAccess.assertCapability(workspaceId, userId, p.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        assertEditable(p);
        if (planCaseMapper.selectByPlanAndCase(planId, caseId) == null) {
            throw AppException.notFound("用例不在该计划中：" + caseId);
        }
        planCaseMapper.updateRequired(planId, caseId, required);
        auditService.recordCurrent(workspaceId, "test_plan_required", "test_plan", planId, p.getName(), true,
                "测试计划「" + p.getName() + "」用例「" + caseTitle(caseId) + "」标记为"
                        + (required ? "必测" : "非必测"), null);
    }

    /**
     * 计划内用例分派：把一批用例预分配给某个执行人（空值=取消分派）。
     * 执行人必须对该项目可测试；已完成的计划锁定。返回实际更新条数。
     */
    @Transactional
    public int assignCases(String userId, String workspaceId, String planId,
                           com.hourglass.dto.PlanCaseAssignRequest req) {
        TestPlan p = requirePlan(workspaceId, planId);
        projectAccess.assertCapability(workspaceId, userId, p.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        assertEditable(p);
        String assigneeId = checkExecutor(workspaceId, p.getReqId(), req.getAssigneeUserId());
        String assignee = assigneeId == null ? null : executorName(workspaceId, assigneeId);
        Set<String> inPlan = new HashSet<String>(planCaseMapper.selectCaseIds(planId));
        Set<String> seen = new LinkedHashSet<String>();
        int done = 0;
        for (String raw : req.getCaseIds()) {
            String caseId = Texts.trimToNull(raw);
            if (caseId == null || !seen.add(caseId)) {
                continue;
            }
            if (!inPlan.contains(caseId)) {
                throw AppException.badRequest("用例不在该计划中：" + caseId);
            }
            done += planCaseMapper.updateAssignee(planId, caseId, assigneeId, assignee);
        }
        if (done == 0) {
            throw AppException.badRequest("勾选的用例都不在本计划中");
        }
        auditService.recordCurrent(workspaceId, "test_plan_assign", "test_plan", planId, p.getName(), true,
                "测试计划「" + p.getName() + "」" + (assigneeId == null
                        ? "取消 " + done + " 条用例的分派"
                        : "将 " + done + " 条用例分派给「" + assignee + "」"), null);
        if (assigneeId != null && !assigneeId.equals(userId)) {
            notificationEvents.notifyLinkedActor(userId, assigneeId, workspaceId,
                    UserNotificationPreferenceService.TEST_PLAN_ASSIGNED,
                    "测试用例分派：「" + p.getName() + "」",
                    "测试计划「" + p.getName() + "」分派了 " + done + " 条用例给你，可在「测试 → 工作台 → 待我执行」查看。",
                    "test_plan", planId, p.getReqId());
        }
        return done;
    }

    /**
     * 计划内全部用例分派给同一执行人（空值=取消分派）；供助手「把测试计划 X 分派给某人」使用。
     * 计划为空时报错，避免空操作被当成成功。
     */
    @Transactional
    public int assignAllCases(String userId, String workspaceId, String planId, String assigneeUserId) {
        TestPlan p = requirePlan(workspaceId, planId);
        projectAccess.assertCapability(workspaceId, userId, p.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        assertEditable(p);
        List<String> caseIds = planCaseMapper.selectCaseIds(planId);
        if (caseIds == null || caseIds.isEmpty()) {
            throw AppException.badRequest("计划还没有圈选用例，无法分派");
        }
        com.hourglass.dto.PlanCaseAssignRequest req = new com.hourglass.dto.PlanCaseAssignRequest();
        req.setCaseIds(caseIds);
        req.setAssigneeUserId(assigneeUserId);
        return assignCases(userId, workspaceId, planId, req);
    }

    /** 分派给我的计划内用例：跨计划聚合（计划未完成、项目可见且未归档） */
    public com.hourglass.dto.PageResult<com.hourglass.dto.MyTestTaskRow> myCases(
            String workspaceId, String userId, boolean pendingOnly, int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        int total = planCaseMapper.countMyCases(workspaceId, userId, pendingOnly);
        List<com.hourglass.dto.MyTestTaskRow> items = total <= safeOffset
                ? new ArrayList<com.hourglass.dto.MyTestTaskRow>()
                : planCaseMapper.selectMyCases(workspaceId, userId, pendingOnly, safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    /* ---------- 按版本带入用例 ---------- */

    /**
     * 预览：版本已绑定的工作项 → 用例验证关系反查候选，按用例去重后分三类——
     * 本次可带入（newCases）、已在计划内（already）、工作项暂无关联用例（missingTasks）。
     * 不动计划模型：计划已有 version_id，这里只多一个批量加入的动作。
     */
    public Map<String, Object> versionCasesPreview(String userId, String workspaceId, String planId) {
        return versionCasesPreview(userId, workspaceId, planId, null, null);
    }

    /** 同上，三类候选列表按 offset/limit 分页返回，附带各自总数；诊断与带入写入仍用全量口径。 */
    public Map<String, Object> versionCasesPreview(String userId, String workspaceId, String planId,
                                                   Integer offset, Integer limit) {
        TestPlan p = requirePlan(workspaceId, planId);
        projectAccess.assertView(workspaceId, userId, p.getReqId());
        com.hourglass.entity.ProjectVersion version = requireVersion(p);
        List<com.hourglass.dto.VersionTestCaseRow> fresh = new ArrayList<com.hourglass.dto.VersionTestCaseRow>();
        List<com.hourglass.dto.VersionTestCaseRow> already = new ArrayList<com.hourglass.dto.VersionTestCaseRow>();
        Set<String> inPlan = new HashSet<String>(planCaseMapper.selectCaseIds(planId));
        Set<String> seen = new LinkedHashSet<String>();
        for (com.hourglass.dto.VersionTestCaseRow row : planMapper.selectCasesByVersion(
                workspaceId, p.getReqId(), version.getId())) {
            if (row.getCaseId() == null || !seen.add(row.getCaseId())) {
                continue;
            }
            (inPlan.contains(row.getCaseId()) ? already : fresh).add(row);
        }
        List<com.hourglass.dto.VersionTestCaseRow> missing =
                planMapper.selectTasksWithoutCases(workspaceId, p.getReqId(), version.getId());
        int off = com.hourglass.common.Paging.offset(offset);
        int lim = com.hourglass.common.Paging.limit(limit);
        TestPlanView view = planMapper.selectViewById(planId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("planId", planId);
        out.put("versionId", version.getId());
        out.put("versionName", version.getName());
        out.put("versionStatus", version.getStatus());
        out.put("planCaseCount", view == null ? 0 : view.getCaseCount());
        out.put("requiredCount", view == null ? 0 : view.getRequiredCount());
        out.put("newCases", com.hourglass.common.Paging.slice(fresh, off, lim));
        out.put("already", com.hourglass.common.Paging.slice(already, off, lim));
        out.put("missingTasks", com.hourglass.common.Paging.slice(missing, off, lim));
        out.put("newCount", fresh.size());
        out.put("alreadyCount", already.size());
        out.put("newTotal", fresh.size());
        out.put("alreadyTotal", already.size());
        out.put("missingTotal", missing == null ? 0 : missing.size());
        out.put("offset", off);
        out.put("limit", lim);
        return out;
    }

    /**
     * 带入：只接受版本范围内的候选用例；已在计划内的跳过。
     * P0/P1 自动标记发布必测（可在计划内逐条调整）。
     */
    @Transactional
    public Map<String, Object> addVersionCases(String userId, String workspaceId, String planId,
                                               List<String> requestedCaseIds) {
        TestPlan p = requirePlan(workspaceId, planId);
        projectAccess.assertCapability(workspaceId, userId, p.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        assertEditable(p);
        com.hourglass.entity.ProjectVersion version = requireVersion(p);
        Map<String, com.hourglass.dto.VersionTestCaseRow> candidates =
                new LinkedHashMap<String, com.hourglass.dto.VersionTestCaseRow>();
        for (com.hourglass.dto.VersionTestCaseRow row : planMapper.selectCasesByVersion(
                workspaceId, p.getReqId(), version.getId())) {
            if (row.getCaseId() != null && !candidates.containsKey(row.getCaseId())) {
                candidates.put(row.getCaseId(), row);
            }
        }
        Set<String> exists = new HashSet<String>(planCaseMapper.selectCaseIds(planId));
        Set<String> selected = new LinkedHashSet<String>();
        if (requestedCaseIds == null || requestedCaseIds.isEmpty()) {
            selected.addAll(candidates.keySet());
        } else {
            for (String raw : requestedCaseIds) {
                String caseId = Texts.trimToNull(raw);
                if (caseId == null) {
                    continue;
                }
                if (!candidates.containsKey(caseId) && !exists.contains(caseId)) {
                    throw AppException.badRequest("用例不在该版本的候选用例中：" + caseId);
                }
                selected.add(caseId);
            }
        }
        int added = 0;
        int requiredAdded = 0;
        for (String caseId : selected) {
            if (exists.contains(caseId)) {
                continue;
            }
            com.hourglass.dto.VersionTestCaseRow row = candidates.get(caseId);
            boolean required = "P0".equals(row.getPriority()) || "P1".equals(row.getPriority());
            TestPlanCase link = new TestPlanCase();
            link.setId(Ids.gen("PC"));
            link.setPlanId(planId);
            link.setCaseId(caseId);
            link.setRequired(required);
            planCaseMapper.insert(link);
            exists.add(caseId);
            added++;
            if (required) {
                requiredAdded++;
            }
        }
        if (added > 0) {
            auditService.recordCurrent(workspaceId, "test_plan_cases_add", "test_plan", planId, p.getName(), true,
                    "按版本「" + version.getName() + "」向测试计划「" + p.getName() + "」带入 " + added + " 条用例"
                            + (requiredAdded > 0 ? "（P0/P1 自动标记发布必测 " + requiredAdded + " 条）" : "")
                            + (selected.size() - added > 0 ? "，跳过已在计划内 " + (selected.size() - added) + " 条" : ""),
                    null);
        }
        TestPlanView view = planMapper.selectViewById(planId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("added", added);
        out.put("skipped", selected.size() - added);
        out.put("planCaseCount", view == null ? 0 : view.getCaseCount());
        out.put("requiredCount", view == null ? 0 : view.getRequiredCount());
        return out;
    }

    /** 计划关联的版本必须仍存在；没关联版本的计划没有「按版本带入」入口 */
    private com.hourglass.entity.ProjectVersion requireVersion(TestPlan p) {
        String versionId = Texts.trimToNull(p.getVersionId());
        if (versionId == null) {
            throw AppException.badRequest("计划还没有关联版本，无法按版本带入用例");
        }
        com.hourglass.entity.ProjectVersion version = versionMapper.selectById(versionId);
        if (version == null || !p.getWorkspaceId().equals(version.getWorkspaceId())) {
            throw AppException.badRequest("计划关联的版本已不存在，请先重新关联版本");
        }
        return version;
    }

    private String caseTitle(String caseId) {
        com.hourglass.entity.TestCase c = caseMapper.selectById(caseId);
        return c == null ? caseId : c.getTitle();
    }

    public PlanBatchRunResult batchRun(String userId, String workspaceId, String planId, PlanBatchRequest req) {
        return batchRunService.batchRun(userId, workspaceId, planId, req);
    }

    /* ---------- 执行人 ---------- */

    /** 执行人必须在本空间且对该项目可测试；空值表示不指派 */
    private String checkExecutor(String workspaceId, String reqId, String rawExecutorId) {
        String executorId = Texts.trimToNull(rawExecutorId);
        if (executorId == null) {
            return null;
        }
        com.hourglass.entity.WorkspaceMember member = memberMapper.selectMember(workspaceId, executorId);
        if (member == null) {
            throw AppException.badRequest("执行人不是当前空间成员");
        }
        if (!projectAccess.can(workspaceId, executorId, reqId, AccessPolicyService.CAP_EXECUTE_CASE)) {
            throw AppException.badRequest("执行人对该项目没有测试执行权限，请先在项目中授予「可测试」");
        }
        return executorId;
    }

    private String executorName(String workspaceId, String userId) {
        com.hourglass.entity.WorkspaceMember m = memberMapper.selectMember(workspaceId, userId);
        if (m != null && Texts.trimToNull(m.getDisplayName()) != null) {
            return m.getDisplayName();
        }
        return userId;
    }

    /** 执行人变更（且不是操作者本人）时通知；未指派或未变化不打扰 */
    private void notifyExecutor(TestPlan plan, String oldExecutorId, String operatorId) {
        String executor = plan.getExecutorUserId();
        if (executor == null || executor.equals(oldExecutorId) || executor.equals(operatorId)) {
            return;
        }
        notificationEvents.notifyLinkedActor(operatorId, executor, plan.getWorkspaceId(),
                UserNotificationPreferenceService.TEST_PLAN_ASSIGNED,
                "测试计划指派：「" + plan.getName() + "」",
                "你被指派为测试计划「" + plan.getName() + "」的执行人，可在「我的工作 → 待我执行」开始执行。",
                "test_plan", plan.getId(), plan.getReqId());
    }

    /* ---------- 内部 ---------- */

    private TestPlan requirePlan(String workspaceId, String id) {
        TestPlan p = planMapper.selectById(id);
        if (p == null || !workspaceId.equals(p.getWorkspaceId())) {
            throw AppException.notFound("测试计划不存在：" + id);
        }
        return p;
    }

    private void assertEditable(TestPlan p) {
        if ("done".equals(p.getStatus())) {
            throw AppException.badRequest("计划已完成（快照口径），如需继续执行请先改回执行中");
        }
    }

    private void checkDates(TestPlanSaveRequest req) {
        if (req.getPlannedStart() != null && req.getPlannedEnd() != null
                && req.getPlannedEnd().isBefore(req.getPlannedStart())) {
            throw AppException.badRequest("计划结束日不能早于开始日");
        }
    }
}

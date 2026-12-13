package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.dto.RegressionCaseRow;
import com.hourglass.dto.RegressionDemandRow;
import com.hourglass.dto.RegressionSuggestionResponse;
import com.hourglass.dto.VersionTestCaseRow;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.TestPlan;
import com.hourglass.entity.TestPlanCase;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.RegressionMapper;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.TestPlanCaseMapper;
import com.hourglass.mapper.TestPlanMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 智能回归范围推荐：按「变更直连、同模块历史失败、新需求覆盖缺口」三组给候选。
 *
 * <p>全部候选只读生成，不自动写入计划；勾选后由用户确认加入。没有关联版本的计划
 * 无法推导变更范围，直接返回空候选并说明原因，而不是拿整个项目冒充回归范围。
 */
@Service
public class RegressionSuggestionService {

    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final int FAILED_LIMIT = 40;
    private static final int GAP_LIMIT = 20;

    private final TestPlanMapper planMapper;
    private final TestPlanCaseMapper planCaseMapper;
    private final TestCaseMapper caseMapper;
    private final ProjectVersionMapper versionMapper;
    private final RegressionMapper regressionMapper;
    private final ProjectAccessService access;
    private final AuditService auditService;

    public RegressionSuggestionService(TestPlanMapper planMapper, TestPlanCaseMapper planCaseMapper,
                                       TestCaseMapper caseMapper, ProjectVersionMapper versionMapper,
                                       RegressionMapper regressionMapper, ProjectAccessService access,
                                       AuditService auditService) {
        this.planMapper = planMapper;
        this.planCaseMapper = planCaseMapper;
        this.caseMapper = caseMapper;
        this.versionMapper = versionMapper;
        this.regressionMapper = regressionMapper;
        this.access = access;
        this.auditService = auditService;
    }

    public RegressionSuggestionResponse suggest(String userId, String workspaceId, String planId) {
        TestPlan plan = requirePlan(workspaceId, planId);
        access.assertView(workspaceId, userId, plan.getReqId());

        RegressionSuggestionResponse res = new RegressionSuggestionResponse();
        res.setPlanId(plan.getId());
        res.setPlanName(plan.getName());
        res.setReqId(plan.getReqId());
        res.setGeneratedAt(LocalDateTime.now().format(STAMP));

        ProjectVersion version = plan.getVersionId() == null ? null : versionMapper.selectById(plan.getVersionId());
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            res.getNotes().add("计划还没有关联版本；先给计划选择版本，才能按变更范围推导回归候选。");
            return res;
        }
        res.setVersionId(version.getId());
        res.setVersionName(version.getName());

        Set<String> inPlan = new HashSet<String>(planCaseMapper.selectCaseIds(plan.getId()));
        Set<String> seen = new LinkedHashSet<String>();

        /* 组 1：版本工作项 → 用例（直接证据） */
        int already = 0;
        int directN = 0;
        List<VersionTestCaseRow> raw = planMapper.selectCasesByVersion(workspaceId, plan.getReqId(), version.getId());
        for (VersionTestCaseRow r : raw) {
            if (r.getCaseId() == null || !seen.add(r.getCaseId())) {
                continue;
            }
            RegressionCaseRow row = new RegressionCaseRow();
            row.setCaseId(r.getCaseId());
            row.setCaseNo(r.getCaseNo());
            row.setTitle(r.getTitle());
            row.setPriority(r.getPriority());
            row.setModuleName(r.getModuleName());
            row.setDemandId(r.getDemandId());
            row.setDemandTitle(r.getDemandTitle());
            row.setTaskId(r.getTaskId());
            row.setTaskTitle(r.getTaskTitle());
            row.setLatestStatus(r.getLatestStatus());
            row.setInPlan(inPlan.contains(r.getCaseId()));
            row.setReason(r.getTaskTitle() == null ? "验证本次版本范围内的用例"
                    : "验证本次版本工作项「" + r.getTaskTitle() + "」");
            if (row.isInPlan()) {
                already++;
            }
            directN++;
            res.getDirect().add(row);
        }

        /* 组 2：同目录近 90 天失败 / 阻塞，且不在当前计划（直连组已出现的不重复推荐） */
        List<String> categoryIds = regressionMapper.selectVersionCategoryIds(workspaceId, version.getId());
        if (categoryIds.isEmpty()) {
            res.getNotes().add("本次版本的工作项还没有目录归类，历史失败按项目近 90 天记录推荐。");
        }
        List<RegressionCaseRow> failed = regressionMapper.selectRecentFailedCases(
                workspaceId, plan.getReqId(), plan.getId(), categoryIds, FAILED_LIMIT);
        for (RegressionCaseRow row : failed) {
            if (row.getCaseId() == null || seen.contains(row.getCaseId())) {
                continue;
            }
            seen.add(row.getCaseId());
            String count = row.getFailCount() == null ? "0" : String.valueOf(row.getFailCount());
            row.setReason("近 90 天失败 / 阻塞 " + count + " 次"
                    + (row.getLastFailedAt() == null ? "" : "，最近在 " + row.getLastFailedAt()));
            res.getFailed().add(row);
        }

        /* 组 3：版本需求没有任何用例（不直接加入计划） */
        List<RegressionDemandRow> gaps = regressionMapper.selectDemandGaps(workspaceId, version.getId(), GAP_LIMIT);
        res.getGaps().addAll(gaps);
        int demandTotal = regressionMapper.countVersionDemands(workspaceId, version.getId());
        int demandCovered = regressionMapper.countVersionDemandsWithCases(workspaceId, version.getId());
        res.getCoverage().setDemands(demandTotal);
        res.getCoverage().setCovered(demandCovered);
        res.getCoverage().setMissing(Math.max(0, demandTotal - demandCovered));

        RegressionSuggestionResponse.Counts counts = res.getCounts();
        counts.setDirect(directN);
        counts.setFailed(res.getFailed().size());
        counts.setGaps(res.getGaps().size());
        counts.setAlready(already);
        counts.setTotal(directN + res.getFailed().size());

        res.getNotes().add("已排除当前计划内的 " + already + " 条；去重按用例判定。");
        res.getNotes().add("推荐只读生成，不会自动加入计划；加入后仍可调整必测标记与执行人。");
        return res;
    }

    /** 勾选候选加入计划：已在计划内的跳过，P0 / P1 自动标记发布必测 */
    @Transactional
    public Map<String, Object> addCases(String userId, String workspaceId, String planId, List<String> caseIds) {
        TestPlan plan = requirePlan(workspaceId, planId);
        access.assertCapability(workspaceId, userId, plan.getReqId(), AccessPolicyService.CAP_MANAGE_TEST_PLAN);
        if ("done".equals(plan.getStatus())) {
            throw AppException.badRequest("已完成的计划是结果快照，先重新打开后再加入用例");
        }
        Set<String> exists = new HashSet<String>(planCaseMapper.selectCaseIds(planId));
        Set<String> seen = new LinkedHashSet<String>();
        int added = 0;
        int required = 0;
        for (String raw : caseIds) {
            String caseId = raw == null ? null : raw.trim();
            if (caseId == null || caseId.isEmpty() || exists.contains(caseId) || !seen.add(caseId)) {
                continue;
            }
            TestCase c = caseMapper.selectById(caseId);
            if (c == null || !workspaceId.equals(c.getWorkspaceId()) || !plan.getReqId().equals(c.getReqId())) {
                throw AppException.badRequest("用例不属于该项目或已不存在：" + caseId);
            }
            boolean must = "P0".equals(c.getPriority()) || "P1".equals(c.getPriority());
            TestPlanCase row = new TestPlanCase();
            row.setId(Ids.gen("PC"));
            row.setPlanId(planId);
            row.setCaseId(caseId);
            row.setRequired(must);
            planCaseMapper.insert(row);
            exists.add(caseId);
            added++;
            if (must) {
                required++;
            }
        }
        if (added > 0) {
            auditService.recordCurrent(workspaceId, "test_plan_regression_add", "test_plan", planId, plan.getName(), true,
                    "从智能回归推荐向测试计划「" + plan.getName() + "」加入 " + added + " 条用例"
                            + (required > 0 ? "，其中 " + required + " 条自动标记发布必测" : "")
                            + "（勾选 " + caseIds.size() + " 条）", null);
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("added", added);
        out.put("skipped", caseIds.size() - added);
        out.put("required", required);
        return out;
    }

    private TestPlan requirePlan(String workspaceId, String planId) {
        TestPlan plan = planMapper.selectById(planId);
        if (plan == null || !workspaceId.equals(plan.getWorkspaceId())) {
            throw AppException.notFound("测试计划不存在");
        }
        return plan;
    }
}

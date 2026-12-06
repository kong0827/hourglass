package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Texts;
import com.hourglass.dto.PlanBatchActionResult;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * 测试计划批量动作：逐项调用单条服务方法，权限、状态锁定与审计沿用同一套规则。
 * 不包大事务：一项失败不影响其他项，返回逐项结果由前端如实提示。
 */
@Service
public class TestPlanBatchService {

    private final TestPlanService planService;

    public TestPlanBatchService(TestPlanService planService) {
        this.planService = planService;
    }

    public PlanBatchActionResult linkVersion(String userId, String workspaceId, List<String> ids, String versionId) {
        requirePlans(ids);
        PlanBatchActionResult out = new PlanBatchActionResult();
        for (String id : safe(ids)) {
            try {
                planService.setVersion(userId, workspaceId, id, versionId);
                out.add(id, null, true, "已更新关联版本");
            } catch (RuntimeException e) {
                out.add(id, null, false, message(e));
            }
        }
        return out;
    }

    public PlanBatchActionResult setStatus(String userId, String workspaceId, List<String> ids,
                                           String status, String reason) {
        requirePlans(ids);
        if (Texts.trimToNull(status) == null) {
            throw AppException.badRequest("请选择计划状态");
        }
        PlanBatchActionResult out = new PlanBatchActionResult();
        for (String id : safe(ids)) {
            try {
                planService.setStatus(userId, workspaceId, id, status, reason);
                out.add(id, null, true, "状态已更新");
            } catch (RuntimeException e) {
                out.add(id, null, false, message(e));
            }
        }
        return out;
    }

    public PlanBatchActionResult delete(String userId, String workspaceId, List<String> ids) {
        requirePlans(ids);
        PlanBatchActionResult out = new PlanBatchActionResult();
        for (String id : safe(ids)) {
            try {
                planService.delete(userId, workspaceId, id);
                out.add(id, null, true, "已删除");
            } catch (RuntimeException e) {
                out.add(id, null, false, message(e));
            }
        }
        return out;
    }

    public PlanBatchActionResult setRequired(String userId, String workspaceId, String planId,
                                             List<String> caseIds, boolean required) {
        requireCases(caseIds);
        PlanBatchActionResult out = new PlanBatchActionResult();
        for (String caseId : safe(caseIds)) {
            try {
                planService.setRequired(userId, workspaceId, planId, caseId, required);
                out.add(caseId, null, true, required ? "已标记必测" : "已取消必测");
            } catch (RuntimeException e) {
                out.add(caseId, null, false, message(e));
            }
        }
        return out;
    }

    public PlanBatchActionResult removeCases(String userId, String workspaceId, String planId, List<String> caseIds) {
        requireCases(caseIds);
        PlanBatchActionResult out = new PlanBatchActionResult();
        for (String caseId : safe(caseIds)) {
            try {
                planService.removeCase(userId, workspaceId, planId, caseId);
                out.add(caseId, null, true, "已移出计划");
            } catch (RuntimeException e) {
                out.add(caseId, null, false, message(e));
            }
        }
        return out;
    }

    private void requirePlans(List<String> ids) {
        if (ids == null || ids.isEmpty()) {
            throw AppException.badRequest("请先勾选计划");
        }
    }

    private void requireCases(List<String> caseIds) {
        if (caseIds == null || caseIds.isEmpty()) {
            throw AppException.badRequest("请先勾选用例");
        }
    }

    private List<String> safe(List<String> ids) {
        return ids == null ? java.util.Collections.<String>emptyList() : ids;
    }

    private String message(RuntimeException e) {
        String m = e.getMessage();
        return m == null || m.trim().isEmpty() ? "操作失败" : m;
    }
}

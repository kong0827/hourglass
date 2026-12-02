package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.common.CaseMeta;
import com.hourglass.common.Ids;
import com.hourglass.common.Texts;
import com.hourglass.dto.CaseRunRequest;
import com.hourglass.dto.PlanBatchRequest;
import com.hourglass.dto.PlanBatchRunResult;
import com.hourglass.entity.TestCaseRun;
import com.hourglass.entity.TestPlan;
import com.hourglass.mapper.TestPlanCaseMapper;
import com.hourglass.mapper.TestPlanMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.security.MessageDigest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;

@Service
public class PlanBatchRunService {

    private static final Logger log = LoggerFactory.getLogger(PlanBatchRunService.class);

    private final JdbcTemplate jdbc;
    private final TransactionTemplate itemTx;
    private final TransactionTemplate nestedTx;
    private final ObjectMapper json;
    private final TestPlanMapper planMapper;
    private final TestPlanCaseMapper planCaseMapper;
    private final TestCaseService caseService;
    private final ProjectAccessService projectAccess;
    private final AuditService auditService;

    public PlanBatchRunService(JdbcTemplate jdbc, PlatformTransactionManager txManager, ObjectMapper json,
                               TestPlanMapper planMapper, TestPlanCaseMapper planCaseMapper,
                               TestCaseService caseService, ProjectAccessService projectAccess,
                               AuditService auditService) {
        this.jdbc = jdbc;
        this.itemTx = new TransactionTemplate(txManager);
        this.itemTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRED);
        this.nestedTx = new TransactionTemplate(txManager);
        this.nestedTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_NESTED);
        this.json = json;
        this.planMapper = planMapper;
        this.planCaseMapper = planCaseMapper;
        this.caseService = caseService;
        this.projectAccess = projectAccess;
        this.auditService = auditService;
    }

    public PlanBatchRunResult batchRun(String userId, String workspaceId, String planId, PlanBatchRequest req) {
        if (!CaseMeta.isRunStatus(req.getStatus())) {
            throw AppException.badRequest("执行结果不合法");
        }
        if (req.getCaseIds() == null || req.getCaseIds().isEmpty()) {
            throw AppException.badRequest("请先勾选用例");
        }
        String requestKey = Texts.trimToNull(req.getRequestKey());
        if (requestKey == null || !requestKey.matches("[A-Za-z0-9_-]{16,64}")) {
            throw AppException.badRequest("批量执行请求凭据无效，请重新发起");
        }
        TestPlan plan = requirePlan(workspaceId, planId);
        projectAccess.assertCapability(workspaceId, userId, plan.getReqId(), AccessPolicyService.CAP_EXECUTE_CASE);
        String requestHash = requestHash(req);
        Batch existing = find(userId, workspaceId, planId, requestKey);
        if (existing == null) {
            if ("done".equals(plan.getStatus())) {
                throw AppException.badRequest("计划已完成（快照口径），如需继续执行请先改回执行中");
            }
        } else {
            assertSameRequest(existing, requestHash);
            if (existing.completedResult != null) {
                return existing.completedResult;
            }
        }
        Batch batch = begin(userId, workspaceId, planId, requestKey, requestHash, req.getCaseIds().size());
        if (batch.completedResult != null) {
            return batch.completedResult;
        }
        Set<String> inPlan = new LinkedHashSet<String>(planCaseMapper.selectCaseIds(planId));
        CaseRunRequest runReq = new CaseRunRequest();
        runReq.setStatus(req.getStatus());
        runReq.setNote(req.getNote());
        runReq.setEnvironment(req.getEnvironment());
        Set<String> seen = new LinkedHashSet<String>();
        boolean anyWritable = false;
        for (int i = 0; i < req.getCaseIds().size(); i++) {
            final int index = i;
            final String caseId = Texts.trimToNull(req.getCaseIds().get(i));
            final boolean empty = caseId == null;
            final boolean duplicate = !empty && !seen.add(caseId);
            final boolean foreign = !empty && !duplicate && !inPlan.contains(caseId);
            anyWritable |= !empty && !duplicate && !foreign;
            PlanBatchRunResult.Item item = runItem(batch, index, caseId, () -> {
                if (empty) {
                    return skipped(null, "EMPTY_CASE_ID", "用例 ID 为空");
                }
                if (duplicate) {
                    return skipped(caseId, "DUPLICATE_CASE_ID", "重复用例只执行一次");
                }
                if (foreign) {
                    return skipped(caseId, "CASE_NOT_IN_PLAN", "用例不在本计划中");
                }
                TestCaseRun run = caseService.runForBatch(userId, workspaceId, caseId, runReq, planId);
                PlanBatchRunResult.Item saved = new PlanBatchRunResult.Item();
                saved.setCaseId(caseId);
                saved.setOutcome("saved");
                saved.setStatus(req.getStatus());
                saved.setRunId(run.getId());
                return saved;
            });
            if (item == null) {
                throw new AppException(409, "该批量执行仍在处理中，请稍后用原请求重试");
            }
        }
        if (!anyWritable) {
            abort(batch);
            throw AppException.badRequest("勾选的用例都不在本计划中");
        }
        PlanBatchRunResult result = finish(batch, req, plan);
        return result;
    }

    public void deleteByPlan(String planId) {
        jdbc.update("DELETE FROM test_plan_batch_run_item WHERE batch_id IN "
                + "(SELECT id FROM test_plan_batch_run WHERE plan_id=?)", planId);
        jdbc.update("DELETE FROM test_plan_batch_run WHERE plan_id=?", planId);
    }

    public Batch find(String userId, String workspaceId, String planId, String requestKey) {
        List<Batch> rows = jdbc.query(
                "SELECT id, request_hash, state FROM test_plan_batch_run "
                        + "WHERE workspace_id=? AND user_id=? AND plan_id=? AND request_key=?",
                (rs, n) -> new Batch(rs.getString("id"), rs.getString("request_hash"),
                        "completed".equals(rs.getString("state"))),
                workspaceId, userId, planId, requestKey);
        if (rows.isEmpty()) {
            return null;
        }
        Batch batch = rows.get(0);
        if (batch.completed) {
            batch.completedResult = loadResult(batch.id, countItems(batch.id));
        }
        return batch;
    }

    private Batch begin(String userId, String workspaceId, String planId, String requestKey,
                        String requestHash, int requested) {
        purgeExpired();
        Batch batch = new Batch(Ids.gen("PBR"), requestHash, false);
        try {
            jdbc.update("INSERT INTO test_plan_batch_run "
                            + "(id, workspace_id, user_id, plan_id, request_key, request_hash, state) "
                            + "VALUES (?,?,?,?,?,?,'processing')",
                    batch.id, workspaceId, userId, planId, requestKey, requestHash);
        } catch (DuplicateKeyException ex) {
            batch = find(userId, workspaceId, planId, requestKey);
            if (batch == null) {
                throw ex;
            }
            assertSameRequest(batch, requestHash);
            if (batch.completedResult != null) {
                return batch;
            }
        }
        final Batch target = batch;
        itemTx.execute(status -> {
            for (int i = 0; i < requested; i++) {
                jdbc.update("INSERT INTO test_plan_batch_run_item "
                                + "(id, batch_id, item_index, state) VALUES (?,?,?,'pending') "
                                + "ON DUPLICATE KEY UPDATE id=id",
                        Ids.gen("PBI"), target.id, i);
            }
            return null;
        });
        return batch;
    }

    private PlanBatchRunResult.Item runItem(Batch batch, int index, String requestCaseId,
                                            Supplier<PlanBatchRunResult.Item> action) {
        return itemTx.execute(status -> {
            int claimed = jdbc.update("UPDATE test_plan_batch_run_item "
                            + "SET state='processing', lease_until=DATE_ADD(NOW(), INTERVAL 2 MINUTE) "
                            + "WHERE batch_id=? AND item_index=? AND (state='pending' OR lease_until < NOW())",
                    batch.id, index);
            PlanBatchRunResult.Item current = loadItem(batch.id, index);
            if (current == null) {
                throw new AppException(409, "批量执行记录不完整，请稍后用原请求重试");
            }
            if (isTerminal(current.getOutcome())) {
                return current;
            }
            if (claimed == 0) {
                throw new AppException(409, "该批量执行仍在处理中，请稍后用原请求重试");
            }
            PlanBatchRunResult.Item item;
            try {
                item = nestedTx.execute(nested -> action.get());
            } catch (AppException ex) {
                /* 失败项的 case_id 用请求里的 ID：pending 行的 case_id 还是 NULL，
                   记成 NULL 会让前端无法把失败定位回具体用例 */
                item = failed(requestCaseId != null ? requestCaseId : current.getCaseId(),
                        "HTTP_" + ex.getCode(), ex.getMessage());
            } catch (RuntimeException ex) {
                log.error("批量执行保存失败：batchId={}, index={}", batch.id, index, ex);
                item = failed(requestCaseId != null ? requestCaseId : current.getCaseId(),
                        "INTERNAL_ERROR", "执行记录保存失败，请稍后重试");
            }
            jdbc.update("UPDATE test_plan_batch_run_item SET case_id=?, state=?, outcome=?, status=?, "
                            + "run_id=?, error_code=?, message=?, lease_until=NULL WHERE batch_id=? AND item_index=?",
                    item.getCaseId(), item.getOutcome(), item.getOutcome(), item.getStatus(), item.getRunId(),
                    item.getErrorCode(), item.getMessage(), batch.id, index);
            return item;
        });
    }

    private PlanBatchRunResult finish(Batch batch, PlanBatchRequest req, TestPlan plan) {
        return itemTx.execute(status -> {
            int count = countItems(batch.id);
            if (count != req.getCaseIds().size()) {
                throw new AppException(409, "批量执行记录尚未完成，请稍后用原请求重试");
            }
            int changed = jdbc.update("UPDATE test_plan_batch_run SET state='completed', completed_at=NOW() "
                    + "WHERE id=? AND state='processing'", batch.id);
            PlanBatchRunResult result = loadResult(batch.id, count);
            if (changed == 1 && result.getSucceeded() > 0) {
                auditService.recordCurrent(plan.getWorkspaceId(), "test_plan_run", "test_plan", plan.getId(),
                        plan.getName(), true,
                        "测试计划「" + plan.getName() + "」批量记录 " + result.getSucceeded() + " 条执行结果："
                                + runStatusLabel(req.getStatus())
                                + (result.getSkipped() > 0 ? "，跳过 " + result.getSkipped() + " 条" : "")
                                + (result.getFailed() > 0 ? "，技术失败 " + result.getFailed() + " 条" : "")
                                + ("draft".equals(plan.getStatus()) ? "（计划由草稿自动流转为执行中）" : ""), null);
            }
            return result;
        });
    }

    private void abort(Batch batch) {
        jdbc.update("DELETE FROM test_plan_batch_run_item WHERE batch_id=?", batch.id);
        jdbc.update("DELETE FROM test_plan_batch_run WHERE id=? AND state='processing'", batch.id);
    }

    private PlanBatchRunResult loadResult(String batchId, int requested) {
        PlanBatchRunResult result = new PlanBatchRunResult();
        result.setRequested(requested);
        List<PlanBatchRunResult.Item> items = jdbc.query(
                "SELECT case_id, outcome, status, run_id, error_code, message "
                        + "FROM test_plan_batch_run_item WHERE batch_id=? ORDER BY item_index",
                (rs, n) -> item(rs), batchId);
        for (PlanBatchRunResult.Item item : items) {
            result.getItems().add(item);
            if ("saved".equals(item.getOutcome())) {
                result.setSucceeded(result.getSucceeded() + 1);
            } else if ("skipped".equals(item.getOutcome())) {
                result.setSkipped(result.getSkipped() + 1);
            } else {
                result.setFailed(result.getFailed() + 1);
            }
        }
        return result;
    }

    private PlanBatchRunResult.Item loadItem(String batchId, int index) {
        List<PlanBatchRunResult.Item> rows = jdbc.query(
                "SELECT case_id, outcome, status, run_id, error_code, message "
                        + "FROM test_plan_batch_run_item WHERE batch_id=? AND item_index=?",
                (rs, n) -> item(rs), batchId, index);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private int countItems(String batchId) {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM test_plan_batch_run_item WHERE batch_id=?",
                Integer.class, batchId);
        return count == null ? 0 : count;
    }

    private void purgeExpired() {
        jdbc.update("DELETE FROM test_plan_batch_run_item WHERE batch_id IN "
                + "(SELECT id FROM test_plan_batch_run WHERE state='completed' AND completed_at < DATE_SUB(NOW(), INTERVAL 7 DAY))");
        jdbc.update("DELETE FROM test_plan_batch_run "
                + "WHERE state='completed' AND completed_at < DATE_SUB(NOW(), INTERVAL 7 DAY)");
    }

    private String requestHash(PlanBatchRequest req) {
        Map<String, Object> payload = new LinkedHashMap<String, Object>();
        payload.put("caseIds", req.getCaseIds());
        payload.put("status", req.getStatus());
        payload.put("note", req.getNote());
        payload.put("environment", req.getEnvironment());
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(payload));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(Character.forDigit((b >>> 4) & 0xf, 16));
                hex.append(Character.forDigit(b & 0xf, 16));
            }
            return hex.toString();
        } catch (com.fasterxml.jackson.core.JsonProcessingException ex) {
            throw new IllegalStateException("批量执行请求指纹生成失败", ex);
        } catch (java.security.NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 不可用", ex);
        }
    }

    private void assertSameRequest(Batch batch, String requestHash) {
        if (!batch.requestHash.equals(requestHash)) {
            throw new AppException(409, "该执行请求凭据已用于另一批内容，请重新发起");
        }
    }

    private TestPlan requirePlan(String workspaceId, String planId) {
        TestPlan plan = planMapper.selectById(planId);
        if (plan == null || !workspaceId.equals(plan.getWorkspaceId())) {
            throw AppException.notFound("测试计划不存在：" + planId);
        }
        return plan;
    }

    private static boolean isTerminal(String outcome) {
        return "saved".equals(outcome) || "skipped".equals(outcome) || "failed".equals(outcome);
    }

    private static PlanBatchRunResult.Item skipped(String caseId, String code, String message) {
        PlanBatchRunResult.Item item = new PlanBatchRunResult.Item();
        item.setCaseId(caseId);
        item.setOutcome("skipped");
        item.setErrorCode(code);
        item.setMessage(message);
        return item;
    }

    private static PlanBatchRunResult.Item failed(String caseId, String code, String message) {
        PlanBatchRunResult.Item item = new PlanBatchRunResult.Item();
        item.setCaseId(caseId);
        item.setOutcome("failed");
        item.setErrorCode(code);
        item.setMessage(message);
        return item;
    }

    private static PlanBatchRunResult.Item item(ResultSet rs) throws SQLException {
        PlanBatchRunResult.Item item = new PlanBatchRunResult.Item();
        item.setCaseId(rs.getString("case_id"));
        item.setOutcome(rs.getString("outcome"));
        item.setStatus(rs.getString("status"));
        item.setRunId(rs.getString("run_id"));
        item.setErrorCode(rs.getString("error_code"));
        item.setMessage(rs.getString("message"));
        return item;
    }

    private static String runStatusLabel(String status) {
        if ("passed".equals(status)) return "通过";
        if ("failed".equals(status)) return "失败";
        if ("blocked".equals(status)) return "阻塞";
        return "跳过";
    }

    static class Batch {
        final String id;
        final String requestHash;
        final boolean completed;
        PlanBatchRunResult completedResult;

        Batch(String id, String requestHash, boolean completed) {
            this.id = id;
            this.requestHash = requestHash;
            this.completed = completed;
        }
    }
}

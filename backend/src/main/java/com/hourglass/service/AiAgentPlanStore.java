package com.hourglass.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.dto.AiAssistantPlan;
import com.hourglass.dto.AiAssistantPlanStep;
import com.hourglass.dto.AiAssistantPlanStepEdit;
import com.hourglass.common.AppException;
import com.hourglass.entity.AiAgentRun;
import com.hourglass.entity.AiAgentStep;
import com.hourglass.mapper.AiAgentMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Service
public class AiAgentPlanStore {

    private final AiAgentMapper mapper;
    private final ObjectMapper om;

    public AiAgentPlanStore(AiAgentMapper mapper, ObjectMapper om) {
        this.mapper = mapper;
        this.om = om;
    }

    @Transactional
    public String create(String userId, String workspaceId, AiAssistantPlan plan, String parentRunId) {
        LocalDateTime now = LocalDateTime.now();
        AiAgentRun run = new AiAgentRun();
        run.setId(id());
        run.setWorkspaceId(workspaceId);
        run.setUserId(userId);
        run.setParentRunId(parentRunId);
        run.setRunKey(UUID.randomUUID().toString().replace("-", ""));
        run.setTitle(plan.getTitle());
        run.setSummary(plan.getSummary());
        run.setStatus("draft");
        run.setVersion(1);
        run.setCancelRequested(Boolean.FALSE);
        run.setCreatedAt(now);
        run.setUpdatedAt(now);
        mapper.insertRun(run);
        for (AiAssistantPlanStep step : plan.getSteps()) {
            insertStep(run, step, now);
        }
        return run.getId();
    }

    @Transactional
    public void insertStep(AiAgentRun run, AiAssistantPlanStep step, LocalDateTime now) {
        AiAgentStep entity = new AiAgentStep();
        entity.setId(id());
        entity.setRunId(run.getId());
        entity.setVersion(run.getVersion());
        entity.setStepNo(step.getIndex());
        entity.setAction(step.getAction());
        entity.setLabel(step.getLabel());
        entity.setStatus("pending");
        entity.setIdempotencyKey(run.getId() + ":" + run.getVersion() + ":" + step.getIndex());
        entity.setCreatedAt(now);
        entity.setUpdatedAt(now);
        try {
            entity.setStepJson(om.writeValueAsString(step));
        } catch (Exception e) {
            throw new IllegalStateException("计划步骤序列化失败", e);
        }
        mapper.insertStep(entity);
    }

    @Transactional
    public AiAssistantPlan revise(String runId, AiAssistantPlan plan, String feedback) {
        AiAgentRun run = mapper.selectRunForUpdate(runId);
        if (run == null) {
            throw AppException.notFound("计划不存在");
        }
        if (!"failed".equals(run.getStatus())) {
            throw new AppException(409, "只有失败计划可以改版后重试");
        }
        LocalDateTime now = LocalDateTime.now();
        int version = run.getVersion() + 1;
        for (AiAgentStep old : mapper.selectSteps(runId, run.getVersion())) {
            if (!"ok".equals(old.getStatus())) {
                continue;
            }
            AiAgentStep copy = new AiAgentStep();
            org.springframework.beans.BeanUtils.copyProperties(old, copy);
            copy.setId(id());
            copy.setVersion(version);
            copy.setIdempotencyKey(runId + ":" + version + ":" + old.getStepNo());
            copy.setCreatedAt(now);
            copy.setUpdatedAt(now);
            mapper.insertStep(copy);
        }
        run.setVersion(version);
        run.setTitle(plan.getTitle());
        run.setSummary(plan.getSummary());
        run.setStatus("draft");
        run.setLastError(null);
        run.setSkipJson(null);
        run.setEditsJson(null);
        run.setCancelRequested(Boolean.FALSE);
        run.setFinishedAt(null);
        run.setUpdatedAt(now);
        mapper.updateRun(run);
        mapper.resetCancellation(runId);
        List<AiAgentStep> previous = mapper.selectSteps(runId, version - 1);
        for (AiAssistantPlanStep step : plan.getSteps()) {
            boolean succeeded = false;
            for (AiAgentStep old : previous) {
                if (old.getStepNo() == step.getIndex() && "ok".equals(old.getStatus())) {
                    succeeded = true;
                    break;
                }
            }
            if (!succeeded) {
                insertStep(run, step, now);
            }
        }
        return plan;
    }

    public AiAgentRun get(String id) {
        return mapper.selectRun(id);
    }

    public List<AiAgentStep> steps(String runId, int version) {
        return mapper.selectSteps(runId, version);
    }

    public AiAssistantPlanStep parseStep(AiAgentStep row) {
        try {
            return om.readValue(row.getStepJson(), AiAssistantPlanStep.class);
        } catch (Exception e) {
            throw new IllegalStateException("计划步骤读取失败", e);
        }
    }

    @Transactional
    public void saveConfirmInput(String runId, List<Integer> skip, List<AiAssistantPlanStepEdit> edits) {
        AiAgentRun run = mapper.selectRunForUpdate(runId);
        if (run == null) {
            throw AppException.notFound("计划不存在");
        }
        if ("running".equals(run.getStatus())) {
            throw new AppException(409, "计划正在执行，请稍后查看进度");
        }
        if ("completed".equals(run.getStatus()) || "canceled".equals(run.getStatus())) {
            throw new AppException(400,"计划已结束，不能重复执行");
        }
        writeConfirmInput(run, skip, edits);
        mapper.updateRun(run);
    }

    @Transactional
    public boolean saveAndClaim(String userId, String workspaceId, String runId, String owner,
                                List<Integer> skip, List<AiAssistantPlanStepEdit> edits, int leaseSeconds) {
        AiAgentRun run = mapper.selectRunForUpdate(runId);
        if (run == null || !workspaceId.equals(run.getWorkspaceId()) || !userId.equals(run.getUserId())) {
            throw AppException.notFound("计划不存在");
        }
        if ("running".equals(run.getStatus())) {
            throw new AppException(409, "计划正在执行，请稍后查看进度");
        }
        if ("completed".equals(run.getStatus()) || "canceled".equals(run.getStatus())) {
            throw AppException.badRequest("计划已结束，不能重复执行");
        }
        writeConfirmInput(run, skip, edits);
        mapper.updateRun(run);
        LocalDateTime now = LocalDateTime.now();
        return mapper.claimRun(runId, owner, now, now.plusSeconds(leaseSeconds)) == 1;
    }

    public void defer(String runId) {
        mapper.deferRun(runId, LocalDateTime.now());
    }

    @Transactional
    public void queue(String runId, String userId, String workspaceId, List<Integer> skip,
                      List<AiAssistantPlanStepEdit> edits) {
        AiAgentRun run = mapper.selectRunForUpdate(runId);
        if (run == null || !workspaceId.equals(run.getWorkspaceId()) || !userId.equals(run.getUserId())) {
            throw AppException.notFound("计划不存在");
        }
        if ("running".equals(run.getStatus())) {
            throw new AppException(409, "计划正在执行，不能重新排队");
        }
        if ("completed".equals(run.getStatus()) || "canceled".equals(run.getStatus())
                || Boolean.TRUE.equals(run.getCancelRequested())) {
            throw AppException.badRequest("计划已结束或已请求取消，不能排队");
        }
        writeConfirmInput(run, skip, edits);
        run.setStatus("queued");
        run.setLastError(null);
        run.setFinishedAt(null);
        run.setUpdatedAt(LocalDateTime.now());
        mapper.updateRun(run);
    }

    private void writeConfirmInput(AiAgentRun run, List<Integer> skip, List<AiAssistantPlanStepEdit> edits) {
        try {
            run.setSkipJson(skip == null ? null : om.writeValueAsString(skip));
            run.setEditsJson(edits == null ? null : om.writeValueAsString(edits));
        } catch (Exception e) {
            throw new IllegalStateException("确认参数序列化失败", e);
        }
        run.setUpdatedAt(LocalDateTime.now());
    }

    public List<Integer> readSkip(AiAgentRun run) {
        if (run.getSkipJson() == null || run.getSkipJson().trim().isEmpty()) {
            return new ArrayList<Integer>();
        }
        try {
            return om.readValue(run.getSkipJson(), new TypeReference<List<Integer>>() { });
        } catch (Exception e) {
            throw new IllegalStateException("确认参数读取失败", e);
        }
    }

    public List<AiAssistantPlanStepEdit> readEdits(AiAgentRun run) {
        if (run.getEditsJson() == null || run.getEditsJson().trim().isEmpty()) {
            return new ArrayList<AiAssistantPlanStepEdit>();
        }
        try {
            return om.readValue(run.getEditsJson(), new TypeReference<List<AiAssistantPlanStepEdit>>() { });
        } catch (Exception e) {
            throw new IllegalStateException("确认参数读取失败", e);
        }
    }

    public boolean claim(String runId, String owner, int leaseSeconds) {
        LocalDateTime now = LocalDateTime.now();
        return mapper.claimRun(runId, owner, now, now.plusSeconds(leaseSeconds)) == 1;
    }

    public boolean renew(String runId, String owner, int leaseSeconds) {
        LocalDateTime now = LocalDateTime.now();
        return mapper.renewRun(runId, owner, now, now.plusSeconds(leaseSeconds)) == 1;
    }

    public boolean finish(String runId, String owner, String status, String lastError) {
        return mapper.finishRun(runId, owner, status, lastError, LocalDateTime.now()) == 1;
    }

    public void fail(String runId, String lastError) {
        mapper.failRun(runId, lastError, LocalDateTime.now());
    }

    public void release(String runId, String owner) {
        mapper.releaseRun(runId, owner);
    }

    @Transactional
    public AiAgentRun requestCancel(String runId) {
        AiAgentRun run = mapper.selectRunForUpdate(runId);
        if (run == null) {
            throw AppException.notFound("计划不存在");
        }
        if ("completed".equals(run.getStatus()) || "canceled".equals(run.getStatus())) {
            throw AppException.badRequest("计划已结束，不能取消");
        }
        mapper.requestCancel(runId);
        if (!"running".equals(run.getStatus())) {
            run.setStatus("canceled");
            run.setFinishedAt(LocalDateTime.now());
            run.setUpdatedAt(LocalDateTime.now());
            mapper.updateRun(run);
        }
        return mapper.selectRun(runId);
    }

    public List<AiAgentRun> resumable(int limit) {
        return mapper.selectResumable(LocalDateTime.now(), limit);
    }

    public List<AiAgentRun> recentRuns(String workspaceId, String userId, int limit) {
        return mapper.selectRecentRuns(workspaceId, userId, limit);
    }

    public int countRecentRuns(String workspaceId, String userId) {
        return mapper.countRecentRuns(workspaceId, userId);
    }

    public List<AiAgentRun> recentRunsPage(String workspaceId, String userId, int offset, int limit) {
        return mapper.selectRecentRunsPage(workspaceId, userId, offset, limit);
    }

    public int purgeBefore(LocalDateTime cutoff, int limit) {
        return mapper.deleteOldRuns(cutoff, limit);
    }

    public AiAgentStep lockStep(String runId, int version, int stepNo) {
        return mapper.selectStepForUpdate(runId, version, stepNo);
    }

    public void updateStep(AiAgentStep step, String owner) {
        step.setUpdatedAt(LocalDateTime.now());
        if (mapper.updateStep(step, owner) != 1) {
            throw new AppException(409, "计划执行租约已失效，请刷新后查看进度");
        }
    }

    public void updateRun(AiAgentRun run) {
        run.setUpdatedAt(LocalDateTime.now());
        mapper.updateRun(run);
    }

    private static String id() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 32);
    }
}

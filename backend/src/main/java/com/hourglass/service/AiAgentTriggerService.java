package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Paging;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.AiAssistantPlanConfirmRequest;
import com.hourglass.dto.AiAssistantPlanConfirmResponse;
import com.hourglass.dto.AiAssistantRequest;
import com.hourglass.dto.AiAssistantResponse;
import com.hourglass.entity.AiAgentRun;
import com.hourglass.entity.AiAgentTrigger;
import com.hourglass.mapper.AiAgentMapper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

@Service
public class AiAgentTriggerService {

    private static final long LEASE_SECONDS = 1800;

    /** 支持的事件触发器类型：业务事件 + 阶段 2 派生的截止/阻塞/评审/缺陷密度/版本就绪事件 */
    public static final java.util.Set<String> EVENT_TYPES = new java.util.HashSet<String>(java.util.Arrays.asList(
            "demand.changed", "task.changed", "version.published", "test.failed",
            "task.overdue", "task.blocked", "demand.review_stale",
            "defect.density_up", "version.readiness_changed"));

    /** 由后台按项目定时扫描派生的信号事件，必须指定项目范围，否则无法判断扫描对象 */
    public static final java.util.Set<String> DERIVED_EVENTS = new java.util.HashSet<String>(java.util.Arrays.asList(
            "task.overdue", "task.blocked", "demand.review_stale",
            "defect.density_up", "version.readiness_changed"));

    private final AiAgentMapper mapper;
    private final AiAssistantService assistant;
    private final AiAgentGovernanceService governance;
    private final ProjectAccessService projectAccess;

    public AiAgentTriggerService(AiAgentMapper mapper, AiAssistantService assistant,
                                 AiAgentGovernanceService governance, ProjectAccessService projectAccess) {
        this.mapper = mapper;
        this.assistant = assistant;
        this.governance = governance;
        this.projectAccess = projectAccess;
    }

    public List<AiAgentTrigger> list(String userId, String workspaceId) {
        return mapper.selectTriggers(workspaceId, userId);
    }

    public PageResult<AiAgentTrigger> listPage(String userId, String workspaceId,
                                               Integer offset, Integer limit) {
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        int total = mapper.countTriggers(workspaceId, userId);
        List<AiAgentTrigger> rows = total == 0 || off >= total
                ? java.util.Collections.<AiAgentTrigger>emptyList()
                : mapper.selectTriggersPage(workspaceId, userId, off, lim);
        return PageResult.of(rows, total, off, lim);
    }

    public AiAgentTrigger save(String userId, String workspaceId, AiAgentTrigger input) {
        if (input.getName() == null || input.getName().trim().isEmpty() || input.getName().length() > 80) {
            throw AppException.badRequest("触发器名称不合法");
        }
        if (input.getPrompt() == null || input.getPrompt().trim().isEmpty() || input.getPrompt().length() > 2000) {
            throw AppException.badRequest("触发提示词不合法");
        }
        if (!"schedule".equals(input.getTriggerType()) && !"event".equals(input.getTriggerType())) {
            throw AppException.badRequest("触发类型不合法");
        }
        if ("schedule".equals(input.getTriggerType()) && !validCron(input.getScheduleCron())) {
            throw AppException.badRequest("请填写五段 Cron 表达式");
        }
        if ("event".equals(input.getTriggerType()) && !EVENT_TYPES.contains(input.getEventType())) {
            throw AppException.badRequest("事件类型不合法");
        }
        if ("event".equals(input.getTriggerType()) && DERIVED_EVENTS.contains(input.getEventType())
                && (input.getProjectId() == null || input.getProjectId().trim().isEmpty())) {
            throw AppException.badRequest("派生事件触发器需要指定项目");
        }
        if (input.getProjectId() != null && !input.getProjectId().trim().isEmpty()
                && !projectAccess.canView(workspaceId, userId, input.getProjectId().trim())) {
            throw AppException.notFound("项目不存在或你没有访问权限");
        }
        AiAgentTrigger trigger = new AiAgentTrigger();
        org.springframework.beans.BeanUtils.copyProperties(input, trigger);
        if (input.getId() != null) {
            AiAgentTrigger existing = mapper.selectTrigger(input.getId());
            if (existing == null || !workspaceId.equals(existing.getWorkspaceId())
                    || !userId.equals(existing.getOwnerUserId())) {
                throw AppException.notFound("触发器不存在");
            }
            trigger.setCreatedAt(existing.getCreatedAt());
            trigger.setConfigVersion((existing.getConfigVersion() == null ? 1 : existing.getConfigVersion()) + 1);
        } else {
            trigger.setCreatedAt(LocalDateTime.now());
            trigger.setConfigVersion(1);
        }
        trigger.setId(input.getId() == null ? UUID.randomUUID().toString().replace("-", "").substring(0, 32) : input.getId());
        trigger.setWorkspaceId(workspaceId);
        trigger.setOwnerUserId(userId);
        trigger.setTriggerKey(input.getId() == null ? UUID.randomUUID().toString().replace("-", "") : input.getId());
        trigger.setEnabled(input.getEnabled() == null || input.getEnabled());
        trigger.setUpdatedAt(LocalDateTime.now());
        trigger.setNextRunAt("schedule".equals(trigger.getTriggerType()) ? nextRun(trigger.getScheduleCron(), LocalDateTime.now()) : null);
        trigger.setLockedBy(null);
        trigger.setLockedUntil(null);
        mapper.upsertTrigger(trigger);
        return trigger;
    }

    public void delete(String userId, String workspaceId, String id) {
        AiAgentTrigger trigger = mapper.selectTrigger(id);
        if (trigger == null || !workspaceId.equals(trigger.getWorkspaceId()) || !userId.equals(trigger.getOwnerUserId())) {
            throw AppException.notFound("触发器不存在");
        }
        mapper.deleteTrigger(id);
    }

    @Scheduled(fixedDelayString = "${app.assistant.trigger-poll-ms:30000}")
    public void runDue() {
        LocalDateTime now = LocalDateTime.now();
        for (AiAgentTrigger trigger : mapper.selectDueScheduleTriggers(now, 10)) {
            if (trigger.getProjectId() != null && !trigger.getProjectId().trim().isEmpty()
                    && !projectAccess.canView(trigger.getWorkspaceId(), trigger.getOwnerUserId(), trigger.getProjectId())) continue;
            String owner = UUID.randomUUID().toString().replace("-", "");
            if (mapper.claimScheduleTrigger(trigger.getId(), owner, trigger.getConfigVersion(), now, now.plusSeconds(LEASE_SECONDS)) != 1) {
                continue;
            }
            try {
                governance.assertRunnable(trigger.getWorkspaceId());
                assertCurrent(trigger, owner);
                governance.assertBudget(trigger.getWorkspaceId());
                AiAssistantResponse response = assistant.chat(trigger.getOwnerUserId(), trigger.getWorkspaceId(),
                        trigger.getWorkspaceId(), request(trigger), null, () -> assertCurrent(trigger, owner));
                String result = executeResponse(trigger, response, owner);
                LocalDateTime finished = LocalDateTime.now();
                mapper.touchTrigger(trigger.getId(), owner, finished, nextRun(trigger.getScheduleCron(), finished), result);
            } catch (RuntimeException e) {
                LocalDateTime finished = LocalDateTime.now();
                mapper.touchTrigger(trigger.getId(), owner, finished, nextRun(trigger.getScheduleCron(), finished), "失败：" + e.getMessage());
            }
        }
    }

    private static final ThreadLocal<Boolean> AI_ACTION = new ThreadLocal<Boolean>();

    public static boolean isAiAction() {
        return Boolean.TRUE.equals(AI_ACTION.get());
    }

    public static <T> T runIsolated(Supplier<T> action) {
        AI_ACTION.set(Boolean.TRUE);
        try {
            return action.get();
        } finally {
            AI_ACTION.remove();
        }
    }

    @org.springframework.transaction.event.TransactionalEventListener(phase = org.springframework.transaction.event.TransactionPhase.AFTER_COMMIT)
    @org.springframework.scheduling.annotation.Async
    public void onEvent(com.hourglass.service.AiAgentBusinessEvent event) {
        onEvent(event.getWorkspaceId(), event.getType(), event.getProjectId());
    }

    public void onEvent(String workspaceId, String eventType) {
        onEvent(workspaceId, eventType, null);
    }

    public void onEvent(String workspaceId, String eventType, String projectId) {
        LocalDateTime now = LocalDateTime.now();
        for (AiAgentTrigger trigger : mapper.selectEventTriggers(workspaceId, eventType, projectId)) {
            if (!canUseProject(trigger, projectId)) continue;
            String owner = UUID.randomUUID().toString().replace("-", "");
            if (mapper.claimEventTrigger(trigger.getId(), workspaceId, eventType, projectId, trigger.getConfigVersion(), owner,
                    now, now.plusSeconds(LEASE_SECONDS)) != 1) {
                continue;
            }
            try {
                governance.assertRunnable(workspaceId);
                assertCurrent(trigger, owner);
                governance.assertBudget(workspaceId);
                AiAssistantResponse response = assistant.chat(trigger.getOwnerUserId(), trigger.getWorkspaceId(),
                        trigger.getWorkspaceId(), request(trigger), null, () -> assertCurrent(trigger, owner));
                String result = executeResponse(trigger, response, owner);
                LocalDateTime finished = LocalDateTime.now();
                mapper.touchTrigger(trigger.getId(), owner, finished, null, result);
            } catch (RuntimeException e) {
                LocalDateTime finished = LocalDateTime.now();
                mapper.touchTrigger(trigger.getId(), owner, finished, null, "失败：" + e.getMessage());
            }
        }
    }

    private boolean canUseProject(AiAgentTrigger trigger, String projectId) {
        if (trigger.getProjectId() != null && !trigger.getProjectId().trim().isEmpty()) {
            return projectId != null && trigger.getProjectId().equals(projectId)
                    && projectAccess.canView(trigger.getWorkspaceId(), trigger.getOwnerUserId(), projectId);
        }
        return projectId != null && !projectId.trim().isEmpty()
                && projectAccess.canView(trigger.getWorkspaceId(), trigger.getOwnerUserId(), projectId);
    }

    private void assertCurrent(AiAgentTrigger trigger, String owner) {
        AiAgentTrigger current = mapper.selectTrigger(trigger.getId());
        if (current == null || !Boolean.TRUE.equals(current.getEnabled())
                || !java.util.Objects.equals(current.getConfigVersion(), trigger.getConfigVersion())
                || !owner.equals(current.getLockedBy()) || current.getLockedUntil() == null
                || !current.getLockedUntil().isAfter(LocalDateTime.now())) {
            throw new AppException(409, "触发器已停用、已修改或执行租约已失效，本次不再写入");
        }
        if (current.getProjectId() != null && !current.getProjectId().trim().isEmpty()
                && !projectAccess.canView(current.getWorkspaceId(), current.getOwnerUserId(), current.getProjectId())) {
            throw AppException.notFound("项目不存在或你没有访问权限");
        }
    }

    private String executeResponse(AiAgentTrigger trigger, AiAssistantResponse response, String owner) {
        assertCurrent(trigger, owner);
        if (response.getPlan() != null && response.getRequestId() != null) {
            AiAssistantPlanConfirmRequest confirm = new AiAssistantPlanConfirmRequest();
            confirm.setRequestId(response.getRequestId());
            confirm.setBackground(true);
            AiAssistantPlanConfirmResponse result = assistant.confirmPlan(trigger.getOwnerUserId(),
                    trigger.getWorkspaceId(), confirm, null);
            return "failed".equals(result.getStatus()) ? "执行失败" : "已完成";
        }
        if (response.getDraft() != null && response.getRequestId() != null) {
            if (response.getMissing() != null && !response.getMissing().isEmpty()) {
                return "待补充信息";
            }
            try {
                assistant.confirmAuto(trigger.getOwnerUserId(), trigger.getWorkspaceId(), response.getRequestId());                return "已自动执行";
            } catch (AppException e) {
                if (e.getCode() == 403) {
                    return "等待自动执行授权";
                }
                throw e;
            }
        }
        return "已完成";
    }

    private static AiAssistantRequest request(AiAgentTrigger trigger) {
        AiAssistantRequest req = new AiAssistantRequest();
        com.hourglass.dto.AiAssistantMessage message = new com.hourglass.dto.AiAssistantMessage();
        message.setRole("user");
        message.setContent(trigger.getPrompt());
        req.getMessages().add(message);
        if (trigger.getProjectId() != null && !trigger.getProjectId().trim().isEmpty()) {
            com.hourglass.dto.AiAssistantContext context = new com.hourglass.dto.AiAssistantContext();
            context.setProjectId(trigger.getProjectId());
            req.setContext(context);
        }
        return req;
    }

    private static boolean validCron(String cron) {
        if (cron == null) {
            return false;
        }
        try {
            nextRun(cron, LocalDateTime.now());
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }

    private static LocalDateTime nextRun(String cron, LocalDateTime now) {
        String[] parts = cron.trim().split("\\s+");
        if (parts.length != 5 && parts.length != 6) {
            throw AppException.badRequest("请填写五段或六段 Cron 表达式");
        }
        String expression = parts.length == 5 ? "0 " + cron.trim() : cron.trim();
        try {
            return org.springframework.scheduling.support.CronExpression.parse(expression).next(now);
        } catch (IllegalArgumentException e) {
            throw AppException.badRequest("Cron 表达式不合法");
        }
    }
}

package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.AiUsage;
import com.hourglass.entity.AiAgentGrant;
import com.hourglass.entity.AiAgentPolicy;
import com.hourglass.entity.AiAgentPreference;
import com.hourglass.mapper.AiAgentMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Service
public class AiAgentGovernanceService {

    /** 可由治理授权的动作：写动作来自工具注册表，另加只读 query；新增写动作自动纳入 */
    private static final Set<String> ACTIONS = buildActions();

    private static Set<String> buildActions() {
        Set<String> actions = new HashSet<String>(AiToolRegistry.autoActions());
        actions.add("query");
        return actions;
    }

    private final AiAgentMapper mapper;
    private final AiUsageService usageService;
    private final ProjectAccessService projectAccess;

    public AiAgentGovernanceService(AiAgentMapper mapper, AiUsageService usageService,
                                    ProjectAccessService projectAccess) {
        this.mapper = mapper;
        this.usageService = usageService;
        this.projectAccess = projectAccess;
    }

    public AiAgentPolicy policy(String workspaceId) {
        AiAgentPolicy policy = mapper.selectPolicy(workspaceId);
        if (policy == null) {
            policy = new AiAgentPolicy();
            policy.setWorkspaceId(workspaceId);
            policy.setKillSwitch(Boolean.FALSE);
            policy.setDailyCallBudget(100);
            policy.setDailyTokenBudget(200000);
            policy.setUpdatedAt(LocalDateTime.now());
        }
        return policy;
    }

    private static final long COMPLETION_TOKEN_HEADROOM = 8192L;

    public static class Reservation {
        final String workspaceId;
        final java.time.LocalDate day;
        final long tokens;
        final java.util.concurrent.atomic.AtomicBoolean settled =
                new java.util.concurrent.atomic.AtomicBoolean();

        Reservation(String workspaceId, java.time.LocalDate day, long tokens) {
            this.workspaceId = workspaceId;
            this.day = day;
            this.tokens = tokens;
        }
    }

    public Map<String, Object> view(String userId, String workspaceId) {
        AiAgentPolicy policy = policy(workspaceId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("policy", policy);
        out.put("grants", mapper.selectGrants(workspaceId, userId));
        out.put("preferences", preferences(userId, workspaceId));
        out.put("canManagePolicy", ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId)));
        out.put("usedCallsToday", usageService.allCallsToday(workspaceId) + reservedCallsToday(policy));
        out.put("usedTokensToday", usageService.tokensToday(workspaceId) + reservedTokensToday(policy));
        return out;
    }

    public void assertRunnable(String workspaceId) {
        AiAgentPolicy policy = policy(workspaceId);
        if (Boolean.TRUE.equals(policy.getKillSwitch())) {
            throw new AppException(423, "AI 助手已被空间管理员暂停，请稍后再试");
        }
    }

    public void assertBudget(String workspaceId) {
        AiAgentPolicy policy = policy(workspaceId);
        int calls = usageService.allCallsToday(workspaceId) + reservedCallsToday(policy);
        if (policy.getDailyCallBudget() != null && policy.getDailyCallBudget() > 0 && calls >= policy.getDailyCallBudget()) {
            throw new AppException(429, "今日 AI 调用预算已用完，请明天再试或联系空间管理员调整");
        }
        long tokens = usageService.tokensToday(workspaceId) + reservedTokensToday(policy);
        if (policy.getDailyTokenBudget() != null && policy.getDailyTokenBudget() > 0 && tokens >= policy.getDailyTokenBudget()) {
            throw new AppException(429, "今日 AI token 预算已用完，请明天再试或联系空间管理员调整");
        }
    }

    public Reservation reserveCall(String workspaceId) {
        return reserveCall(workspaceId, 0);
    }

    public Reservation reserveCall(String workspaceId, long requestTokens) {
        mapper.ensurePolicy(workspaceId, LocalDateTime.now());
        java.time.LocalDate day = java.time.LocalDate.now();
        long tokens = Math.max(0, requestTokens) + COMPLETION_TOKEN_HEADROOM;
        if (mapper.reserveCall(workspaceId, day, LocalDateTime.now(), tokens) != 1) {
            throw new AppException(429, "今日 AI 调用或 token 预算已用完，请明天再试或联系空间管理员调整");
        }
        return new Reservation(workspaceId, day, tokens);
    }

    public void completeCall(Reservation reservation, String intent, AiUsage usage, boolean success, long elapsedMs) {
        if (reservation == null || !reservation.settled.compareAndSet(false, true)) return;
        long actual = usage == null ? 0 : (long) usage.getPromptTokens() + usage.getCompletionTokens();
        boolean recorded = usageService.record(reservation.workspaceId, reservation.day, intent, usage, success, elapsedMs);
        long keepTokens = recorded ? Math.max(0, actual - reservation.tokens) : actual;
        int keepCalls = recorded ? 0 : 1;
        mapper.settleCall(reservation.workspaceId, reservation.day, reservation.tokens,
                keepCalls, keepTokens, LocalDateTime.now());
    }

    private static int reservedCallsToday(AiAgentPolicy policy) {
        return policy != null && java.time.LocalDate.now().equals(policy.getReservationDay())
                && policy.getReservedCalls() != null ? policy.getReservedCalls() : 0;
    }

    private static long reservedTokensToday(AiAgentPolicy policy) {
        return policy != null && java.time.LocalDate.now().equals(policy.getReservationDay())
                && policy.getReservedTokens() != null ? policy.getReservedTokens() : 0L;
    }

    public boolean autoApproved(String userId, String workspaceId, String action, String projectId) {
        if ("query".equals(action)) {
            return true;
        }
        List<AiAgentGrant> grants = mapper.selectGrants(workspaceId, userId);
        for (AiAgentGrant grant : grants) {
            if (!Boolean.TRUE.equals(grant.getEnabled()) || !action.equals(grant.getAction())
                    || !"auto".equals(grant.getMode())) {
                continue;
            }
            if (grant.getProjectId() == null || grant.getProjectId().isEmpty() || grant.getProjectId().equals(projectId)) {
                return true;
            }
        }
        return false;
    }

    public void assertAutoAllowed(String userId, String workspaceId, String action, String projectId) {
        if (!autoApproved(userId, workspaceId, action, projectId)) {
            throw new AppException(403, "该动作尚未获得自动执行授权，请先由用户确认或在 AI 设置中授权");
        }
    }

    public AiAgentPolicy savePolicy(String userId, String workspaceId, boolean killSwitch,
                                    int dailyCallBudget, int dailyTokenBudget) {
        if (!ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId))) {
            throw new AppException(403, "只有空间主或管理员可以调整 AI 预算与紧急停止开关");
        }
        AiAgentPolicy policy = new AiAgentPolicy();
        policy.setWorkspaceId(workspaceId);
        policy.setKillSwitch(killSwitch);
        policy.setDailyCallBudget(Math.max(0, dailyCallBudget));
        policy.setDailyTokenBudget(Math.max(0, dailyTokenBudget));
        policy.setUpdatedBy(userId);
        policy.setUpdatedAt(LocalDateTime.now());
        mapper.upsertPolicy(policy);
        return policy(workspaceId);
    }

    public AiAgentGrant saveGrant(String userId, String workspaceId, String action, String projectId, String mode) {
        if (!ACTIONS.contains(action)) {
            throw AppException.badRequest("AI 动作不合法");
        }
        if (!"confirm".equals(mode) && !"auto".equals(mode)) {
            throw AppException.badRequest("授权模式不合法");
        }
        String project = projectId == null ? "" : projectId.trim();
        if (!project.isEmpty() && !projectAccess.canView(workspaceId, userId, project)) {
            throw AppException.notFound("项目不存在或你没有访问权限");
        }
        AiAgentGrant grant = new AiAgentGrant();
        grant.setId(UUID.randomUUID().toString().replace("-", "").substring(0, 32));
        grant.setWorkspaceId(workspaceId);
        grant.setUserId(userId);
        grant.setAction(action);
        grant.setProjectId(project);
        grant.setMode(mode);
        grant.setEnabled(Boolean.TRUE);
        grant.setCreatedAt(LocalDateTime.now());
        grant.setUpdatedAt(LocalDateTime.now());
        mapper.upsertGrant(grant);
        return grant;
    }

    public void deleteGrant(String userId, String workspaceId, String action, String projectId) {
        mapper.deleteGrant(workspaceId, userId, action, projectId == null ? "" : projectId);
    }

    public Map<String, String> preferences(String userId, String workspaceId) {
        Map<String, String> out = new LinkedHashMap<String, String>();
        for (AiAgentPreference pref : mapper.selectPreferences(workspaceId, userId)) {
            out.put(pref.getPrefKey(), pref.getPrefValue());
        }
        return out;
    }

    public void savePreference(String userId, String workspaceId, String key, String value) {
        if (key == null || key.trim().isEmpty() || key.length() > 64) {
            throw AppException.badRequest("偏好键不合法");
        }
        AiAgentPreference pref = new AiAgentPreference();
        pref.setWorkspaceId(workspaceId);
        pref.setUserId(userId);
        pref.setPrefKey(key.trim());
        pref.setPrefValue(value == null ? "" : value.trim());
        if (pref.getPrefValue().length() > 1000) {
            throw AppException.badRequest("偏好值不能超过 1000 字");
        }
        pref.setUpdatedAt(LocalDateTime.now());
        mapper.upsertPreference(pref);
    }

    public void deletePreference(String userId, String workspaceId, String key) {
        String k = key == null ? "" : key.trim();
        if (k.isEmpty() || k.length() > 64) {
            throw AppException.badRequest("偏好键不合法");
        }
        mapper.deletePreference(workspaceId, userId, k);
    }
}

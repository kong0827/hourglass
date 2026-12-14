package com.hourglass.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.dto.GovernanceScanState;
import com.hourglass.entity.Workspace;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.GovernanceMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.DayOfWeek;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.TemporalAdjusters;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 关联治理周扫：纯 SQL 统计三类缺口，每周一 09:00 通知空间主与管理员，不写业务数据。
 *
 * <p>next_at 为空只排期不扫描，避免升级后给所有空间补发历史通知；
 * 扫描前用短租约占位，进程中断后十分钟内可重试。个人空间不推送通知。
 */
@Service
public class GovernanceScanService {

    private static final Logger log = LoggerFactory.getLogger(GovernanceScanService.class);
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final int SCAN_BATCH = 5;
    private static final long LEASE_MINUTES = 10;

    private final WorkspaceMapper workspaceMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final GovernanceMapper governanceMapper;
    private final WorkspaceService workspaceService;
    private final AppNotificationService inApp;
    private final ObjectMapper om = new ObjectMapper();

    public GovernanceScanService(WorkspaceMapper workspaceMapper, WorkspaceMemberMapper memberMapper,
                                 GovernanceMapper governanceMapper, WorkspaceService workspaceService,
                                 AppNotificationService inApp) {
        this.workspaceMapper = workspaceMapper;
        this.memberMapper = memberMapper;
        this.governanceMapper = governanceMapper;
        this.workspaceService = workspaceService;
        this.inApp = inApp;
    }

    public GovernanceScanState state(String userId, String workspaceId) {
        Workspace ws = workspaceMapper.selectById(workspaceId);
        if (ws == null) {
            return new GovernanceScanState();
        }
        Workspace member = workspaceService.requireMember(userId, workspaceId);
        boolean canManage = "owner".equals(member.getMyRole()) || "admin".equals(member.getMyRole());
        GovernanceScanState out = new GovernanceScanState();
        out.setEnabled(ws.getGovScanEnabled() == null || Boolean.TRUE.equals(ws.getGovScanEnabled()));
        out.setNextRunAt(ws.getGovScanNextAt() == null ? null : ws.getGovScanNextAt().format(STAMP));
        out.setLastRunAt(ws.getGovScanLastAt() == null ? null : ws.getGovScanLastAt().format(STAMP));
        out.setCanManage(canManage);
        if (canManage) {
            out.setLastCounts(parseCounts(ws.getGovScanLastCounts()));
        }
        return out;
    }

    /** 空间主 / 管理员开关周扫；开启时从下一个周一 09:00 开始，关闭清空排期。 */
    public GovernanceScanState setEnabled(String userId, String workspaceId, boolean enabled) {
        workspaceService.requireManager(userId, workspaceId);
        LocalDateTime now = LocalDateTime.now();
        workspaceMapper.updateGovScan(workspaceId, enabled, enabled ? nextMonday(now) : null);
        return state(userId, workspaceId);
    }

    /** 立即扫描只刷新统计与上次扫描时间，不补发通知；排期保持开启时的下一个周一。 */
    public GovernanceScanState runNow(String userId, String workspaceId) {
        workspaceService.requireManager(userId, workspaceId);
        Workspace ws = workspaceMapper.selectById(workspaceId);
        if (ws == null) {
            return new GovernanceScanState();
        }
        LocalDateTime now = LocalDateTime.now();
        boolean enabled = ws.getGovScanEnabled() == null || Boolean.TRUE.equals(ws.getGovScanEnabled());
        Map<String, Integer> counts = counts(workspaceId);
        workspaceMapper.finishGovScan(workspaceId, now, serializeCounts(counts),
                enabled ? nextMonday(now) : null);
        return state(userId, workspaceId);
    }

    @Scheduled(fixedDelayString = "${app.governance.scan-poll-ms:60000}")
    public void runDue() {
        LocalDateTime now = LocalDateTime.now();
        for (String id : workspaceMapper.selectDueGovScans(now, SCAN_BATCH)) {
            try {
                Workspace ws = workspaceMapper.selectById(id);
                if (ws == null || !Boolean.TRUE.equals(ws.getGovScanEnabled())) {
                    continue;
                }
                if (ws.getGovScanNextAt() == null) {
                    workspaceMapper.claimGovScan(id, now, nextMonday(now));
                    continue;
                }
                if (workspaceMapper.claimGovScan(id, now, now.plusMinutes(LEASE_MINUTES)) != 1) {
                    continue;
                }
                Map<String, Integer> counts = counts(id);
                workspaceMapper.finishGovScan(id, now, serializeCounts(counts), nextMonday(now));
                notifyManagers(ws, counts);
            } catch (RuntimeException e) {
                log.warn("关联治理周扫失败（不影响其他空间）：workspace={} {}", id, e.getMessage());
            }
        }
    }

    private Map<String, Integer> counts(String workspaceId) {
        Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
        counts.put(GovernanceService.KIND_TASK_UNLINKED,
                governanceMapper.countUnlinkedTasks(workspaceId, null, null, null, false));
        counts.put(GovernanceService.KIND_DEMAND_NO_TASK,
                governanceMapper.countDemandsWithoutTask(workspaceId, null, null, null, false));
        counts.put(GovernanceService.KIND_DEMAND_NO_DOC,
                governanceMapper.countDemandsWithoutDoc(workspaceId, null, null, null, false));
        return counts;
    }

    private void notifyManagers(Workspace ws, Map<String, Integer> counts) {
        int total = total(counts);
        if (total <= 0 || "personal".equals(ws.getType())) {
            return;
        }
        String title = "本周关联治理：" + total + " 项待处理";
        String body = summary(counts) + "；打开「设置 · 关联治理」可确认归属或忽略。";
        List<WorkspaceMember> members = memberMapper.selectByWorkspace(ws.getId());
        for (WorkspaceMember m : members) {
            if (!"owner".equals(m.getRole()) && !"admin".equals(m.getRole())) {
                continue;
            }
            inApp.pushImmediate(m.getUserId(), ws.getId(), "governance_scan", title, body,
                    null, "governance", ws.getId());
        }
    }

    private static String summary(Map<String, Integer> counts) {
        StringBuilder sb = new StringBuilder();
        append(sb, counts, GovernanceService.KIND_TASK_UNLINKED, "个工作项未关联需求");
        append(sb, counts, GovernanceService.KIND_DEMAND_NO_TASK, "个需求无工作项");
        append(sb, counts, GovernanceService.KIND_DEMAND_NO_DOC, "个需求无文档");
        return sb.toString();
    }

    private static void append(StringBuilder sb, Map<String, Integer> counts, String kind, String label) {
        int n = counts.get(kind) == null ? 0 : counts.get(kind);
        if (n <= 0) {
            return;
        }
        if (sb.length() > 0) {
            sb.append("、");
        }
        sb.append(n).append(label);
    }

    private static int total(Map<String, Integer> counts) {
        int total = 0;
        for (Integer v : counts.values()) {
            total += v == null ? 0 : v;
        }
        return total;
    }

    private String serializeCounts(Map<String, Integer> counts) {
        try {
            return om.writeValueAsString(counts);
        } catch (Exception e) {
            throw new IllegalStateException("治理统计序列化失败", e);
        }
    }

    private Map<String, Integer> parseCounts(String json) {
        if (json == null || json.trim().isEmpty()) {
            return new LinkedHashMap<String, Integer>();
        }
        try {
            Map<String, Integer> parsed = om.readValue(json, new TypeReference<Map<String, Integer>>() { });
            return parsed == null ? new LinkedHashMap<String, Integer>() : parsed;
        } catch (Exception e) {
            return new LinkedHashMap<String, Integer>();
        }
    }

    static LocalDateTime nextMonday(LocalDateTime now) {
        LocalDateTime next = now.toLocalDate().with(TemporalAdjusters.nextOrSame(DayOfWeek.MONDAY)).atTime(9, 0);
        return next.isAfter(now) ? next : next.plusWeeks(1);
    }
}

package com.hourglass.service;

import com.hourglass.common.Texts;
import com.hourglass.dto.PlanVersionRow;
import com.hourglass.entity.VersionReleasePlan;
import com.hourglass.mapper.ReleaseMapper;
import com.hourglass.mapper.ReleasePrepMapper;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * 发布计划：提醒对象 = 计划本身（与版本分开，因为一个计划可能覆盖多个项目的版本）。
 *
 * <p>收件人范围沿用发布权限：计划涉及的版本项目里至少一个可见即可被点名；
 * 标题优先用计划名，没起名时回退「版本名 + 环境」，与发布页展示口径一致。
 */
@Component
public class ReleasePlanReminderTargetProvider implements ReminderTargetProvider {

    public static final String TYPE_RELEASE_PLAN = "release_plan";

    private final ReleasePrepMapper prepMapper;
    private final ReleaseMapper releaseMapper;
    private final ProjectAccessService projectAccess;

    public ReleasePlanReminderTargetProvider(ReleasePrepMapper prepMapper, ReleaseMapper releaseMapper,
                                             ProjectAccessService projectAccess) {
        this.prepMapper = prepMapper;
        this.releaseMapper = releaseMapper;
        this.projectAccess = projectAccess;
    }

    @Override
    public String type() {
        return TYPE_RELEASE_PLAN;
    }

    @Override
    public String label() {
        return "发布计划";
    }

    @Override
    public ReminderService.Target resolve(String workspaceId, String objectId) {
        VersionReleasePlan plan = prepMapper.selectPlan(workspaceId, objectId);
        if (plan == null) {
            return null;
        }
        List<PlanVersionRow> versions = releaseMapper.selectPlanVersions(workspaceId, objectId);
        String status = plan.getStatus();
        boolean done = "completed".equals(status) || "canceled".equals(status);
        LocalDate planDate = plan.getPlannedAt() == null ? null : plan.getPlannedAt().toLocalDate();
        return new ReminderService.Target(objectId, planTitle(plan, versions),
                firstReqId(versions), planDate, null, done);
    }

    @Override
    public boolean canView(String workspaceId, String userId, ReminderService.Target target) {
        if (target == null || target.getId() == null) {
            return false;
        }
        List<PlanVersionRow> versions = releaseMapper.selectPlanVersions(workspaceId, target.getId());
        for (PlanVersionRow row : versions) {
            if (projectAccess.canView(workspaceId, userId, row.getReqId())) {
                return true;
            }
        }
        return versions.isEmpty() && projectAccess.canView(workspaceId, userId, null);
    }

    /** 计划名 → 版本名 + 环境；都没有时退回计划编号，保证提醒里总有可读标题。 */
    private static String planTitle(VersionReleasePlan plan, List<PlanVersionRow> versions) {
        String name = Texts.trimToNull(plan.getName());
        if (name != null) {
            return name;
        }
        List<String> names = new ArrayList<String>();
        for (PlanVersionRow row : versions) {
            String versionName = Texts.trimToNull(row.getVersionName());
            if (versionName != null && !names.contains(versionName)) {
                names.add(versionName);
            }
        }
        String base = names.isEmpty() ? "发布计划" : join(names);
        String env = Texts.trimToNull(plan.getEnvironment());
        return env == null ? base : base + " · " + env;
    }

    private static String join(List<String> names) {
        if (names.size() <= 2) {
            StringBuilder sb = new StringBuilder();
            for (String n : names) {
                if (sb.length() > 0) {
                    sb.append("、");
                }
                sb.append(n);
            }
            return sb.toString();
        }
        return names.get(0) + " 等 " + names.size() + " 个版本";
    }

    private static String firstReqId(List<PlanVersionRow> versions) {
        for (PlanVersionRow row : versions) {
            String reqId = Texts.trimToNull(row.getReqId());
            if (reqId != null) {
                return reqId;
            }
        }
        return null;
    }
}

package com.hourglass.service;

import com.hourglass.entity.TestPlan;
import com.hourglass.mapper.TestPlanMapper;
import org.springframework.stereotype.Component;

/** 测试计划：收件人范围 = 能查看该计划所属项目的空间成员。 */
@Component
public class TestPlanReminderTargetProvider implements ReminderTargetProvider {

    private final TestPlanMapper planMapper;
    private final ProjectAccessService projectAccess;

    public TestPlanReminderTargetProvider(TestPlanMapper planMapper, ProjectAccessService projectAccess) {
        this.planMapper = planMapper;
        this.projectAccess = projectAccess;
    }

    @Override
    public String type() {
        return "test_plan";
    }

    @Override
    public String label() {
        return "测试计划";
    }

    @Override
    public ReminderService.Target resolve(String workspaceId, String objectId) {
        TestPlan plan = planMapper.selectById(objectId);
        if (plan == null || !workspaceId.equals(plan.getWorkspaceId())) {
            return null;
        }
        return new ReminderService.Target(objectId, plan.getName(), plan.getReqId(),
                plan.getPlannedEnd(), null, "done".equals(plan.getStatus()));
    }

    @Override
    public boolean canView(String workspaceId, String userId, ReminderService.Target target) {
        return target != null && projectAccess.canView(workspaceId, userId, target.getReqId());
    }
}

package com.hourglass.service;

import com.hourglass.entity.ProjectVersion;
import com.hourglass.mapper.ProjectVersionMapper;
import org.springframework.stereotype.Component;

/**
 * 版本（发布计划的主对象）：收件人范围 = 能查看该版本主项目的空间成员。
 * 集级版本覆盖多个项目时按主项目判定，宁可少选人，不把版本标题发给看不到它的人。
 */
@Component
public class VersionReminderTargetProvider implements ReminderTargetProvider {

    private final ProjectVersionMapper versionMapper;
    private final ProjectAccessService projectAccess;

    public VersionReminderTargetProvider(ProjectVersionMapper versionMapper, ProjectAccessService projectAccess) {
        this.versionMapper = versionMapper;
        this.projectAccess = projectAccess;
    }

    @Override
    public String type() {
        return "version";
    }

    @Override
    public String label() {
        return "版本";
    }

    @Override
    public ReminderService.Target resolve(String workspaceId, String objectId) {
        ProjectVersion version = versionMapper.selectById(objectId);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            return null;
        }
        String status = version.getStatus();
        boolean done = "released".equals(status) || "closed".equals(status) || "canceled".equals(status);
        return new ReminderService.Target(objectId, version.getName(), version.getReqId(),
                version.getTargetDate(), null, done);
    }

    @Override
    public boolean canView(String workspaceId, String userId, ReminderService.Target target) {
        return target != null && projectAccess.canView(workspaceId, userId, target.getReqId());
    }
}

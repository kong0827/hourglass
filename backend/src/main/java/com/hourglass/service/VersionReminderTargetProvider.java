package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.ReminderAnchor;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.VersionComment;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.VersionCommentMapper;
import org.springframework.stereotype.Component;

/**
 * 版本（发布计划的主对象）：收件人范围 = 能查看该版本主项目的空间成员。
 * 集级版本覆盖多个项目时按主项目判定，宁可少选人，不把版本标题发给看不到它的人。
 */
@Component
public class VersionReminderTargetProvider implements ReminderTargetProvider {

    private final ProjectVersionMapper versionMapper;
    private final VersionCommentMapper versionCommentMapper;
    private final UserMapper userMapper;
    private final ProjectAccessService projectAccess;

    public VersionReminderTargetProvider(ProjectVersionMapper versionMapper, VersionCommentMapper versionCommentMapper,
                                         UserMapper userMapper, ProjectAccessService projectAccess) {
        this.versionMapper = versionMapper;
        this.versionCommentMapper = versionCommentMapper;
        this.userMapper = userMapper;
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

    /** 版本支持：版本评论（评论锚点）；正文选区与表格单元格按 P2 再接。 */
    @Override
    public ReminderAnchor normalizeAnchor(String workspaceId, String userId, String objectId, ReminderAnchor input) {
        String kind = ReminderAnchors.kindOf(input);
        if (ReminderAnchor.KIND_COMMENT.equals(kind)) {
            VersionComment comment = findComment(workspaceId, objectId, input.getRef());
            if (comment == null) {
                throw AppException.badRequest("评论不属于该对象");
            }
            return ReminderAnchors.commentAnchor(comment.getId(), comment.getContent(),
                    "版本评论", displayName(comment.getUserId()), comment.getCreatedAt());
        }
        return ReminderAnchors.unsupported(kind);
    }

    @Override
    public boolean anchorAlive(String workspaceId, String objectId, ReminderAnchor anchor) {
        if (!ReminderAnchors.isComment(anchor)) {
            return true;
        }
        return findComment(workspaceId, objectId, anchor.getRef()) != null;
    }

    private VersionComment findComment(String workspaceId, String versionId, String rawId) {
        String id = rawId == null ? null : rawId.trim();
        if (id == null || id.isEmpty() || id.length() > 32) {
            return null;
        }
        VersionComment comment = versionCommentMapper.selectById(id);
        if (comment == null || !workspaceId.equals(comment.getWorkspaceId())
                || !versionId.equals(comment.getVersionId())) {
            return null;
        }
        return comment;
    }

    private String displayName(String userId) {
        if (userId == null) {
            return null;
        }
        try {
            AppUser user = userMapper.selectById(userId);
            return user == null ? null : user.getDisplayName();
        } catch (RuntimeException e) {
            return null;
        }
    }
}

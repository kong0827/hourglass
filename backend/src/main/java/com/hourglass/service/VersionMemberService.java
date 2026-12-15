package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.common.Texts;
import com.hourglass.dto.VersionMemberView;
import com.hourglass.dto.VersionMembersResponse;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.VersionMember;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.AppNotificationMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.ReleaseMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.VersionMemberMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 版本相关人员：手动名单落 version_member，负责人与测试收件人实时派生。
 * 范围变化、发布与逾期三类事件按「相关人 ∪ 自关注人」去重后投递，支持手动提醒；
 * 关注人不进入相关人员名单，手动提醒仍只发给相关人。
 */
@Service
public class VersionMemberService {

    private static final Logger log = LoggerFactory.getLogger(VersionMemberService.class);

    private final VersionMemberMapper members;
    private final ProjectVersionMapper versions;
    private final WorkspaceMemberMapper workspaceMembers;
    private final UserMapper users;
    private final ProjectAccessService projectAccess;
    private final ReleasePermissionService permissions;
    private final NotificationEventService notifications;
    private final ReleaseMapper releases;
    private final AppNotificationMapper notificationRows;
    private final ObjectMapper json;
    private final ProjectVersionService versionService;
    private final VersionWatchService watchService;

    public VersionMemberService(VersionMemberMapper members, ProjectVersionMapper versions,
                                WorkspaceMemberMapper workspaceMembers, UserMapper users,
                                ProjectAccessService projectAccess, ReleasePermissionService permissions,
                                NotificationEventService notifications, ReleaseMapper releases,
                                AppNotificationMapper notificationRows, ObjectMapper json,
                                ProjectVersionService versionService, VersionWatchService watchService) {
        this.members = members;
        this.versions = versions;
        this.workspaceMembers = workspaceMembers;
        this.users = users;
        this.projectAccess = projectAccess;
        this.permissions = permissions;
        this.notifications = notifications;
        this.releases = releases;
        this.notificationRows = notificationRows;
        this.json = json;
        this.versionService = versionService;
        this.watchService = watchService;
    }

    public VersionMembersResponse list(String workspaceId, String versionId, String userId) {
        ProjectVersion version = requireVersion(workspaceId, versionId);
        versionService.assertViewVersion(workspaceId, userId, version);
        List<VersionMemberView> manual = members.selectManual(workspaceId, versionId);
        List<VersionMemberView> owners = members.selectOwners(workspaceId, versionId);
        List<VersionMemberView> testers = members.selectTesters(workspaceId, versionId);

        Set<String> manualIds = new LinkedHashSet<String>();
        for (VersionMemberView row : manual) {
            if (row.getUserId() != null) manualIds.add(row.getUserId());
        }
        /* 手动名单是明确添加的人，自动派生分组不再重复展示同一账号 */
        owners.removeIf(row -> row.getUserId() != null && manualIds.contains(row.getUserId()));
        testers.removeIf(row -> row.getUserId() != null && manualIds.contains(row.getUserId()));

        Set<String> unique = new LinkedHashSet<String>();
        for (VersionMemberView row : manual) unique.add(keyOf(row));
        for (VersionMemberView row : owners) unique.add(keyOf(row));
        for (VersionMemberView row : testers) unique.add(keyOf(row));

        VersionMembersResponse response = new VersionMembersResponse();
        response.setManual(manual);
        response.setOwners(owners);
        response.setTesters(testers);
        response.setTotalCount(unique.size());
        response.setCanManage(canManage(userId, workspaceId, version));
        return response;
    }

    /** 人员名单分页：手动名单/负责人/测试收件人三组同步按 offset/limit 切片，各组总数与 hasMore 独立。 */
    public VersionMembersResponse listPage(String workspaceId, String versionId, String userId,
                                           Integer offset, Integer limit) {
        ProjectVersion version = requireVersion(workspaceId, versionId);
        versionService.assertViewVersion(workspaceId, userId, version);
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        int manualTotal = members.countManual(workspaceId, versionId);
        int ownersTotal = members.countOwners(workspaceId, versionId);
        int testersTotal = members.countTesters(workspaceId, versionId);
        List<VersionMemberView> manual = safeOffset >= manualTotal
                ? new ArrayList<VersionMemberView>()
                : members.selectManualPage(workspaceId, versionId, safeOffset, safeLimit);
        List<VersionMemberView> owners = safeOffset >= ownersTotal
                ? new ArrayList<VersionMemberView>()
                : members.selectOwnersPage(workspaceId, versionId, safeOffset, safeLimit);
        List<VersionMemberView> testers = safeOffset >= testersTotal
                ? new ArrayList<VersionMemberView>()
                : members.selectTestersPage(workspaceId, versionId, safeOffset, safeLimit);
        int totalCount = members.selectRelatedUserIds(workspaceId, versionId).size()
                + members.countTextOwners(workspaceId, versionId);

        VersionMembersResponse response = new VersionMembersResponse();
        response.setManual(manual);
        response.setOwners(owners);
        response.setTesters(testers);
        response.setTotalCount(totalCount);
        response.setCanManage(canManage(userId, workspaceId, version));
        response.setOffset(safeOffset);
        response.setLimit(safeLimit);
        response.setManualTotal(manualTotal);
        response.setOwnersTotal(ownersTotal);
        response.setTestersTotal(testersTotal);
        response.setManualHasMore(safeOffset + manual.size() < manualTotal);
        response.setOwnersHasMore(safeOffset + owners.size() < ownersTotal);
        response.setTestersHasMore(safeOffset + testers.size() < testersTotal);
        return response;
    }

    @Transactional
    public VersionMembersResponse add(String actorId, String workspaceId, String versionId, List<String> userIds) {
        ProjectVersion version = requireManageable(actorId, workspaceId, versionId);
        if (userIds == null || userIds.isEmpty()) {
            throw AppException.badRequest("请选择要加入的成员");
        }
        LinkedHashSet<String> selected = new LinkedHashSet<String>();
        List<String> addedNames = new ArrayList<String>();
        for (String raw : userIds) {
            String target = Texts.trimToNull(raw);
            if (target == null || !selected.add(target)) {
                continue;
            }
            WorkspaceMember member = workspaceMembers.selectMember(workspaceId, target);
            if (member == null) {
                throw AppException.badRequest("只能加入本空间成员");
            }
            if (!versionService.canViewVersion(workspaceId, target, version)) {
                throw AppException.badRequest("「" + displayName(target) + "」对版本覆盖的项目均不可见，无法接收版本提醒");
            }
            VersionMember row = new VersionMember();
            row.setVersionId(versionId);
            row.setUserId(target);
            row.setWorkspaceId(workspaceId);
            row.setAddedBy(actorId);
            members.insertIgnore(row);
            addedNames.add(displayName(target));
        }
        logChange(actorId, workspaceId, versionId, "version_member_add",
                "加入相关人员：" + String.join("、", addedNames), null, new ArrayList<String>(selected));
        return list(workspaceId, versionId, actorId);
    }

    @Transactional
    public VersionMembersResponse remove(String actorId, String workspaceId, String versionId, String targetUserId) {
        ProjectVersion version = requireManageable(actorId, workspaceId, versionId);
        String target = Texts.trimToNull(targetUserId);
        if (target == null) {
            throw AppException.badRequest("请选择要移出的成员");
        }
        members.delete(workspaceId, versionId, target);
        logChange(actorId, workspaceId, versionId, "version_member_remove",
                "移出相关人员：" + displayName(target), target, null);
        return list(workspaceId, versionId, actorId);
    }

    /** 手动提醒：按当前相关人并集投递，操作人自己不再重复收到。 */
    @Transactional
    public Map<String, Object> remind(String actorId, String workspaceId, String versionId) {
        ProjectVersion version = requireManageable(actorId, workspaceId, versionId);
        List<String> related = members.selectRelatedUserIds(workspaceId, versionId);
        String title = "版本「" + version.getName() + "」进展提醒";
        String body = progressText(workspaceId, version);
        List<String> coverage = versionService.coverageProjectIds(workspaceId, version);
        int recipients = 0;
        int delivered = 0;
        for (String userId : related) {
            if (userId == null || userId.equals(actorId)) {
                continue;
            }
            recipients++;
            if (notifications.notifyLinkedAsAnyActor(actorId, userId, workspaceId,
                    UserNotificationPreferenceService.VERSION_WATCH,
                    "version_remind", title, body, "version", versionId, version.getReqId(), coverage)) {
                delivered++;
            }
        }
        if (recipients == 0) {
            throw AppException.badRequest("该版本还没有可提醒的相关人员");
        }
        logChange(actorId, workspaceId, versionId, "version_remind",
                "提醒相关人员 " + recipients + " 人", null, null);
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("recipients", recipients);
        result.put("delivered", delivered);
        return result;
    }

    /** 范围变化：提交后执行，回滚则不发；按提交后的相关人并集投递（含本次新纳入的负责人/收件人），排除操作人本人。 */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onScopeChanged(VersionScopeChangedEvent event) {
        if (event == null || (event.getAdded() <= 0 && event.getRemoved() <= 0)) {
            return;
        }
        try {
            ProjectVersion version = versions.selectById(event.getVersionId());
            if (version == null || !event.getWorkspaceId().equals(version.getWorkspaceId())) {
                return;
            }
            String actor = displayName(event.getActorId());
            StringBuilder body = new StringBuilder(actor == null ? "版本范围已调整：" : actor + " 调整了版本范围：");
            body.append("新增 ").append(event.getAdded()).append(" 项");
            if (event.getRemoved() > 0) {
                body.append("、移出 ").append(event.getRemoved()).append(" 项");
            }
            body.append("；当前共 ").append(members.countTasks(event.getWorkspaceId(), event.getVersionId()))
                    .append(" 项工作项。");
            String title = "版本「" + version.getName() + "」范围已更新";
            List<String> coverage = versionService.coverageProjectIds(event.getWorkspaceId(), version);
            Set<String> recipients = new LinkedHashSet<String>(
                    members.selectRelatedUserIds(event.getWorkspaceId(), event.getVersionId()));
            recipients.addAll(watchService.watcherIds(event.getWorkspaceId(), event.getVersionId()));
            for (String userId : recipients) {
                if (userId == null || userId.equals(event.getActorId())) {
                    continue;
                }
                notifications.notifyLinkedAsAny(userId, event.getWorkspaceId(),
                        UserNotificationPreferenceService.VERSION_WATCH, "version_scope",
                        title, body.toString(), "version", event.getVersionId(), version.getReqId(), coverage);
            }
        } catch (Exception e) {
            /* 提醒是增强能力：名单读取或投递失败不影响已经提交的范围变更 */
            log.warn("版本范围变更提醒发送失败：version={}", event.getVersionId(), e);
        }
    }

    /** 每日逾期扫描：同一版本同一人 20 小时内只提醒一次，重复执行安全。 */
    @Transactional
    public int scanOverdue(LocalDate today) {
        List<ProjectVersion> overdue = members.selectOverdueVersions(today);
        int delivered = 0;
        LocalDateTime since = LocalDateTime.now().minusHours(20);
        for (ProjectVersion version : overdue) {
            if (version.getTargetDate() == null) {
                continue;
            }
            List<String> related = members.selectRelatedUserIds(version.getWorkspaceId(), version.getId());
            Set<String> recipients = new LinkedHashSet<String>(related);
            recipients.addAll(watchService.watcherIds(version.getWorkspaceId(), version.getId()));
            if (recipients.isEmpty()) {
                continue;
            }
            long days = ChronoUnit.DAYS.between(version.getTargetDate(), today);
            int open = members.countOpenTasks(version.getWorkspaceId(), version.getId());
            String title = "版本「" + version.getName() + "」已逾期 " + Math.max(days, 1) + " 天";
            String body = open > 0
                    ? "计划 " + version.getTargetDate() + " 发布；仍有 " + open + " 个工作项未完成，请同步进展或调整排期。"
                    : "计划 " + version.getTargetDate() + " 发布；工作项已全部完成，但版本尚未发布，请确认发布记录或关闭版本。";
            List<String> coverage = versionService.coverageProjectIds(version.getWorkspaceId(), version);
            for (String userId : recipients) {
                if (userId == null) {
                    continue;
                }
                try {
                    if (notificationRows.countRecentDocNotify(userId, "version", version.getId(),
                            "version_overdue", UserNotificationPreferenceService.VERSION_WATCH, since) > 0) {
                        continue;
                    }
                    if (notifications.notifyLinkedAsAny(userId, version.getWorkspaceId(),
                            UserNotificationPreferenceService.VERSION_WATCH, "version_overdue",
                            title, body, "version", version.getId(), version.getReqId(), coverage)) {
                        delivered++;
                    }
                } catch (Exception e) {
                    log.warn("版本逾期提醒发送失败：version={} user={}", version.getId(), userId, e);
                }
            }
        }
        return delivered;
    }

    /** 版本删除时清名单（表本身也有级联，这里用于兼容未启用外键的库）。 */
    public void clear(String workspaceId, String versionId) {
        members.deleteByVersion(workspaceId, versionId);
    }

    private boolean canManage(String userId, String workspaceId, ProjectVersion version) {
        if (!"planned".equals(version.getStatus()) && !"active".equals(version.getStatus())) {
            return false;
        }
        return permissions.canManageRelease(userId, workspaceId, version.getReqId());
    }

    private ProjectVersion requireManageable(String userId, String workspaceId, String versionId) {
        ProjectVersion version = requireVersion(workspaceId, versionId);
        versionService.assertViewVersion(workspaceId, userId, version);
        if (!"planned".equals(version.getStatus()) && !"active".equals(version.getStatus())) {
            throw AppException.badRequest("已发布、关闭或取消的版本不能调整相关人名单");
        }
        permissions.assertManageRelease(userId, workspaceId, version.getReqId());
        return version;
    }

    private ProjectVersion requireVersion(String workspaceId, String versionId) {
        ProjectVersion version = versions.selectById(versionId);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + versionId);
        }
        return version;
    }

    private String progressText(String workspaceId, ProjectVersion version) {
        int open = members.countOpenTasks(workspaceId, version.getId());
        StringBuilder text = new StringBuilder();
        text.append(open > 0 ? "仍有 " + open + " 个工作项未完成" : "工作项已全部完成");
        if (version.getTargetDate() != null) {
            long days = ChronoUnit.DAYS.between(version.getTargetDate(), LocalDate.now());
            if (days > 0) {
                text.append("；计划 ").append(version.getTargetDate()).append(" 发布，已逾期 ").append(days).append(" 天");
            } else if (days == 0) {
                text.append("；计划今天（").append(version.getTargetDate()).append("）发布");
            } else {
                text.append("；计划 ").append(version.getTargetDate()).append(" 发布，剩余 ").append(-days).append(" 天");
            }
        }
        return text.append("。请同步进展，必要时调整排期与范围。").toString();
    }

    private void logChange(String actorId, String workspaceId, String versionId, String action,
                           String reason, Object before, Object after) {
        try {
            Map<String, Object> change = new LinkedHashMap<String, Object>();
            change.put("before", before);
            change.put("after", after);
            releases.insertLog(workspaceId, versionId, action, actorId,
                    Texts.cut(Texts.trimToNull(reason), 500), json.writeValueAsString(change));
        } catch (Exception e) {
            /* 留痕失败不阻断名单操作；正式发布记录与名单本身已经落库 */
            log.warn("版本名单变更留痕失败：version={} action={}", versionId, action, e);
        }
    }

    private static String keyOf(VersionMemberView row) {
        String id = Texts.trimToNull(row.getUserId());
        if (id != null) {
            return "u:" + id;
        }
        String name = Texts.trimToNull(row.getUserName());
        return name == null ? "?" : "n:" + name;
    }

    private String displayName(String userId) {
        if (userId == null) {
            return null;
        }
        AppUser user = users.selectById(userId);
        if (user == null) {
            return userId;
        }
        return Texts.trimToNull(user.getDisplayName()) != null ? user.getDisplayName() : user.getUsername();
    }
}

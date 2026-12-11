package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.VersionWatchRow;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.VersionProjectMapper;
import com.hourglass.mapper.VersionWatchMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 版本关注人：个人自关注的只读关系，独立于「相关人员」名单。
 * 关注人不会进入 version_member，通知发送时与相关人合并去重，避免重复打扰。
 */
@Service
public class VersionWatchService {

    private static final Logger log = LoggerFactory.getLogger(VersionWatchService.class);
    private static final int MAX_PAGE_SIZE = 100;

    private final VersionWatchMapper watches;
    private final ProjectVersionMapper versions;
    private final VersionProjectMapper versionProjects;
    private final ProjectAccessService projectAccess;

    public VersionWatchService(VersionWatchMapper watches, ProjectVersionMapper versions,
                               VersionProjectMapper versionProjects, ProjectAccessService projectAccess) {
        this.watches = watches;
        this.versions = versions;
        this.versionProjects = versionProjects;
        this.projectAccess = projectAccess;
    }

    public Map<String, Object> status(String workspaceId, String userId, String versionId) {
        ProjectVersion version = requireVisible(workspaceId, userId, versionId);
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("watching", watches.countMine(workspaceId, version.getId(), userId) > 0);
        res.put("count", watches.countWatchers(workspaceId, version.getId()));
        return res;
    }

    @Transactional
    public Map<String, Object> watch(String workspaceId, String userId, String versionId) {
        ProjectVersion version = requireVisible(workspaceId, userId, versionId);
        watches.insertIgnore(workspaceId, version.getId(), userId, userId);
        return status(workspaceId, userId, version.getId());
    }

    @Transactional
    public Map<String, Object> unwatch(String workspaceId, String userId, String versionId) {
        ProjectVersion version = requireVisible(workspaceId, userId, versionId);
        watches.delete(workspaceId, version.getId(), userId);
        return status(workspaceId, userId, version.getId());
    }

    /** 关注人 ID；表缺失/读取异常只返回空，不影响版本主业务。 */
    public List<String> watcherIds(String workspaceId, String versionId) {
        try {
            return watches.selectUserIdsByVersion(workspaceId, versionId);
        } catch (Exception e) {
            log.warn("读取版本关注人失败（不影响主业务）：workspace={} version={}", workspaceId, versionId, e);
            return Collections.emptyList();
        }
    }

    /** 版本删除时清关注（外键之外再兜底一次，兼容未启用外键的库）。 */
    public void clear(String workspaceId, String versionId) {
        watches.deleteByVersion(workspaceId, versionId);
    }

    public int countMyWatched(String workspaceId, String userId, Integer recentDays) {
        return watches.countMyWatched(workspaceId, userId,
                projectAccess.viewerScope(workspaceId, userId), sinceOf(recentDays));
    }

    /** 我的工作 → 我的关注：版本分页，进行中与所选时间窗内结束的条目。 */
    public Map<String, Object> myWatched(String workspaceId, String userId, Integer recentDays,
                                         int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(MAX_PAGE_SIZE, limit));
        LocalDateTime since = sinceOf(recentDays);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        int total = watches.countMyWatched(workspaceId, userId, viewerId, since);
        List<VersionWatchRow> items = total <= safeOffset
                ? new ArrayList<VersionWatchRow>()
                : watches.selectMyWatched(workspaceId, userId, viewerId, since, safeOffset, safeLimit);
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("items", items);
        res.put("total", total);
        res.put("offset", safeOffset);
        res.put("limit", safeLimit);
        res.put("hasMore", safeOffset + items.size() < total);
        res.put("updatedAt", LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")));
        return res;
    }

    private ProjectVersion requireVisible(String workspaceId, String userId, String versionId) {
        ProjectVersion version = versions.selectById(versionId);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + versionId);
        }
        if (!projectAccess.canViewAny(workspaceId, userId, coverageOf(version))) {
            throw AppException.notFound("版本不存在或你没有访问权限");
        }
        return version;
    }

    private List<String> coverageOf(ProjectVersion version) {
        List<String> ids = versionProjects.selectProjectIds(version.getWorkspaceId(), version.getId());
        if (ids == null || ids.isEmpty()) {
            return Collections.singletonList(version.getReqId());
        }
        return ids;
    }

    /** 前端「全部历史」传 0；空值与 0 都表示不裁剪已结束条目。 */
    private static LocalDateTime sinceOf(Integer recentDays) {
        return recentDays == null || recentDays <= 0 ? null : LocalDateTime.now().minusDays(recentDays);
    }
}

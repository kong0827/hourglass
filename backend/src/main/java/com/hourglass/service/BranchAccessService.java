package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.entity.DevBranch;
import com.hourglass.mapper.ProjectRepoMapper;
import org.springframework.stereotype.Service;

import java.util.Collections;
import java.util.List;

/**
 * 分支可见与写权限。
 *
 * <p>仓库分支按「仓库关联项目」判定：任一关联项目可见即可见，任一关联项目可写即可写。
 * 手工分支与空间级公共分支维持项目 / 空间口径。共享仓库里主项目被隐藏时，
 * 不能把其他关联项目的成员挡在外面。</p>
 */
@Service
public class BranchAccessService {

    private final ProjectRepoMapper repoMapper;
    private final ProjectAccessService projectAccess;

    public BranchAccessService(ProjectRepoMapper repoMapper, ProjectAccessService projectAccess) {
        this.repoMapper = repoMapper;
        this.projectAccess = projectAccess;
    }

    /** 分支权限判定用的项目集合；未回填关联表的仓库回落到主项目。 */
    public List<String> projectIds(DevBranch branch) {
        if (branch.getRepoId() != null) {
            List<String> ids = repoMapper.selectProjectIds(branch.getRepoId());
            if (!ids.isEmpty()) {
                return ids;
            }
        }
        return branch.getReqId() == null
                ? Collections.<String>emptyList()
                : Collections.singletonList(branch.getReqId());
    }

    public boolean canView(String workspaceId, String userId, DevBranch branch) {
        if (userId == null) {
            return true;
        }
        List<String> ids = projectIds(branch);
        if (ids.isEmpty()) {
            return projectAccess.canView(workspaceId, userId, null);
        }
        for (String projectId : ids) {
            if (projectAccess.canView(workspaceId, userId, projectId)) {
                return true;
            }
        }
        return false;
    }

    public void assertView(String workspaceId, String userId, DevBranch branch) {
        if (!canView(workspaceId, userId, branch)) {
            throw AppException.notFound("分支不存在或你没有访问权限：" + branch.getId());
        }
    }

    public boolean canWrite(String workspaceId, String userId, DevBranch branch) {
        if (userId == null) {
            return true;
        }
        List<String> ids = projectIds(branch);
        if (ids.isEmpty()) {
            return projectAccess.canWrite(workspaceId, userId, null);
        }
        if (!canView(workspaceId, userId, branch)) {
            return false;
        }
        for (String projectId : ids) {
            if (projectAccess.canWrite(workspaceId, userId, projectId)) {
                return true;
            }
        }
        return false;
    }

    public void assertWrite(String workspaceId, String userId, DevBranch branch) {
        if (!canView(workspaceId, userId, branch)) {
            throw AppException.notFound("分支不存在或你没有访问权限：" + branch.getId());
        }
        if (!canWrite(workspaceId, userId, branch)) {
            throw new AppException(403, "你对这个仓库的关联项目只有查看权限");
        }
    }
}

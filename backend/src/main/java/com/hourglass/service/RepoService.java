package com.hourglass.service;

import com.hourglass.common.AiCrypto;
import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.Texts;
import com.hourglass.common.Webhooks;
import com.hourglass.dto.RepoSaveRequest;
import com.hourglass.entity.ProjectRepo;
import com.hourglass.entity.ProjectRepoProject;
import com.hourglass.entity.Requirement;
import com.hourglass.mapper.DevBranchMapper;
import com.hourglass.mapper.ProjectRepoMapper;
import com.hourglass.mapper.RequirementMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * 项目仓库绑定：读写都只面向仓库配置，同步逻辑在 {@link GitSyncService}。
 *
 * <p>令牌只在保存时加密入库，对外响应一律清空密文、只给 {@code tokenConfigured} 布尔值。
 * 仓库地址与推送地址同口径做 SSRF 校验；内网自建 GitLab 需显式开启
 * {@code app.git.allow-private}。
 */
@Service
public class RepoService {

    private final ProjectRepoMapper repoMapper;
    private final DevBranchMapper branchMapper;
    private final RequirementMapper requirementMapper;
    private final ProjectAccessService projectAccess;
    private final AiCrypto aiCrypto;
    private final boolean allowPrivate;

    public RepoService(ProjectRepoMapper repoMapper, DevBranchMapper branchMapper,
                       RequirementMapper requirementMapper, ProjectAccessService projectAccess,
                       AiCrypto aiCrypto, @Value("${app.git.allow-private:false}") boolean allowPrivate) {
        this.repoMapper = repoMapper;
        this.branchMapper = branchMapper;
        this.requirementMapper = requirementMapper;
        this.projectAccess = projectAccess;
        this.aiCrypto = aiCrypto;
        this.allowPrivate = allowPrivate;
    }

    public List<ProjectRepo> list(String workspaceId, String userId) {
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        List<ProjectRepo> repos = repoMapper.selectVisible(workspaceId, viewerId);
        fillBranchCounts(workspaceId, repos);
        fillProjects(workspaceId, userId, repos);
        for (ProjectRepo repo : repos) {
            publicView(repo);
        }
        return repos;
    }

    public ProjectRepo get(String workspaceId, String id) {
        ProjectRepo repo = repoMapper.selectById(id);
        if (repo == null || !workspaceId.equals(repo.getWorkspaceId())) {
            throw AppException.notFound("仓库绑定不存在：" + id);
        }
        return repo;
    }

    public ProjectRepo getPublic(String workspaceId, String userId, String id) {
        ProjectRepo repo = get(workspaceId, id);
        assertRepoView(workspaceId, userId, repo);
        fillBranchCounts(workspaceId, java.util.Collections.singletonList(repo));
        fillProjects(workspaceId, userId, java.util.Collections.singletonList(repo));
        return publicView(repo);
    }

    /** 共享仓库：任一关联项目可见即可见；未回填关联表时回落到主项目。 */
    private void assertRepoView(String workspaceId, String userId, ProjectRepo repo) {
        List<String> projectIds = repoMapper.selectProjectIds(repo.getId());
        if (projectIds.isEmpty()) {
            projectIds = java.util.Collections.singletonList(repo.getReqId());
        }
        for (String projectId : projectIds) {
            if (projectAccess.canView(workspaceId, userId, projectId)) {
                return;
            }
        }
        throw AppException.notFound("项目不存在或你没有访问权限：" + repo.getReqId());
    }

    /** 批量补关联项目；只下发查看人可见的项目，避免带出隐藏项目名。 */
    private void fillProjects(String workspaceId, String userId, List<ProjectRepo> repos) {
        if (repos.isEmpty()) {
            return;
        }
        List<String> ids = new ArrayList<String>();
        for (ProjectRepo repo : repos) {
            ids.add(repo.getId());
        }
        Map<String, List<ProjectRepoProject>> byRepo = new HashMap<String, List<ProjectRepoProject>>();
        for (ProjectRepoProject row : repoMapper.selectProjectsByRepoIds(workspaceId, ids)) {
            List<ProjectRepoProject> list = byRepo.get(row.getRepoId());
            if (list == null) {
                list = new ArrayList<ProjectRepoProject>();
                byRepo.put(row.getRepoId(), list);
            }
            list.add(row);
        }
        java.util.Set<String> hidden = projectAccess.hiddenProjectIds(workspaceId, userId);
        for (ProjectRepo repo : repos) {
            List<ProjectRepoProject> list = byRepo.get(repo.getId());
            if (list == null) {
                list = new ArrayList<ProjectRepoProject>();
            } else if (!hidden.isEmpty()) {
                List<ProjectRepoProject> visible = new ArrayList<ProjectRepoProject>();
                for (ProjectRepoProject project : list) {
                    if (!hidden.contains(project.getProjectId())) {
                        visible.add(project);
                    }
                }
                list = visible;
            }
            repo.setProjects(list);
            repo.setShared(list.size() > 1);
        }
    }

    /** 仓库列表与详情要显示「进行中 / 待确认」：一次按仓库×生命周期汇总，避免每个仓库各查一次 */
    private void fillBranchCounts(String workspaceId, List<ProjectRepo> repos) {
        if (repos.isEmpty()) {
            return;
        }
        Map<String, ProjectRepo> byId = new HashMap<String, ProjectRepo>();
        for (ProjectRepo repo : repos) {
            repo.setOpenBranchCount(0);
            repo.setPendingBranchCount(0);
            byId.put(repo.getId(), repo);
        }
        for (Map<String, Object> row : branchMapper.countRepoOutcomes(workspaceId)) {
            Object repoId = row.get("repoId");
            ProjectRepo repo = repoId == null ? null : byId.get(String.valueOf(repoId));
            if (repo == null) {
                continue;
            }
            /* outcome 为空是生命周期字段上线前的老数据，按进行中算 */
            String outcome = row.get("outcome") == null ? "open" : String.valueOf(row.get("outcome"));
            int cnt = ((Number) row.get("cnt")).intValue();
            if ("open".equals(outcome)) {
                repo.setOpenBranchCount(repo.getOpenBranchCount() + cnt);
            } else if ("pending".equals(outcome)) {
                repo.setPendingBranchCount(repo.getPendingBranchCount() + cnt);
            }
        }
    }

    @Transactional
    public ProjectRepo create(String userId, String workspaceId, RepoSaveRequest req) {
        ProjectRepo repo = new ProjectRepo();
        repo.setId(Ids.gen("R"));
        repo.setWorkspaceId(workspaceId);
        repo.setCreatedBy(userId);
        List<String> projectIds = resolveProjectIds(req, true, repo);
        String primary = resolvePrimary(req, repo, projectIds);
        apply(repo, workspaceId, req, true, projectIds, primary);
        try {
            repoMapper.insert(repo);
        } catch (org.springframework.dao.DuplicateKeyException e) {
            throw AppException.badRequest("同一空间已绑定该项目（地址 + 项目标识）："
                    + repo.getRepoUrl() + " / " + repo.getProjectRef());
        }
        repoMapper.insertProjectLinks(repo.getId(), workspaceId, projectIds);
        return publicView(repoMapper.selectById(repo.getId()));
    }

    @Transactional
    public ProjectRepo update(String userId, String workspaceId, String id, RepoSaveRequest req) {
        ProjectRepo repo = get(workspaceId, id);
        boolean hasBranches = !branchMapper.selectByRepo(workspaceId, id).isEmpty();
        /* projects 为空表示本次不调整关联（兼容旧前端只传 reqId） */
        List<String> projectIds = resolveProjectIds(req, false, repo);
        String primary = projectIds == null ? repo.getReqId() : resolvePrimary(req, repo, projectIds);
        if (primary != null && !primary.equals(repo.getReqId()) && hasBranches) {
            /* 已跟踪分支的 req_id 来自旧主项目；换主项目会让「谁的仓库分支」彻底错位 */
            throw AppException.badRequest("该仓库已有同步分支，不能更换主项目；请先解绑仓库");
        }
        String oldUrl = Texts.trimToNull(repo.getRepoUrl());
        String oldRef = Texts.trimToNull(repo.getProjectRef());
        apply(repo, workspaceId, req, false, projectIds, primary);
        if (hasBranches && (!Objects.equals(oldUrl, Texts.trimToNull(repo.getRepoUrl()))
                || !Objects.equals(oldRef, Texts.trimToNull(repo.getProjectRef())))) {
            /* 换地址或项目标识等于换一个远程仓库：已有分支的 SHA/合并事实会张冠李戴 */
            throw AppException.badRequest("该仓库已有同步分支，不能更换 GitLab 地址或项目标识；请先解绑仓库");
        }
        try {
            repoMapper.update(repo);
        } catch (org.springframework.dao.DuplicateKeyException e) {
            throw AppException.badRequest("同一空间已绑定该项目（地址 + 项目标识）："
                    + repo.getRepoUrl() + " / " + repo.getProjectRef());
        }
        if (projectIds != null) {
            repoMapper.deleteProjectLinks(id);
            repoMapper.insertProjectLinks(id, workspaceId, projectIds);
        }
        return publicView(repoMapper.selectById(id));
    }

    @Transactional
    public ProjectRepo setEnabled(String userId, String workspaceId, String id, boolean enabled) {
        get(workspaceId, id);
        repoMapper.updateEnabled(workspaceId, id, enabled);
        return publicView(repoMapper.selectById(id));
    }

    /** 项目删除：只解除关联；没有剩余关联的仓库才删除（共享仓库留给其他项目继续同步）。 */
    @Transactional
    public void deleteByReq(String workspaceId, String reqId) {
        repoMapper.deleteProjectLinksByProject(workspaceId, reqId);
        for (ProjectRepo repo : repoMapper.selectByWorkspace(workspaceId)) {
            if (repoMapper.countProjectLinks(repo.getId()) == 0) {
                repoMapper.deleteById(workspaceId, repo.getId());
            }
        }
    }

    /** 同步用明文令牌；密文解不开时明确要求重填，绝不把密文当令牌发出去 */
    public String tokenOf(ProjectRepo repo) {
        String cipher = Texts.trimToNull(repo.getTokenCipher());
        if (cipher == null) {
            return null;
        }
        String plain = aiCrypto.decrypt(cipher);
        if (plain == null) {
            throw AppException.badRequest("访问令牌无法解密（加密密钥可能已更换），请重新填写");
        }
        return plain;
    }

    /** 对外视图：清空密文，只保留「是否已配置」 */
    public ProjectRepo publicView(ProjectRepo repo) {
        if (repo == null) {
            return null;
        }
        repo.setTokenConfigured(Texts.trimToNull(repo.getTokenCipher()) != null);
        repo.setTokenCipher(null);
        return repo;
    }

    /**
     * 请求里的关联项目：显式 projects 优先，并与 reqId 合并；更新时两者都没传返回 null，
     * 表示「本次不动关联」（旧前端只改令牌/导入策略）。
     */
    private List<String> resolveProjectIds(RepoSaveRequest req, boolean creating, ProjectRepo repo) {
        if (!creating && req.getProjects() == null) {
            /* 更新时只有显式传了关联项目数组才调整关联；旧调用只改令牌/导入策略 */
            return null;
        }
        LinkedHashSet<String> ids = new LinkedHashSet<String>();
        if (req.getProjects() != null) {
            for (String raw : req.getProjects()) {
                String id = Texts.trimToNull(raw);
                if (id != null) {
                    ids.add(id);
                }
            }
        }
        String reqId = Texts.trimToNull(req.getReqId());
        if (reqId != null) {
            ids.add(reqId);
        }
        if (ids.isEmpty()) {
            throw AppException.badRequest("请至少保留一个关联项目");
        }
        return new ArrayList<String>(ids);
    }

    private String resolvePrimary(RepoSaveRequest req, ProjectRepo repo, List<String> projectIds) {
        String primary = Texts.trimToNull(req.getReqId());
        if (primary == null) {
            primary = Texts.trimToNull(repo.getReqId());
        }
        if (primary == null || !projectIds.contains(primary)) {
            primary = projectIds.get(0);
        }
        return primary;
    }

    private void apply(ProjectRepo repo, String workspaceId, RepoSaveRequest req, boolean creating,
                       List<String> projectIds, String primary) {
        if (projectIds != null) {
            applyProjects(repo, workspaceId, projectIds, primary);
        }
        String repoUrl = normalizeUrl(req.getRepoUrl(), creating);
        if (repoUrl != null) {
            repo.setRepoUrl(repoUrl);
        }
        String projectRef = Texts.trimToNull(req.getProjectRef());
        if (projectRef != null) {
            while (projectRef.startsWith("/")) {
                projectRef = projectRef.substring(1);
            }
            while (projectRef.endsWith("/")) {
                projectRef = projectRef.substring(0, projectRef.length() - 1);
            }
            if (projectRef.isEmpty()) {
                throw AppException.badRequest("请填写 GitLab 项目标识（数字 ID 或 group/project）");
            }
            repo.setProjectRef(projectRef);
        } else if (creating) {
            throw AppException.badRequest("请填写 GitLab 项目标识（数字 ID 或 group/project）");
        }
        /* repo_url 只是 GitLab 站点，站点下可以有多个仓库，唯一性必须带 project_ref */
        String uniqueUrl = Texts.trimToNull(repo.getRepoUrl());
        String uniqueRef = Texts.trimToNull(repo.getProjectRef());
        if (uniqueUrl != null && uniqueRef != null) {
            ProjectRepo same = repoMapper.selectByWorkspaceAndUrl(workspaceId, uniqueUrl, uniqueRef);
            if (same != null && !same.getId().equals(repo.getId())) {
                throw AppException.badRequest("同一空间已绑定该项目（地址 + 项目标识）："
                        + uniqueUrl + " / " + uniqueRef);
            }
        }
        String policy = Texts.trimToNull(req.getImportPolicy());
        if (policy != null) {
            if (!"recent90".equals(policy) && !"all".equals(policy) && !"manual".equals(policy)) {
                throw AppException.badRequest("导入策略只能是 recent90 / all / manual");
            }
            repo.setImportPolicy(policy);
        } else if (creating) {
            repo.setImportPolicy("recent90");
        }
        if (req.getName() != null) {
            repo.setName(Texts.cut(Texts.trimToNull(req.getName()), 80));
        } else if (creating) {
            repo.setName(defaultName(repo.getProjectRef()));
        }
        if (req.getDefaultTarget() != null) {
            repo.setDefaultTarget(Texts.cut(Texts.trimToNull(req.getDefaultTarget()), 80));
        }
        if (req.getSyncEnabled() != null) {
            repo.setSyncEnabled(req.getSyncEnabled());
        } else if (creating) {
            repo.setSyncEnabled(Boolean.TRUE);
        } else if (repo.getSyncEnabled() == null) {
            repo.setSyncEnabled(Boolean.TRUE);
        }
        if (Texts.trimToNull(repo.getProvider()) == null) {
            repo.setProvider("gitlab");
        }
        if (Boolean.TRUE.equals(req.getClearToken())) {
            repo.setTokenCipher(null);
        } else {
            String token = Texts.trimToNull(req.getToken());
            if (token != null) {
                repo.setTokenCipher(aiCrypto.encrypt(token));
            }
        }
    }

    /**
     * 关联项目校验：全部属于当前空间；多于一个时必须是同一项目集。
     * 没有项目集的项目不能共享 —— 共享的边界是项目集，不是空间。
     */
    private void applyProjects(ProjectRepo repo, String workspaceId, List<String> projectIds, String primary) {
        String sharedSetId = null;
        String sharedSetName = null;
        for (String projectId : projectIds) {
            Requirement r = requirementMapper.selectById(projectId);
            if (r == null || !workspaceId.equals(r.getWorkspaceId())) {
                throw AppException.badRequest("所属项目不存在：" + projectId);
            }
            String setId = Texts.trimToNull(r.getSetId());
            if (projectIds.size() > 1) {
                if (setId == null) {
                    throw AppException.badRequest("「" + r.getName() + "」不属于任何项目集，不能与其他项目共用仓库");
                }
                if (sharedSetId == null) {
                    sharedSetId = setId;
                    sharedSetName = r.getName();
                } else if (!sharedSetId.equals(setId)) {
                    throw AppException.badRequest("共用仓库只允许同一项目集内的项目：「"
                            + sharedSetName + "」与「" + r.getName() + "」不在同一项目集");
                }
            }
        }
        repo.setReqId(primary);
    }

    private String normalizeUrl(String raw, boolean creating) {
        String url = Texts.trimToNull(raw);
        if (url == null) {
            if (creating) {
                throw AppException.badRequest("请填写 GitLab 站点地址");
            }
            return null;
        }
        while (url.endsWith("/")) {
            url = url.substring(0, url.length() - 1);
        }
        String err = Webhooks.check(url, allowPrivate);
        if (err != null) {
            throw AppException.badRequest(err + "（自建内网 GitLab 需开启 app.git.allow-private）");
        }
        return url;
    }

    private static String defaultName(String projectRef) {
        if (projectRef == null) {
            return null;
        }
        int idx = projectRef.lastIndexOf('/');
        String name = idx >= 0 ? projectRef.substring(idx + 1) : projectRef;
        return Texts.cut(name, 80);
    }
}

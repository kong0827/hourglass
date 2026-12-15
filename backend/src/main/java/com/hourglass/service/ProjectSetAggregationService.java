package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.CrossProjectVersionRow;
import com.hourglass.dto.ProjectSetVersionReleaseResponse;
import com.hourglass.dto.ReleasePlanRow;
import com.hourglass.entity.ProjectSet;
import com.hourglass.entity.Requirement;
import com.hourglass.mapper.ProjectSetMapper;
import com.hourglass.mapper.RequirementMapper;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 项目集「版本与发布」只读聚合（方案 A）：
 * 版本归属、权限与发布编号口径都不变，只是把集内可见项目和跨项目发布计划汇到一处。
 */
@Service
public class ProjectSetAggregationService {

    private final ProjectSetMapper setMapper;
    private final RequirementMapper reqMapper;
    private final ProjectAccessService projectAccess;
    private final VersionPhaseService phaseService;
    private final VersionReleaseService releaseService;

    public ProjectSetAggregationService(ProjectSetMapper setMapper, RequirementMapper reqMapper,
                                        ProjectAccessService projectAccess, VersionPhaseService phaseService,
                                        VersionReleaseService releaseService) {
        this.setMapper = setMapper;
        this.reqMapper = reqMapper;
        this.projectAccess = projectAccess;
        this.phaseService = phaseService;
        this.releaseService = releaseService;
    }

    public ProjectSetVersionReleaseResponse versionRelease(String workspaceId, String userId, String setId) {
        return versionRelease(workspaceId, userId, setId, null, null, null, null, false);
    }

    /** 聚合视图分页：versions / releasePlans 分别按 offset/limit 分页，summary 仍按全量统计。 */
    public ProjectSetVersionReleaseResponse versionRelease(String workspaceId, String userId, String setId,
                                                           Integer versionOffset, Integer versionLimit,
                                                           Integer planOffset, Integer planLimit) {
        return versionRelease(workspaceId, userId, setId, versionOffset, versionLimit, planOffset, planLimit, true);
    }

    private ProjectSetVersionReleaseResponse versionRelease(String workspaceId, String userId, String setId,
                                                            Integer versionOffset, Integer versionLimit,
                                                            Integer planOffset, Integer planLimit, boolean paged) {
        ProjectSet set = setMapper.selectById(workspaceId, setId);
        if (set == null) {
            throw AppException.notFound("项目集不存在：" + setId);
        }
        boolean manage = projectAccess.canManage(workspaceId, userId);
        Set<String> hidden = projectAccess.hiddenProjectIds(workspaceId, userId);

        List<Requirement> visible = new ArrayList<Requirement>();
        for (Requirement project : reqMapper.selectBySet(workspaceId, setId)) {
            if (project.getArchivedAt() == null && !hidden.contains(project.getId())) {
                visible.add(project);
            }
        }
        /* 与项目集列表一致：普通成员看不到集内任何项目时，按项目集不存在处理，避免暴露名称 */
        if (!manage && visible.isEmpty()) {
            throw AppException.notFound("项目集不存在或没有可见项目");
        }

        List<CrossProjectVersionRow> versions = phaseService.crossProjectVersions(workspaceId, userId, setId);
        List<ReleasePlanRow> plans = releaseService.planScheduleForSet(userId, workspaceId, setId);

        Map<String, Integer> versionCounts = new HashMap<String, Integer>();
        Set<String> containers = new HashSet<String>();
        ProjectSetVersionReleaseResponse out = new ProjectSetVersionReleaseResponse();
        out.setProjectSet(set);
        for (Requirement project : visible) {
            ProjectSetVersionReleaseResponse.ProjectRef ref = new ProjectSetVersionReleaseResponse.ProjectRef();
            ref.setId(project.getId());
            ref.setName(project.getName());
            boolean container = ProjectAccessService.CONTAINER_SPLIT.equals(project.getContainerKind());
            ref.setContainer(container);
            if (container) {
                containers.add(project.getId());
            }
            versionCounts.put(project.getId(), 0);
            out.getProjects().add(ref);
        }

        int versionCount = 0;
        int active = 0;
        int pending = 0;
        /* 集级版本可能由容器项目持有并覆盖多个子项目：按 versionId 去重，一次版本只计一次 */
        Set<String> countedVersions = new HashSet<String>();
        for (CrossProjectVersionRow row : versions) {
            Integer old = versionCounts.get(row.getReqId());
            if (old != null) {
                versionCounts.put(row.getReqId(), old + 1);
            }
            /* 容器项目：拆分前的历史版本不计数；作为集级版本时已覆盖子项目，需计入 */
            if (containers.contains(row.getReqId())
                    && (row.getCoverageProjects() == null || row.getCoverageProjects().isEmpty())) {
                continue;
            }
            if (!countedVersions.add(row.getVersionId())) {
                continue;
            }
            versionCount++;
            if ("active".equals(row.getVersionStatus())) {
                active++;
            }
            if ("active".equals(row.getVersionStatus()) || "planned".equals(row.getVersionStatus())) {
                pending++;
            }
        }
        for (ProjectSetVersionReleaseResponse.ProjectRef ref : out.getProjects()) {
            ref.setVersionCount(versionCounts.get(ref.getId()));
        }

        ProjectSetVersionReleaseResponse.Summary summary = out.getSummary();
        summary.setProjectCount(out.getProjects().size() - containers.size());
        summary.setVersionCount(versionCount);
        summary.setActiveVersionCount(active);
        summary.setPendingVersionCount(pending);
        summary.setPlanCount(plans.size());

        int vTotal = versions.size();
        int pTotal = plans.size();
        if (paged) {
            int vOff = com.hourglass.common.Paging.offset(versionOffset);
            int vLim = com.hourglass.common.Paging.limit(versionLimit);
            int pOff = com.hourglass.common.Paging.offset(planOffset);
            int pLim = com.hourglass.common.Paging.limit(planLimit);
            List<CrossProjectVersionRow> vPage = com.hourglass.common.Paging.slice(versions, vOff, vLim);
            List<ReleasePlanRow> pPage = com.hourglass.common.Paging.slice(plans, pOff, pLim);
            out.setVersions(vPage);
            out.setReleasePlans(pPage);
            out.setVersionTotal(vTotal);
            out.setVersionOffset(vOff);
            out.setVersionLimit(vLim);
            out.setVersionHasMore(vOff + vPage.size() < vTotal);
            out.setPlanTotal(pTotal);
            out.setPlanOffset(pOff);
            out.setPlanLimit(pLim);
            out.setPlanHasMore(pOff + pPage.size() < pTotal);
        } else {
            out.setVersions(versions);
            out.setReleasePlans(plans);
            out.setVersionTotal(vTotal);
            out.setVersionOffset(0);
            out.setVersionLimit(vTotal);
            out.setVersionHasMore(false);
            out.setPlanTotal(pTotal);
            out.setPlanOffset(0);
            out.setPlanLimit(pTotal);
            out.setPlanHasMore(false);
        }
        return out;
    }
}

package com.hourglass.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.common.AppLimits;
import com.hourglass.common.Consts;
import com.hourglass.common.DefectMeta;
import com.hourglass.common.Ids;
import com.hourglass.common.Nos;
import com.hourglass.common.Paging;
import com.hourglass.common.Texts;
import com.hourglass.dto.DeliveryNoteResponse;
import com.hourglass.dto.DeliveryNoteSaveRequest;
import com.hourglass.dto.DeliveryShareResponse;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.PlanVersionRow;
import com.hourglass.dto.PublicDeliveryNote;
import com.hourglass.dto.TestPlanView;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Category;
import com.hourglass.entity.DeliveryNote;
import com.hourglass.entity.DeliveryNotePlan;
import com.hourglass.entity.DeliveryNoteShare;
import com.hourglass.entity.DeliveryNoteShareVisit;
import com.hourglass.entity.DeliveryNoteSnapshot;
import com.hourglass.entity.Demand;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.entity.TimeAgg;
import com.hourglass.entity.VersionCommitmentTask;
import com.hourglass.entity.VersionRelease;
import com.hourglass.entity.VersionReleaseItem;
import com.hourglass.entity.VersionReleasePlan;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.CategoryMapper;
import com.hourglass.mapper.DeliveryNoteMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.ReleaseMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TestPlanMapper;
import com.hourglass.mapper.TimeLogMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.VersionCommitmentMapper;
import com.hourglass.mapper.VersionProjectMapper;
import com.hourglass.mapper.VersionTaskMapper;
import com.hourglass.mapper.WorkspaceMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 一页式交付说明：把版本、发布、需求、测试、缺陷、工时与变更聚合成一份可对外的事实清单。
 *
 * <p>三条硬口径：
 * ① 生成过程只读，不写任何业务表；只有「导出快照」落一条不可变记录；
 * ② 实际交付只认成功的生产发布记录，其余一律标注为草稿，完成数量不折算成已交付；
 * ③ 缺记录就标缺失，不推断、不补造，也不阻断其余区块。
 */
@Service
public class DeliveryNoteService {

    private static final int SHARE_PASSWORD_MIN = 6;
    private static final int SHARE_PASSWORD_MAX = 32;
    /** 同一分享链接在窗口内连续输错密码达到该次数即暂时锁定。 */
    private static final int UNLOCK_MAX_FAILURES = 5;
    private static final int UNLOCK_LOCK_MINUTES = 15;
    private static final String UNLOCK_FAILED_ACTION = "unlock_fail";
    private static final int MAX_NARRATIVE = 4000;
    private static final DateTimeFormatter DOC_DAY = DateTimeFormatter.ofPattern("yyyyMMdd");

    /** 分享链接默认有效期（天）；未显式传 days 时使用 */
    @Value("${app.share.default-days:" + AppLimits.SHARE_DEFAULT_DAYS + "}")
    private int shareDaysDefault = AppLimits.SHARE_DEFAULT_DAYS;
    /** 平台设置里的分享默认天数优先；脱离 Spring 的单测未注入时退回字段默认值 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlatformSettings platformSettings;

    private int shareDays() {
        return platformSettings == null
                ? shareDaysDefault
                : platformSettings.getInt(PlatformSettingKey.SHARE_DEFAULT_DAYS);
    }
    private static final List<String> TONES = Arrays.asList("customer", "manager", "internal");
    private static final List<String> CONFIRM_KEYS = Arrays.asList("summary", "change", "issue", "acceptance");

    private final ProjectVersionMapper versionMapper;
    private final RequirementMapper reqMapper;
    private final TaskMapper taskMapper;
    private final VersionTaskMapper versionTaskMapper;
    private final DemandMapper demandMapper;
    private final ReleaseMapper releaseMapper;
    private final VersionCommitmentMapper commitmentMapper;
    private final TestPlanMapper testPlanMapper;
    private final TimeLogMapper timeLogMapper;
    private final CategoryMapper categoryMapper;
    private final UserMapper userMapper;
    private final WorkspaceMapper workspaceMapper;
    private final DeliveryNoteMapper noteMapper;
    private final ProjectAccessService projectAccess;
    private final ObjectMapper json;
    /** 团队共享用例分组：与测试报告同源的质量证据，个人 / 指定成员分组不进 */
    private final CaseSetService caseSetService;
    /** 分享访问密码：只存 BCrypt 哈希 */
    private final org.springframework.security.crypto.password.PasswordEncoder passwordEncoder;
    /** 集级版本覆盖项目：脱离 Spring 的单测未注入时按所属项目处理 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private VersionProjectMapper versionProjects;

    public DeliveryNoteService(ProjectVersionMapper versionMapper, RequirementMapper reqMapper,
                               TaskMapper taskMapper, VersionTaskMapper versionTaskMapper,
                               DemandMapper demandMapper, ReleaseMapper releaseMapper,
                               VersionCommitmentMapper commitmentMapper, TestPlanMapper testPlanMapper,
                               TimeLogMapper timeLogMapper, CategoryMapper categoryMapper,
                               UserMapper userMapper, WorkspaceMapper workspaceMapper,
                               DeliveryNoteMapper noteMapper, ProjectAccessService projectAccess,
                               ObjectMapper json, CaseSetService caseSetService,
                               org.springframework.security.crypto.password.PasswordEncoder passwordEncoder) {
        this.versionMapper = versionMapper;
        this.reqMapper = reqMapper;
        this.taskMapper = taskMapper;
        this.versionTaskMapper = versionTaskMapper;
        this.demandMapper = demandMapper;
        this.releaseMapper = releaseMapper;
        this.commitmentMapper = commitmentMapper;
        this.testPlanMapper = testPlanMapper;
        this.timeLogMapper = timeLogMapper;
        this.categoryMapper = categoryMapper;
        this.userMapper = userMapper;
        this.workspaceMapper = workspaceMapper;
        this.noteMapper = noteMapper;
        this.projectAccess = projectAccess;
        this.json = json;
        this.caseSetService = caseSetService;
        this.passwordEncoder = passwordEncoder;
    }

    /* ==================== 聚合 ==================== */

    public DeliveryNoteResponse aggregate(String workspaceId, String userId, String versionId, String releaseId) {
        ProjectVersion version = requireVersion(workspaceId, versionId);
        /* 集级交付说明合并覆盖项目的任务与缺陷，必须覆盖项目全部可见才可读，避免带出未授权项目的数据 */
        assertVersionView(workspaceId, userId, version);
        DeliveryNote note = noteMapper.selectByVersion(workspaceId, versionId);
        List<VersionRelease> records = releaseMapper.selectRecords(workspaceId, versionId);
        VersionRelease selected = pickRelease(records, wantedRelease(releaseId, note));
        DeliveryNoteResponse resp = build(workspaceId, userId, version, note, records, selected);
        resp.setCanEdit(projectAccess.canWrite(workspaceId, userId, version.getReqId()));
        resp.setCanSnapshot(resp.getCanEdit());
        resp.setCanShare(isDeliveryEvidence(selected) && !"internal".equals(toneOf(resp.getOptions())));
        return resp;
    }

    /* ==================== 计划维度聚合 ==================== */

    /**
     * 计划维度交付说明：一份计划覆盖的版本各成一章，事实切片逐版本保留，
     * 不做跨版本合数（质量/缺陷/需求按版本可重复），只在顶部给可安全相加的承诺、项目与工时总量。
     */
    public DeliveryNoteResponse aggregatePlan(String workspaceId, String userId, String planId) {
        VersionReleasePlan plan = requirePlan(workspaceId, planId);
        List<PlanVersionRow> rows = planVersionRows(workspaceId, planId);
        assertPlanView(workspaceId, userId, rows);
        DeliveryNotePlan note = noteMapper.selectPlanByPlan(workspaceId, planId);
        DeliveryNoteResponse resp = buildPlan(workspaceId, userId, plan, rows, note);
        boolean canWrite = canWritePlan(workspaceId, userId, rows);
        resp.setCanEdit(canWrite);
        resp.setCanSnapshot(canWrite);
        resp.setCanShare(canWrite && planEvidence(resp)
                && !"internal".equals(toneOf(resp.getOptions())));
        return resp;
    }

    /** 事实聚合：计划章节与顶层汇总共用；不含任何权限判断 */
    private DeliveryNoteResponse buildPlan(String workspaceId, String userId, VersionReleasePlan plan,
                                           List<PlanVersionRow> rows, DeliveryNotePlan note) {
        DeliveryNoteResponse r = new DeliveryNoteResponse();
        r.setScopeType("plan");
        r.setScopeId(plan.getId());
        r.setScopeName(planScopeName(plan, rows));
        r.setVersionName(r.getScopeName());
        String soleProject = soleProjectId(rows);
        Requirement project = soleProject == null ? null : reqMapper.selectById(soleProject);
        r.setProjectId(soleProject);
        r.setProjectName(project != null ? project.getName()
                : rows.size() > 1 ? "跨 " + projectCount(rows) + " 个项目" : "未归属项目");
        r.setOwnerName(resolvePlanOwner(plan, userId));
        r.setGeneratedAt(LocalDateTime.now());
        r.setLocked(false);

        Map<String, Object> options = defaultOptions();
        String audience = null;
        String support = null;
        String acceptanceNote = null;
        if (note != null) {
            options.putAll(readMap(note.getOptions()));
            r.setNarratives(readStringMap(note.getNarratives()));
            r.setConfirmed(readList(note.getConfirmed()));
            r.setRevision(note.getRevision());
            audience = note.getAudience();
            support = note.getSupportContact();
            acceptanceNote = note.getAcceptance();
        }
        r.setOptions(options);
        r.setAudience(audience);
        r.setSupportContact(support);
        r.setAcceptanceNote(acceptanceNote);

        r.setPlan(planInfo(plan, rows));

        Map<String, DeliveryNoteResponse.DefectRow> openById = new LinkedHashMap<String, DeliveryNoteResponse.DefectRow>();
        Map<String, DeliveryNoteResponse.DefectRow> fixedById = new LinkedHashMap<String, DeliveryNoteResponse.DefectRow>();
        Map<String, Integer> effortByModule = new LinkedHashMap<String, Integer>();
        Map<String, Integer> effortByMember = new LinkedHashMap<String, Integer>();
        int workMinutes = 0, estimateMinutes = 0, chapterMissingEffort = 0;
        int qualityPlans = 0, qualityCases = 0, qualityExecuted = 0, qualityPassed = 0;
        int qualityFailed = 0, qualityBlocked = 0, qualitySkipped = 0, qualityMissing = 0;
        int evidenceCount = 0, verifiedChapters = 0, partialChapters = 0, pendingSignOff = 0;
        Set<String> basis = new LinkedHashSet<String>();
        Set<String> conditions = new LinkedHashSet<String>();
        LocalDate periodStart = null, periodEnd = null;

        for (PlanVersionRow row : rows) {
            ProjectVersion version = requireVersion(workspaceId, row.getVersionId());
            List<VersionRelease> planRecords = new ArrayList<VersionRelease>();
            for (VersionRelease record : releaseMapper.selectRecords(workspaceId, version.getId())) {
                if (plan.getId().equals(record.getPlanId())) {
                    planRecords.add(record);
                }
            }
            VersionRelease selected = pickRelease(planRecords, null);
            DeliveryNoteResponse doc = build(workspaceId, userId, version, null, planRecords, selected);

            DeliveryNoteResponse.PlanVersionChapter chapter = new DeliveryNoteResponse.PlanVersionChapter();
            chapter.setVersionId(version.getId());
            chapter.setVersionName(version.getName());
            chapter.setReqId(version.getReqId());
            chapter.setProjectName(row.getProjectName());
            chapter.setVersionStatus(version.getStatus());
            chapter.setTargetDate(version.getTargetDate());
            chapter.setReleased(selected != null);
            chapter.setEvidenceKind(doc.getEvidenceKind());
            chapter.setRelease(doc.getRelease());
            chapter.setCounts(doc.getCounts());
            chapter.setQuality(doc.getQuality());
            chapter.setDefects(doc.getDefects());
            chapter.setEffort(doc.getEffort());
            chapter.setAcceptance(doc.getAcceptance());
            r.getVersionChapters().add(chapter);

            for (DeliveryNoteResponse.ScopeRow item : doc.getScope()) {
                item.setVersionId(version.getId());
                item.setVersionName(version.getName());
                r.getScope().add(item);
            }
            for (DeliveryNoteResponse.DemandRow demand : doc.getDemands()) {
                demand.setVersionId(version.getId());
                demand.setVersionName(version.getName());
                r.getDemands().add(demand);
            }
            for (DeliveryNoteResponse.ChangeRow change : doc.getChanges()) {
                change.setVersionId(version.getId());
                change.setVersionName(version.getName());
                r.getChanges().add(change);
            }
            for (DeliveryNoteResponse.RiskRow risk : doc.getRisks()) {
                risk.setVersionId(version.getId());
                risk.setVersionName(version.getName());
                r.getRisks().add(risk);
            }
            for (DeliveryNoteResponse.EvidenceRow evidence : doc.getEvidence()) {
                evidence.setVersionId(version.getId());
                evidence.setVersionName(version.getName());
                r.getEvidence().add(evidence);
                evidenceCount++;
            }
            for (DeliveryNoteResponse.DefectRow defect : doc.getDefects().getOpen()) {
                if (!openById.containsKey(defect.getId())) {
                    defect.setProjectId(version.getReqId());
                    defect.setProjectName(row.getProjectName());
                    openById.put(defect.getId(), defect);
                }
            }
            for (DeliveryNoteResponse.DefectRow defect : doc.getDefects().getFixed()) {
                if (!fixedById.containsKey(defect.getId())) {
                    defect.setProjectId(version.getReqId());
                    defect.setProjectName(row.getProjectName());
                    fixedById.put(defect.getId(), defect);
                }
            }
            DeliveryNoteResponse.Quality q = doc.getQuality();
            qualityPlans += nz(q.getPlanCount());
            qualityCases += nz(q.getCaseCount());
            qualityExecuted += nz(q.getExecutedCount());
            qualityPassed += nz(q.getPassedCount());
            qualityFailed += nz(q.getFailedCount());
            qualityBlocked += nz(q.getBlockedCount());
            qualitySkipped += nz(q.getSkippedCount());
            if (Boolean.TRUE.equals(q.getMissing())) {
                qualityMissing++;
            }
            DeliveryNoteResponse.Effort e = doc.getEffort();
            workMinutes += nz(e.getWorkMinutes());
            estimateMinutes += nz(e.getEstimateMinutes());
            if (Boolean.TRUE.equals(e.getMissing())) {
                chapterMissingEffort++;
            }
            for (DeliveryNoteResponse.Bar bar : e.getByModule()) {
                addBar(effortByModule, bar);
            }
            for (DeliveryNoteResponse.Bar bar : e.getByMember()) {
                addBar(effortByMember, bar);
            }
            DeliveryNoteResponse.Acceptance a = doc.getAcceptance();
            if (a != null) {
                if ("verified".equals(a.getConclusionKind())) {
                    verifiedChapters++;
                } else if ("partial".equals(a.getConclusionKind())) {
                    partialChapters++;
                }
                for (String basisText : a.getBasis()) {
                    basis.add(version.getName() + " · " + basisText);
                }
                conditions.addAll(a.getConditions());
                if (Boolean.TRUE.equals(a.getSignOffPending())) {
                    pendingSignOff++;
                }
            }
            periodStart = earlier(periodStart, periodStart(version, Collections.<VersionCommitmentTask>emptyList()));
            LocalDate end = periodEnd(version, selected);
            periodEnd = later(periodEnd, end);
        }

        /* 顶层数字按工作项 / 需求 ID 去重：同一项被多个版本纳入只计一次，分章仍按版本列出 */
        r.setCounts(dedupeCounts(r.getScope()));
        r.setDemandSummary(dedupeDemandSummary(r.getDemands()));
        r.setProjects(planProjectRows(rows, r.getCounts()));
        r.setQuality(planQuality(qualityPlans, qualityCases, qualityExecuted, qualityPassed, qualityFailed,
                qualityBlocked, qualitySkipped, qualityMissing, openById.size() + fixedById.size(), rows.size()));
        r.setDefects(planDefects(openById, fixedById));
        r.setEffort(planEffort(workMinutes, estimateMinutes, effortByModule, effortByMember,
                chapterMissingEffort, rows.size()));
        r.setAcceptance(planAcceptance(r, basis, conditions, verifiedChapters, partialChapters,
                pendingSignOff, rows.size(), planEvidence(r)));
        r.setPeriodStart(periodStart);
        r.setPeriodEnd(periodEnd);
        r.setTargetDate(rows.size() == 1 ? rows.get(0).getTargetDate() : periodEnd);
        r.setEvidenceKind(planEvidence(r) ? "release_snapshot" : "planned_scope");
        fillCalibers(r);
        r.setRevisions(planRevisions(workspaceId, plan.getId()));
        r.setDocNo(nextPlanDocNo(workspaceId, plan.getId()));
        collectPlanMissing(r, rows, evidenceCount);
        return r;
    }

    private boolean planEvidence(DeliveryNoteResponse r) {
        if (r.getVersionChapters() == null || r.getVersionChapters().isEmpty()) {
            return false;
        }
        for (DeliveryNoteResponse.PlanVersionChapter chapter : r.getVersionChapters()) {
            if (!Boolean.TRUE.equals(chapter.getReleased())) {
                return false;
            }
        }
        return true;
    }

    private void collectPlanMissing(DeliveryNoteResponse r, List<PlanVersionRow> rows, int evidenceCount) {
        int missingChapters = 0;
        for (DeliveryNoteResponse.PlanVersionChapter chapter : r.getVersionChapters()) {
            if (!Boolean.TRUE.equals(chapter.getReleased())) {
                missingChapters++;
            }
        }
        if (missingChapters > 0) {
            r.getMissing().add("计划内 " + missingChapters + " 个版本尚无本计划的成功生产发布：客户版不可导出与分享");
        }
        if (evidenceCount == 0) {
            r.getMissing().add("计划内还没有任何成功生产发布记录：本文档为内部草稿");
        }
        for (DeliveryNoteResponse.PlanVersionChapter chapter : r.getVersionChapters()) {
            if (Boolean.TRUE.equals(chapter.getQuality().getMissing())) {
                r.getMissing().add(chapter.getVersionName() + "：未创建测试计划或未圈选用例，不推断质量水平");
            }
            if (Boolean.TRUE.equals(chapter.getEffort().getMissing())) {
                r.getMissing().add(chapter.getVersionName() + "：没有计时与补记，投入未记录");
            }
        }
        if (rows.size() > 1) {
            r.getMissing().add("质量、缺陷与投入按版本分章列出，不做跨版本合计，避免同一用例或缺陷被重复计算");
        }
    }

    private DeliveryNoteResponse.PlanInfo planInfo(VersionReleasePlan plan, List<PlanVersionRow> rows) {
        DeliveryNoteResponse.PlanInfo info = new DeliveryNoteResponse.PlanInfo();
        info.setId(plan.getId());
        info.setPlanNo(plan.getPlanNo());
        info.setPlannedAt(plan.getPlannedAt());
        info.setStatus(plan.getStatus());
        info.setStatusName(planStatusName(plan.getStatus()));
        info.setEnvironment(plan.getEnvironment());
        info.setEnvironmentName(environmentName(plan.getEnvironment()));
        info.setCoverage(plan.getCoverage());
        info.setTargets(plan.getTargetKeys() == null ? new ArrayList<String>() : plan.getTargetKeys());
        info.setNotes(Texts.trimToNull(plan.getNotes()));
        info.setRisks(Texts.trimToNull(plan.getRisks()));
        info.setTaskCount(releaseMapper.selectPlannedTaskIds(plan.getWorkspaceId(), plan.getId()).size());
        AppUser owner = plan.getOwnerUserId() == null ? null : userMapper.selectById(plan.getOwnerUserId());
        info.setOwnerName(owner == null ? null : Texts.trimToNull(owner.getDisplayName()));
        Set<String> projectNames = new LinkedHashSet<String>();
        for (PlanVersionRow row : rows) {
            info.getVersionNames().add(row.getProjectName() + " · " + row.getVersionName());
            projectNames.add(row.getProjectName());
        }
        info.getProjectNames().addAll(projectNames);
        info.setVersionCount(rows.size());
        return info;
    }

    private String planScopeName(VersionReleasePlan plan, List<PlanVersionRow> rows) {
        String no = Nos.releasePlan(plan.getPlanNo());
        String head = Texts.trimToNull(no) == null ? "发布计划" : "发布计划 " + no;
        if (rows.size() == 1) {
            return head + " · " + rows.get(0).getProjectName() + " · " + rows.get(0).getVersionName();
        }
        return head + " · 跨 " + projectCount(rows) + " 个项目 · " + rows.size() + " 个版本";
    }

    private static String soleProjectId(List<PlanVersionRow> rows) {
        String id = null;
        for (PlanVersionRow row : rows) {
            if (id == null) {
                id = row.getReqId();
            } else if (!id.equals(row.getReqId())) {
                return null;
            }
        }
        return id;
    }

    private static int projectCount(List<PlanVersionRow> rows) {
        Set<String> ids = new LinkedHashSet<String>();
        for (PlanVersionRow row : rows) {
            ids.add(row.getReqId());
        }
        return ids.size();
    }

    private String resolvePlanOwner(VersionReleasePlan plan, String userId) {
        String id = Texts.trimToNull(plan.getOwnerUserId());
        if (id == null) {
            id = userId;
        }
        AppUser user = id == null ? null : userMapper.selectById(id);
        return user == null || Texts.trimToNull(user.getDisplayName()) == null ? "未指派" : user.getDisplayName();
    }

    /* 计划覆盖的多个版本可能纳入同一工作项：顶层口径按 ID 去重，状态取较强的一侧（已上线 > 已完成 > 未纳入 > 延后） */
    static DeliveryNoteResponse.Counts dedupeCounts(List<DeliveryNoteResponse.ScopeRow> scope) {
        Map<String, DeliveryNoteResponse.ScopeRow> unique = new LinkedHashMap<String, DeliveryNoteResponse.ScopeRow>();
        for (DeliveryNoteResponse.ScopeRow row : scope) {
            DeliveryNoteResponse.ScopeRow old = unique.get(row.getId());
            if (old == null || scopeRank(row.getState()) > scopeRank(old.getState())) {
                unique.put(row.getId(), row);
            }
        }
        DeliveryNoteResponse.Counts c = new DeliveryNoteResponse.Counts();
        int released = 0, deferred = 0, done = 0, doing = 0;
        int newCount = 0, improveCount = 0, fixCount = 0, otherCount = 0, unlinked = 0;
        for (DeliveryNoteResponse.ScopeRow row : unique.values()) {
            if ("released".equals(row.getState())) {
                released++;
            } else if ("deferred".equals(row.getState())) {
                deferred++;
            } else if ("done".equals(row.getState()) || row.getCompletedAt() != null) {
                done++;
            } else {
                doing++;
            }
            String kind = row.getKind();
            if (kind == null) {
                unlinked++;
            } else if ("new".equals(kind)) {
                newCount++;
            } else if ("improve".equals(kind)) {
                improveCount++;
            } else if ("fix".equals(kind)) {
                fixCount++;
            } else {
                otherCount++;
            }
        }
        c.setPlanned(unique.size());
        c.setCurrentBound(unique.size() - deferred);
        c.setReleased(released);
        c.setDeferred(deferred);
        c.setPending(unique.size() - released - deferred);
        c.setDone(done);
        c.setDoing(doing);
        c.setNewCount(newCount);
        c.setImproveCount(improveCount);
        c.setFixCount(fixCount);
        c.setOtherCount(otherCount);
        c.setUnlinkedCount(unlinked);
        return c;
    }

    private static int scopeRank(String state) {
        if ("released".equals(state)) return 4;
        if ("done".equals(state)) return 3;
        if ("pending".equals(state)) return 2;
        return 1;
    }

    /* 同一需求跨版本出现时顶层只计一条，兑现状态取计划内最好结果；分章明细保持按版本 */
    static DeliveryNoteResponse.DemandSummary dedupeDemandSummary(List<DeliveryNoteResponse.DemandRow> demands) {
        Map<String, String> stateById = new LinkedHashMap<String, String>();
        for (DeliveryNoteResponse.DemandRow row : demands) {
            String key = Texts.trimToNull(row.getId()) != null ? "id:" + row.getId() : "title:" + String.valueOf(row.getTitle());
            String old = stateById.get(key);
            if (old == null || demandRank(row.getState()) > demandRank(old)) {
                stateById.put(key, row.getState());
            }
        }
        DeliveryNoteResponse.DemandSummary summary = new DeliveryNoteResponse.DemandSummary();
        int fulfilled = 0, partial = 0, deferred = 0, pending = 0;
        for (String state : stateById.values()) {
            if ("fulfilled".equals(state)) {
                fulfilled++;
            } else if ("partial".equals(state)) {
                partial++;
            } else if ("deferred".equals(state)) {
                deferred++;
            } else {
                pending++;
            }
        }
        summary.setTotal(stateById.size());
        summary.setFulfilled(fulfilled);
        summary.setPartial(partial);
        summary.setDeferred(deferred);
        summary.setPending(pending);
        summary.setRatePct(stateById.isEmpty() ? 0 : Math.round(fulfilled * 100f / stateById.size()));
        return summary;
    }

    private static int demandRank(String state) {
        if ("fulfilled".equals(state)) return 4;
        if ("partial".equals(state)) return 3;
        if ("deferred".equals(state)) return 2;
        return 1;
    }

    private static void addBar(Map<String, Integer> into, DeliveryNoteResponse.Bar bar) {
        String name = bar.getName() == null ? "未记录" : bar.getName();
        Integer old = into.get(name);
        into.put(name, (old == null ? 0 : old) + nz(bar.getMinutes()));
    }

    private static DeliveryNoteResponse.Bar barOf(String name, int minutes, int total) {
        DeliveryNoteResponse.Bar bar = new DeliveryNoteResponse.Bar();
        bar.setName(name);
        bar.setMinutes(minutes);
        bar.setPct(total <= 0 ? 0 : Math.round(minutes * 1000f / total) / 10);
        return bar;
    }

    private static List<DeliveryNoteResponse.Bar> mergedBars(Map<String, Integer> source) {
        List<DeliveryNoteResponse.Bar> list = new ArrayList<DeliveryNoteResponse.Bar>();
        int total = 0;
        for (Integer value : source.values()) {
            total += value == null ? 0 : value;
        }
        for (Map.Entry<String, Integer> entry : source.entrySet()) {
            list.add(barOf(entry.getKey(), entry.getValue() == null ? 0 : entry.getValue(), total));
        }
        Collections.sort(list, new Comparator<DeliveryNoteResponse.Bar>() {
            @Override
            public int compare(DeliveryNoteResponse.Bar a, DeliveryNoteResponse.Bar b) {
                return Integer.compare(b.getMinutes(), a.getMinutes());
            }
        });
        return list;
    }

    private static DeliveryNoteResponse.Quality planQuality(int plans, int cases, int executed, int passed,
                                                           int failed, int blocked, int skipped, int missing,
                                                           int defects, int chapters) {
        DeliveryNoteResponse.Quality q = new DeliveryNoteResponse.Quality();
        q.setPlanCount(plans);
        q.setCaseCount(cases);
        q.setExecutedCount(executed);
        q.setPassedCount(passed);
        q.setFailedCount(failed);
        q.setBlockedCount(blocked);
        q.setSkippedCount(skipped);
        q.setUnexecutedCount(Math.max(0, cases - executed));
        q.setDefectCount(defects);
        int base = executed - skipped;
        q.setPassRatePct(base <= 0 ? null : Math.round(passed * 1000f / base) / 10d);
        q.setCoveragePct(cases == 0 ? null : Math.round(executed * 1000f / cases) / 10d);
        q.setMissing(plans == 0 || cases == 0 || missing == chapters);
        q.setPlanName(plans == 0 ? null : "按版本累计 " + plans + " 个测试计划");
        return q;
    }

    private static DeliveryNoteResponse.Defects planDefects(
            Map<String, DeliveryNoteResponse.DefectRow> open,
            Map<String, DeliveryNoteResponse.DefectRow> fixed) {
        DeliveryNoteResponse.Defects d = new DeliveryNoteResponse.Defects();
        Map<String, int[]> bySeverity = new LinkedHashMap<String, int[]>();
        for (String severity : DefectMeta.SEVERITIES) {
            bySeverity.put(severity, new int[2]);
        }
        int blockerOpen = 0;
        d.getOpen().addAll(open.values());
        d.getFixed().addAll(fixed.values());
        for (DeliveryNoteResponse.DefectRow row : d.getOpen()) {
            String severity = severityOf(row.getSeverity());
            int[] agg = severityBucket(bySeverity, severity);
            agg[0]++;
            agg[1]++;
            if (Boolean.TRUE.equals(row.getBlocksAcceptance())) {
                blockerOpen++;
            }
        }
        for (DeliveryNoteResponse.DefectRow row : d.getFixed()) {
            severityBucket(bySeverity, severityOf(row.getSeverity()))[0]++;
        }
        for (Map.Entry<String, int[]> entry : bySeverity.entrySet()) {
            if (entry.getValue()[0] == 0) {
                continue;
            }
            DeliveryNoteResponse.SeverityRow row = new DeliveryNoteResponse.SeverityRow();
            row.setSeverity(entry.getKey());
            row.setSeverityName(severityName(entry.getKey()));
            row.setTotal(entry.getValue()[0]);
            row.setOpen(entry.getValue()[1]);
            d.getBySeverity().add(row);
        }
        Collections.sort(d.getOpen(), new Comparator<DeliveryNoteResponse.DefectRow>() {
            @Override
            public int compare(DeliveryNoteResponse.DefectRow a, DeliveryNoteResponse.DefectRow b) {
                int rank = Integer.compare(severityRank(a.getSeverity()), severityRank(b.getSeverity()));
                return rank != 0 ? rank : String.valueOf(a.getSeverity()).compareTo(String.valueOf(b.getSeverity()));
            }
        });
        d.setTotalCount(d.getOpen().size() + d.getFixed().size());
        d.setFixedCount(d.getFixed().size());
        d.setOpenCount(d.getOpen().size());
        d.setBlockerOpenCount(blockerOpen);
        d.setMissing(d.getOpen().isEmpty() && d.getFixed().isEmpty());
        return d;
    }

    private static DeliveryNoteResponse.Effort planEffort(int workMinutes, int estimateMinutes,
                                                          Map<String, Integer> byModule,
                                                          Map<String, Integer> byMember,
                                                          int missingChapters, int chapters) {
        DeliveryNoteResponse.Effort e = new DeliveryNoteResponse.Effort();
        e.setWorkMinutes(workMinutes);
        e.setEstimateMinutes(estimateMinutes);
        e.setDeviationMinutes(workMinutes - estimateMinutes);
        e.setDeviationPct(estimateMinutes <= 0 ? null
                : Math.round((workMinutes - estimateMinutes) * 1000f / estimateMinutes) / 10d);
        e.setMemberCount(byMember.size());
        e.setByModule(mergedBars(byModule));
        e.setByMember(mergedBars(byMember));
        e.setMissing(workMinutes <= 0 || missingChapters == chapters);
        return e;
    }

    private static DeliveryNoteResponse.Acceptance planAcceptance(DeliveryNoteResponse r, Set<String> basis,
                                                                 Set<String> conditions, int verified, int partial,
                                                                 int pendingSignOff, int chapters, boolean evidence) {
        DeliveryNoteResponse.Acceptance a = new DeliveryNoteResponse.Acceptance();
        a.getBasis().addAll(basis);
        a.getConditions().addAll(conditions);
        a.setBlockerCount(nz(r.getDefects().getBlockerOpenCount()));
        if (verified == chapters) {
            a.setConclusionKind("verified");
        } else if (verified > 0 || partial > 0) {
            a.setConclusionKind("partial");
        } else {
            a.setConclusionKind("unverified");
        }
        a.setSignOffPending(pendingSignOff > 0 || !evidence);
        a.setNote(r.getAcceptanceNote());
        return a;
    }

    private static List<DeliveryNoteResponse.ProjectRow> planProjectRows(List<PlanVersionRow> rows,
                                                                         DeliveryNoteResponse.Counts counts) {
        Map<String, DeliveryNoteResponse.ProjectRow> map = new LinkedHashMap<String, DeliveryNoteResponse.ProjectRow>();
        for (PlanVersionRow row : rows) {
            DeliveryNoteResponse.ProjectRow project = map.get(row.getReqId());
            if (project == null) {
                project = new DeliveryNoteResponse.ProjectRow();
                project.setId(row.getReqId());
                project.setName(row.getProjectName());
                project.setReleasedCount(0);
                project.setPendingCount(0);
                project.setTaskCount(0);
                map.put(row.getReqId(), project);
            }
            project.setTaskCount(nz(project.getTaskCount()) + 1);
        }
        return new ArrayList<DeliveryNoteResponse.ProjectRow>(map.values());
    }

    private static LocalDate earlier(LocalDate a, LocalDate b) {
        if (a == null) return b;
        if (b == null) return a;
        return a.isBefore(b) ? a : b;
    }

    private static LocalDate later(LocalDate a, LocalDate b) {
        if (a == null) return b;
        if (b == null) return a;
        return a.isAfter(b) ? a : b;
    }

    private VersionReleasePlan requirePlan(String workspaceId, String planId) {
        VersionReleasePlan plan = releaseMapper.selectPlan(workspaceId, planId);
        if (plan == null) {
            throw AppException.notFound("发布计划不存在：" + planId);
        }
        return plan;
    }

    private List<PlanVersionRow> planVersionRows(String workspaceId, String planId) {
        List<PlanVersionRow> rows = releaseMapper.selectPlanVersions(workspaceId, planId);
        if (rows.isEmpty()) {
            throw AppException.notFound("发布计划没有覆盖版本：" + planId);
        }
        return rows;
    }

    /** 集级版本内容横跨覆盖项目：覆盖范围内每个项目都可见，才能读完整交付说明 */
    private void assertVersionView(String workspaceId, String userId, ProjectVersion version) {
        for (String projectId : versionProjectIds(workspaceId, version)) {
            try {
                projectAccess.assertView(workspaceId, userId, projectId);
            } catch (AppException ex) {
                if (ex.getCode() == 404) {
                    throw AppException.notFound("该版本覆盖的项目中有你无权查看的项目；交付说明仅对可见全部覆盖项目的成员开放");
                }
                throw ex;
            }
        }
    }

    private void assertPlanView(String workspaceId, String userId, List<PlanVersionRow> rows) {
        for (PlanVersionRow row : rows) {
            ProjectVersion version = row.getVersionId() == null ? null : versionMapper.selectById(row.getVersionId());
            if (version != null) {
                assertVersionView(workspaceId, userId, version);
            } else {
                try {
                    projectAccess.assertView(workspaceId, userId, row.getReqId());
                } catch (AppException ex) {
                    if (ex.getCode() == 404) {
                        throw AppException.notFound("发布计划覆盖的项目中有你无权查看的项目；交付说明仅对可见全部覆盖项目的成员开放");
                    }
                    throw ex;
                }
            }
        }
    }

    private boolean canWritePlan(String workspaceId, String userId, List<PlanVersionRow> rows) {
        for (PlanVersionRow row : rows) {
            if (!projectAccess.canWrite(workspaceId, userId, row.getReqId())) {
                return false;
            }
        }
        return true;
    }

    private void assertPlanWrite(String workspaceId, String userId, List<PlanVersionRow> rows) {
        for (PlanVersionRow row : rows) {
            projectAccess.assertWrite(workspaceId, userId, row.getReqId());
        }
    }

    /** 事实聚合：编制侧与快照回放共用，不含任何权限判断 */
    private DeliveryNoteResponse build(String workspaceId, String userId, ProjectVersion version,
                                       DeliveryNote note, List<VersionRelease> records, VersionRelease selected) {
        String versionId = version.getId();
        String reqId = version.getReqId();
        Requirement project = reqId == null ? null : reqMapper.selectById(reqId);
        DeliveryNoteResponse r = new DeliveryNoteResponse();
        r.setVersionId(versionId);
        r.setVersionName(version.getName());
        r.setVersionStatus(version.getStatus());
        r.setVersionDescription(version.getDescription());
        r.setProjectId(reqId);
        r.setProjectName(project == null ? "未归属项目" : project.getName());
        r.setOwnerName(resolveOwner(project, userId));
        r.setTargetDate(version.getTargetDate());
        r.setGeneratedAt(LocalDateTime.now());
        r.setLocked(false);

        Map<String, Object> options = defaultOptions();
        String audience = null;
        String support = null;
        String acceptanceNote = null;
        if (note != null) {
            options.putAll(readMap(note.getOptions()));
            r.setNarratives(readStringMap(note.getNarratives()));
            r.setConfirmed(readList(note.getConfirmed()));
            r.setRevision(note.getRevision());
            audience = note.getAudience();
            support = note.getSupportContact();
            acceptanceNote = note.getAcceptance();
        }
        r.setOptions(options);
        r.setAudience(audience);
        r.setSupportContact(support);
        r.setAcceptanceNote(acceptanceNote);

        boolean evidence = isDeliveryEvidence(selected);
        r.setEvidenceKind(evidence ? "release_snapshot"
                : "released".equals(version.getStatus()) ? "no_release_record" : "planned_scope");
        r.setReleaseRecordId(selected == null ? null : selected.getId());
        r.setReleaseOptions(releaseOptions(records));
        r.setRelease(releaseInfo(selected, records, version.getTargetDate()));

        /* 当前状态：范围、缺陷、需求兑现都从这里派生；集级版本按覆盖项目合并 */
        List<String> coverageIds = versionProjectIds(workspaceId, version);
        List<Task> projectTasks = versionTasks(workspaceId, version);
        versionTaskMapper.enrichTasks(workspaceId, projectTasks);
        Map<String, Integer> minutes = taskMinutes(workspaceId, projectTasks);
        Map<String, String> modules = moduleNames(workspaceId);

        List<VersionReleaseItem> items = evidence
                ? releaseMapper.selectItems(workspaceId, selected.getId()) : Collections.<VersionReleaseItem>emptyList();
        Set<String> publishedIds = new LinkedHashSet<String>();
        Map<String, VersionReleaseItem> publishedItems = new LinkedHashMap<String, VersionReleaseItem>();
        for (VersionReleaseItem item : items) {
            if ("published".equals(item.getDisposition())) {
                publishedIds.add(item.getTaskId());
                publishedItems.put(item.getTaskId(), item);
            }
        }

        List<VersionCommitmentTask> commitment = new ArrayList<VersionCommitmentTask>();
        for (VersionCommitmentTask row : commitmentMapper.selectByReq(workspaceId, reqId)) {
            if (versionId.equals(row.getVersionId())) {
                commitment.add(row);
            }
        }
        List<Task> bound = new ArrayList<Task>();
        Map<String, Task> byId = new LinkedHashMap<String, Task>();
        for (Task t : projectTasks) {
            byId.put(t.getId(), t);
            if (t.getVersionIds().contains(versionId)) {
                bound.add(t);
            }
        }
        Set<String> boundIds = new LinkedHashSet<String>();
        for (Task t : bound) {
            boundIds.add(t.getId());
        }

        r.setBaseline(baseline(version, commitment, boundIds, byId, evidence, selected));
        Map<String, Demand> demandMap = demandIndex(workspaceId, versionId, bound, publishedItems);
        Map<String, String> projectNames = new LinkedHashMap<String, String>();
        projectNames.put(reqId, r.getProjectName());
        fillScope(r, version, bound, commitment, byId, publishedIds, publishedItems, minutes, modules, evidence,
                demandMap, projectNames);
        fillDemands(r, workspaceId, versionId, bound, publishedIds, publishedItems, modules, evidence, demandMap);
        fillChanges(r, workspaceId, versionId, version, selected, records);
        fillQuality(r, workspaceId, coverageIds, versionId);
        fillDefects(r, versionId, projectTasks, minutes, modules);
        fillEffort(r, bound, publishedItems, minutes, modules, evidence);
        fillPlan(r, workspaceId, versionId, selected);
        fillRisksAndAcceptance(r, version, evidence);
        fillEvidence(r, version, selected, records);
        fillCalibers(r);
        r.setRevisions(revisions(workspaceId, versionId));
        r.setDocNo(nextDocNo(workspaceId, versionId));
        r.setPeriodStart(periodStart(version, commitment));
        r.setPeriodEnd(periodEnd(version, selected));
        collectMissing(r);
        return r;
    }

    private LocalDate periodStart(ProjectVersion version, List<VersionCommitmentTask> commitment) {
        if (version.getStartDate() != null) {
            return version.getStartDate();
        }
        if (version.getCommitmentAt() != null) {
            return version.getCommitmentAt().toLocalDate();
        }
        return version.getCreatedAt() == null ? null : version.getCreatedAt().toLocalDate();
    }

    private LocalDate periodEnd(ProjectVersion version, VersionRelease selected) {
        if (selected != null && selected.getPublishedOn() != null) {
            return selected.getPublishedOn();
        }
        if (version.getReleasedAt() != null) {
            return version.getReleasedAt().toLocalDate();
        }
        if (version.getEndedAt() != null) {
            return version.getEndedAt().toLocalDate();
        }
        return LocalDate.now();
    }

    private DeliveryNoteResponse.Baseline baseline(ProjectVersion version, List<VersionCommitmentTask> commitment,
                                                   Set<String> boundIds, Map<String, Task> byId,
                                                   boolean evidence, VersionRelease selected) {
        DeliveryNoteResponse.Baseline b = new DeliveryNoteResponse.Baseline();
        b.setCapturedAt(version.getCommitmentAt());
        b.setTaskCount(commitment.size());
        int estimate = 0;
        int added = 0;
        int addedEstimate = 0;
        int removed = 0;
        int removedEstimate = 0;
        Set<String> committedIds = new LinkedHashSet<String>();
        for (VersionCommitmentTask row : commitment) {
            estimate += nz(row.getEstimateMinutes());
            committedIds.add(row.getTaskId());
            if (!boundIds.contains(row.getTaskId())) {
                removed++;
                removedEstimate += nz(row.getEstimateMinutes());
                b.getRemovedTitles().add(row.getTaskTitle());
            }
        }
        for (String id : boundIds) {
            if (!committedIds.contains(id)) {
                added++;
                Task t = byId.get(id);
                int est = t == null ? 0 : nz(t.getEstimateMinutes());
                addedEstimate += est;
                b.getAddedTitles().add(t == null ? id : t.getTitle());
            }
        }
        b.setEstimateMinutes(estimate);
        b.setAddedCount(commitment.isEmpty() ? 0 : added);
        b.setAddedEstimateMinutes(commitment.isEmpty() ? 0 : addedEstimate);
        b.setRemovedCount(removed);
        b.setRemovedEstimateMinutes(removedEstimate);
        b.setTargetDate(version.getTargetDate());
        LocalDate publishedOn = selected == null ? null : selected.getPublishedOn();
        b.setLate(version.getCommitmentAt() != null && publishedOn != null
                && version.getCommitmentAt().toLocalDate().isAfter(publishedOn));
        return b;
    }

    /** 报告里参与归组的需求：本版本范围内 + 发布快照里出现过的（需求可能已改版本）。 */
    private Map<String, Demand> demandIndex(String workspaceId, String versionId, List<Task> bound,
                                            Map<String, VersionReleaseItem> publishedItems) {
        Map<String, Demand> demands = new LinkedHashMap<String, Demand>();
        for (Demand d : demandMapper.selectByVersion(workspaceId, versionId)) {
            demands.put(d.getId(), d);
        }
        LinkedHashSet<String> missingIds = new LinkedHashSet<String>();
        for (Task t : bound) {
            if (t.getDemandId() != null && !demands.containsKey(t.getDemandId())) {
                missingIds.add(t.getDemandId());
            }
        }
        for (VersionReleaseItem item : publishedItems.values()) {
            if (item.getDemandId() != null && !demands.containsKey(item.getDemandId())) {
                missingIds.add(item.getDemandId());
            }
        }
        for (String id : missingIds) {
            Demand d = demandMapper.selectById(id);
            if (d != null && workspaceId.equals(d.getWorkspaceId())) {
                demands.put(id, d);
            }
        }
        return demands;
    }

    private void fillScope(DeliveryNoteResponse r, ProjectVersion version, List<Task> bound,
                           List<VersionCommitmentTask> commitment, Map<String, Task> byId,
                           Set<String> publishedIds, Map<String, VersionReleaseItem> publishedItems,
                           Map<String, Integer> minutes, Map<String, String> modules, boolean evidence,
                           Map<String, Demand> demandMap, Map<String, String> projectNames) {
        String versionId = version.getId();
        LocalDateTime publishedAt = r.getRelease() == null ? null : r.getRelease().getOccurredAt();
        List<DeliveryNoteResponse.ScopeRow> rows = new ArrayList<DeliveryNoteResponse.ScopeRow>();
        int released = 0;
        int done = 0;
        int doing = 0;
        for (Task t : bound) {
            DeliveryNoteResponse.ScopeRow row = new DeliveryNoteResponse.ScopeRow();
            row.setId(t.getId());
            row.setItemNo(t.getItemNo());
            row.setTitle(t.getTitle());
            row.setModule(moduleName(modules, t.getCategoryId()));
            row.setItemType(t.getItemType() == null ? "task" : t.getItemType());
            row.setItemTypeName(typeName(row.getItemType()));
            row.setOwner(Texts.trimToNull(t.getOwner()) == null ? "待指派" : t.getOwner());
            row.setDemandId(t.getDemandId());
            row.setEstimateMinutes(nz(t.getEstimateMinutes()));
            row.setWorkMinutes(nz(minutes.get(t.getId())));
            row.setCompletedAt(t.getCompletedAt());
            row.setProjectId(t.getReqId() == null ? r.getProjectId() : t.getReqId());
            row.setProjectName(projectName(projectNames, r.getProjectId(), r.getProjectName(), row.getProjectId()));
            Demand demand = t.getDemandId() == null ? null : demandMap.get(t.getDemandId());
            row.setKind(kindOf(demand == null ? null : demand.getItemKind()));
            row.setKindName(kindName(row.getKind()));
            boolean late = publishedAt != null && t.getCompletedAt() != null
                    && t.getCompletedAt().isAfter(publishedAt);
            boolean isPublished = publishedIds.contains(t.getId());
            if (isPublished) {
                released++;
                row.setState("released");
                VersionReleaseItem item = publishedItems.get(t.getId());
                row.setRef(itemLabel(t) + (item == null || item.getDemandTitle() == null ? "" : " · " + item.getDemandTitle()));
                row.setDemandTitle(item == null ? null : item.getDemandTitle());
                if (late) {
                    row.setReason("完成时间晚于发布时刻");
                }
            } else if (Consts.COL_DONE.equals(t.getBoardColumn())) {
                row.setState(evidence ? "pending" : "done");
                row.setRef(itemLabel(t) + (evidence ? " · 已完成，未纳入本次发布" : " · 已完成，尚未确认发布"));
                row.setReason(evidence ? "已完成，未纳入本次发布" : "已完成，尚未确认发布");
            } else {
                row.setState("pending");
                row.setRef(itemLabel(t) + " · " + columnName(t.getBoardColumn()));
                row.setReason("未完成 · " + columnName(t.getBoardColumn()));
            }
            if (Consts.COL_DONE.equals(t.getBoardColumn())) {
                done++;
            } else if (Consts.COL_DOING.equals(t.getBoardColumn())
                    || Consts.COL_TEST.equals(t.getBoardColumn()) || Consts.COL_TESTING.equals(t.getBoardColumn())) {
                doing++;
            }
            rows.add(row);
        }
        /* 基线内已移出的项：承诺台账保留并标注去向，不静默消失 */
        int deferred = 0;
        for (VersionCommitmentTask row : commitment) {
            Task t = byId.get(row.getTaskId());
            if (t == null || t.getVersionIds().contains(versionId)) {
                continue;
            }
            deferred++;
            DeliveryNoteResponse.ScopeRow out = new DeliveryNoteResponse.ScopeRow();
            out.setId(t.getId());
            out.setItemNo(t.getItemNo());
            out.setTitle(t.getTitle());
            out.setModule(moduleName(modules, t.getCategoryId()));
            out.setItemType(t.getItemType() == null ? "task" : t.getItemType());
            out.setItemTypeName(typeName(out.getItemType()));
            out.setOwner(Texts.trimToNull(t.getOwner()) == null ? "待指派" : t.getOwner());
            out.setState("deferred");
            out.setDemandId(t.getDemandId());
            out.setEstimateMinutes(nz(row.getEstimateMinutes()));
            out.setWorkMinutes(nz(minutes.get(t.getId())));
            out.setCompletedAt(t.getCompletedAt());
            out.setProjectId(t.getReqId() == null ? r.getProjectId() : t.getReqId());
            out.setProjectName(projectName(projectNames, r.getProjectId(), r.getProjectName(), out.getProjectId()));
            Demand demand = t.getDemandId() == null ? null : demandMap.get(t.getDemandId());
            out.setKind(kindOf(demand == null ? null : demand.getItemKind()));
            out.setKindName(kindName(out.getKind()));
            out.setTargetVersionName(t.getVersionNames().isEmpty() ? "待规划" : String.join(" / ", t.getVersionNames()));
            out.setRef(itemLabel(t) + " · 改版本至 " + out.getTargetVersionName());
            out.setReason("已移出本版本，去向 " + out.getTargetVersionName());
            rows.add(out);
        }
        r.setScope(rows);
        DeliveryNoteResponse.Counts c = new DeliveryNoteResponse.Counts();
        c.setCurrentBound(bound.size());
        c.setPlanned(bound.size() + deferred);
        c.setReleased(released);
        c.setDeferred(deferred);
        c.setPending(c.getPlanned() - released - deferred);
        c.setDone(done);
        c.setDoing(doing);
        int newCount = 0;
        int improveCount = 0;
        int fixCount = 0;
        int otherCount = 0;
        int unlinked = 0;
        Map<String, DeliveryNoteResponse.ProjectRow> projects = new LinkedHashMap<String, DeliveryNoteResponse.ProjectRow>();
        for (DeliveryNoteResponse.ScopeRow row : rows) {
            DeliveryNoteResponse.ProjectRow p = projects.get(row.getProjectId());
            if (p == null) {
                p = new DeliveryNoteResponse.ProjectRow();
                p.setId(row.getProjectId());
                p.setName(row.getProjectName());
                p.setReleasedCount(0);
                p.setPendingCount(0);
                p.setTaskCount(0);
                projects.put(row.getProjectId(), p);
            }
            p.setTaskCount(p.getTaskCount() + 1);
            if ("released".equals(row.getState())) {
                p.setReleasedCount(p.getReleasedCount() + 1);
            } else {
                p.setPendingCount(p.getPendingCount() + 1);
            }
        }
        for (DeliveryNoteResponse.ScopeRow row : rows) {
            if (!"released".equals(row.getState())) {
                continue;
            }
            String kind = row.getKind();
            if (kind == null) {
                unlinked++;
            } else if ("new".equals(kind)) {
                newCount++;
            } else if ("improve".equals(kind)) {
                improveCount++;
            } else if ("fix".equals(kind)) {
                fixCount++;
            } else {
                otherCount++;
            }
        }
        c.setNewCount(newCount);
        c.setImproveCount(improveCount);
        c.setFixCount(fixCount);
        c.setOtherCount(otherCount);
        c.setUnlinkedCount(unlinked);
        r.setProjects(new ArrayList<DeliveryNoteResponse.ProjectRow>(projects.values()));
        r.setCounts(c);
    }

    private String projectName(Map<String, String> cache, String fallbackId, String fallbackName, String reqId) {
        if (reqId == null) {
            return fallbackName;
        }
        if (cache.containsKey(reqId)) {
            return cache.get(reqId);
        }
        Requirement project = reqMapper.selectById(reqId);
        String name = project == null ? null : project.getName();
        cache.put(reqId, name);
        return name == null ? fallbackName : name;
    }

    private void fillDemands(DeliveryNoteResponse r, String workspaceId, String versionId, List<Task> bound,
                             Set<String> publishedIds, Map<String, VersionReleaseItem> publishedItems,
                             Map<String, String> modules, boolean evidence, Map<String, Demand> demands) {
        Map<String, int[]> perDemand = new LinkedHashMap<String, int[]>();
        for (Task t : bound) {
            if (t.getDemandId() == null) {
                continue;
            }
            int[] agg = perDemand.get(t.getDemandId());
            if (agg == null) {
                agg = new int[2];
                perDemand.put(t.getDemandId(), agg);
            }
            agg[0]++;
            if (publishedIds.contains(t.getId())) {
                agg[1]++;
            }
        }
        for (VersionReleaseItem item : publishedItems.values()) {
            if (item.getDemandId() == null) {
                continue;
            }
            int[] agg = perDemand.get(item.getDemandId());
            if (agg == null) {
                agg = new int[2];
                perDemand.put(item.getDemandId(), agg);
            }
            if (!containsBoundTask(bound, item.getTaskId())) {
                agg[0]++;
                agg[1]++;
            }
        }
        List<DeliveryNoteResponse.DemandRow> rows = new ArrayList<DeliveryNoteResponse.DemandRow>();
        int fulfilled = 0;
        int partial = 0;
        int deferred = 0;
        int pending = 0;
        for (Demand d : demands.values()) {
            int[] agg = perDemand.get(d.getId());
            int total = agg == null ? 0 : agg[0];
            int rel = agg == null ? 0 : agg[1];
            DeliveryNoteResponse.DemandRow row = new DeliveryNoteResponse.DemandRow();
            row.setId(d.getId());
            row.setDemandNo(d.getDemandNo());
            row.setTitle(d.getTitle());
            row.setModule(moduleName(modules, d.getCategoryId()));
            row.setPriority(d.getPriority());
            row.setSource(d.getSource());
            row.setAcceptText(d.getAcceptText());
            row.setTaskCount(total);
            row.setReleasedCount(rel);
            row.setTargetVersionName(d.getVersionName());
            row.setDeliveredAt(d.getDeliveredAt());
            row.setKind(kindOf(d.getItemKind()));
            row.setKindName(kindName(row.getKind()));
            boolean moved = d.getVersionId() != null && !versionId.equals(d.getVersionId());
            if (total > 0 && rel == total) {
                row.setState("fulfilled");
                row.setNote("关联工作项全部纳入本次发布快照");
                fulfilled++;
            } else if (rel > 0) {
                row.setState("partial");
                row.setNote("已发布 " + rel + " / " + total + " 项，其余随后续版本");
                partial++;
            } else if (moved) {
                row.setState("deferred");
                row.setNote("目标版本已改为 " + (d.getVersionName() == null ? "其他版本" : d.getVersionName()));
                deferred++;
            } else {
                row.setState("pending");
                row.setNote(evidence ? "本次未发布" : "尚未确认生产发布");
                pending++;
            }
            rows.add(row);
        }
        r.setDemands(rows);
        DeliveryNoteResponse.DemandSummary s = new DeliveryNoteResponse.DemandSummary();
        s.setTotal(rows.size());
        s.setFulfilled(fulfilled);
        s.setPartial(partial);
        s.setDeferred(deferred);
        s.setPending(pending);
        s.setRatePct(rows.isEmpty() ? null : Math.round((fulfilled * 100f) / rows.size()));
        r.setDemandSummary(s);
    }

    private static boolean containsBoundTask(List<Task> bound, String taskId) {
        for (Task t : bound) {
            if (t.getId().equals(taskId)) {
                return true;
            }
        }
        return false;
    }

    private void fillChanges(DeliveryNoteResponse r, String workspaceId, String versionId,
                             ProjectVersion version, VersionRelease selected, List<VersionRelease> records) {
        List<DeliveryNoteResponse.ChangeRow> rows = new ArrayList<DeliveryNoteResponse.ChangeRow>();
        for (Map<String, Object> log : releaseMapper.selectLogs(workspaceId, versionId)) {
            String action = str(log.get("action"));
            /* 创建不是变更；发布结果由下面的发布记录逐条生成，日志再列一次会重复；
               相关人员名单与提醒属于协作元数据，不进对外交付台账 */
            if ("version_create".equals(action) || "create".equals(action)
                    || "release_success".equals(action) || "release_failed".equals(action)
                    || "release_rollback".equals(action)
                    || "version_member_add".equals(action) || "version_member_remove".equals(action)
                    || "version_remind".equals(action)) {
                continue;
            }
            DeliveryNoteResponse.ChangeRow row = new DeliveryNoteResponse.ChangeRow();
            row.setDate(toDate(log.get("createdAt")));
            row.setActorName(str(log.get("actorName")));
            row.setReason(str(log.get("reason")));
            row.setSource("版本日志 · " + actionName(action));
            Map<String, Object> change = readMap(str(log.get("changeData")));
            Map<String, Object> after = asMap(change.get("after"));
            /* 早期日志把字段直接平铺在 changeData 上，没有 before/after 包裹 */
            if (after.isEmpty()) {
                after = change;
            }
            if ("version_update".equals(action) || "update".equals(action)) {
                String target = str(after.get("targetDate"));
                String name = str(after.get("name"));
                row.setKind("date");
                row.setTitle(target != null ? "目标就绪日调整为 " + target
                        : name != null ? "版本信息调整为 " + name : "版本信息调整");
                row.getTags().add("版本信息");
                if (target != null) {
                    row.getTags().add("目标日 " + target);
                }
            } else if ("version_scope".equals(action) || "scope".equals(action)) {
                row.setKind("scope");
                row.setTitle("交付范围调整");
                row.getTags().add("范围变更");
                Object scoped = after.get("selected");
                if (!(scoped instanceof List)) {
                    scoped = change.get("after");
                }
                if (scoped instanceof List) {
                    row.getTags().add("调整为 " + ((List<?>) scoped).size() + " 项");
                }
            } else if ("version_start".equals(action) || "start".equals(action)) {
                row.setKind("status");
                row.setTitle("开始开发，承诺基线冻结");
                row.getTags().add("基线冻结");
            } else if ("version_close".equals(action) || "close".equals(action)
                    || "version_cancel".equals(action) || "cancel".equals(action)) {
                boolean closed = "version_close".equals(action) || "close".equals(action);
                row.setKind("status");
                row.setTitle(closed ? "版本关闭" : "版本取消");
                row.getTags().add("状态变更");
                row.getTags().add(closed ? "已关闭" : "已取消");
            } else if ("release_plan".equals(action)) {
                String plannedAt = str(after.get("plannedAt"));
                row.setKind("plan");
                row.setTitle(plannedAt == null ? "发布计划调整" : "发布计划定于 " + plainDateTime(plannedAt));
                row.getTags().add("发布计划");
                row.getTags().add(environmentName(str(after.get("environment"))));
                String coverage = str(after.get("coverage"));
                if (coverage != null) {
                    row.getTags().add(coverageName(coverage));
                }
                Object planned = after.get("plannedTaskIds");
                if (planned instanceof List) {
                    row.getTags().add("计划范围 " + ((List<?>) planned).size() + " 项");
                }
                String status = str(after.get("status"));
                if (status != null) {
                    row.getTags().add(planStatusName(status));
                }
                Object revision = after.get("revision");
                if (revision instanceof Number) {
                    row.getTags().add("计划第 " + revision + " 版");
                }
            } else if ("release".equals(action) || "version_release".equals(action)) {
                String releasedAt = str(after.get("releasedAt"));
                row.setKind("status");
                row.setTitle(releasedAt == null ? "版本标记为已发布" : "版本标记为已发布 · " + releasedAt);
                row.getTags().add("状态变更");
                if (releasedAt != null) {
                    row.getTags().add("发布日 " + releasedAt);
                }
            } else {
                row.setKind("status");
                row.setTitle(actionName(action));
                row.getTags().add("版本日志");
            }
            rows.add(row);
        }
        DeliveryNoteResponse.Baseline b = r.getBaseline();
        if (b != null && b.getCapturedAt() != null) {
            if (nz(b.getAddedCount()) > 0) {
                DeliveryNoteResponse.ChangeRow row = new DeliveryNoteResponse.ChangeRow();
                row.setDate(b.getCapturedAt().toLocalDate());
                row.setKind("add");
                row.setTitle("基线后新增 " + b.getAddedCount() + " 项：" + join(b.getAddedTitles(), 3));
                row.getTags().add("范围 +" + b.getAddedCount() + " 项");
                if (nz(b.getAddedEstimateMinutes()) > 0) {
                    row.getTags().add("预估 +" + hours(b.getAddedEstimateMinutes()));
                }
                row.setSource("承诺基线差集（开始开发时冻结）");
                rows.add(row);
            }
            if (nz(b.getRemovedCount()) > 0) {
                DeliveryNoteResponse.ChangeRow row = new DeliveryNoteResponse.ChangeRow();
                row.setDate(b.getCapturedAt().toLocalDate());
                row.setKind("move");
                row.setTitle("基线后移出 " + b.getRemovedCount() + " 项：" + join(b.getRemovedTitles(), 3));
                row.getTags().add("承诺保留 · 标注延后");
                if (nz(b.getRemovedEstimateMinutes()) > 0) {
                    row.getTags().add("预估 -" + hours(b.getRemovedEstimateMinutes()));
                }
                row.setSource("承诺基线差集（开始开发时冻结）");
                rows.add(row);
            }
        }
        for (VersionRelease record : records) {
            if (!"success".equals(record.getResult()) || "rollback".equals(record.getOperation())) {
                DeliveryNoteResponse.ChangeRow row = new DeliveryNoteResponse.ChangeRow();
                row.setDate(record.getPublishedOn());
                row.setKind("status");
                row.setTitle("rollback".equals(record.getOperation()) ? "执行回滚" : "发布尝试未成功");
                row.getTags().add(environmentName(record.getEnvironment()));
                row.getTags().add("rollback".equals(record.getOperation()) ? "回滚" : "失败");
                row.setReason(Texts.trimToNull(record.getFailureReason()) == null
                        ? record.getDeviationReason() : record.getFailureReason());
                row.setActorName(record.getExecutorName());
                row.setSource("发布记录 " + releaseLabel(record));
                rows.add(row);
            }
        }
        Collections.sort(rows, new Comparator<DeliveryNoteResponse.ChangeRow>() {
            @Override
            public int compare(DeliveryNoteResponse.ChangeRow a, DeliveryNoteResponse.ChangeRow b) {
                if (a.getDate() == null || b.getDate() == null) {
                    return a.getDate() == null ? 1 : -1;
                }
                return a.getDate().compareTo(b.getDate());
            }
        });
        r.setChanges(rows);
    }

    private void fillQuality(DeliveryNoteResponse r, String workspaceId, List<String> reqIds, String versionId) {
        /* 按版本下推：先取项目最近 500 个计划再筛版本，会把较早版本的计划截掉 */
        List<TestPlanView> plans = testPlanMapper.selectViewByVersion(workspaceId, versionId);
        DeliveryNoteResponse.Quality q = new DeliveryNoteResponse.Quality();
        q.setPlanCount(plans.size());
        int cases = 0;
        int executed = 0;
        int passed = 0;
        int failed = 0;
        int blocked = 0;
        int skipped = 0;
        for (TestPlanView p : plans) {
            cases += p.getCaseCount();
            executed += p.getExecutedCount();
            passed += p.getPassedCount();
            failed += p.getFailedCount();
            blocked += p.getBlockedCount();
            skipped += p.getSkippedCount();
        }
        /* 同一缺陷可能被多个同版本计划转出：按缺陷 ID 去重，不累加计划级计数 */
        List<String> defectIds = testPlanMapper.selectDefectIdsByVersion(workspaceId, versionId);
        int defects = defectIds == null ? 0 : defectIds.size();
        q.setCaseCount(cases);
        q.setExecutedCount(executed);
        q.setPassedCount(passed);
        q.setFailedCount(failed);
        q.setBlockedCount(blocked);
        q.setSkippedCount(skipped);
        q.setUnexecutedCount(Math.max(0, cases - executed));
        q.setDefectCount(defects);
        int rateBase = executed - skipped;
        q.setPassRatePct(rateBase <= 0 ? null : Math.round(passed * 1000f / rateBase) / 10d);
        q.setCoveragePct(cases == 0 ? null : Math.round(executed * 1000f / cases) / 10d);
        q.setMissing(plans.isEmpty() || cases == 0);
        /* 团队共享用例分组按覆盖项目合并：集级版本的质量证据不能只看所属项目 */
        List<Map<String, Object>> caseSets = new ArrayList<Map<String, Object>>();
        Set<String> seenSets = new LinkedHashSet<String>();
        for (String reqId : reqIds) {
            List<Map<String, Object>> evidence = caseSetService.teamSetEvidence(workspaceId, reqId);
            if (evidence == null) {
                continue;
            }
            for (Map<String, Object> set : evidence) {
                if (seenSets.add(String.valueOf(set.get("id")))) {
                    caseSets.add(set);
                }
            }
        }
        q.setCaseSets(caseSets);
        if (!plans.isEmpty()) {
            TestPlanView first = plans.get(0);
            q.setPlanId(first.getId());
            q.setPlanName(plans.size() == 1 ? first.getName() : first.getName() + " 等 " + plans.size() + " 个计划");
            q.setPlanStatus(first.getStatus());
        }
        r.setQuality(q);
    }

    private void fillDefects(DeliveryNoteResponse r, String versionId, List<Task> projectTasks,
                             Map<String, Integer> minutes, Map<String, String> modules) {
        DeliveryNoteResponse.Defects d = new DeliveryNoteResponse.Defects();
        Map<String, int[]> bySeverity = new LinkedHashMap<String, int[]>();
        for (String severity : DefectMeta.SEVERITIES) {
            bySeverity.put(severity, new int[2]);
        }
        int total = 0;
        int fixed = 0;
        int open = 0;
        int blockerOpen = 0;
        for (Task t : projectTasks) {
            if (!"bug".equals(t.getItemType())) {
                continue;
            }
            boolean related = versionId.equals(t.getFoundVersionId()) || t.getVersionIds().contains(versionId);
            if (!related) {
                continue;
            }
            total++;
            String severity = severityOf(t.getSeverity());
            boolean closed = Consts.COL_DONE.equals(t.getBoardColumn());
            int[] agg = severityBucket(bySeverity, severity);
            agg[0]++;
            DeliveryNoteResponse.DefectRow row = new DeliveryNoteResponse.DefectRow();
            row.setId(t.getId());
            row.setItemNo(t.getItemNo());
            row.setTitle(t.getTitle());
            row.setSeverity(severity);
            row.setSeverityName(severityName(severity));
            row.setOwner(Texts.trimToNull(t.getOwner()) == null ? "待指派" : t.getOwner());
            row.setBoardColumn(t.getBoardColumn());
            row.setColumnName(columnName(t.getBoardColumn()));
            row.setRegressionStatus(t.getRegressionStatus());
            row.setRegressionName(regressionName(t.getRegressionStatus()));
            row.setEnvironment(t.getEnvironment());
            row.setCompletedAt(t.getCompletedAt());
            row.setTargetVersionName(t.getVersionNames().isEmpty() ? null : String.join(" / ", t.getVersionNames()));
            row.setNote(Texts.trimToNull(t.getBlockedReason()));
            if (closed) {
                fixed++;
                d.getFixed().add(row);
            } else {
                open++;
                agg[1]++;
                boolean blocks = DefectMeta.SEVERITY_BLOCKER.equals(severity) || DefectMeta.SEVERITY_CRITICAL.equals(severity);
                row.setBlocksAcceptance(blocks);
                if (blocks) {
                    blockerOpen++;
                }
                d.getOpen().add(row);
            }
        }
        for (Map.Entry<String, int[]> entry : bySeverity.entrySet()) {
            if (entry.getValue()[0] == 0) {
                continue;
            }
            DeliveryNoteResponse.SeverityRow row = new DeliveryNoteResponse.SeverityRow();
            row.setSeverity(entry.getKey());
            row.setSeverityName(severityName(entry.getKey()));
            row.setTotal(entry.getValue()[0]);
            row.setOpen(entry.getValue()[1]);
            d.getBySeverity().add(row);
        }
        Collections.sort(d.getOpen(), new Comparator<DeliveryNoteResponse.DefectRow>() {
            @Override
            public int compare(DeliveryNoteResponse.DefectRow a, DeliveryNoteResponse.DefectRow b) {
                int rank = Integer.compare(severityRank(a.getSeverity()), severityRank(b.getSeverity()));
                return rank != 0 ? rank : String.valueOf(a.getSeverity()).compareTo(String.valueOf(b.getSeverity()));
            }
        });
        d.setTotalCount(total);
        d.setFixedCount(fixed);
        d.setOpenCount(open);
        d.setBlockerOpenCount(blockerOpen);
        d.setMissing(total == 0);
        r.setDefects(d);
    }

    private void fillEffort(DeliveryNoteResponse r, List<Task> bound, Map<String, VersionReleaseItem> publishedItems,
                            Map<String, Integer> minutes, Map<String, String> modules, boolean evidence) {
        DeliveryNoteResponse.Effort e = new DeliveryNoteResponse.Effort();
        Map<String, Integer> byModule = new LinkedHashMap<String, Integer>();
        Map<String, Integer> byMember = new LinkedHashMap<String, Integer>();
        int work = 0;
        int estimate = 0;
        for (Task t : bound) {
            VersionReleaseItem item = evidence ? publishedItems.get(t.getId()) : null;
            int w = item != null ? nz(item.getWorkMinutes()) : nz(minutes.get(t.getId()));
            int est = item != null ? nz(item.getEstimateMinutes()) : nz(t.getEstimateMinutes());
            work += w;
            estimate += est;
            if (w > 0) {
                String module = moduleName(modules, t.getCategoryId());
                byModule.put(module, nz(byModule.get(module)) + w);
                String member = Texts.trimToNull(t.getOwner()) == null ? "待指派" : t.getOwner();
                byMember.put(member, nz(byMember.get(member)) + w);
            }
        }
        e.setWorkMinutes(work);
        e.setEstimateMinutes(estimate);
        e.setDeviationMinutes(work - estimate);
        e.setDeviationPct(estimate == 0 ? null : Math.round((work - estimate) * 1000f / estimate) / 10d);
        e.setMemberCount(byMember.size());
        e.setByModule(bars(byModule, work));
        e.setByMember(bars(byMember, work));
        e.setMissing(work == 0);
        r.setEffort(e);
    }

    private static List<DeliveryNoteResponse.Bar> bars(Map<String, Integer> source, int total) {
        List<Map.Entry<String, Integer>> entries = new ArrayList<Map.Entry<String, Integer>>(source.entrySet());
        Collections.sort(entries, new Comparator<Map.Entry<String, Integer>>() {
            @Override
            public int compare(Map.Entry<String, Integer> a, Map.Entry<String, Integer> b) {
                int byValue = Integer.compare(b.getValue(), a.getValue());
                return byValue != 0 ? byValue : a.getKey().compareTo(b.getKey());
            }
        });
        List<DeliveryNoteResponse.Bar> list = new ArrayList<DeliveryNoteResponse.Bar>();
        for (Map.Entry<String, Integer> entry : entries) {
            DeliveryNoteResponse.Bar bar = new DeliveryNoteResponse.Bar();
            bar.setName(entry.getKey());
            bar.setMinutes(entry.getValue());
            bar.setPct(total == 0 ? 0 : Math.round(entry.getValue() * 100f / total));
            list.add(bar);
        }
        return list;
    }

    private void fillRisksAndAcceptance(DeliveryNoteResponse r, ProjectVersion version, boolean evidence) {
        List<DeliveryNoteResponse.RiskRow> risks = new ArrayList<DeliveryNoteResponse.RiskRow>();
        /* 顺序即优先级：阻塞验收的缺陷 → 缺失的回归 → 其余遗留缺陷 → 部分兑现 → 延后 → 未纳入。
           风险表只列需要单独跟踪的事项，未纳入发布的承诺按状态汇总成一行，逐项清单留在「交付范围」。 */
        List<DeliveryNoteResponse.DefectRow> openDefects = r.getDefects().getOpen();
        for (DeliveryNoteResponse.DefectRow row : openDefects) {
            if (Boolean.TRUE.equals(row.getBlocksAcceptance())) {
                risks.add(defectRisk(row));
            }
        }
        if (Boolean.TRUE.equals(r.getQuality().getMissing())) {
            DeliveryNoteResponse.RiskRow risk = new DeliveryNoteResponse.RiskRow();
            risk.setTitle("回归验证");
            risk.setImpact("本次未创建测试计划");
            risk.setOwner("待指派");
            risk.setNext("发布后补做回归并关联本版本");
            risk.setStatus("未验证");
            risk.setTone("bad");
            risks.add(risk);
        } else if (r.getQuality().getPassRatePct() == null) {
            /* 圈选了用例但全部跳过：分母为 0，没有有效执行，不能当成已验证 */
            DeliveryNoteResponse.RiskRow risk = new DeliveryNoteResponse.RiskRow();
            risk.setTitle("回归验证");
            risk.setImpact("用例全部跳过，没有有效执行结果");
            risk.setOwner("待指派");
            risk.setNext("补做有效执行并把结果关联本版本");
            risk.setStatus("未验证");
            risk.setTone("bad");
            risks.add(risk);
        }
        for (DeliveryNoteResponse.DefectRow row : openDefects) {
            if (!Boolean.TRUE.equals(row.getBlocksAcceptance())) {
                risks.add(defectRisk(row));
            }
        }
        for (DeliveryNoteResponse.DemandRow row : r.getDemands()) {
            if (!"partial".equals(row.getState())) {
                continue;
            }
            DeliveryNoteResponse.RiskRow risk = new DeliveryNoteResponse.RiskRow();
            risk.setRefId(row.getId());
            risk.setTitle(row.getTitle());
            risk.setImpact("部分发布（" + row.getReleasedCount() + " / " + row.getTaskCount() + "）");
            risk.setNext("剩余部分随后续版本发布");
            risk.setStatus("部分发布");
            risk.setTone("pri");
            risks.add(risk);
        }
        addScopeRisks(risks, r.getScope(), "deferred", evidence);
        addScopeRisks(risks, r.getScope(), "pending", evidence);
        r.setRisks(risks);

        DeliveryNoteResponse.Acceptance a = new DeliveryNoteResponse.Acceptance();
        if (evidence) {
            String releaseNo = r.getRelease() == null ? "" : Nos.release(r.getRelease().getReleaseNo());
            a.getBasis().add("生产发布记录 " + (releaseNo.isEmpty() ? r.getReleaseRecordId() : releaseNo)
                    + "（不可变快照，含逐项处理结果）");
        }
        if (r.getBaseline() != null && r.getBaseline().getCapturedAt() != null) {
            a.getBasis().add("承诺基线（开始开发时冻结 " + r.getBaseline().getTaskCount() + " 项）");
        }
        if (!Boolean.TRUE.equals(r.getQuality().getMissing())) {
            int valid = nz(r.getQuality().getExecutedCount()) - nz(r.getQuality().getSkippedCount());
            a.getBasis().add("测试计划执行结果：" + r.getQuality().getPlanName() + "，已执行 "
                    + r.getQuality().getExecutedCount() + " / " + r.getQuality().getCaseCount() + " 条"
                    + (nz(r.getQuality().getSkippedCount()) > 0 ? "（有效执行 " + Math.max(0, valid) + " 条）" : ""));
        }
        if (!r.getChanges().isEmpty()) {
            a.getBasis().add("变更台账 " + r.getChanges().size() + " 条，均含操作人与来源");
        }
        for (DeliveryNoteResponse.DemandRow row : r.getDemands()) {
            if (Texts.trimToNull(row.getAcceptText()) != null && !"deferred".equals(row.getState())) {
                a.getConditions().add(row.getTitle() + "：" + oneLine(row.getAcceptText()));
            }
        }
        a.setBlockerCount(r.getDefects().getBlockerOpenCount());
        if (!evidence) {
            a.setConclusionKind("unverified");
        } else if (nz(r.getDefects().getBlockerOpenCount()) > 0 || Boolean.TRUE.equals(r.getQuality().getMissing())
                || r.getQuality().getPassRatePct() == null
                || nz(r.getCounts().getPending()) > 0 || nz(r.getDemandSummary().getPartial()) > 0) {
            a.setConclusionKind("partial");
        } else {
            a.setConclusionKind("verified");
        }
        a.setSignOffPending(true);
        a.setNote(r.getAcceptanceNote());
        r.setAcceptance(a);
    }

    /** 发布窗口与回滚约定：取本次发布依据的那条计划，没有发布记录时取最近一条未取消的计划。 */
    private void fillPlan(DeliveryNoteResponse r, String workspaceId, String versionId, VersionRelease selected) {
        List<VersionReleasePlan> plans = releaseMapper.selectPlans(workspaceId, versionId);
        if (plans.isEmpty()) {
            return;
        }
        VersionReleasePlan picked = null;
        if (selected != null && Texts.trimToNull(selected.getPlanId()) != null) {
            for (VersionReleasePlan plan : plans) {
                if (plan.getId().equals(selected.getPlanId())) {
                    picked = plan;
                    break;
                }
            }
        }
        if (picked == null) {
            for (VersionReleasePlan plan : plans) {
                if (!"canceled".equals(plan.getStatus())) {
                    picked = plan;
                    break;
                }
            }
        }
        if (picked == null) {
            return;
        }
        DeliveryNoteResponse.PlanInfo info = new DeliveryNoteResponse.PlanInfo();
        info.setId(picked.getId());
        info.setPlanNo(picked.getPlanNo());
        info.setPlannedAt(picked.getPlannedAt());
        info.setStatus(picked.getStatus());
        info.setStatusName(planStatusName(picked.getStatus()));
        info.setEnvironment(picked.getEnvironment());
        info.setEnvironmentName(environmentName(picked.getEnvironment()));
        info.setCoverage(picked.getCoverage());
        info.setTargets(picked.getTargetKeys());
        info.setNotes(Texts.trimToNull(picked.getNotes()));
        info.setRisks(Texts.trimToNull(picked.getRisks()));
        info.setTaskCount(releaseMapper.selectPlannedTaskIds(workspaceId, picked.getId()).size());
        AppUser owner = picked.getOwnerUserId() == null ? null : userMapper.selectById(picked.getOwnerUserId());
        info.setOwnerName(owner == null ? null : Texts.trimToNull(owner.getDisplayName()));
        for (PlanVersionRow row : releaseMapper.selectPlanVersions(workspaceId, picked.getId())) {
            info.getVersionNames().add(row.getProjectName() + " · " + row.getVersionName());
        }
        info.setVersionCount(info.getVersionNames().size());
        r.setPlan(info);
    }

    private static DeliveryNoteResponse.RiskRow defectRisk(DeliveryNoteResponse.DefectRow row) {
        DeliveryNoteResponse.RiskRow risk = new DeliveryNoteResponse.RiskRow();
        risk.setRefId(itemLabel(row.getItemNo(), row.getId()));
        risk.setTitle(row.getTitle() + "（" + row.getSeverityName() + "）");
        risk.setImpact(Boolean.TRUE.equals(row.getBlocksAcceptance()) ? "可能阻塞验收" : "遗留问题，影响有限");
        risk.setOwner(row.getOwner());
        risk.setNext(row.getTargetVersionName() == null ? "待排期修复" : "随 " + row.getTargetVersionName() + " 修复");
        risk.setStatus(row.getRegressionName() == null ? row.getColumnName() : row.getRegressionName());
        risk.setTone(Boolean.TRUE.equals(row.getBlocksAcceptance()) ? "bad" : "");
        return risk;
    }

    /** 超过 6 项就收成一页里的一行：逐项清单在「交付范围」，风险表不重复铺开。 */
    private static void addScopeRisks(List<DeliveryNoteResponse.RiskRow> risks,
                                      List<DeliveryNoteResponse.ScopeRow> scope, String state, boolean evidence) {
        List<DeliveryNoteResponse.ScopeRow> matched = new ArrayList<DeliveryNoteResponse.ScopeRow>();
        for (DeliveryNoteResponse.ScopeRow row : scope) {
            if (state.equals(row.getState())) {
                matched.add(row);
            }
        }
        if (matched.isEmpty()) {
            return;
        }
        boolean deferred = "deferred".equals(state);
        if (matched.size() > 6) {
            DeliveryNoteResponse.RiskRow risk = new DeliveryNoteResponse.RiskRow();
            risk.setTitle(matched.size() + " 项承诺" + (deferred ? "已改到其他版本" : evidence ? "未纳入本次发布" : "尚未确认发布"));
            risk.setImpact("逐项清单见「交付范围」");
            risk.setOwner(join(owners(matched), 3));
            risk.setNext(deferred ? "随各自目标版本发布" : evidence ? "确认后续版本或补录发布" : "完成开发并确认生产发布");
            risk.setStatus(deferred ? "已改版本" : evidence ? "待安排" : "进行中");
            risk.setTone(deferred || evidence ? "warn" : "pri");
            risks.add(risk);
            return;
        }
        for (DeliveryNoteResponse.ScopeRow row : matched) {
            DeliveryNoteResponse.RiskRow risk = new DeliveryNoteResponse.RiskRow();
            risk.setRefId(itemLabel(row.getItemNo(), row.getId()));
            risk.setTitle(row.getTitle());
            risk.setOwner(row.getOwner());
            if (deferred) {
                risk.setImpact("延后至 " + row.getTargetVersionName());
                risk.setNext("随 " + row.getTargetVersionName() + " 发布");
                risk.setStatus("已改版本");
                risk.setTone("warn");
            } else {
                risk.setImpact(evidence ? "本次未纳入发布快照" : "尚未确认生产发布");
                risk.setNext(evidence ? "确认后续版本或补录发布" : "完成开发并确认生产发布");
                risk.setStatus(evidence ? "待安排" : "进行中");
                risk.setTone(evidence ? "warn" : "pri");
            }
            risks.add(risk);
        }
    }

    private static List<String> owners(List<DeliveryNoteResponse.ScopeRow> rows) {
        List<String> names = new ArrayList<String>();
        for (DeliveryNoteResponse.ScopeRow row : rows) {
            String name = Texts.trimToNull(row.getOwner());
            if (name != null && !names.contains(name)) {
                names.add(name);
            }
        }
        return names;
    }

    private void fillEvidence(DeliveryNoteResponse r, ProjectVersion version, VersionRelease selected,
                              List<VersionRelease> records) {
        List<DeliveryNoteResponse.EvidenceRow> list = r.getEvidence();
        if (selected != null) {
            DeliveryNoteResponse.EvidenceRow release = evidenceRow("发布记录",
                    releaseLabel(selected) + " · " + environmentName(selected.getEnvironment())
                            + " · " + resultName(selected.getResult())
                            + " · " + nz(selected.getPublishedCount()) + " 项快照", "note",
                    "success".equals(selected.getResult()) ? "ok" : "warn", 0, false, false, "phase", selected.getId());
            release.setOccurredAt(selected.getOccurredAt());
            list.add(release);
            addFrozenTestEvidence(list, selected);
        } else {
            list.add(evidenceRow("发布记录", "尚无成功的生产发布记录，本说明为内部草稿", "note", "warn", 0, false, true, "phase", version.getId()));
        }
        list.add(evidenceRow("版本范围快照", version.getName() + " · "
                + (version.getCommitmentAt() == null ? "未冻结承诺基线" : "基线冻结于 " + dateTime(version.getCommitmentAt()))
                + " · 发布后内容只读", "layers", "", 0, false, version.getCommitmentAt() == null, "phase", version.getId()));
        DeliveryNoteResponse.PlanInfo plan = r.getPlan();
        if (plan != null) {
            list.add(evidenceRow("发布计划", planLabel(plan) + " · " + plan.getEnvironmentName()
                    + " · 窗口 " + (plan.getPlannedAt() == null ? "未定" : dateTime(plan.getPlannedAt()))
                    + " · " + plan.getStatusName() + " · 计划范围 " + nz(plan.getTaskCount()) + " 项",
                    "calendar", "", 1, false, false, "phase", version.getId()));
        }
        DeliveryNoteResponse.Quality q = r.getQuality();
        list.add(evidenceRow("测试报告", Boolean.TRUE.equals(q.getMissing()) ? "未创建测试计划，无可用报告"
                : q.getPlanName() + " · " + q.getCaseCount() + " 条用例 · 通过 " + q.getPassedCount()
                + " / 已执行 " + q.getExecutedCount(), "test",
                Boolean.TRUE.equals(q.getMissing()) ? "warn" : "plum", 1, false, q.getMissing(), "testcases", q.getPlanId()));
        if (!q.getCaseSets().isEmpty()) {
            list.add(evidenceRow("用例分组", caseSetSummary(q.getCaseSets()), "test", "plum",
                    1, false, false, "testcases", null));
        }
        if (!r.getDemands().isEmpty()) {
            List<String> ids = new ArrayList<String>();
            for (DeliveryNoteResponse.DemandRow row : r.getDemands()) {
                ids.add(demandLabel(row));
            }
            list.add(evidenceRow("需求来源", join(ids, 8), "demands", "", 1, false, false, "demands", null));
        }
        list.add(evidenceRow("变更台账", r.getChanges().isEmpty() ? "无变更记录"
                : r.getChanges().size() + " 条变更 · 均含操作人与来源", "swap",
                r.getChanges().isEmpty() ? "warn" : "", 1, false, r.getChanges().isEmpty(), "phase", version.getId()));
        list.add(evidenceRow("工时明细", Boolean.TRUE.equals(r.getEffort().getMissing()) ? "该版本范围内无计时与补记记录"
                : hours(r.getEffort().getWorkMinutes()) + " · " + r.getEffort().getMemberCount() + " 人 · 计时 + 补记",
                "clock", Boolean.TRUE.equals(r.getEffort().getMissing()) ? "warn" : "", 2, true,
                r.getEffort().getMissing(), "report", null));
        if (selected != null && Texts.trimToNull(selected.getArtifactRef()) != null) {
            list.add(evidenceRow("发布制品校验值", selected.getArtifactRef()
                    + (Texts.trimToNull(selected.getArtifactDigest()) == null ? "" : " · SHA256 " + selected.getArtifactDigest()),
                    "lock", "", 2, true, false, "phase", selected.getId()));
        }
        if (records.size() > 1) {
            list.add(evidenceRow("发布尝试历史", "共 " + records.size() + " 次记录，含失败与回滚，可逐条回溯",
                    "note", "", 2, true, false, "phase", version.getId()));
        }
    }

    /** 记录冻结的发布检查证据：只读回放当时结论，不按当前用例结果重算 */
    @SuppressWarnings("unchecked")
    private void addFrozenTestEvidence(List<DeliveryNoteResponse.EvidenceRow> list, VersionRelease selected) {
        Map<String, Object> ev = null;
        try {
            String raw = selected.getPlanSnapshot();
            if (Texts.trimToNull(raw) != null) {
                Map<String, Object> plan = json.readValue(raw, new TypeReference<Map<String, Object>>() { });
                Object found = plan == null ? null : plan.get("testEvidence");
                if (found instanceof Map) ev = (Map<String, Object>) found;
            }
        } catch (Exception ex) {
            ev = null;
        }
        if (ev == null) return;
        String verdict = text(ev.get("verdict"));
        StringBuilder meta = new StringBuilder();
        meta.append("策略 ").append(policyName(text(ev.get("policy"))));
        meta.append(" · ").append("block".equals(verdict) ? "有阻断项" : "warn".equals(verdict) ? "有提醒" : "通过");
        if (ev.get("requiredTotal") != null) {
            meta.append(" · 发布必测 ").append(number(ev.get("requiredTotal"))).append(" 条：通过 ")
                    .append(number(ev.get("requiredPassed"))).append("，失败 / 阻塞 ")
                    .append(number(ev.get("requiredFailed"))).append("，未执行 / 跳过 ")
                    .append(number(ev.get("requiredUntested")));
        }
        if (ev.get("caseTotal") != null) {
            meta.append(" · 测试计划用例 ").append(number(ev.get("caseTotal"))).append(" 条：通过 ")
                    .append(number(ev.get("casePassed"))).append(" / 已执行 ")
                    .append(number(ev.get("caseExecuted")));
        }
        if (ev.get("caseSets") instanceof List) {
            List<Map<String, Object>> sets = new ArrayList<Map<String, Object>>();
            for (Object item : (List<?>) ev.get("caseSets")) {
                if (item instanceof Map) sets.add((Map<String, Object>) item);
            }
            if (!sets.isEmpty()) meta.append(" · ").append(caseSetSummary(sets));
        }
        if (ev.get("blockers") instanceof List && !((List<?>) ev.get("blockers")).isEmpty()) {
            List<String> blockers = new ArrayList<String>();
            for (Object item : (List<?>) ev.get("blockers")) blockers.add(text(item));
            meta.append(" · 阻断：").append(String.join("；", blockers));
        }
        String refId = text(ev.get("planId"));
        list.add(evidenceRow("发布检查", meta.toString(), "test", "block".equals(verdict) ? "warn" : "ok",
                1, false, false, "testcases", Texts.trimToNull(refId)));
    }

    private static String policyName(String policy) {
        return "strict".equals(policy) ? "严格" : "loose".equals(policy) ? "宽松" : "标准";
    }

    /** 团队分组证据摘要：分组数（含动态）+ 成员用例的结果分布，不复制用例全文 */
    private static String caseSetSummary(List<Map<String, Object>> sets) {
        int total = 0, passed = 0, failed = 0, blocked = 0, skipped = 0, untested = 0, dynamic = 0;
        for (Map<String, Object> s : sets) {
            total += number(s.get("total"));
            passed += number(s.get("passed"));
            failed += number(s.get("failed"));
            blocked += number(s.get("blocked"));
            skipped += number(s.get("skipped"));
            untested += number(s.get("untested"));
            if ("dynamic".equals(text(s.get("kind")))) dynamic++;
        }
        StringBuilder meta = new StringBuilder();
        meta.append(sets.size()).append(" 个团队共享分组");
        if (dynamic > 0) meta.append("（含 ").append(dynamic).append(" 个动态）");
        meta.append(" · ").append(total).append(" 条用例：通过 ").append(passed)
                .append("，失败 ").append(failed).append("，阻塞 ").append(blocked)
                .append("，跳过 ").append(skipped).append("，未执行 ").append(untested);
        return meta.toString();
    }

    private static String text(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    private static int number(Object value) {
        return value instanceof Number ? ((Number) value).intValue() : 0;
    }

    private static DeliveryNoteResponse.EvidenceRow evidenceRow(String name, String meta, String icon, String color,
                                                                int level, boolean internal, boolean missing,
                                                                String view, String refId) {
        DeliveryNoteResponse.EvidenceRow row = new DeliveryNoteResponse.EvidenceRow();
        row.setName(name);
        row.setMeta(meta);
        row.setIcon(icon);
        row.setColor(color);
        row.setLevel(level);
        row.setInternal(internal);
        row.setMissing(missing);
        row.setView(view);
        row.setRefId(refId);
        return row;
    }

    private void fillCalibers(DeliveryNoteResponse r) {
        List<DeliveryNoteResponse.CaliberRow> list = r.getCalibers();
        list.add(caliber("承诺台账", "当前绑定本版本的工作项 + 承诺基线内已移出的工作项；移出项保留并标注去向",
                "version_task / version_commitment_task"));
        list.add(caliber("已发布", "选中发布记录快照中处理结果为「已发布」的工作项数，不取当前完成状态",
                "version_release_item.disposition = published"));
        list.add(caliber("需求兑现率", "关联工作项全部纳入发布快照的需求数 / 本次涉及需求总数",
                "demand + version_release_item"));
        list.add(caliber("回归通过率", "通过 / （已执行 − 跳过）；跳过表示本次不适用，不计入分母",
                "test_plan_case.result"));
        list.add(caliber("执行覆盖", "已执行 / 圈选用例总数", "test_plan_case"));
        list.add(caliber("实际投入", "版本范围内工作项的计时 + 补记合计；有发布快照时取快照内工时，不用于计费结算",
                "time_log / version_release_item.work_minutes"));
        list.add(caliber("工时偏差", "（实际投入 − 预估工时）/ 预估工时；预估为 0 时不给偏差率",
                "task.estimate_minutes"));
        list.add(caliber("未关闭缺陷", "发现版本或计划版本指向本版本、且当前不在「已完成」列的缺陷",
                "task.item_type = bug"));
        list.add(caliber("阻塞验收", "未关闭且严重度为致命 / 严重的缺陷；一般与轻微不阻塞",
                "task.severity"));
        list.add(caliber("发布延迟", "实际发布日 − 目标就绪日（自然日）；无目标日时不给延迟",
                "version_release.published_on / project_version.target_date"));
    }

    private static DeliveryNoteResponse.CaliberRow caliber(String name, String definition, String source) {
        DeliveryNoteResponse.CaliberRow row = new DeliveryNoteResponse.CaliberRow();
        row.setName(name);
        row.setDefinition(definition);
        row.setSource(source);
        return row;
    }

    private void collectMissing(DeliveryNoteResponse r) {
        List<String> missing = r.getMissing();
        if (!"release_snapshot".equals(r.getEvidenceKind())) {
            missing.add("未确认成功的生产发布：本文档为内部草稿，客户版不可导出与分享");
        }
        if (r.getBaseline() == null || r.getBaseline().getCapturedAt() == null) {
            missing.add("未冻结承诺基线：无法给出「最初承诺 vs 现在」的对照");
        } else if (Boolean.TRUE.equals(r.getBaseline().getLate())) {
            missing.add("承诺基线建立晚于发布日：此前变更没有对照，不反推原因");
        }
        if (Boolean.TRUE.equals(r.getQuality().getMissing())) {
            missing.add("未创建测试计划或未圈选用例：没有通过率与执行覆盖，不推断质量水平");
        } else if (r.getQuality().getPassRatePct() == null) {
            missing.add("回归用例全部跳过：没有有效执行结果，不推断质量水平");
        }
        if (Boolean.TRUE.equals(r.getEffort().getMissing())) {
            missing.add("版本范围内没有计时与补记：投入无法给出，不用完成数量或预估反推");
        }
        if (Boolean.TRUE.equals(r.getDefects().getMissing())) {
            missing.add("没有与本版本关联的缺陷记录：已知问题清单为空，不代表没有质量问题");
        }
        if (r.getDemands().isEmpty()) {
            missing.add("本次交付未关联需求池条目：无法给出需求兑现率");
        }
    }

    /* ==================== 人工层 ==================== */

    @Transactional
    public DeliveryNoteResponse save(String workspaceId, String userId, String versionId,
                                     DeliveryNoteSaveRequest req) {
        ProjectVersion version = requireVersion(workspaceId, versionId);
        projectAccess.assertWrite(workspaceId, userId, version.getReqId());
        DeliveryNote current = noteMapper.selectByVersionForUpdate(workspaceId, versionId);
        long expected = current == null ? 0L : nz(current.getRevision());
        if (req.getRevision() != null && req.getRevision() != expected) {
            throw new AppException(409, "交付报告已被他人修改，请刷新后重试");
        }
        DeliveryNote note = new DeliveryNote();
        note.setWorkspaceId(workspaceId);
        note.setVersionId(versionId);
        note.setReqId(version.getReqId());
        note.setAudience(cut(req.getAudience(), 120));
        note.setSupportContact(cut(req.getSupportContact(), 200));
        note.setAcceptance(cut(req.getAcceptanceNote(), 1000));
        note.setOptions(writeJson(sanitizeOptions(req.getOptions(), current == null ? null : current.getOptions())));
        note.setNarratives(writeJson(sanitizeNarratives(req.getNarratives())));
        note.setConfirmed(writeJson(sanitizeConfirmed(req.getConfirmed())));
        note.setUpdatedBy(userId);
        noteMapper.upsert(note);
        return aggregate(workspaceId, userId, versionId, null);
    }

    @Transactional
    public DeliveryNoteResponse savePlan(String workspaceId, String userId, String planId,
                                         DeliveryNoteSaveRequest req) {
        requirePlan(workspaceId, planId);
        List<PlanVersionRow> rows = planVersionRows(workspaceId, planId);
        assertPlanWrite(workspaceId, userId, rows);
        DeliveryNotePlan current = noteMapper.selectPlanByPlanForUpdate(workspaceId, planId);
        long expected = current == null ? 0L : nz(current.getRevision());
        if (req.getRevision() != null && req.getRevision() != expected) {
            throw new AppException(409, "交付报告已被他人修改，请刷新后重试");
        }
        DeliveryNotePlan note = new DeliveryNotePlan();
        note.setWorkspaceId(workspaceId);
        note.setPlanId(planId);
        note.setAudience(cut(req.getAudience(), 120));
        note.setSupportContact(cut(req.getSupportContact(), 200));
        note.setAcceptance(cut(req.getAcceptanceNote(), 1000));
        note.setOptions(writeJson(sanitizeOptions(req.getOptions(), current == null ? null : current.getOptions())));
        note.setNarratives(writeJson(sanitizeNarratives(req.getNarratives())));
        note.setConfirmed(writeJson(sanitizeConfirmed(req.getConfirmed())));
        note.setUpdatedBy(userId);
        noteMapper.upsertPlan(note);
        return aggregatePlan(workspaceId, userId, planId);
    }

    private Map<String, Object> sanitizeOptions(Map<String, Object> incoming, String currentOptions) {
        Map<String, Object> options = defaultOptions();
        if (currentOptions != null) {
            options.putAll(readMap(currentOptions));
        }
        if (incoming == null) {
            return options;
        }
        for (Map.Entry<String, Object> entry : incoming.entrySet()) {
            if (options.containsKey(entry.getKey()) && entry.getValue() != null) {
                options.put(entry.getKey(), entry.getValue());
            }
        }
        if (!TONES.contains(str(options.get("tone")))) {
            options.put("tone", "customer");
        }
        String releaseId = cut(str(options.get("releaseId")), 64);
        options.put("releaseId", releaseId == null ? "" : releaseId);
        return options;
    }

    private Map<String, String> sanitizeNarratives(Map<String, String> incoming) {
        Map<String, String> out = new LinkedHashMap<String, String>();
        if (incoming == null) {
            return out;
        }
        List<String> allowed = Arrays.asList("summary", "change", "issue", "acceptance", "internal", "note");
        for (Map.Entry<String, String> entry : incoming.entrySet()) {
            if (!allowed.contains(entry.getKey())) {
                continue;
            }
            String value = cut(entry.getValue(), MAX_NARRATIVE);
            if (value != null) {
                out.put(entry.getKey(), value);
            }
        }
        return out;
    }

    private List<String> sanitizeConfirmed(List<String> incoming) {
        List<String> out = new ArrayList<String>();
        if (incoming == null) {
            return out;
        }
        for (String key : incoming) {
            if (CONFIRM_KEYS.contains(key) && !out.contains(key)) {
                out.add(key);
            }
        }
        return out;
    }

    public static Map<String, Object> defaultOptions() {
        Map<String, Object> o = new LinkedHashMap<String, Object>();
        o.put("tone", "customer");
        o.put("releaseId", "");
        o.put("includeUnreleased", true);
        /* 内容清单分组：demand 按需求 / project 按项目 / type 按工作项类型 */
        o.put("groupBy", "demand");
        o.put("showChanges", false);
        o.put("showEffort", false);
        o.put("effortDim", "module");
        o.put("evidence", 0);
        o.put("verbosity", 0);
        o.put("density", "compact");
        o.put("brand", true);
        o.put("watermark", false);
        o.put("showDemands", true);
        o.put("showDefects", false);
        o.put("showRelease", true);
        o.put("showAcceptance", true);
        o.put("showSupport", false);
        o.put("showCaliber", false);
        o.put("showRevisions", false);
        return o;
    }

    /* ==================== 不可变快照 ==================== */

    @Transactional
    public DeliveryNoteResponse createSnapshot(String workspaceId, String userId, String versionId,
                                               DeliveryNoteSaveRequest req) {
        ProjectVersion version = requireVersion(workspaceId, versionId);
        projectAccess.assertWrite(workspaceId, userId, version.getReqId());
        if (req != null) {
            save(workspaceId, userId, versionId, req);
        }
        DeliveryNote note = noteMapper.selectByVersion(workspaceId, versionId);
        List<VersionRelease> records = releaseMapper.selectRecords(workspaceId, versionId);
        VersionRelease selected = pickRelease(records, wantedRelease(null, note));
        String tone = note == null ? "customer" : toneOf(readMap(note.getOptions()));
        if ("customer".equals(tone) && !isDeliveryEvidence(selected)) {
            throw new AppException(422, "未确认成功的生产发布，客户版不可导出；请切到管理版或内部版");
        }
        DeliveryNoteResponse payload = build(workspaceId, userId, version, note, records, selected);
        payload.setCanEdit(false);
        payload.setCanSnapshot(false);
        payload.setCanShare(false);
        payload.setLocked(true);
        stripForTone(payload, tone);

        /* 先锁住该版本既有快照，避免并发导出取到同一个 seq 撞唯一键 */
        noteMapper.selectSnapshotIdsByVersion(workspaceId, versionId);
        Integer maxSeq = noteMapper.selectMaxSeq(workspaceId, versionId);
        int seq = maxSeq == null ? 1 : maxSeq + 1;
        String docNo = "DS-" + LocalDate.now().format(DOC_DAY) + "-" + String.format("%02d", seq);
        payload.setDocNo(docNo);
        String body = writeJson(payload);

        DeliveryNoteSnapshot snapshot = new DeliveryNoteSnapshot();
        snapshot.setId(Ids.gen("DN"));
        snapshot.setWorkspaceId(workspaceId);
        snapshot.setScopeType("version");
        snapshot.setScopeId(versionId);
        snapshot.setScopeName(version.getName());
        snapshot.setVersionId(versionId);
        snapshot.setReqId(version.getReqId());
        snapshot.setReleaseId(selected == null ? null : selected.getId());
        snapshot.setSeq(seq);
        snapshot.setDocNo(docNo);
        snapshot.setTone(tone);
        snapshot.setPayload(body);
        snapshot.setContentHash(sha256(body));
        snapshot.setTitle(payload.getProjectName() + " · " + payload.getVersionName());
        snapshot.setCreatedBy(userId);
        AppUser user = userMapper.selectById(userId);
        snapshot.setCreatedByName(user == null ? null : user.getDisplayName());
        if (noteMapper.insertSnapshot(snapshot) != 1) {
            throw new AppException(409, "快照编号冲突，请重试");
        }
        payload.setSnapshotId(snapshot.getId());
        payload.setSnapshotSeq(seq);
        payload.setContentHash(snapshot.getContentHash());
        payload.setGeneratedAt(snapshot.getCreatedAt() == null ? LocalDateTime.now() : snapshot.getCreatedAt());
        payload.setRevisions(revisions(workspaceId, versionId));
        return payload;
    }

    /** 计划维度导出：客户版要求计划内每个版本都有本计划的成功生产发布，缺一章就不放行 */
    @Transactional
    public DeliveryNoteResponse createPlanSnapshot(String workspaceId, String userId, String planId,
                                                   DeliveryNoteSaveRequest req) {
        VersionReleasePlan plan = requirePlan(workspaceId, planId);
        List<PlanVersionRow> rows = planVersionRows(workspaceId, planId);
        assertPlanWrite(workspaceId, userId, rows);
        if (req != null) {
            savePlan(workspaceId, userId, planId, req);
        }
        DeliveryNotePlan note = noteMapper.selectPlanByPlan(workspaceId, planId);
        String tone = note == null ? "customer" : toneOf(readMap(note.getOptions()));
        DeliveryNoteResponse payload = buildPlan(workspaceId, userId, plan, rows, note);
        if ("customer".equals(tone) && !planEvidence(payload)) {
            throw new AppException(422, "计划内仍有版本未完成本计划的成功生产发布，客户版不可导出；请切到管理版或内部版");
        }
        payload.setCanEdit(false);
        payload.setCanSnapshot(false);
        payload.setCanShare(false);
        payload.setLocked(true);
        stripForTone(payload, tone);

        noteMapper.selectSnapshotIdsByScope(workspaceId, "plan", planId);
        Integer maxSeq = noteMapper.selectMaxSeqByScope(workspaceId, "plan", planId);
        int seq = maxSeq == null ? 1 : maxSeq + 1;
        String docNo = "DS-" + LocalDate.now().format(DOC_DAY) + "-" + String.format("%02d", seq);
        payload.setDocNo(docNo);
        String body = writeJson(payload);

        DeliveryNoteSnapshot snapshot = new DeliveryNoteSnapshot();
        snapshot.setId(Ids.gen("DN"));
        snapshot.setWorkspaceId(workspaceId);
        snapshot.setScopeType("plan");
        snapshot.setScopeId(planId);
        snapshot.setScopeName(payload.getScopeName());
        snapshot.setVersionId(null);
        snapshot.setReqId(null);
        snapshot.setReleaseId(null);
        snapshot.setSeq(seq);
        snapshot.setDocNo(docNo);
        snapshot.setTone(tone);
        snapshot.setPayload(body);
        snapshot.setContentHash(sha256(body));
        snapshot.setTitle(payload.getScopeName());
        snapshot.setCreatedBy(userId);
        AppUser user = userMapper.selectById(userId);
        snapshot.setCreatedByName(user == null ? null : user.getDisplayName());
        if (noteMapper.insertSnapshot(snapshot) != 1) {
            throw new AppException(409, "快照编号冲突，请重试");
        }
        payload.setSnapshotId(snapshot.getId());
        payload.setSnapshotSeq(seq);
        payload.setContentHash(snapshot.getContentHash());
        payload.setGeneratedAt(snapshot.getCreatedAt() == null ? LocalDateTime.now() : snapshot.getCreatedAt());
        payload.setRevisions(planRevisions(workspaceId, planId));
        return payload;
    }

    /** 语气投影落到数据层：客户版快照物理不含成员明细、制品校验值与内部备注，分享链接拿不到 */
    private void stripForTone(DeliveryNoteResponse payload, String tone) {
        if (!"internal".equals(tone)) {
            payload.getNarratives().remove("internal");
        }
        if ("customer".equals(tone)) {
            payload.getEffort().setByMember(new ArrayList<DeliveryNoteResponse.Bar>());
            if (payload.getRelease() != null) {
                /* 制品坐标与部署目标是内部运行信息，客户版只给发布记录本身 */
                payload.getRelease().setArtifactDigest(null);
                payload.getRelease().setArtifactRef(null);
                payload.getRelease().setTargets(new ArrayList<String>());
            }
            List<DeliveryNoteResponse.EvidenceRow> kept = new ArrayList<DeliveryNoteResponse.EvidenceRow>();
            for (DeliveryNoteResponse.EvidenceRow row : payload.getEvidence()) {
                if (!Boolean.TRUE.equals(row.getInternal())) {
                    kept.add(row);
                }
            }
            payload.setEvidence(kept);
            for (DeliveryNoteResponse.DefectRow row : payload.getDefects().getOpen()) {
                row.setOwner(null);
            }
            for (DeliveryNoteResponse.DefectRow row : payload.getDefects().getFixed()) {
                row.setOwner(null);
            }
            for (DeliveryNoteResponse.RiskRow row : payload.getRisks()) {
                row.setOwner(null);
            }
            /* 计划维度：各章节的事实切片与顶层同口径投影，成员、制品坐标与缺陷负责人一并剔除 */
            for (DeliveryNoteResponse.PlanVersionChapter chapter : payload.getVersionChapters()) {
                if (chapter.getRelease() != null) {
                    chapter.getRelease().setArtifactDigest(null);
                    chapter.getRelease().setArtifactRef(null);
                    chapter.getRelease().setTargets(new ArrayList<String>());
                }
                if (chapter.getEffort() != null) {
                    chapter.getEffort().setByMember(new ArrayList<DeliveryNoteResponse.Bar>());
                }
                if (chapter.getDefects() != null) {
                    for (DeliveryNoteResponse.DefectRow row : chapter.getDefects().getOpen()) {
                        row.setOwner(null);
                    }
                    for (DeliveryNoteResponse.DefectRow row : chapter.getDefects().getFixed()) {
                        row.setOwner(null);
                    }
                }
            }
            if (payload.getPlan() != null) {
                payload.getPlan().setOwnerName(null);
                /* 计划里的部署目标与发布记录同源，都是机房主机键，客户版同样物理剔除 */
                payload.getPlan().setTargets(new ArrayList<String>());
            }
        }
    }

    public DeliveryNoteResponse snapshotDetail(String workspaceId, String userId, String snapshotId) {
        DeliveryNoteSnapshot snapshot = requireSnapshot(workspaceId, snapshotId);
        assertSnapshotView(workspaceId, userId, snapshot);
        return frozen(snapshot);
    }

    /** 快照权限按范围判定：版本快照按覆盖项目可读，计划快照要求覆盖的全部项目都可读/可写 */
    private void assertSnapshotView(String workspaceId, String userId, DeliveryNoteSnapshot snapshot) {
        if ("plan".equals(snapshot.getScopeType())) {
            assertPlanView(workspaceId, userId, planVersionRows(workspaceId, snapshot.getScopeId()));
            return;
        }
        /* 集级版本快照：快照内容同样横跨覆盖项目，覆盖项目全部可见才可读；
           版本已删除时回落到快照记录的项目 */
        ProjectVersion version = snapshot.getVersionId() == null
                ? null : versionMapper.selectById(snapshot.getVersionId());
        if (version != null) {
            assertVersionView(workspaceId, userId, version);
            return;
        }
        projectAccess.assertView(workspaceId, userId, snapshot.getReqId());
    }

    private void assertSnapshotWrite(String workspaceId, String userId, DeliveryNoteSnapshot snapshot) {
        if ("plan".equals(snapshot.getScopeType())) {
            assertPlanWrite(workspaceId, userId, planVersionRows(workspaceId, snapshot.getScopeId()));
            return;
        }
        projectAccess.assertWrite(workspaceId, userId, snapshot.getReqId());
    }

    private DeliveryNoteResponse frozen(DeliveryNoteSnapshot snapshot) {
        DeliveryNoteResponse payload;
        try {
            payload = json.readValue(snapshot.getPayload(), DeliveryNoteResponse.class);
        } catch (Exception ex) {
            throw new AppException(500, "快照内容解析失败：" + snapshot.getDocNo());
        }
        payload.setLocked(true);
        payload.setCanEdit(false);
        payload.setCanSnapshot(false);
        payload.setSnapshotId(snapshot.getId());
        payload.setSnapshotSeq(snapshot.getSeq());
        payload.setContentHash(snapshot.getContentHash());
        payload.setDocNo(snapshot.getDocNo());
        DeliveryNoteShare share = noteMapper.selectShareBySnapshot(snapshot.getWorkspaceId(), snapshot.getId());
        payload.setCanShare(share != null && !expired(share) && !"internal".equals(snapshot.getTone()));
        return payload;
    }

    public List<DeliveryNoteResponse.RevisionRow> revisions(String workspaceId, String versionId) {
        return revisionRows(noteMapper.selectSnapshotsByVersion(workspaceId, versionId));
    }

    List<DeliveryNoteResponse.RevisionRow> planRevisions(String workspaceId, String planId) {
        return revisionRows(noteMapper.selectSnapshotsByScope(workspaceId, "plan", planId));
    }

    /** 计划快照清单：要求覆盖的全部项目可见，空计划按不存在处理 */
    public List<DeliveryNoteResponse.RevisionRow> planSnapshots(String workspaceId, String userId, String planId) {
        requirePlan(workspaceId, planId);
        assertPlanView(workspaceId, userId, planVersionRows(workspaceId, planId));
        return planRevisions(workspaceId, planId);
    }

    /** 版本快照清单分页：校验版本可见，COUNT 与明细分离，无参数默认首页。 */
    public PageResult<DeliveryNoteResponse.RevisionRow> versionSnapshotsPage(
            String workspaceId, String userId, String versionId, Integer offset, Integer limit) {
        ProjectVersion version = requireVersion(workspaceId, versionId);
        assertVersionView(workspaceId, userId, version);
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        int total = noteMapper.countSnapshotsByVersion(workspaceId, versionId);
        List<DeliveryNoteSnapshot> snapshots = total > 0 && off < total
                ? noteMapper.selectSnapshotsByVersionPage(workspaceId, versionId, off, lim)
                : Collections.<DeliveryNoteSnapshot>emptyList();
        return PageResult.of(revisionRows(snapshots), total, off, lim);
    }

    /** 计划快照清单分页：要求覆盖的全部项目可见，COUNT 与明细分离。 */
    public PageResult<DeliveryNoteResponse.RevisionRow> planSnapshotsPage(
            String workspaceId, String userId, String planId, Integer offset, Integer limit) {
        requirePlan(workspaceId, planId);
        assertPlanView(workspaceId, userId, planVersionRows(workspaceId, planId));
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        int total = noteMapper.countSnapshotsByScope(workspaceId, "plan", planId);
        List<DeliveryNoteSnapshot> snapshots = total > 0 && off < total
                ? noteMapper.selectSnapshotsByScopePage(workspaceId, "plan", planId, off, lim)
                : Collections.<DeliveryNoteSnapshot>emptyList();
        return PageResult.of(revisionRows(snapshots), total, off, lim);
    }

    private List<DeliveryNoteResponse.RevisionRow> revisionRows(List<DeliveryNoteSnapshot> snapshots) {
        List<DeliveryNoteResponse.RevisionRow> rows = new ArrayList<DeliveryNoteResponse.RevisionRow>();
        for (DeliveryNoteSnapshot snapshot : snapshots) {
            DeliveryNoteResponse.RevisionRow row = new DeliveryNoteResponse.RevisionRow();
            row.setId(snapshot.getId());
            row.setDocNo(snapshot.getDocNo());
            row.setSeq(snapshot.getSeq());
            row.setTone(snapshot.getTone());
            row.setCreatedByName(snapshot.getCreatedByName());
            row.setCreatedAt(snapshot.getCreatedAt());
            row.setContentHash(snapshot.getContentHash());
            row.setShared(noteMapper.selectShareBySnapshot(snapshot.getWorkspaceId(), snapshot.getId()) != null);
            rows.add(row);
        }
        return rows;
    }

    /* ==================== 只读分享 ==================== */

    public DeliveryShareResponse shareInfo(String workspaceId, String userId, String snapshotId) {
        DeliveryNoteSnapshot snapshot = requireSnapshot(workspaceId, snapshotId);
        assertSnapshotView(workspaceId, userId, snapshot);
        DeliveryNoteShare share = noteMapper.selectShareBySnapshot(workspaceId, snapshotId);
        if (share == null || expired(share)) {
            return null;
        }
        return shareView(snapshot, share);
    }

    @Transactional
    public DeliveryShareResponse createShare(String workspaceId, String userId, String snapshotId,
                                             Boolean allowDownload, Integer days,
                                             String password, String allowedDomains, String watermarkText) {
        DeliveryNoteSnapshot snapshot = requireSnapshot(workspaceId, snapshotId);
        assertSnapshotWrite(workspaceId, userId, snapshot);
        if ("internal".equals(snapshot.getTone())) {
            throw new AppException(422, "内部版含内部备注，不能对外分享；请重新生成客户版或管理版快照");
        }
        DeliveryNoteShare share = new DeliveryNoteShare();
        share.setWorkspaceId(workspaceId);
        share.setSnapshotId(snapshotId);
        share.setToken(Ids.genToken());
        share.setAllowDownload(allowDownload == null || allowDownload);
        int effectiveDays = days == null ? shareDays() : Math.max(1, Math.min(365, days));
        share.setExpiresAt(LocalDateTime.now().plusDays(effectiveDays));
        String pwd = Texts.trimToNull(password);
        String domains = normalizeDomains(allowedDomains);
        /* 来源域名取自浏览器上报的 Referer，可被伪造，只能防误传；要限制访问必须同时设密码 */
        if (domains != null && pwd == null) {
            throw AppException.badRequest("设置域名白名单时必须同时设置访问密码：来源域名可被伪造，不能单独作为访问控制");
        }
        if (pwd != null) {
            if (pwd.length() < SHARE_PASSWORD_MIN || pwd.length() > SHARE_PASSWORD_MAX) {
                throw AppException.badRequest("访问密码需为 " + SHARE_PASSWORD_MIN + " ~ " + SHARE_PASSWORD_MAX + " 位");
            }
            share.setPasswordHash(passwordEncoder.encode(pwd));
        }
        share.setAllowedDomains(domains);
        share.setWatermarkText(cutText(watermarkText, 60));
        noteMapper.upsertShare(share);
        return shareView(snapshot, noteMapper.selectShareBySnapshot(workspaceId, snapshotId));
    }

    @Transactional
    public void revokeShare(String workspaceId, String userId, String snapshotId) {
        DeliveryNoteSnapshot snapshot = requireSnapshot(workspaceId, snapshotId);
        assertSnapshotWrite(workspaceId, userId, snapshot);
        noteMapper.deleteShare(workspaceId, snapshotId);
    }

    /** 分享访问明细（最近 100 条），仅项目可写成员可看 */
    public List<DeliveryNoteShareVisit> shareVisits(String workspaceId, String userId, String snapshotId) {
        DeliveryNoteSnapshot snapshot = requireSnapshot(workspaceId, snapshotId);
        assertSnapshotView(workspaceId, userId, snapshot);
        return noteMapper.selectShareVisits(workspaceId, snapshotId, 100);
    }

    /** 分享访问明细分页：仅项目可写成员可看，COUNT 与明细分离。 */
    public PageResult<DeliveryNoteShareVisit> shareVisitsPage(String workspaceId, String userId,
                                                              String snapshotId, Integer offset, Integer limit) {
        DeliveryNoteSnapshot snapshot = requireSnapshot(workspaceId, snapshotId);
        assertSnapshotView(workspaceId, userId, snapshot);
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        int total = noteMapper.countShareVisits(workspaceId, snapshotId);
        List<DeliveryNoteShareVisit> rows = total > 0 && off < total
                ? noteMapper.selectShareVisitsPage(workspaceId, snapshotId, off, lim)
                : Collections.<DeliveryNoteShareVisit>emptyList();
        return PageResult.of(rows, total, off, lim);
    }

    /** 公开只读：按 token 取冻结载荷，无效或过期一律 404，不泄露空间与版本是否存在 */
    public PublicDeliveryNote publicShare(String token) {
        return publicShare(token, null, null, null);
    }

    @Transactional
    public PublicDeliveryNote publicShare(String token, String ip, String userAgent, String referer) {
        DeliveryNoteShare share = requireShare(token);
        DeliveryNoteSnapshot snapshot = validSnapshot(share);
        enforceDomain(share, referer);
        if (Texts.trimToNull(share.getPasswordHash()) != null) {
            PublicDeliveryNote out = shareShell(share, snapshot);
            out.setPasswordRequired(true);
            return out;
        }
        return deliver(share, snapshot, "view", ip, userAgent, referer);
    }

    /**
     * 输入访问密码后返回正文；密码错误不透露正文是否存在。
     * 不包事务：输错密码要先把失败记录落库再抛错，否则回滚会抹掉计数，限流失效。
     */
    public PublicDeliveryNote unlock(String token, String password, String ip, String userAgent, String referer) {
        DeliveryNoteShare share = requireShare(token);
        DeliveryNoteSnapshot snapshot = validSnapshot(share);
        enforceDomain(share, referer);
        String hash = Texts.trimToNull(share.getPasswordHash());
        if (hash != null) {
            /* 窗口内失败次数达到上限即暂时锁定，防止 4 位短密码被暴力枚举 */
            int failures = noteMapper.countShareAttempts(share.getToken(), UNLOCK_FAILED_ACTION,
                    LocalDateTime.now().minusMinutes(UNLOCK_LOCK_MINUTES));
            if (failures >= UNLOCK_MAX_FAILURES) {
                throw new AppException(429, "密码错误次数过多，请 " + UNLOCK_LOCK_MINUTES + " 分钟后再试");
            }
            if (Texts.trimToNull(password) == null || !passwordEncoder.matches(password, hash)) {
                recordVisit(share, UNLOCK_FAILED_ACTION, ip, userAgent, referer);
                throw new AppException(403, "访问密码不正确");
            }
        }
        return deliver(share, snapshot, "unlock", ip, userAgent, referer);
    }

    /**
     * 接收人点下载时留痕；未开放下载则忽略，受密码保护的分享要带上解锁用的密码。
     * 不包事务：密码错误要和 unlock 共用失败计数，先落库再抛错，否则会回滚掉计数、留下枚举通道。
     */
    public void logShareDownload(String token, String password, String ip, String userAgent, String referer) {
        DeliveryNoteShare share = requireShare(token);
        validSnapshot(share);
        enforceDomain(share, referer);
        String hash = Texts.trimToNull(share.getPasswordHash());
        if (hash != null) {
            int failures = noteMapper.countShareAttempts(share.getToken(), UNLOCK_FAILED_ACTION,
                    LocalDateTime.now().minusMinutes(UNLOCK_LOCK_MINUTES));
            if (failures >= UNLOCK_MAX_FAILURES) {
                throw new AppException(429, "密码错误次数过多，请 " + UNLOCK_LOCK_MINUTES + " 分钟后再试");
            }
            if (Texts.trimToNull(password) == null || !passwordEncoder.matches(password, hash)) {
                /* 没解锁就上报下载会污染访问明细，按密码错误处理，不回显正文是否存在 */
                recordVisit(share, UNLOCK_FAILED_ACTION, ip, userAgent, referer);
                throw new AppException(403, "访问密码不正确");
            }
        }
        if (share.getAllowDownload() == null || !share.getAllowDownload()) {
            throw new AppException(403, "分享者未开放下载");
        }
        recordVisit(share, "download", ip, userAgent, referer);
    }

    private DeliveryNoteShare requireShare(String token) {
        if (Texts.trimToNull(token) == null) {
            throw AppException.notFound("分享链接无效或已过期");
        }
        DeliveryNoteShare share = noteMapper.selectShareByToken(token.trim());
        if (share == null || expired(share)) {
            throw AppException.notFound("分享链接无效或已过期");
        }
        return share;
    }

    private DeliveryNoteSnapshot validSnapshot(DeliveryNoteShare share) {
        DeliveryNoteSnapshot snapshot = noteMapper.selectSnapshotById(share.getSnapshotId());
        if (snapshot == null || !snapshot.getWorkspaceId().equals(share.getWorkspaceId())
                || "internal".equals(snapshot.getTone())) {
            throw AppException.notFound("分享链接无效或已过期");
        }
        return snapshot;
    }

    private PublicDeliveryNote shareShell(DeliveryNoteShare share, DeliveryNoteSnapshot snapshot) {
        Workspace ws = workspaceMapper.selectById(share.getWorkspaceId());
        PublicDeliveryNote out = new PublicDeliveryNote();
        out.setWorkspaceName(ws == null ? null : ws.getName());
        out.setDocNo(snapshot.getDocNo());
        out.setTitle(snapshot.getTitle());
        out.setTone(snapshot.getTone());
        out.setContentHash(snapshot.getContentHash());
        out.setCreatedAt(snapshot.getCreatedAt());
        out.setExpiresAt(share.getExpiresAt());
        out.setAllowDownload(share.getAllowDownload());
        out.setWatermarkText(share.getWatermarkText());
        return out;
    }

    private PublicDeliveryNote deliver(DeliveryNoteShare share, DeliveryNoteSnapshot snapshot, String action,
                                       String ip, String userAgent, String referer) {
        DeliveryNoteResponse payload = frozen(snapshot);
        /* 双保险：即使历史快照里残留内部字段，公开出口再剥一次 */
        stripForTone(payload, snapshot.getTone());
        payload.setCanShare(false);
        payload.setRevision(null);
        payload.setRevisions(new ArrayList<DeliveryNoteResponse.RevisionRow>());
        PublicDeliveryNote out = shareShell(share, snapshot);
        out.setPasswordRequired(false);
        out.setNote(payload);
        noteMapper.increaseViewCount(share.getWorkspaceId(), share.getSnapshotId());
        recordVisit(share, action, ip, userAgent, referer);
        return out;
    }

    private void recordVisit(DeliveryNoteShare share, String action, String ip, String userAgent, String referer) {
        DeliveryNoteShareVisit visit = new DeliveryNoteShareVisit();
        visit.setId(Ids.gen("SV"));
        visit.setWorkspaceId(share.getWorkspaceId());
        visit.setSnapshotId(share.getSnapshotId());
        visit.setShareToken(share.getToken());
        visit.setAction(action);
        visit.setIp(cutText(ip, 64));
        visit.setUserAgent(cutText(userAgent, 255));
        visit.setReferer(cutText(referer, 255));
        visit.setDomain(cutText(hostOf(referer), 100));
        noteMapper.insertShareVisit(visit);
    }

    private static void enforceDomain(DeliveryNoteShare share, String referer) {
        String list = Texts.trimToNull(share.getAllowedDomains());
        if (list == null) {
            return;
        }
        /* 已设密码时域名只作提示，不再拦截：Referer 可能缺失或被伪造，真正边界是密码 */
        if (Texts.trimToNull(share.getPasswordHash()) != null) {
            return;
        }
        String host = hostOf(referer);
        if (host == null) {
            throw new AppException(403, "该链接仅限指定域名访问，请从允许的站点打开");
        }
        String[] items = list.split("[,;\\s]+");
        for (String item : items) {
            String domain = normalizeDomain(item);
            if (domain.isEmpty()) {
                continue;
            }
            if (host.equals(domain) || host.endsWith("." + domain)) {
                return;
            }
        }
        throw new AppException(403, "当前来源域名不在允许列表内");
    }

    private static String normalizeDomains(String raw) {
        String value = Texts.trimToNull(raw);
        if (value == null) {
            return null;
        }
        StringBuilder out = new StringBuilder();
        for (String item : value.split("[,;\\s]+")) {
            String domain = normalizeDomain(item);
            if (domain.isEmpty()) {
                continue;
            }
            if (out.length() > 0) {
                out.append(',');
            }
            if (out.length() + domain.length() > 480) {
                break;
            }
            out.append(domain);
        }
        return out.length() == 0 ? null : out.toString();
    }

    private static String normalizeDomain(String raw) {
        String v = raw == null ? "" : raw.trim().toLowerCase(java.util.Locale.ROOT);
        if (v.startsWith("http://")) {
            v = v.substring(7);
        } else if (v.startsWith("https://")) {
            v = v.substring(8);
        }
        int slash = v.indexOf('/');
        if (slash >= 0) {
            v = v.substring(0, slash);
        }
        int colon = v.indexOf(':');
        if (colon >= 0) {
            v = v.substring(0, colon);
        }
        if (v.startsWith("*.")) {
            v = v.substring(2);
        }
        return v;
    }

    private static String hostOf(String referer) {
        String value = Texts.trimToNull(referer);
        if (value == null) {
            return null;
        }
        try {
            java.net.URI uri = new java.net.URI(value);
            String host = uri.getHost();
            return host == null ? null : host.toLowerCase(java.util.Locale.ROOT);
        } catch (Exception e) {
            return null;
        }
    }

    private static String cutText(String value, int max) {
        String v = Texts.trimToNull(value);
        if (v == null) {
            return null;
        }
        return v.length() <= max ? v : v.substring(0, max);
    }

    private DeliveryShareResponse shareView(DeliveryNoteSnapshot snapshot, DeliveryNoteShare share) {
        DeliveryShareResponse out = new DeliveryShareResponse();
        out.setSnapshotId(snapshot.getId());
        out.setDocNo(snapshot.getDocNo());
        out.setToken(share.getToken());
        out.setAllowDownload(share.getAllowDownload());
        out.setPasswordRequired(Texts.trimToNull(share.getPasswordHash()) != null);
        out.setAllowedDomains(share.getAllowedDomains());
        out.setWatermarkText(share.getWatermarkText());
        out.setViewCount(share.getViewCount());
        out.setCreatedAt(share.getCreatedAt());
        out.setExpiresAt(share.getExpiresAt());
        out.setVisits7d(noteMapper.countShareVisitsSince(share.getWorkspaceId(), snapshot.getId(),
                LocalDateTime.now().minusDays(7)));
        List<DeliveryNoteShareVisit> recent = noteMapper.selectShareVisits(share.getWorkspaceId(), snapshot.getId(), 1);
        out.setLastViewedAt(recent.isEmpty() ? null : recent.get(0).getCreatedAt());
        return out;
    }

    private static boolean expired(DeliveryNoteShare share) {
        return share.getExpiresAt() != null && share.getExpiresAt().isBefore(LocalDateTime.now());
    }

    /* ==================== 发布记录 ==================== */

    /** 编制时选定的发布记录随草稿保存，导出快照才会冻结同一条依据；空串表示自动取最近一次成功生产发布 */
    private String wantedRelease(String releaseId, DeliveryNote note) {
        if (Texts.trimToNull(releaseId) != null) {
            return releaseId;
        }
        return note == null ? null : str(readMap(note.getOptions()).get("releaseId"));
    }

    private VersionRelease pickRelease(List<VersionRelease> records, String releaseId) {
        if (Texts.trimToNull(releaseId) != null && !"none".equals(releaseId)) {
            for (VersionRelease record : records) {
                if (record.getId().equals(releaseId)) {
                    return record;
                }
            }
            throw AppException.notFound("发布记录不存在：" + releaseId);
        }
        VersionRelease best = null;
        for (VersionRelease record : records) {
            if (!isDeliveryEvidence(record)) {
                continue;
            }
            if (best == null || compareRelease(record, best) > 0) {
                best = record;
            }
        }
        return best;
    }

    private static int compareRelease(VersionRelease a, VersionRelease b) {
        LocalDateTime ta = a.getOccurredAt() == null ? a.getRecordedAt() : a.getOccurredAt();
        LocalDateTime tb = b.getOccurredAt() == null ? b.getRecordedAt() : b.getOccurredAt();
        if (ta != null && tb != null && !ta.equals(tb)) {
            return ta.compareTo(tb);
        }
        if (ta == null && tb != null) {
            return -1;
        }
        if (ta != null && tb == null) {
            return 1;
        }
        return a.getId().compareTo(b.getId());
    }

    private static boolean isDeliveryEvidence(VersionRelease record) {
        return record != null && "success".equals(record.getResult())
                && "production".equals(record.getEnvironment()) && !"rollback".equals(record.getOperation());
    }

    private List<DeliveryNoteResponse.ReleaseOption> releaseOptions(List<VersionRelease> records) {
        List<DeliveryNoteResponse.ReleaseOption> list = new ArrayList<DeliveryNoteResponse.ReleaseOption>();
        List<VersionRelease> sorted = new ArrayList<VersionRelease>(records);
        Collections.sort(sorted, new Comparator<VersionRelease>() {
            @Override
            public int compare(VersionRelease a, VersionRelease b) {
                return compareRelease(b, a);
            }
        });
        for (VersionRelease record : sorted) {
            DeliveryNoteResponse.ReleaseOption option = new DeliveryNoteResponse.ReleaseOption();
            option.setId(record.getId());
            option.setReleaseNo(record.getReleaseNo());
            option.setEnvironment(record.getEnvironment());
            option.setEnvironmentName(environmentName(record.getEnvironment()));
            option.setResult(record.getResult());
            option.setOperation(record.getOperation());
            option.setPublishedOn(record.getPublishedOn());
            option.setOccurredAt(record.getOccurredAt());
            option.setItemCount(nz(record.getPublishedCount()));
            option.setProduction("production".equals(record.getEnvironment()));
            option.setSuccess("success".equals(record.getResult()));
            option.setDeliveryEvidence(isDeliveryEvidence(record));
            option.setLabel(releaseLabel(record) + " · " + option.getEnvironmentName() + " · "
                    + dateTime(record.getOccurredAt()) + " · " + resultName(record.getResult())
                    + ("rollback".equals(record.getOperation()) ? "（回滚）" : "")
                    + " · " + option.getItemCount() + " 项");
            list.add(option);
        }
        return list;
    }

    private DeliveryNoteResponse.ReleaseInfo releaseInfo(VersionRelease record, List<VersionRelease> records,
                                                         LocalDate targetDate) {
        int attempts = records.size();
        int success = 0;
        int rollback = 0;
        for (VersionRelease item : records) {
            if ("success".equals(item.getResult())) {
                success++;
            }
            if ("rollback".equals(item.getOperation())) {
                rollback++;
            }
        }
        if (record == null) {
            return null;
        }
        DeliveryNoteResponse.ReleaseInfo info = new DeliveryNoteResponse.ReleaseInfo();
        info.setId(record.getId());
        info.setReleaseNo(record.getReleaseNo());
        info.setEnvironment(record.getEnvironment());
        info.setEnvironmentName(environmentName(record.getEnvironment()));
        info.setResult(record.getResult());
        info.setOperation(record.getOperation());
        info.setOperationName(operationName(record.getOperation()));
        info.setCoverage(record.getCoverage());
        info.setPublishedOn(record.getPublishedOn());
        info.setOccurredAt(record.getOccurredAt());
        info.setRecordedAt(record.getRecordedAt());
        info.setTargets(record.getTargetKeys() == null ? new ArrayList<String>() : record.getTargetKeys());
        info.setArtifactRef(record.getArtifactRef());
        info.setArtifactDigest(record.getArtifactDigest());
        info.setExecutorName(record.getExecutorName());
        info.setReleasedByName(record.getReleasedByName());
        info.setDeviationReason(record.getDeviationReason());
        info.setFailureReason(record.getFailureReason());
        info.setNotes(record.getNotes());
        info.setRelatedReleaseId(record.getRelatedReleaseId());
        if (record.getRelatedReleaseId() != null) {
            info.setRelatedReleaseNo(releaseMapper.selectReleaseNo(record.getWorkspaceId(), record.getRelatedReleaseId()));
        }
        info.setPublishedCount(nz(record.getPublishedCount()));
        info.setExcludedCount(nz(record.getExcludedCount()));
        info.setAttemptCount(attempts);
        info.setSuccessCount(success);
        info.setRollbackCount(rollback);
        if (targetDate != null && record.getPublishedOn() != null) {
            info.setDelayDays((int) ChronoUnit.DAYS.between(targetDate, record.getPublishedOn()));
        }
        return info;
    }

    /* ==================== 工具 ==================== */

    /** 对外展示优先用项目内编号；未取号才回退原 ID，不编造编号 */
    private static String itemLabel(Task t) {
        return itemLabel(t.getItemNo(), t.getId());
    }

    private static String itemLabel(Integer itemNo, String id) {
        String no = Nos.workItem(itemNo);
        return no.isEmpty() ? id : no;
    }

    private static String releaseLabel(VersionRelease record) {
        String no = Nos.release(record.getReleaseNo());
        return no.isEmpty() ? record.getId() : no;
    }

    private static String demandLabel(DeliveryNoteResponse.DemandRow row) {
        String no = Nos.demand(row.getDemandNo());
        return no.isEmpty() ? row.getId() : no;
    }

    private static String planLabel(DeliveryNoteResponse.PlanInfo plan) {
        String no = Nos.releasePlan(plan.getPlanNo());
        return no.isEmpty() ? plan.getId() : no;
    }

    private ProjectVersion requireVersion(String workspaceId, String versionId) {
        ProjectVersion version = versionMapper.selectById(versionId);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + versionId);
        }
        return version;
    }

    /** 版本覆盖项目；没有显式覆盖行时回落为所属项目 */
    private List<String> versionProjectIds(String workspaceId, ProjectVersion version) {
        List<String> ids = versionProjects == null
                ? null : versionProjects.selectProjectIds(workspaceId, version.getId());
        if (ids == null || ids.isEmpty()) {
            return version.getReqId() == null
                    ? Collections.<String>emptyList() : Collections.singletonList(version.getReqId());
        }
        return ids;
    }

    /** 集级版本的工作项按覆盖项目合并；普通版本只有所属项目一行 */
    private List<Task> versionTasks(String workspaceId, ProjectVersion version) {
        Map<String, Task> byId = new LinkedHashMap<String, Task>();
        for (String projectId : versionProjectIds(workspaceId, version)) {
            for (Task t : taskMapper.selectByReq(workspaceId, projectId)) {
                byId.put(t.getId(), t);
            }
        }
        return new ArrayList<Task>(byId.values());
    }

    private DeliveryNoteSnapshot requireSnapshot(String workspaceId, String snapshotId) {
        DeliveryNoteSnapshot snapshot = noteMapper.selectSnapshotById(snapshotId);
        if (snapshot == null || !workspaceId.equals(snapshot.getWorkspaceId())) {
            throw AppException.notFound("交付报告快照不存在：" + snapshotId);
        }
        return snapshot;
    }

    private String nextDocNo(String workspaceId, String versionId) {
        Integer maxSeq = noteMapper.selectMaxSeq(workspaceId, versionId);
        int seq = maxSeq == null ? 1 : maxSeq + 1;
        return "DS-" + LocalDate.now().format(DOC_DAY) + "-" + String.format("%02d", seq);
    }

    private String nextPlanDocNo(String workspaceId, String planId) {
        Integer maxSeq = noteMapper.selectMaxSeqByScope(workspaceId, "plan", planId);
        int seq = maxSeq == null ? 1 : maxSeq + 1;
        return "DS-" + LocalDate.now().format(DOC_DAY) + "-" + String.format("%02d", seq);
    }

    private String resolveOwner(Requirement project, String userId) {
        String id = project == null ? null : project.getOwnerUserId();
        if (id == null) {
            id = userId;
        }
        AppUser user = id == null ? null : userMapper.selectById(id);
        return user == null || Texts.trimToNull(user.getDisplayName()) == null ? "未指派" : user.getDisplayName();
    }

    private Map<String, Integer> taskMinutes(String workspaceId, List<Task> tasks) {
        Map<String, Integer> map = new LinkedHashMap<String, Integer>();
        if (tasks.isEmpty()) {
            return map;
        }
        List<String> ids = new ArrayList<String>();
        for (Task t : tasks) {
            ids.add(t.getId());
        }
        for (int from = 0; from < ids.size(); from += 500) {
            for (TimeAgg agg : timeLogMapper.sumByTaskIds(workspaceId, ids.subList(from, Math.min(from + 500, ids.size())))) {
                map.put(agg.getTaskId(), nz(agg.getTotalMinutes()));
            }
        }
        return map;
    }

    private Map<String, String> moduleNames(String workspaceId) {
        Map<String, String> map = new LinkedHashMap<String, String>();
        for (Category category : categoryMapper.selectByWorkspace(workspaceId)) {
            map.put(category.getId(), category.getName());
        }
        return map;
    }

    private static String moduleName(Map<String, String> modules, String categoryId) {
        String name = categoryId == null ? null : modules.get(categoryId);
        return name == null ? "未分类" : name;
    }

    private static String toneOf(Map<String, Object> options) {
        String tone = str(options.get("tone"));
        return TONES.contains(tone) ? tone : "customer";
    }

    private Map<String, Object> readMap(String raw) {
        if (Texts.trimToNull(raw) == null) {
            return new LinkedHashMap<String, Object>();
        }
        try {
            return json.readValue(raw, new TypeReference<LinkedHashMap<String, Object>>() { });
        } catch (Exception ex) {
            return new LinkedHashMap<String, Object>();
        }
    }

    private Map<String, String> readStringMap(String raw) {
        Map<String, String> out = new LinkedHashMap<String, String>();
        for (Map.Entry<String, Object> entry : readMap(raw).entrySet()) {
            if (entry.getValue() != null) {
                out.put(entry.getKey(), String.valueOf(entry.getValue()));
            }
        }
        return out;
    }

    private List<String> readList(String raw) {
        if (Texts.trimToNull(raw) == null) {
            return new ArrayList<String>();
        }
        try {
            return json.readValue(raw, new TypeReference<ArrayList<String>>() { });
        } catch (Exception ex) {
            return new ArrayList<String>();
        }
    }

    private String writeJson(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (Exception ex) {
            throw new AppException(500, "交付报告内容序列化失败");
        }
    }

    private static String sha256(String text) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] bytes = digest.digest(text.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16)).append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (Exception ex) {
            throw new AppException(500, "内容校验值计算失败");
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> asMap(Object value) {
        return value instanceof Map ? (Map<String, Object>) value : new LinkedHashMap<String, Object>();
    }

    private static String str(Object value) {
        return value == null ? null : Texts.trimToNull(String.valueOf(value));
    }

    private static LocalDate toDate(Object value) {
        if (value instanceof LocalDateTime) {
            return ((LocalDateTime) value).toLocalDate();
        }
        if (value instanceof LocalDate) {
            return (LocalDate) value;
        }
        if (value instanceof java.sql.Timestamp) {
            return ((java.sql.Timestamp) value).toLocalDateTime().toLocalDate();
        }
        String raw = str(value);
        if (raw == null || raw.length() < 10) {
            return null;
        }
        try {
            return LocalDate.parse(raw.substring(0, 10));
        } catch (Exception ex) {
            return null;
        }
    }

    private static String dateTime(LocalDateTime value) {
        return value == null ? "未记录" : value.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"));
    }

    private static String join(List<String> values, int limit) {
        if (values.isEmpty()) {
            return "无";
        }
        List<String> head = values.subList(0, Math.min(limit, values.size()));
        return String.join(" / ", head) + (values.size() > limit ? " 等 " + values.size() + " 项" : "");
    }

    private static String hours(Integer minutes) {
        int value = nz(minutes);
        if (value == 0) {
            return "0h";
        }
        float h = value / 60f;
        return (Math.abs(h - Math.rint(h)) < 0.05 ? String.valueOf((int) Math.rint(h)) : String.format("%.1f", h)) + "h";
    }

    private static String cut(String raw, int max) {
        String value = Texts.trimToNull(raw);
        return value == null ? null : value.length() <= max ? value : value.substring(0, max);
    }

    private static int nz(Integer value) {
        return value == null ? 0 : value;
    }

    private static long nz(Long value) {
        return value == null ? 0L : value;
    }

    private static String typeName(String itemType) {
        if ("story".equals(itemType)) {
            return "用户故事";
        }
        if ("bug".equals(itemType)) {
            return "缺陷";
        }
        if ("epic".equals(itemType)) {
            return "史诗";
        }
        return "任务";
    }

    /** 需求性质 → 报告里的四类；空值不推断，返回 null。 */
    private static String kindOf(String itemKind) {
        String v = Texts.trimToNull(itemKind);
        if (v == null) {
            return null;
        }
        if ("新功能".equals(v)) {
            return "new";
        }
        if ("体验优化".equals(v)) {
            return "improve";
        }
        if ("缺陷".equals(v)) {
            return "fix";
        }
        return "other";
    }

    private static String kindName(String kind) {
        if ("new".equals(kind)) {
            return "新增";
        }
        if ("improve".equals(kind)) {
            return "优化";
        }
        if ("fix".equals(kind)) {
            return "修复";
        }
        if ("other".equals(kind)) {
            return "其他";
        }
        return null;
    }

    private static String columnName(String column) {
        if (Consts.COL_DOING.equals(column)) {
            return "进行中";
        }
        if (Consts.COL_TEST.equals(column)) {
            return "待测试";
        }
        if (Consts.COL_TESTING.equals(column)) {
            return "测试中";
        }
        if (Consts.COL_DONE.equals(column)) {
            return "已完成";
        }
        return "待处理";
    }

    private static String severityName(String severity) {
        if (DefectMeta.SEVERITY_BLOCKER.equals(severity)) {
            return "致命";
        }
        if (DefectMeta.SEVERITY_CRITICAL.equals(severity)) {
            return "严重";
        }
        if (DefectMeta.SEVERITY_MINOR.equals(severity)) {
            return "轻微";
        }
        if (DefectMeta.SEVERITY_MAJOR.equals(severity) || severity == null || severity.trim().isEmpty()) {
            return "一般";
        }
        /* 空间自定义严重度原样展示 */
        return severity.trim();
    }

    private static String severityOf(String raw) {
        String value = Texts.trimToNull(raw);
        return value == null ? DefectMeta.SEVERITY_MAJOR : value;
    }

    /** 内置四档之外按实际值建桶，避免自定义严重度被静默并进「一般」 */
    private static int[] severityBucket(Map<String, int[]> bySeverity, String severity) {
        int[] agg = bySeverity.get(severity);
        if (agg == null) {
            agg = new int[2];
            bySeverity.put(severity, agg);
        }
        return agg;
    }

    private static int severityRank(String severity) {
        int index = DefectMeta.SEVERITIES.indexOf(severity);
        return index < 0 ? DefectMeta.SEVERITIES.size() : index;
    }

    private static String regressionName(String status) {
        if (DefectMeta.REGRESSION_PASSED.equals(status)) {
            return "回归通过";
        }
        if (DefectMeta.REGRESSION_FAILED.equals(status)) {
            return "回归不通过";
        }
        if (DefectMeta.REGRESSION_PENDING.equals(status)) {
            return "待回归";
        }
        return null;
    }

    /** 变更台账对外可读：日志动作码只留在 source 里，标题与标签一律用中文。 */
    private static String actionName(String action) {
        if (action == null) {
            return "版本记录调整";
        }
        if ("version_update".equals(action) || "update".equals(action)) {
            return "版本信息调整";
        }
        if ("version_scope".equals(action) || "scope".equals(action)) {
            return "交付范围调整";
        }
        if ("version_start".equals(action) || "start".equals(action)) {
            return "开始开发";
        }
        if ("version_close".equals(action) || "close".equals(action)) {
            return "版本关闭";
        }
        if ("version_cancel".equals(action) || "cancel".equals(action)) {
            return "版本取消";
        }
        if ("release_plan".equals(action)) {
            return "发布计划调整";
        }
        if ("release".equals(action) || "version_release".equals(action)) {
            return "版本发布";
        }
        if ("release_success".equals(action)) {
            return "发布成功";
        }
        if ("release_failed".equals(action)) {
            return "发布失败";
        }
        if ("release_rollback".equals(action)) {
            return "执行回滚";
        }
        if ("version_create".equals(action) || "create".equals(action)) {
            return "版本创建";
        }
        return "版本记录调整";
    }

    private static String coverageName(String coverage) {
        if ("full".equals(coverage)) {
            return "全量";
        }
        if ("partial".equals(coverage)) {
            return "部分";
        }
        return "覆盖未知";
    }

    private static String planStatusName(String status) {
        if ("draft".equals(status)) {
            return "草稿";
        }
        if ("ready".equals(status)) {
            return "已就绪";
        }
        if ("completed".equals(status)) {
            return "已完成";
        }
        if ("canceled".equals(status)) {
            return "已取消";
        }
        return status;
    }

    /** 验收标准是多行编号文本，压成一段完整句子，避免一页纸里出现整块换行墙。 */
    private static String oneLine(String raw) {
        String value = Texts.trimToNull(raw);
        return value == null ? null : value.replaceAll("\\s*[\r\n]+\\s*", " ").replaceAll("[ \\t]{2,}", " ").trim();
    }

    /** 日志里的 ISO 时间串去掉秒与 T，避免对外文档出现 2026-11-25T20:00:00。 */
    private static String plainDateTime(String raw) {
        String value = raw.replace('T', ' ');
        return value.length() >= 16 ? value.substring(0, 16) : value;
    }

    private static String environmentName(String environment) {
        if ("production".equals(environment)) {
            return "生产";
        }
        if ("staging".equals(environment)) {
            return "预发";
        }
        if ("test".equals(environment)) {
            return "测试";
        }
        return environment == null ? "未记录" : environment;
    }

    private static String resultName(String result) {
        if ("success".equals(result)) {
            return "成功";
        }
        if ("failed".equals(result)) {
            return "失败";
        }
        return result == null ? "未记录" : result;
    }

    private static String operationName(String operation) {
        if ("deploy".equals(operation)) {
            return "部署";
        }
        if ("redeploy".equals(operation)) {
            return "重部署";
        }
        if ("rollback".equals(operation)) {
            return "回滚";
        }
        return operation == null ? "未记录" : operation;
    }
}
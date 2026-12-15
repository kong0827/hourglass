package com.hourglass.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.common.Consts;
import com.hourglass.common.DefectMeta;
import com.hourglass.common.Ids;
import com.hourglass.common.Nos;
import com.hourglass.common.Texts;
import com.hourglass.dto.DemandActionRequest;
import com.hourglass.dto.PlanVersionRow;
import com.hourglass.dto.ReleaseCheckDefect;
import com.hourglass.dto.ReleaseConfirmRequest;
import com.hourglass.dto.ReleasePlanOptionRow;
import com.hourglass.dto.ReleasePlanOptions;
import com.hourglass.dto.ReleasePlanRequest;
import com.hourglass.dto.ReleasePlanRow;
import com.hourglass.dto.ReleaseCheckCase;
import com.hourglass.dto.ReleaseCheckResponse;
import com.hourglass.dto.ReleasePreviewResponse;
import com.hourglass.dto.ReleasePreviewRequest;
import com.hourglass.dto.TaskVersionBinding;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.Collections;
import java.util.TreeSet;
import java.util.TreeMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.SortedSet;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Demand;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.entity.TaskLog;
import com.hourglass.entity.VersionRelease;
import com.hourglass.entity.VersionReleaseItem;
import com.hourglass.entity.VersionReleasePlan;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.ReleaseMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.VersionTaskMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.springframework.stereotype.Service;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

@Service
public class VersionReleaseService {
    private static final Logger log = LoggerFactory.getLogger(VersionReleaseService.class);
    private static final DateTimeFormatter MINUTE = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private final ReleaseMapper mapper;
    private final ProjectVersionMapper versionMapper;
    private final RequirementMapper reqMapper;
    private final DemandMapper demandMapper;
    private final UserMapper userMapper;
    private final VersionTaskMapper versionTaskMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final DeliveryScopeLock scopeLock;
    private final ReleasePermissionService permissions;
    private final ProjectAccessService access;
    private final TaskPublicationService taskPublication;
    private final NotificationEventService notifications;
    /** 发布提醒除随发工作项负责人外，还覆盖手动名单与提测收件人：权限收口在服务侧 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.VersionMemberMapper versionMembers;
    /** 自关注人：与负责人、手动名单、提测收件人合并去重，同一人只收一条 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.VersionWatchMapper versionWatches;
    /** 项目集级版本：覆盖项目与单次发布实际覆盖项目；缺省时按旧口径只视为版本所属项目。 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.VersionProjectMapper versionProjects;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.VersionReleaseProjectMapper releaseProjects;
    private final ObjectMapper json;
    private final NumberSeqService numberSeq;
    private final TransactionTemplate notificationTx;
    /** 计划就绪后的需求排期逐条独立事务：单条失败不回滚计划，也不连带其他需求 */
    private final TransactionTemplate scheduleTx;
    /** 发布检查：读取计划用例结果、需求与工作项覆盖；只读，不写用例状态 */
    private final com.hourglass.mapper.TestPlanCaseMapper planCaseMapper;
    private final com.hourglass.mapper.TestCaseTaskMapper caseTaskMapper;
    private final com.hourglass.mapper.TestCaseMapper caseMapper;
    private final com.hourglass.mapper.TestPlanMapper testPlanMapper;
    private final AuditService auditService;
    /** 策略变更同时写项目活动轨迹，项目可见的人都能看到（审计日志仅平台管理员）。 */
    private final WorkActivityService workActivityService;
    /** 发布成功后给随发工作项补动态，工作项时间线才看得到「哪次发布带走了它」 */
    private final com.hourglass.mapper.TaskLogMapper taskLogMapper;
    /** 团队共享用例分组的结果分布：与必测用例同口径冻结进发布证据 */
    private final CaseSetService caseSetService;
    /** 发布证据变化后重新判定受影响需求的完成状态（成功生产发布 / 回滚） */
    private final DemandCompletionService demandCompletion;
    /** 发布计划关注者通知：改期 / 范围变化 / 进入就绪 */
    private final ReleasePrepService releasePrep;
    /** 发布通知规则开关；关闭后仍记录发布事实，只是不打扰负责人 */
    private final AutomationSettingsService automation;
    /** 版本报告订阅：成功生产发布后按订阅人发送 */
    private final ReportService reports;
    /** 计划就绪闭环：把范围内仍未排期的需求自动排入对应版本 */
    private final DemandService demandService;

    /** 可选依赖：CI 测试结果回传是附加证据，单测手工构造服务时允许为空 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private CiTestResultService ciTestResultService;

    public VersionReleaseService(ReleaseMapper mapper, ProjectVersionMapper versionMapper,
                                 RequirementMapper reqMapper, DemandMapper demandMapper, UserMapper userMapper,
                                 VersionTaskMapper versionTaskMapper,
                                 WorkspaceMemberMapper memberMapper, DeliveryScopeLock scopeLock,
                                 ReleasePermissionService permissions, ProjectAccessService access,
                                 TaskPublicationService taskPublication, NotificationEventService notifications,
                                 ObjectMapper json, PlatformTransactionManager transactionManager,
                                 NumberSeqService numberSeq,
                                 com.hourglass.mapper.TestPlanCaseMapper planCaseMapper,
                                 com.hourglass.mapper.TestCaseTaskMapper caseTaskMapper,
                                 com.hourglass.mapper.TestCaseMapper caseMapper,
                                 com.hourglass.mapper.TestPlanMapper testPlanMapper,
                                 AuditService auditService,
                                 WorkActivityService workActivityService,
                                 com.hourglass.mapper.TaskLogMapper taskLogMapper,
                                 CaseSetService caseSetService,
                                 DemandCompletionService demandCompletion,
                                 ReleasePrepService releasePrep,
                                 AutomationSettingsService automation,
                                 ReportService reports,
                                 DemandService demandService) {
        this.mapper = mapper;
        this.versionMapper = versionMapper;
        this.reqMapper = reqMapper;
        this.demandMapper = demandMapper;
        this.userMapper = userMapper;
        this.versionTaskMapper = versionTaskMapper;
        this.memberMapper = memberMapper;
        this.scopeLock = scopeLock;
        this.permissions = permissions;
        this.access = access;
        this.taskPublication = taskPublication;
        this.notifications = notifications;
        this.json = json;
        this.numberSeq = numberSeq;
        this.planCaseMapper = planCaseMapper;
        this.caseTaskMapper = caseTaskMapper;
        this.caseMapper = caseMapper;
        this.testPlanMapper = testPlanMapper;
        this.auditService = auditService;
        this.workActivityService = workActivityService;
        this.taskLogMapper = taskLogMapper;
        this.caseSetService = caseSetService;
        this.demandCompletion = demandCompletion;
        this.releasePrep = releasePrep;
        this.automation = automation;
        this.reports = reports;
        this.demandService = demandService;
        this.notificationTx = new TransactionTemplate(transactionManager);
        this.notificationTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.scheduleTx = new TransactionTemplate(transactionManager);
        this.scheduleTx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    private org.springframework.context.ApplicationEventPublisher eventPublisher;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setEventPublisher(org.springframework.context.ApplicationEventPublisher publisher) {
        this.eventPublisher = publisher;
    }

    /** 业务事件只用于触发 AI 代理，投递失败不能回滚发布记录 */
    private void publishAgentEvent(String workspaceId, String type, String projectId) {
        if (eventPublisher == null) return;
        try {
            eventPublisher.publishEvent(new AiAgentBusinessEvent(workspaceId, type, projectId));
        } catch (RuntimeException ignore) {
            log.warn("AI 触发事件投递失败：{} {}", type, projectId);
        }
    }

    private ProjectVersion requireVersion(String userId, String workspaceId, String id) {
        ProjectVersion version = versionMapper.selectById(id);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在");
        }
        requireCoverageView(userId, workspaceId, version);
        return version;
    }

    private ProjectVersion requireVersionForUpdate(String userId, String workspaceId, String id) {
        ProjectVersion version = versionMapper.selectByIdForUpdate(workspaceId, id);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在");
        }
        requireCoverageView(userId, workspaceId, version);
        return version;
    }

    /** 发布计划与记录含覆盖项目的任务/需求快照：覆盖项目全部可见才可读写 */
    private void requireCoverageView(String userId, String workspaceId, ProjectVersion version) {
        for (String projectId : coverageProjectIds(workspaceId, version)) {
            try {
                access.assertView(workspaceId, userId, projectId);
            } catch (AppException ex) {
                throw releaseScopeDenied(ex);
            }
        }
    }

    /** 不向只有部分可见性的成员回显隐藏项目 ID，只说明需要全部覆盖项目可见 */
    static AppException releaseScopeDenied(AppException ex) {
        if (ex.getCode() == 404) {
            return AppException.notFound("该版本覆盖的项目中有你无权查看的项目；发布与交付信息仅对可见全部覆盖项目的成员开放");
        }
        return ex;
    }

    public List<VersionReleasePlan> plans(String userId, String workspaceId, String versionId) {
        requireVersion(userId, workspaceId, versionId);
        List<VersionReleasePlan> plans = mapper.selectPlans(workspaceId, versionId);
        for (VersionReleasePlan plan : plans) {
            plan.setPlannedTaskIds(mapper.selectPlannedTaskIds(workspaceId, plan.getId()));
            hydratePlan(workspaceId, plan);
        }
        return plans;
    }

    /** 版本发布计划分页：只对当前页补齐计划工作项与覆盖版本信息。 */
    public com.hourglass.dto.PageResult<VersionReleasePlan> plansPage(String userId, String workspaceId,
                                                                      String versionId, Integer offset, Integer limit) {
        requireVersion(userId, workspaceId, versionId);
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        int total = mapper.countPlans(workspaceId, versionId);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(Collections.<VersionReleasePlan>emptyList(),
                    total, safeOffset, safeLimit);
        }
        List<VersionReleasePlan> plans = mapper.selectPlansPage(workspaceId, versionId, safeOffset, safeLimit);
        for (VersionReleasePlan plan : plans) {
            plan.setPlannedTaskIds(mapper.selectPlannedTaskIds(workspaceId, plan.getId()));
            hydratePlan(workspaceId, plan);
        }
        return com.hourglass.dto.PageResult.of(plans, total, safeOffset, safeLimit);
    }

    /**
     * 删除发布计划：草稿与已取消可直接删；就绪需先取消；已完成或已有发布记录保留历史。
     * 删除会释放版本删除条件（版本不再被「已有计划」阻塞）。
     */
    @Transactional
    public void deletePlan(String userId, String workspaceId, String versionId, String planId, String reasonRaw) {
        ProjectVersion version = requireVersion(userId, workspaceId, versionId);
        permissions.assertManageRelease(userId, workspaceId, version.getReqId());
        scopeLock.lockProjects(workspaceId, version.getReqId());
        ProjectVersion current = requireVersionForUpdate(userId, workspaceId, versionId);
        if (!Objects.equals(version.getReqId(), current.getReqId())) {
            throw new AppException(409, "版本项目已变化，请刷新后重试");
        }
        permissions.assertManageReleaseForUpdate(userId, workspaceId, current.getReqId());
        VersionReleasePlan plan = mapper.selectPlanForUpdate(workspaceId, planId);
        if (plan == null) throw AppException.notFound("发布计划不存在");
        List<PlanVersionRow> rows = planVersions(workspaceId, plan);
        boolean belongs = false;
        for (PlanVersionRow row : rows) {
            if (versionId.equals(row.getVersionId())) {
                belongs = true;
                break;
            }
        }
        if (!belongs) throw AppException.notFound("发布计划不存在或不属于该版本");
        if ("ready".equals(plan.getStatus())) {
            throw new AppException(422, "就绪计划请先取消后再删除");
        }
        if ("completed".equals(plan.getStatus())) {
            throw new AppException(422, "已完成的计划保留发布历史，不能删除");
        }
        if (mapper.countRecordsByPlan(workspaceId, planId) > 0) {
            throw new AppException(422, "计划已有发布记录，不能删除");
        }
        String reason = Texts.trimToNull(reasonRaw);
        List<Map<String, Object>> tracked = mapper.selectAutoDemands(workspaceId, planId);
        mapper.deletePlanTasks(workspaceId, planId);
        mapper.deletePlanVersions(workspaceId, planId);
        if (mapper.deletePlanRow(workspaceId, planId) != 1) {
            throw new AppException(409, "发布计划已被其他人修改，请刷新后重试");
        }
        for (PlanVersionRow row : rows) {
            log(userId, workspaceId, row.getVersionId(), "release_plan_delete",
                    reason == null ? "删除发布计划" : reason, plan, null);
        }
        rollbackTrackedAfterCommit(userId, workspaceId, tracked, "发布计划已删除，自动排期回退");
    }

    /**
     * 重开已完成计划：只用于回滚后仍有版本未全量交付的场景，需说明理由；
     * 重开后回到就绪，可继续补发或调整范围。
     */
    @Transactional
    public VersionReleasePlan reopenPlan(String userId, String workspaceId, String versionId, String planId, String reasonRaw) {
        ProjectVersion version = requireVersion(userId, workspaceId, versionId);
        permissions.assertManageRelease(userId, workspaceId, version.getReqId());
        scopeLock.lockProjects(workspaceId, version.getReqId());
        ProjectVersion current = requireVersionForUpdate(userId, workspaceId, versionId);
        permissions.assertManageReleaseForUpdate(userId, workspaceId, current.getReqId());
        VersionReleasePlan plan = mapper.selectPlanForUpdate(workspaceId, planId);
        if (plan == null) throw AppException.notFound("发布计划不存在");
        hydratePlan(workspaceId, plan);
        if (!plan.getVersionIds().contains(versionId)) {
            throw AppException.notFound("发布计划不存在或不属于该版本");
        }
        if (!"completed".equals(plan.getStatus())) {
            throw AppException.badRequest("只有已完成的计划可以重开");
        }
        String reason = Texts.trimToNull(reasonRaw);
        if (reason == null) throw AppException.badRequest("重开计划必须填写原因");
        if (mapper.reopenPlan(workspaceId, planId, plan.getRevision()) != 1) {
            throw new AppException(409, "计划状态写入冲突，请刷新后重试");
        }
        for (String planVersionId : plan.getVersionIds()) {
            log(userId, workspaceId, planVersionId, "plan_reopen", reason, "completed", "ready");
        }
        return mapper.selectPlan(workspaceId, planId);
    }

    /**
     * 按已成立事实收口计划：发布事实已经全部成立、但计划因历史规则（如零工作项覆盖项目）
     * 或记录早于收口逻辑而停在就绪时使用。只处理就绪计划；逐个版本复核交付事实，
     * 全部版本都已完成需交付项目的发布才完成计划，并补写版本的发布状态与发布日。
     */
    @Transactional
    public VersionReleasePlan completeFromFacts(String userId, String workspaceId, String versionId,
                                                String planId, String reasonRaw) {
        ProjectVersion version = requireVersion(userId, workspaceId, versionId);
        permissions.assertManageRelease(userId, workspaceId, version.getReqId());
        scopeLock.lockProjects(workspaceId, version.getReqId());
        ProjectVersion current = requireVersionForUpdate(userId, workspaceId, versionId);
        permissions.assertManageReleaseForUpdate(userId, workspaceId, current.getReqId());
        VersionReleasePlan plan = mapper.selectPlanForUpdate(workspaceId, planId);
        if (plan == null) throw AppException.notFound("发布计划不存在");
        hydratePlan(workspaceId, plan);
        if (!plan.getVersionIds().contains(versionId)) {
            throw AppException.notFound("发布计划不存在或不属于该版本");
        }
        if (!"ready".equals(plan.getStatus())) {
            throw new AppException(422, "只有就绪计划可以按已成立事实收口");
        }
        List<String> unreleased = new ArrayList<String>();
        for (PlanVersionRow row : plan.getVersions()) {
            if (!versionMapper.isVersionEffectivelyReleased(workspaceId, row.getVersionId())) {
                unreleased.add(row.getVersionName() == null ? row.getVersionId() : row.getVersionName());
            }
        }
        if (!unreleased.isEmpty()) {
            throw new AppException(422, "计划内仍有版本未完成全部需交付项目的发布："
                    + String.join("、", unreleased) + "；请先补发后再收口");
        }
        if (mapper.completePlan(workspaceId, planId, plan.getRevision()) != 1) {
            throw new AppException(409, "计划状态写入冲突，请刷新后重试");
        }
        mapper.deleteAutoDemands(workspaceId, planId);
        String reason = Texts.trimToNull(reasonRaw);
        for (PlanVersionRow row : plan.getVersions()) {
            String planVersionId = row.getVersionId();
            ProjectVersion planVersion = versionMapper.selectById(planVersionId);
            if (planVersion != null && ("planned".equals(planVersion.getStatus()) || "active".equals(planVersion.getStatus()))) {
                java.time.LocalDateTime releasedAt = versionMapper.selectEffectiveReleasedAt(workspaceId, planVersionId);
                if (releasedAt == null) releasedAt = LocalDate.now(ZoneId.systemDefault()).atStartOfDay();
                if (versionMapper.markReleased(workspaceId, planVersionId, releasedAt) == 1) {
                    Map<String, Object> before = new LinkedHashMap<String, Object>();
                    before.put("status", planVersion.getStatus());
                    Map<String, Object> after = new LinkedHashMap<String, Object>();
                    after.put("status", "released");
                    after.put("releasedAt", releasedAt.toLocalDate().toString());
                    log(userId, workspaceId, planVersionId, "release", reason, before, after);
                }
            }
            log(userId, workspaceId, planVersionId, "plan_complete",
                    reason == null ? "按已成立事实收口" : reason, "ready", "completed");
        }
        return mapper.selectPlan(workspaceId, planId);
    }

    /** 回滚后若计划内还有版本未全量交付，把已完成计划退回就绪，避免「已完成」掩盖待补发。 */
    private void reopenCompletedPlans(String userId, String workspaceId, String versionId, String reason) {
        for (VersionReleasePlan plan : mapper.selectPlans(workspaceId, versionId)) {
            if (!"completed".equals(plan.getStatus())) continue;
            hydratePlan(workspaceId, plan);
            boolean allReleased = !plan.getVersionIds().isEmpty();
            for (String planVersionId : plan.getVersionIds()) {
                if (!versionMapper.isVersionEffectivelyReleased(workspaceId, planVersionId)) {
                    allReleased = false;
                    break;
                }
            }
            if (allReleased) continue;
            if (mapper.reopenPlan(workspaceId, plan.getId(), plan.getRevision()) == 1) {
                mapper.deleteAutoDemands(workspaceId, plan.getId());
                log(userId, workspaceId, versionId, "plan_reopen", reason, "completed", "ready");
            }
        }
    }

    /**
     * 发布检查：只读汇总本版本测试计划的必测用例与需求/工作项覆盖。
     * 未关联发布计划时仍核对本版本全部测试计划，只是覆盖分母退化为版本范围。
     */
    public ReleaseCheckResponse releaseCheck(String userId, String workspaceId, String versionId, String planId) {
        ProjectVersion version = requireVersion(userId, workspaceId, versionId);
        VersionReleasePlan plan = findPlan(workspaceId, versionId, Texts.trimToNull(planId));
        return evaluate(workspaceId, version, plan);
    }

    /** 项目级测试检查策略：strict / standard / loose，默认 standard */
    public String releasePolicy(String userId, String workspaceId, String reqId) {
        Requirement project = reqMapper.selectById(reqId);
        if (project == null || !workspaceId.equals(project.getWorkspaceId())) throw AppException.notFound("项目不存在");
        access.assertView(workspaceId, userId, reqId);
        return normalizePolicy(project.getReleaseCheckPolicy());
    }

    public String saveReleasePolicy(String userId, String workspaceId, String reqId, String policy) {
        Requirement project = reqMapper.selectById(reqId);
        if (project == null || !workspaceId.equals(project.getWorkspaceId())) throw AppException.notFound("项目不存在");
        permissions.assertManageProject(userId, workspaceId, reqId);
        String normalized = normalizePolicy(policy);
        if (!normalized.equals(policy)) throw AppException.badRequest("发布检查策略无效");
        String before = normalizePolicy(project.getReleaseCheckPolicy());
        if (reqMapper.updateReleasePolicy(workspaceId, reqId, normalized) != 1) throw new AppException(409, "策略写入冲突");
        if (!before.equals(normalized)) {
            auditService.recordCurrent(workspaceId, "project_release_policy", "project", reqId, project.getName(), true,
                    "发布检查策略：" + policyLabel(before) + " → " + policyLabel(normalized), null);
            workActivityService.recordCurrent(workspaceId, WorkActivityService.PROJECT, reqId, "release_policy_update",
                    "发布检查策略：" + policyLabel(before) + " → " + policyLabel(normalized));
        }
        return normalized;
    }

    private static String policyLabel(String policy) {
        if ("strict".equals(policy)) return "严格";
        if ("loose".equals(policy)) return "宽松";
        return "标准";
    }

    /** 同一用例可能出现在多个测试计划：结果取最差、必测取并集，避免多计划互相掩盖风险 */
    private List<ReleaseCheckCase> mergeEvidenceCases(List<ReleaseCheckCase> rows) {
        Map<String, ReleaseCheckCase> merged = new LinkedHashMap<String, ReleaseCheckCase>();
        if (rows == null) return new ArrayList<ReleaseCheckCase>();
        for (ReleaseCheckCase row : rows) {
            if (row == null || Texts.trimToNull(row.getCaseId()) == null) continue;
            row.setRequired(Boolean.TRUE.equals(row.getRequired()));
            ReleaseCheckCase kept = merged.get(row.getCaseId());
            if (kept == null) {
                merged.put(row.getCaseId(), row);
                continue;
            }
            boolean required = Boolean.TRUE.equals(kept.getRequired()) || Boolean.TRUE.equals(row.getRequired());
            if (resultRank(row.getResult()) > resultRank(kept.getResult())) {
                row.setRequired(required);
                merged.put(row.getCaseId(), row);
            } else {
                kept.setRequired(required);
            }
        }
        return new ArrayList<ReleaseCheckCase>(merged.values());
    }

    private static int resultRank(String result) {
        if ("failed".equals(result)) return 4;
        if ("blocked".equals(result)) return 3;
        if ("skipped".equals(result)) return 2;
        if (Texts.trimToNull(result) == null) return 1;
        return 0;
    }

    private VersionReleasePlan findPlan(String workspaceId, String versionId, String planId) {
        if (planId == null) return null;
        for (VersionReleasePlan plan : mapper.selectPlans(workspaceId, versionId)) {
            if (planId.equals(plan.getId())) {
                hydratePlan(workspaceId, plan);
                plan.setPlannedTaskIds(mapper.selectPlannedTaskIds(workspaceId, plan.getId()));
                return plan;
            }
        }
        throw AppException.notFound("发布计划不存在或不属于该版本");
    }

    private static String normalizePolicy(String policy) {
        String value = Texts.trimToNull(policy);
        return value != null && Arrays.asList("strict", "standard", "loose").contains(value) ? value : "standard";
    }

    private ReleaseCheckResponse evaluate(String workspaceId, ProjectVersion version, VersionReleasePlan plan) {
        Requirement project = reqMapper.selectById(version.getReqId());
        String policy = normalizePolicy(project == null ? null : project.getReleaseCheckPolicy());
        ReleaseCheckResponse check = new ReleaseCheckResponse();
        check.setVersionId(version.getId());
        check.setPolicy(policy);
        check.setPlanId(plan == null ? null : plan.getId());
        check.setPlanRevision(plan == null ? null : plan.getRevision());
        check.setCheckedAt(LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS));

        int total = 0, executed = 0, passed = 0, failed = 0, blocked = 0, skipped = 0;
        int requiredTotal = 0, requiredPassed = 0, requiredFailed = 0, requiredUntested = 0;
        /* 证据始终按本版本的全部测试计划核对，不因未关联发布计划而漏掉必测用例；
           发布计划只影响 planId / 修订号与覆盖分母（计划任务 ∩ 版本范围）。 */
        List<ReleaseCheckCase> cases = mergeEvidenceCases(
                planCaseMapper.selectEvidenceCasesByVersion(workspaceId, version.getId()));
        if (cases == null) cases = new ArrayList<ReleaseCheckCase>();
        Set<String> demandTitles = new TreeSet<String>();
        for (ReleaseCheckCase c : cases) {
            total++;
            boolean required = Boolean.TRUE.equals(c.getRequired());
            if (required) requiredTotal++;
            String result = Texts.trimToNull(c.getResult());
            if (result != null) executed++;
            if ("passed".equals(result)) { passed++; if (required) requiredPassed++; }
            else if ("failed".equals(result)) { failed++; if (required) { requiredFailed++; check.getRequiredFailures().add(c); } }
            else if ("blocked".equals(result)) { blocked++; if (required) { requiredFailed++; check.getRequiredFailures().add(c); } }
            else if ("skipped".equals(result)) { skipped++; if (required) { requiredUntested++; check.getRequiredUnexecuted().add(c); } }
            else if (required) { requiredUntested++; check.getRequiredUnexecuted().add(c); }
            if (Texts.trimToNull(c.getDemandTitle()) != null && demandTitles.add(c.getDemandTitle())) {
                check.getDemandTitles().add(c.getDemandTitle());
            }
        }
        check.setCaseTotal(total);
        check.setCaseExecuted(executed);
        check.setCasePassed(passed);
        check.setCaseFailed(failed);
        check.setCaseBlocked(blocked);
        check.setCaseSkipped(skipped);
        check.setCaseUntested(total - executed);
        check.setRequiredTotal(requiredTotal);
        check.setRequiredPassed(requiredPassed);
        check.setRequiredFailed(requiredFailed);
        check.setRequiredUntested(requiredUntested);

        /* 覆盖分母取本次发布范围（计划任务 ∩ 当前版本范围；无计划任务时取版本范围），不是整个项目 */
        List<String> versionTaskIds = mapper.selectScopeTaskIds(workspaceId, version.getId());
        Set<String> scopeTaskIds = versionTaskIds == null ? new HashSet<String>() : new HashSet<String>(versionTaskIds);
        if (plan != null && plan.getPlannedTaskIds() != null && !plan.getPlannedTaskIds().isEmpty()) {
            scopeTaskIds.retainAll(plan.getPlannedTaskIds());
        }
        /* 计划任务与本版本范围没有交集时，工作项级覆盖不适用；显式说明，避免面板只剩一个无解释的 0/0 */
        boolean planWithoutVersionTasks = plan != null && plan.getPlannedTaskIds() != null
                && !plan.getPlannedTaskIds().isEmpty()
                && versionTaskIds != null && !versionTaskIds.isEmpty() && scopeTaskIds.isEmpty();
        List<com.hourglass.dto.TaskCoverageRow> workItems = scopeTaskIds.isEmpty()
                ? new ArrayList<com.hourglass.dto.TaskCoverageRow>()
                : caseTaskMapper.selectCoverageByTasks(workspaceId, new ArrayList<String>(scopeTaskIds));
        int workItemsTotal = 0, workItemsCovered = 0;
        Set<String> scopeDemandIds = new HashSet<String>();
        List<String> versionDemandIds = mapper.selectDemandIdsByVersion(workspaceId, version.getReqId(), version.getId());
        if (versionDemandIds != null) scopeDemandIds.addAll(versionDemandIds);
        if (workItems != null) {
            for (com.hourglass.dto.TaskCoverageRow row : workItems) {
                workItemsTotal++;
                if (row.getCaseTotal() != null && row.getCaseTotal() > 0) workItemsCovered++;
                if (row.getDemandId() != null) scopeDemandIds.add(row.getDemandId());
            }
        }
        check.setWorkItemsTotal(workItemsTotal);
        check.setWorkItemsCovered(workItemsCovered);

        /* 需求覆盖分母按覆盖项目逐个项目取，集级版本不能只看版本所属项目 */
        Set<String> coverageProjects = new java.util.LinkedHashSet<String>();
        coverageProjects.add(version.getReqId());
        if (versionProjects != null) {
            List<String> covered = versionProjects.selectProjectIds(workspaceId, version.getId());
            if (covered != null) {
                for (String pid : covered) {
                    if (Texts.trimToNull(pid) != null) coverageProjects.add(pid);
                }
            }
        }
        Set<String> countedDemandIds = new HashSet<String>();
        int demandsTotal = 0, demandsCovered = 0;
        for (String pid : coverageProjects) {
            List<com.hourglass.dto.CaseCoverageRow> demands = caseMapper.selectCoverageByDemand(workspaceId, pid);
            if (demands == null) continue;
            for (com.hourglass.dto.CaseCoverageRow row : demands) {
                if (!scopeDemandIds.contains(row.getDemandId())) continue;
                if (!countedDemandIds.add(row.getDemandId())) continue;
                /* 已驳回 / 已取消的需求不再要求用例覆盖，否则会报「仍有需求没有任何用例」的假信号 */
                if (isDroppedDemand(row.getDemandStatus())) continue;
                demandsTotal++;
                if (row.getCaseTotal() != null && row.getCaseTotal() > 0) demandsCovered++;
            }
        }
        check.setDemandsTotal(demandsTotal);
        check.setDemandsCovered(demandsCovered);
        /* 团队共享分组：只呈现结果分布，不改变阻断判定（必测口径仍由测试计划决定） */
        check.setCaseSets(caseSetService.teamSetEvidence(workspaceId, version.getReqId()));

        boolean strict = "strict".equals(policy), loose = "loose".equals(policy);
        boolean hasPlans = testPlanMapper.countByVersion(workspaceId, version.getId()) > 0;
        boolean hasActivePlans = testPlanMapper.countActiveByVersion(workspaceId, version.getId()) > 0;
        if (!hasPlans) {
            check.getReminders().add("本版本还没有关联测试计划；在「测试」→「测试计划」中把计划关联到本版本后，发布检查才能核对必测用例");
        } else if (!hasActivePlans) {
            check.getReminders().add("本版本的测试计划还是草稿；把计划状态改为「执行中」或「已完成」后，发布检查才会核对必测用例");
        } else if (total == 0) {
            check.getReminders().add("本版本的测试计划还没有用例，无法核对发布必测");
        } else {
            if (plan == null) {
                check.getReminders().add("未关联发布计划：按本版本全部测试计划核对发布必测用例，覆盖分母为版本范围");
            }
            if (requiredTotal == 0) {
                check.getReminders().add("本版本的测试计划还没有标记「发布必测」的用例");
            }
        }
        if (requiredFailed > 0) {
            String msg = "发布必测用例失败或阻塞 " + requiredFailed + " 条";
            (loose ? check.getReminders() : check.getBlockers()).add(msg);
        }
        if (requiredUntested > 0) {
            String msg = "发布必测用例未执行或跳过 " + requiredUntested + " 条";
            (strict ? check.getBlockers() : check.getReminders()).add(msg);
        }
        if (strict && total > 0 && check.getCaseUntested() > 0) {
            check.getBlockers().add("严格策略：测试计划内还有 " + check.getCaseUntested() + " 条用例未执行");
        } else if (!strict && check.getCaseUntested() > 0 && plan != null) {
            check.getReminders().add("测试计划内还有 " + check.getCaseUntested() + " 条用例未执行");
        }
        if (strict && failed > 0) {
            check.getBlockers().add("严格策略：测试计划内用例失败 " + failed + " 条");
        }
        if (workItemsTotal > 0 && workItemsCovered < workItemsTotal) {
            check.getReminders().add("工作项级覆盖 " + workItemsCovered + "/" + workItemsTotal
                    + "，未覆盖工作项可按需求级用例兜底核对");
        }
        if (planWithoutVersionTasks) {
            check.getReminders().add("发布计划的工作项都不在本版本范围内；工作项级覆盖不适用，请按需求级用例核对");
        }
        if (demandsTotal > 0 && demandsCovered < demandsTotal) {
            check.getReminders().add("需求级覆盖 " + demandsCovered + "/" + demandsTotal + "，仍有需求没有任何用例");
        }
        /* 缺陷门禁：已完成/已取消不算未关闭；standard 只卡阻断与严重，strict 卡全部，loose 降为提醒 */
        List<Task> openDefects = mapper.selectOpenDefectsByVersion(workspaceId, version.getId());
        List<ReleaseCheckDefect> needFix = new ArrayList<ReleaseCheckDefect>();
        int defectOpen = 0, defectBlocking = 0;
        if (openDefects != null) {
            for (Task defect : openDefects) {
                if (defect == null) continue;
                defectOpen++;
                String severity = Texts.trimToNull(defect.getSeverity());
                boolean severe = DefectMeta.SEVERITY_BLOCKER.equals(severity)
                        || DefectMeta.SEVERITY_CRITICAL.equals(severity);
                if (severe) defectBlocking++;
                if (!strict && !severe) continue;
                ReleaseCheckDefect row = new ReleaseCheckDefect();
                row.setId(defect.getId());
                row.setProjectId(defect.getReqId());
                row.setItemNo(defect.getItemNo());
                row.setTitle(defect.getTitle());
                row.setSeverity(severity);
                row.setSeverityName(DefectMeta.severityLabel(severity));
                row.setOwner(Texts.trimToNull(defect.getOwner()) == null ? "待指派" : defect.getOwner());
                row.setOwnerUserId(defect.getOwnerUserId());
                row.setBoardColumn(defect.getBoardColumn());
                row.setColumnName(Consts.columnName(defect.getBoardColumn()));
                row.setBlocks(strict || !loose);
                needFix.add(row);
            }
        }
        Collections.sort(needFix, new Comparator<ReleaseCheckDefect>() {
            @Override
            public int compare(ReleaseCheckDefect a, ReleaseCheckDefect b) {
                int rank = Integer.compare(defectRank(a.getSeverity()), defectRank(b.getSeverity()));
                return rank != 0 ? rank : String.valueOf(a.getId()).compareTo(String.valueOf(b.getId()));
            }
        });
        check.setDefectOpen(defectOpen);
        check.setDefectBlocking(defectBlocking);
        /* 清单只展示前 20 条，完整列表从「缺陷」页按版本筛选查看 */
        check.setBlockingDefects(needFix.size() > 20 ? new ArrayList<ReleaseCheckDefect>(needFix.subList(0, 20)) : needFix);
        if (strict && defectOpen > 0) {
            check.getBlockers().add("严格策略：仍有 " + defectOpen + " 个缺陷未关闭");
        } else if (defectBlocking > 0) {
            String msg = "仍有 " + defectBlocking + " 个致命/严重缺陷未关闭";
            (loose ? check.getReminders() : check.getBlockers()).add(msg);
        }
        if (!strict && defectOpen > defectBlocking) {
            check.getReminders().add("另有 " + (defectOpen - defectBlocking) + " 个一般/轻微缺陷未关闭");
        }
        /* CI / 自动化测试结果：作为发布证据呈现；失败只提醒不阻断，避免外部流水线口径直接卡住人工发布决定 */
        if (ciTestResultService != null) {
            Map<String, Object> ci = ciTestResultService.summaryForVersion(workspaceId, version.getId());
            if (ci != null) {
                int ciSuites = nzIntObj(ci.get("suiteCount"));
                int ciTotal = nzIntObj(ci.get("total"));
                int ciPassed = nzIntObj(ci.get("passed"));
                int ciFailed = nzIntObj(ci.get("failed"));
                int ciSkipped = nzIntObj(ci.get("skipped"));
                check.setCiSuiteCount(ciSuites);
                check.setCiTestTotal(ciTotal);
                check.setCiTestPassed(ciPassed);
                check.setCiTestFailed(ciFailed);
                check.setCiTestSkipped(ciSkipped);
                check.setCiLatestAt(ci.get("latestAt") == null ? null : String.valueOf(ci.get("latestAt")));
                Object suites = ci.get("suites");
                if (suites instanceof List) {
                    List<Map<String, Object>> ciSuiteRows = new ArrayList<Map<String, Object>>();
                    for (Object o : (List<?>) suites) {
                        if (o instanceof Map) {
                            @SuppressWarnings("unchecked")
                            Map<String, Object> m = (Map<String, Object>) o;
                            ciSuiteRows.add(m);
                        }
                    }
                    check.setCiSuites(ciSuiteRows);
                }
                if (ciFailed > 0) {
                    check.getReminders().add("自动化测试最近结果有 " + ciFailed + " 条失败（共 " + ciTotal
                            + " 条，" + ciSuites + " 个套件）");
                }
            }
        }
        check.setVerdict(check.getBlockers().isEmpty()
                ? (check.getReminders().isEmpty() ? "pass" : "warn") : "block");
        return check;
    }

    private static int defectRank(String severity) {
        if (DefectMeta.SEVERITY_BLOCKER.equals(severity)) return 0;
        if (DefectMeta.SEVERITY_CRITICAL.equals(severity)) return 1;
        if (DefectMeta.SEVERITY_MAJOR.equals(severity)) return 2;
        if (DefectMeta.SEVERITY_MINOR.equals(severity)) return 3;
        return 4;
    }

    /** 已关闭（驳回 / 取消 / 重复）与历史 rej / canceled 状态的需求退出覆盖分母：它们不再期待测试用例。 */
    private static boolean isDroppedDemand(String status) {
        String value = Texts.trimToNull(status);
        return "closed".equals(value) || "rej".equals(value) || "canceled".equals(value);
    }

    /** 冻结进 plan_snapshot.testEvidence 的紧凑证据：只记结论与计数，不复制用例全文 */
    private Map<String, Object> testEvidence(ReleaseCheckResponse check) {
        Map<String, Object> evidence = new LinkedHashMap<String, Object>();
        evidence.put("policy", check.getPolicy());
        evidence.put("verdict", check.getVerdict());
        evidence.put("planId", check.getPlanId());
        evidence.put("planRevision", check.getPlanRevision());
        /* 证据总是覆盖本版本全部测试计划；planLinked 说明当时是否关联了发布计划 */
        evidence.put("evidenceScope", "version");
        evidence.put("planLinked", check.getPlanId() != null);
        evidence.put("caseTotal", check.getCaseTotal());
        evidence.put("caseExecuted", check.getCaseExecuted());
        evidence.put("casePassed", check.getCasePassed());
        evidence.put("caseFailed", check.getCaseFailed());
        evidence.put("caseBlocked", check.getCaseBlocked());
        evidence.put("caseSkipped", check.getCaseSkipped());
        evidence.put("caseUntested", check.getCaseUntested());
        evidence.put("requiredTotal", check.getRequiredTotal());
        evidence.put("requiredPassed", check.getRequiredPassed());
        evidence.put("requiredFailed", check.getRequiredFailed());
        evidence.put("requiredUntested", check.getRequiredUntested());
        evidence.put("demandsTotal", check.getDemandsTotal());
        evidence.put("demandsCovered", check.getDemandsCovered());
        evidence.put("workItemsTotal", check.getWorkItemsTotal());
        evidence.put("workItemsCovered", check.getWorkItemsCovered());
        evidence.put("defectOpen", check.getDefectOpen());
        evidence.put("defectBlocking", check.getDefectBlocking());
        List<Map<String, Object>> defectRows = new ArrayList<Map<String, Object>>();
        for (ReleaseCheckDefect d : check.getBlockingDefects()) {
            Map<String, Object> row = new LinkedHashMap<String, Object>();
            row.put("id", d.getId());
            row.put("itemNo", d.getItemNo());
            row.put("title", d.getTitle());
            row.put("severity", d.getSeverity());
            row.put("severityName", d.getSeverityName());
            row.put("owner", d.getOwner());
            row.put("boardColumn", d.getBoardColumn());
            row.put("columnName", d.getColumnName());
            defectRows.add(row);
        }
        evidence.put("blockingDefects", defectRows);
        evidence.put("blockers", check.getBlockers());
        evidence.put("reminders", check.getReminders());
        evidence.put("demandTitles", check.getDemandTitles());
        evidence.put("caseSets", check.getCaseSets());
        List<Map<String, Object>> requiredCases = new ArrayList<Map<String, Object>>();
        for (ReleaseCheckCase c : check.getRequiredFailures()) requiredCases.add(requiredCaseEvidence(c));
        for (ReleaseCheckCase c : check.getRequiredUnexecuted()) requiredCases.add(requiredCaseEvidence(c));
        evidence.put("requiredCases", requiredCases);
        evidence.put("ci", ciEvidence(check));
        evidence.put("checkedAt", check.getCheckedAt() == null ? null : check.getCheckedAt().toString());
        return evidence;
    }

    private Map<String, Object> ciEvidence(ReleaseCheckResponse check) {
        if (check.getCiTestTotal() == null && check.getCiSuiteCount() == null) {
            return null;
        }
        Map<String, Object> ci = new LinkedHashMap<String, Object>();
        ci.put("suiteCount", check.getCiSuiteCount());
        ci.put("total", check.getCiTestTotal());
        ci.put("passed", check.getCiTestPassed());
        ci.put("failed", check.getCiTestFailed());
        ci.put("skipped", check.getCiTestSkipped());
        ci.put("latestAt", check.getCiLatestAt());
        List<Map<String, Object>> suites = new ArrayList<Map<String, Object>>();
        if (check.getCiSuites() != null) {
            for (Map<String, Object> s : check.getCiSuites()) {
                if (suites.size() >= 10) {
                    break;
                }
                Map<String, Object> row = new LinkedHashMap<String, Object>();
                row.put("suiteName", s.get("suiteName"));
                row.put("source", s.get("source"));
                row.put("buildNo", s.get("buildNo"));
                row.put("total", s.get("total"));
                row.put("passed", s.get("passed"));
                row.put("failed", s.get("failed"));
                row.put("skipped", s.get("skipped"));
                row.put("executedAt", s.get("executedAt"));
                row.put("reportUrl", s.get("reportUrl"));
                suites.add(row);
            }
        }
        ci.put("suites", suites);
        return ci;
    }

    private static int nzIntObj(Object o) {
        if (o instanceof Number) {
            return ((Number) o).intValue();
        }
        try {
            return o == null ? 0 : Integer.parseInt(String.valueOf(o));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private Map<String, Object> requiredCaseEvidence(ReleaseCheckCase c) {
        Map<String, Object> row = new LinkedHashMap<String, Object>();
        row.put("caseId", c.getCaseId());
        row.put("caseNo", c.getCaseNo());
        row.put("title", c.getTitle());
        row.put("demandTitle", c.getDemandTitle());
        row.put("result", Texts.trimToNull(c.getResult()) == null ? "untested" : c.getResult());
        return row;
    }

    /** 计划快照 = 计划本体 + 本次检查证据；无计划时也保留证据对象，历史口径一致 */
    private String planSnapshot(VersionReleasePlan plan, ReleaseCheckResponse check) {
        Map<String, Object> snapshot = new LinkedHashMap<String, Object>();
        if (plan != null) {
            Map<String, Object> body = json.convertValue(plan, new com.fasterxml.jackson.core.type.TypeReference<Map<String, Object>>() { });
            if (body != null) snapshot.putAll(body);
        }
        snapshot.put("testEvidence", testEvidence(check));
        return encode(snapshot);
    }

    /** 计划编辑器：只返回当前用户可管理的项目与版本，避免选出必然保存失败的组合。 */
    public ReleasePlanOptions planOptions(String userId, String workspaceId) {
        ReleasePlanOptions options = new ReleasePlanOptions();
        Map<String, ReleasePlanOptions.ProjectOption> projects = new LinkedHashMap<String, ReleasePlanOptions.ProjectOption>();
        Map<String, Boolean> manageable = new LinkedHashMap<String, Boolean>();
        for (ReleasePlanOptionRow row : mapper.selectPlanVersionOptions(workspaceId)) {
            Boolean manage = manageable.get(row.getReqId());
            if (manage == null) {
                manage = permissions.canManageRelease(userId, workspaceId, row.getReqId());
                manageable.put(row.getReqId(), manage);
            }
            if (!manage) continue;
            ReleasePlanOptions.ProjectOption project = projects.get(row.getReqId());
            if (project == null) {
                project = new ReleasePlanOptions.ProjectOption();
                project.setId(row.getReqId());
                project.setName(row.getProjectName());
                projects.put(row.getReqId(), project);
            }
            ReleasePlanOptions.VersionOption version = new ReleasePlanOptions.VersionOption();
            version.setId(row.getVersionId());
            version.setName(row.getVersionName());
            version.setStatus(row.getVersionStatus());
            version.setTargetDate(row.getTargetDate());
            project.getVersions().add(version);
        }
        options.getProjects().addAll(projects.values());
        return options;
    }

    /** 计划编辑器候选版本分页：先按发布权限筛出可管理项目，再按项目范围计数/分页。 */
    public com.hourglass.dto.PageResult<ReleasePlanOptionRow> planOptionsPage(
            String userId, String workspaceId, Integer offset, Integer limit) {
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        List<String> manageableReqIds = new ArrayList<String>();
        Map<String, Boolean> manageable = new HashMap<String, Boolean>();
        List<String> projects = mapper.selectPlanVersionOptionProjects(workspaceId);
        if (projects != null) {
            for (String reqId : projects) {
                if (reqId == null || manageableReqIds.contains(reqId)) continue;
                Boolean manage = manageable.get(reqId);
                if (manage == null) {
                    manage = permissions.canManageRelease(userId, workspaceId, reqId);
                    manageable.put(reqId, manage);
                }
                if (Boolean.TRUE.equals(manage)) manageableReqIds.add(reqId);
            }
        }
        if (manageableReqIds.isEmpty()) {
            return com.hourglass.dto.PageResult.of(Collections.<ReleasePlanOptionRow>emptyList(),
                    0, safeOffset, safeLimit);
        }
        int total = mapper.countPlanVersionOptions(workspaceId, manageableReqIds);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(Collections.<ReleasePlanOptionRow>emptyList(),
                    total, safeOffset, safeLimit);
        }
        List<ReleasePlanOptionRow> rows = mapper.selectPlanVersionOptionsPage(workspaceId, manageableReqIds,
                safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(rows, total, safeOffset, safeLimit);
    }

    /** 多版本计划的任务池：只返回所选版本已绑定的工作项，避免把其他版本任务混入计划。 */
    public List<Task> planTaskOptions(String userId, String workspaceId, List<String> versionIds) {
        List<String> ids = identities(versionIds, 32, "计划版本");
        if (ids.size() > 50) throw AppException.badRequest("一个计划最多包含 50 个版本");
        Map<String, String> projectNames = new HashMap<String, String>();
        for (String id : ids) {
            ProjectVersion version = requireVersion(userId, workspaceId, id);
            if (!projectNames.containsKey(version.getReqId())) {
                Requirement project = reqMapper.selectById(version.getReqId());
                if (project == null) throw AppException.notFound("项目不存在");
                projectNames.put(version.getReqId(), project.getName());
            }
        }
        List<Task> tasks = mapper.selectScopeForVersions(workspaceId, ids);
        versionTaskMapper.enrichTasks(workspaceId, tasks);
        taskPublication.enrichTasks(workspaceId, tasks);
        for (Task task : tasks) task.setReqName(projectNames.get(task.getReqId()));
        return tasks;
    }

    /** 多版本计划任务池分页：可见性与项目名校验同旧接口，只返回当前页。 */
    public com.hourglass.dto.PageResult<Task> planTaskOptionsPage(String userId, String workspaceId,
                                                                  List<String> versionIds,
                                                                  Integer offset, Integer limit) {
        List<String> ids = identities(versionIds, 32, "计划版本");
        if (ids.size() > 50) throw AppException.badRequest("一个计划最多包含 50 个版本");
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        Map<String, String> projectNames = new HashMap<String, String>();
        for (String id : ids) {
            ProjectVersion version = requireVersion(userId, workspaceId, id);
            if (!projectNames.containsKey(version.getReqId())) {
                Requirement project = reqMapper.selectById(version.getReqId());
                if (project == null) throw AppException.notFound("项目不存在");
                projectNames.put(version.getReqId(), project.getName());
            }
        }
        int total = mapper.countScopeForVersions(workspaceId, ids);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(Collections.<Task>emptyList(), total, safeOffset, safeLimit);
        }
        List<Task> tasks = mapper.selectScopeForVersionsPage(workspaceId, ids, safeOffset, safeLimit);
        versionTaskMapper.enrichTasks(workspaceId, tasks);
        taskPublication.enrichTasks(workspaceId, tasks);
        for (Task task : tasks) task.setReqName(projectNames.get(task.getReqId()));
        return com.hourglass.dto.PageResult.of(tasks, total, safeOffset, safeLimit);
    }

    private List<PlanVersionRow> planVersions(String workspaceId, VersionReleasePlan plan) {
        List<PlanVersionRow> versions = mapper.selectPlanVersions(workspaceId, plan.getId());
        if (!versions.isEmpty() || Texts.trimToNull(plan.getVersionId()) == null) return versions;
        ProjectVersion version = versionMapper.selectById(plan.getVersionId());
        if (version == null) return versions;
        PlanVersionRow row = new PlanVersionRow();
        row.setVersionId(version.getId());
        row.setVersionName(version.getName());
        row.setReqId(version.getReqId());
        Requirement project = reqMapper.selectById(version.getReqId());
        row.setProjectName(project == null ? null : project.getName());
        row.setVersionStatus(version.getStatus());
        row.setTargetDate(version.getTargetDate());
        row.setReleased(Boolean.FALSE);
        versions.add(row);
        return versions;
    }

    /**
     * 计划跨项目，编号按空间取；并发新建撞 uk_plan_no 时重算重试（与其他编号同一口径）。
     * 只重试编号撞键：主键冲突是另一回事，不能并入同一段重试。
     * 取号走 number_seq（sql/87）：删除计划不回收编号。
     */
    private int insertPlanWithNo(VersionReleasePlan plan) {
        for (int attempt = 0; attempt < 3; attempt++) {
            plan.setPlanNo(numberSeq.nextPlan(plan.getWorkspaceId()));
            try {
                return mapper.insertPlan(plan);
            } catch (org.springframework.dao.DuplicateKeyException e) {
                String message = e.getMessage();
                if (message == null || !message.contains("uk_plan_no")) {
                    throw e;
                }
            }
        }
        throw AppException.badRequest("发布计划编号生成冲突，请重试");
    }

    private VersionReleasePlan hydratePlan(String workspaceId, VersionReleasePlan plan) {
        List<PlanVersionRow> versions = planVersions(workspaceId, plan);
        List<String> ids = new ArrayList<String>();
        int released = 0;
        for (PlanVersionRow row : versions) {
            ids.add(row.getVersionId());
            if (Boolean.TRUE.equals(row.getReleased())) released++;
        }
        plan.setVersions(versions);
        plan.setVersionIds(ids);
        plan.setVersionCount(ids.size());
        plan.setReleasedVersionCount(released);
        return plan;
    }

    /** 跨项目发布日程：只读汇总，可见范围与项目列表一致；不返回计划任务明细。 */
    public List<ReleasePlanRow> planSchedule(String userId, String workspaceId, String from, String to,
                                             String projectId, String environment, String status) {
        String reqId = Texts.trimToNull(projectId);
        if (reqId != null) access.assertView(workspaceId, userId, reqId);
        LocalDate fromDate = scheduleDate(from, "起始日期");
        LocalDate toDate = scheduleDate(to, "结束日期");
        if (fromDate != null && toDate != null && fromDate.isAfter(toDate)) {
            throw AppException.badRequest("起始日期不能晚于结束日期");
        }
        String env = Texts.trimToNull(environment);
        if (env != null && !Arrays.asList("production", "staging", "test").contains(env)) {
            throw AppException.badRequest("发布环境无效");
        }
        String viewerId = access.viewerScope(workspaceId, userId);
        List<ReleasePlanRow> rows = mapper.selectPlanSchedule(workspaceId, fromDate, toDate, reqId, env,
                scheduleStatuses(status), viewerId, 500);
        attachPlanReadiness(workspaceId, rows);
        fillPlanWatching(workspaceId, userId, rows);
        return rows;
    }

    /** 跨项目发布日程分页：筛选项与可见范围校验同旧接口，计数与明细分离。 */
    public com.hourglass.dto.PageResult<ReleasePlanRow> planSchedulePage(
            String userId, String workspaceId, String from, String to,
            String projectId, String environment, String status, Integer offset, Integer limit) {
        String reqId = Texts.trimToNull(projectId);
        if (reqId != null) access.assertView(workspaceId, userId, reqId);
        LocalDate fromDate = scheduleDate(from, "起始日期");
        LocalDate toDate = scheduleDate(to, "结束日期");
        if (fromDate != null && toDate != null && fromDate.isAfter(toDate)) {
            throw AppException.badRequest("起始日期不能晚于结束日期");
        }
        String env = Texts.trimToNull(environment);
        if (env != null && !Arrays.asList("production", "staging", "test").contains(env)) {
            throw AppException.badRequest("发布环境无效");
        }
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        String viewerId = access.viewerScope(workspaceId, userId);
        List<String> statuses = scheduleStatuses(status);
        int total = mapper.countPlanSchedule(workspaceId, fromDate, toDate, reqId, env, statuses, viewerId);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(Collections.<ReleasePlanRow>emptyList(),
                    total, safeOffset, safeLimit);
        }
        List<ReleasePlanRow> rows = mapper.selectPlanSchedulePage(workspaceId, fromDate, toDate, reqId, env,
                statuses, viewerId, safeOffset, safeLimit);
        attachPlanReadiness(workspaceId, rows);
        fillPlanWatching(workspaceId, userId, rows);
        return com.hourglass.dto.PageResult.of(rows, total, safeOffset, safeLimit);
    }

    /** 项目集版本与发布：只取包含该集可见版本的计划，就绪结论与发布日程同口径。 */
    public List<ReleasePlanRow> planScheduleForSet(String userId, String workspaceId, String setId) {
        String viewerId = access.viewerScope(workspaceId, userId);
        List<ReleasePlanRow> rows = mapper.selectPlanScheduleBySet(workspaceId, viewerId, setId, 500);
        attachPlanReadiness(workspaceId, rows);
        fillPlanWatching(workspaceId, userId, rows);
        return rows;
    }

    /** 列表星标：按当前登录人批量回填「我是否关注」，不依赖 viewer 可见范围。 */
    private void fillPlanWatching(String workspaceId, String userId, List<ReleasePlanRow> rows) {
        if (userId == null || rows == null || rows.isEmpty()) {
            return;
        }
        java.util.Set<String> watched = new java.util.HashSet<String>(
                mapper.selectWatchedPlanIds(workspaceId, userId));
        for (ReleasePlanRow row : rows) {
            row.setWatching(watched.contains(row.getId()));
        }
    }

    /**
     * 列表的就绪检查：按计划覆盖的每个版本跑真实检查，结论取最差、阻断与提醒数相加。
     * 只有「就绪 / 已完成」需要结论（草稿标未检查）；列表最多 500 行，超预算的行留空而不是拖慢整页。
     */
    private void attachPlanReadiness(String workspaceId, List<ReleasePlanRow> rows) {
        int budget = 200;
        for (int pass = 0; pass < 2; pass++) {
            for (ReleasePlanRow row : rows) {
                boolean wanted = pass == 0 ? "ready".equals(row.getStatus()) : "completed".equals(row.getStatus());
                if (!wanted) continue;
                List<PlanVersionRow> versions = new ArrayList<PlanVersionRow>(
                        mapper.selectPlanVersions(workspaceId, row.getId()));
                if (versions.isEmpty() && Texts.trimToNull(row.getVersionId()) != null) {
                    PlanVersionRow legacy = new PlanVersionRow();
                    legacy.setVersionId(row.getVersionId());
                    legacy.setReqId(row.getReqId());
                    legacy.setVersionStatus(row.getVersionStatus());
                    versions.add(legacy);
                }
                if (versions.isEmpty() || versions.size() > budget) continue;
                VersionReleasePlan plan = mapper.selectPlan(workspaceId, row.getId());
                if (plan == null) continue;
                plan.setPlannedTaskIds(mapper.selectPlannedTaskIds(workspaceId, row.getId()));
                budget -= versions.size();
                int blockers = 0, reminders = 0;
                boolean block = false, warn = false;
                for (PlanVersionRow versionRow : versions) {
                    ProjectVersion version = new ProjectVersion();
                    version.setId(versionRow.getVersionId());
                    version.setReqId(versionRow.getReqId());
                    version.setStatus(versionRow.getVersionStatus());
                    ReleaseCheckResponse check = evaluate(workspaceId, version, plan);
                    List<String> versionBlockers = check.getBlockers();
                    List<String> versionReminders = check.getReminders();
                    blockers += versionBlockers == null ? 0 : versionBlockers.size();
                    reminders += versionReminders == null ? 0 : versionReminders.size();
                    if ("block".equals(check.getVerdict())) block = true;
                    else if ("warn".equals(check.getVerdict())) warn = true;
                }
                row.setCheckBlockers(blockers);
                row.setCheckReminders(reminders);
                row.setCheckVerdict(block ? "block" : warn ? "warn" : "pass");
            }
        }
    }

    private LocalDate scheduleDate(String value, String label) {
        String text = Texts.trimToNull(value);
        if (text == null) return null;
        try {
            return LocalDate.parse(text);
        } catch (java.time.format.DateTimeParseException e) {
            throw AppException.badRequest(label + "格式应为 yyyy-MM-dd");
        }
    }

    /** open = 未完成（草稿 + 就绪）；all 或缺省 = 全部状态。 */
    private List<String> scheduleStatuses(String status) {
        String text = Texts.trimToNull(status);
        if (text == null || "all".equals(text)) return null;
        if ("open".equals(text)) return Arrays.asList("draft", "ready");
        if (!Arrays.asList("draft", "ready", "completed", "canceled").contains(text)) {
            throw AppException.badRequest("发布计划状态无效");
        }
        return Collections.singletonList(text);
    }

    private ProjectVersion lockVersion(String userId, String workspaceId, String id, String otherMember) {
        ProjectVersion initial = requireVersion(userId, workspaceId, id);
        permissions.assertManageRelease(userId, workspaceId, initial.getReqId());
        scopeLock.lockProjects(workspaceId, initial.getReqId());
        ProjectVersion current = requireVersionForUpdate(userId, workspaceId, id);
        if (!Objects.equals(initial.getReqId(), current.getReqId())) throw new AppException(409, "版本项目已变化");
        TreeSet<String> members = new TreeSet<String>();
        members.add(userId);
        if (Texts.trimToNull(otherMember) != null) members.add(otherMember);
        for (String member : members) {
            Map<String, Object> snapshot = memberMapper.selectDeliveryAccessForUpdate(workspaceId, member, null);
            if (member.equals(userId) && (snapshot == null || snapshot.get("role") == null)) throw AppException.badRequest("录入人必须是当前空间成员");
        }
        permissions.assertManageReleaseForUpdate(userId, workspaceId, current.getReqId());
        if (isEnded(current.getStatus())) {
            throw AppException.badRequest("已关闭或已取消的版本不能创建发布计划或记录发布");
        }
        return current;
    }

    private static boolean isEnded(String status) {
        return "closed".equals(status) || "canceled".equals(status);
    }

    @Transactional
    public VersionReleasePlan savePlan(String userId, String workspaceId, String versionId, ReleasePlanRequest request) {
        String owner = Texts.trimToNull(request.getOwnerUserId());
        VersionReleasePlan old = null;
        if (Texts.trimToNull(request.getId()) != null) {
            old = mapper.selectPlanForUpdate(workspaceId, request.getId());
            if (old == null || !planVersions(workspaceId, old).stream()
                    .anyMatch(row -> versionId.equals(row.getVersionId())))
                throw AppException.notFound("发布计划不存在");
            old.setPlannedTaskIds(mapper.selectPlannedTaskIdsForUpdate(workspaceId, old.getId()));
            if (!Objects.equals(old.getRevision(), request.getRevision()) || "completed".equals(old.getStatus()))
                throw new AppException(409, "计划已变化或已完成，请新建计划而非覆盖");
            /* 通知关注者前需要旧范围的版本 ID；hydrate 只补展示字段，不影响写入 */
            hydratePlan(workspaceId, old);
        }
        List<String> requestedVersions = request.getVersionIds() == null || request.getVersionIds().isEmpty()
                ? Collections.emptyList() : identities(request.getVersionIds(), 32, "计划版本");
        if (requestedVersions.size() > 50) throw AppException.badRequest("一个计划最多包含 50 个版本");
        List<ProjectVersion> versions = lockPlanVersions(userId, workspaceId, versionId, requestedVersions, old);
        List<String> versionIds = new ArrayList<String>();
        for (ProjectVersion version : versions) versionIds.add(version.getId());
        if (owner != null) {
            Map<String, Object> membership = memberMapper.selectDeliveryAccessForUpdate(workspaceId, owner, null);
            if (membership == null || membership.get("role") == null) throw AppException.badRequest("计划负责人必须是当前空间成员");
        }
        List<String> ids = identities(request.getPlannedTaskIds(), 32, "计划任务");
        List<String> targets = identities(request.getTargetKeys(), 128, "发布目标");
        dimensions(request.getEnvironment(), request.getCoverage(), targets);
        Map<String, Task> scope = new TreeMap<String, Task>();
        for (Task task : mapper.selectScopeForVersions(workspaceId, versionIds)) scope.put(task.getId(), task);
        if (!scope.keySet().containsAll(ids)) throw AppException.badRequest("计划任务必须属于计划包含的版本范围");
        String status = request.getStatus();
        if (!"draft".equals(status) && !"ready".equals(status) && !"canceled".equals(status)) {
            throw AppException.badRequest("请选择草稿、就绪或已取消状态");
        }
        if ("ready".equals(status) && (request.getPlannedAt() == null || owner == null || ids.isEmpty())) {
            throw AppException.badRequest("就绪计划必须填写时间、负责人及任务范围");
        }
        String reason = Texts.trimToNull(request.getReason());
        boolean reviving = old != null && "canceled".equals(old.getStatus()) && !"canceled".equals(status);
        if ((old != null && "ready".equals(old.getStatus()) || "canceled".equals(status) || reviving) && reason == null) {
            throw AppException.badRequest("调整就绪计划、取消计划或恢复已取消计划必须填写原因");
        }
        String primaryVersion = old != null && versionIds.contains(old.getVersionId()) ? old.getVersionId() : versionIds.get(0);
        VersionReleasePlan next = new VersionReleasePlan();
        next.setId(old == null ? Ids.gen("RP") : old.getId());
        next.setWorkspaceId(workspaceId);
        next.setVersionId(primaryVersion);
        next.setVersionIds(versionIds);
        next.setName(Texts.trimToNull(request.getName()));
        next.setPlannedAt(request.getPlannedAt());
        next.setOwnerUserId(owner);
        next.setNotes(Texts.trimToNull(request.getNotes()));
        next.setRisks(Texts.trimToNull(request.getRisks()));
        next.setStatus(status);
        next.setRevision(old == null ? 0L : old.getRevision());
        next.setEnvironment(request.getEnvironment());
        next.setTargetKeys(targets);
        next.setCoverage(request.getCoverage());
        next.setPlannedTaskIds(ids);
        next.setScopeToken(digest(encode(Arrays.asList(versionIds, ids, targets, next.getEnvironment(), next.getCoverage()))));
        int rows = old == null ? insertPlanWithNo(next) : mapper.updatePlan(next);
        if (rows != 1) {
            throw new AppException(409, "发布计划已被其他人修改");
        }
        if (old != null) {
            mapper.deletePlanTasks(workspaceId, next.getId());
            mapper.deletePlanVersions(workspaceId, next.getId());
        }
        for (ProjectVersion version : versions) {
            if (mapper.insertPlanVersion(workspaceId, next.getId(), version.getId(), version.getReqId()) != 1)
                throw new AppException(409, "计划版本写入冲突");
        }
        for (String id : ids) if (mapper.insertPlanTask(workspaceId, next.getId(), id) != 1) throw new AppException(409, "计划范围写入冲突");
        if (old != null && !Objects.equals(old.getPlannedAt(), next.getPlannedAt())) {
            releasePrep.resetMilestones(workspaceId, next.getId());
        }
        VersionReleasePlan saved = mapper.selectPlanForUpdate(workspaceId, next.getId());
        saved.setPlannedTaskIds(mapper.selectPlannedTaskIdsForUpdate(workspaceId, saved.getId()));
        hydratePlan(workspaceId, saved);
        for (String id : versionIds) log(userId, workspaceId, id, "release_plan", reason, old, saved);
        /* 关注者只收「计划发生了什么」；发送失败不影响保存结果 */
        try {
            releasePrep.notifyPlanChanged(userId, workspaceId, old, saved);
        } catch (Exception e) {
            log.warn("发布计划关注通知失败（不影响保存）：workspace={} plan={}", workspaceId, saved.getId(), e);
        }
        /* 就绪即范围内需求排期的承诺：提交后自动排入，避免需求池一直停留在「待规划」 */
        if ("ready".equals(saved.getStatus()) && plannedHasDemand(scope, ids)) {
            scheduleDemandsAfterCommit(userId, workspaceId, saved);
        }
        /* 取消计划释放它自动带入的排期：需求回到「已通过」，避免永久挂在失效计划上 */
        if ("canceled".equals(saved.getStatus()) && old != null && !"canceled".equals(old.getStatus())) {
            rollbackAutoScheduledAfterCommit(userId, workspaceId, saved.getId(), "发布计划已取消，自动排期回退");
        }
        return saved;
    }

    /** 范围里至少要挂着一个需求才值得登记提交后任务，纯工作项计划不产生额外同步器。 */
    private static boolean plannedHasDemand(Map<String, Task> scope, List<String> ids) {
        for (String id : ids) {
            Task task = scope.get(id);
            if (task != null && Texts.trimToNull(task.getDemandId()) != null) return true;
        }
        return false;
    }

    /**
     * 登记提交后自动排期。需求排期要写状态、通知和流转日志，逻辑较重；
     * 若在计划事务内直接调用，单条失败会把整个计划标记回滚，所以放到提交之后执行。
     */
    private void scheduleDemandsAfterCommit(final String userId, final String workspaceId,
                                            final VersionReleasePlan plan) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            autoSchedulePlannedDemands(userId, workspaceId, plan);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCommit() {
                try {
                    autoSchedulePlannedDemands(userId, workspaceId, plan);
                } catch (Exception e) {
                    log.warn("计划就绪自动排期失败（计划已保存）：workspace={} plan={}", workspaceId, plan.getId(), e);
                }
            }
        });
    }

    /**
     * 登记提交后回退自动排期。与自动排期一样放到提交之后：单条失败不把计划取消 / 删除回滚。
     */
    private void rollbackAutoScheduledAfterCommit(final String userId, final String workspaceId,
                                                  final String planId, final String reason) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            rollbackAutoScheduledDemands(userId, workspaceId, planId, reason);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCommit() {
                try {
                    rollbackAutoScheduledDemands(userId, workspaceId, planId, reason);
                } catch (Exception e) {
                    log.warn("计划自动排期回退失败：workspace={} plan={}", workspaceId, planId, e);
                }
            }
        });
    }

    /** 删除计划时追踪行会随外键级联消失，所以在事务内先取出快照，提交后再回退。 */
    private void rollbackTrackedAfterCommit(final String userId, final String workspaceId,
                                            final List<Map<String, Object>> tracked, final String reason) {
        if (tracked == null || tracked.isEmpty()) return;
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            rollbackTrackedDemands(userId, workspaceId, tracked, reason);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCommit() {
                try {
                    rollbackTrackedDemands(userId, workspaceId, tracked, reason);
                } catch (Exception e) {
                    log.warn("计划自动排期回退失败：workspace={}", workspaceId, e);
                }
            }
        });
    }

    void rollbackAutoScheduledDemands(String userId, String workspaceId, String planId, String reason) {
        rollbackTrackedDemands(userId, workspaceId, mapper.selectAutoDemands(workspaceId, planId), reason);
        mapper.deleteAutoDemands(workspaceId, planId);
    }

    /**
     * 只回退仍指向原自动排期版本、且状态仍为「已排期」的需求。
     * 已被人工调期到别处的需求不动，避免把人的决定改回去。
     */
    private void rollbackTrackedDemands(String userId, String workspaceId,
                                        List<Map<String, Object>> tracked, String reason) {
        for (Map<String, Object> row : tracked) {
            final String demandId = Objects.toString(row.get("demandId"), null);
            final String versionId = Objects.toString(row.get("versionId"), null);
            if (demandId == null) continue;
            Demand demand = demandMapper.selectByIds(workspaceId, Collections.singletonList(demandId)).stream()
                    .findFirst().orElse(null);
            if (demand == null || !"plan".equals(demand.getStatus())
                    || !Objects.equals(versionId, demand.getVersionId())) {
                continue;
            }
            final DemandActionRequest request = new DemandActionRequest();
            request.setRevision(demand.getRevision());
            request.setNote(reason);
            try {
                scheduleTx.execute(new org.springframework.transaction.support.TransactionCallbackWithoutResult() {
                    @Override protected void doInTransactionWithoutResult(org.springframework.transaction.TransactionStatus status) {
                        demandService.unplan(userId, workspaceId, demandId, request);
                    }
                });
            } catch (Exception e) {
                log.warn("计划自动排期回退跳过：workspace={} demand={} reason={}", workspaceId, demandId, e.getMessage());
            }
        }
    }

    /**
     * 把就绪计划覆盖、但仍处于「已通过」的需求自动排入对应版本。
     * 目标版本优先取该需求工作项在计划内的绑定版本，其次取同项目在计划中的首个未关闭版本；
     * 单条失败只记日志，不影响计划本身，也不阻断其他需求。
     */
    void autoSchedulePlannedDemands(String userId, String workspaceId, VersionReleasePlan plan) {
        if (plan == null || !"ready".equals(plan.getStatus())
                || plan.getVersionIds() == null || plan.getVersionIds().isEmpty()
                || plan.getPlannedTaskIds() == null || plan.getPlannedTaskIds().isEmpty()) {
            return;
        }
        Set<String> planVersionIds = new HashSet<String>(plan.getVersionIds());
        Map<String, ProjectVersion> firstByProject = new LinkedHashMap<String, ProjectVersion>();
        for (String versionId : plan.getVersionIds()) {
            ProjectVersion version = versionMapper.selectById(versionId);
            if (version == null || !workspaceId.equals(version.getWorkspaceId()) || !isSchedulable(version)) continue;
            firstByProject.putIfAbsent(version.getReqId(), version);
        }
        if (firstByProject.isEmpty()) return;
        Map<String, String> boundVersion = new HashMap<String, String>();
        for (TaskVersionBinding row : versionTaskMapper.selectVersionRowsByTaskIds(workspaceId, plan.getPlannedTaskIds())) {
            if (!planVersionIds.contains(row.getVersionId())) continue;
            ProjectVersion version = versionMapper.selectById(row.getVersionId());
            if (version != null && isSchedulable(version)) boundVersion.putIfAbsent(row.getTaskId(), row.getVersionId());
        }
        Set<String> plannedTaskIds = new HashSet<String>(plan.getPlannedTaskIds());
        Map<String, String> versionByDemand = new LinkedHashMap<String, String>();
        for (Task task : mapper.selectScopeForVersions(workspaceId, new ArrayList<String>(planVersionIds))) {
            String demandId = Texts.trimToNull(task.getDemandId());
            if (demandId == null || !plannedTaskIds.contains(task.getId()) || versionByDemand.containsKey(demandId)) continue;
            String target = boundVersion.get(task.getId());
            if (target == null) {
                ProjectVersion fallback = firstByProject.get(task.getReqId());
                target = fallback == null ? null : fallback.getId();
            }
            if (target != null) versionByDemand.put(demandId, target);
        }
        if (versionByDemand.isEmpty()) return;
        List<Demand> demands = demandMapper.selectByIds(workspaceId, new ArrayList<String>(versionByDemand.keySet()));
        Map<String, Demand> byId = new HashMap<String, Demand>();
        for (Demand demand : demands) byId.put(demand.getId(), demand);
        for (Map.Entry<String, String> entry : versionByDemand.entrySet()) {
            final Demand demand = byId.get(entry.getKey());
            if (demand == null || !"pass".equals(demand.getStatus())) continue;
            final DemandActionRequest request = new DemandActionRequest();
            request.setVersionId(entry.getValue());
            request.setRevision(demand.getRevision());
            request.setNote("发布计划「" + (plan.getName() == null ? plan.getId() : plan.getName())
                    + "」标为就绪时自动排入");
            try {
                scheduleTx.execute(new org.springframework.transaction.support.TransactionCallbackWithoutResult() {
                    @Override protected void doInTransactionWithoutResult(org.springframework.transaction.TransactionStatus status) {
                        demandService.plan(userId, workspaceId, demand.getId(), request);
                        /* 记录由本计划带入的排期，取消 / 删除计划时按同一批精确回退 */
                        mapper.insertAutoDemand(workspaceId, plan.getId(), demand.getId(), entry.getValue());
                    }
                });
            } catch (Exception e) {
                log.warn("计划就绪自动排期跳过：workspace={} plan={} demand={} reason={}",
                        workspaceId, plan.getId(), demand.getId(), e.getMessage());
            }
        }
    }

    private static boolean isSchedulable(ProjectVersion version) {
        return !"released".equals(version.getStatus()) && version.getReleasedAt() == null
                && !"closed".equals(version.getStatus()) && !"canceled".equals(version.getStatus());
    }

    /** 锁定计划涉及的全部项目与版本；任一项目无管理权限即拒绝，避免跨项目越权写入。 */
    private List<ProjectVersion> lockPlanVersions(String userId, String workspaceId, String anchorId,
                                                  List<String> requested, VersionReleasePlan old) {
        List<String> ids = new ArrayList<String>(requested);
        if (ids.isEmpty()) {
            if (old == null) {
                ids.add(anchorId);
            } else {
                for (PlanVersionRow row : planVersions(workspaceId, old)) ids.add(row.getVersionId());
                if (ids.isEmpty()) ids.add(old.getVersionId());
            }
        }
        if (!ids.contains(anchorId)) throw AppException.badRequest("当前版本必须包含在计划中");
        /* 已发布版本不能新加入计划；已在计划内的保留，避免编辑其他字段时被历史数据卡住 */
        Set<String> existingVersionIds = new HashSet<String>();
        if (old != null) {
            for (PlanVersionRow row : planVersions(workspaceId, old)) existingVersionIds.add(row.getVersionId());
        }
        Map<String, ProjectVersion> initial = new TreeMap<String, ProjectVersion>();
        for (String id : ids) initial.put(id, requireVersion(userId, workspaceId, id));
        SortedSet<String> projectIds = new TreeSet<String>();
        for (ProjectVersion version : initial.values()) {
            projectIds.add(version.getReqId());
            permissions.assertManageRelease(userId, workspaceId, version.getReqId());
        }
        scopeLock.lockProjects(workspaceId, projectIds.toArray(new String[0]));
        List<ProjectVersion> versions = new ArrayList<ProjectVersion>();
        for (ProjectVersion before : initial.values()) {
            ProjectVersion version = versionMapper.selectByIdForUpdate(workspaceId, before.getId());
            if (version == null || !Objects.equals(version.getReqId(), before.getReqId()))
                throw new AppException(409, "版本项目已变化");
            if (isEnded(version.getStatus())) {
                throw AppException.badRequest("已关闭或已取消的版本不能加入发布计划：" + version.getName());
            }
            if ("released".equals(version.getStatus()) && !existingVersionIds.contains(version.getId())) {
                throw AppException.badRequest("已发布的版本不能新加入发布计划：" + version.getName());
            }
            permissions.assertManageReleaseForUpdate(userId, workspaceId, version.getReqId());
            versions.add(version);
        }
        return versions;
    }

    @Transactional
    public ReleasePreviewResponse preview(String userId, String workspaceId, String versionId, ReleasePreviewRequest request) {
        validate(request);
        ProjectVersion version = lockVersion(userId, workspaceId, versionId, request.getExecutorUserId());
        Context c = context(workspaceId, version, request);
        ReleasePreviewResponse response = new ReleasePreviewResponse();
        response.setVersionId(versionId);
        response.setPlanId(request.getPlanId());
        response.setPlanRevision(c.plan == null ? null : c.plan.getRevision());
        response.setOccurredAt(request.getOccurredAt());
        response.setPublishedOn(request.getOccurredAt().toLocalDate());
        response.setEnvironment(request.getEnvironment()); response.setTargetKeys(request.getTargetKeys()); response.setCoverage(request.getCoverage());
        response.setActualTaskIds(request.getActualTaskIds());
        /* 多版本计划只在当前版本的预检里展示本版本的计划任务，其他版本由各自记录核对。 */
        List<String> scopedPlanned = new ArrayList<String>();
        if (c.plan != null) {
            Set<String> scopeIds = new HashSet<String>();
            for (Task task : c.scope) scopeIds.add(task.getId());
            for (String taskId : c.plan.getPlannedTaskIds()) if (scopeIds.contains(taskId)) scopedPlanned.add(taskId);
        }
        response.setPlannedTaskIds(scopedPlanned);
        response.setCandidates(new ArrayList<Task>(c.actual.values()));
        for (String id : c.omitted) {
            response.getExcluded().add(new ReleasePreviewResponse.ExcludedTask(c.planned.get(id),
                    request.getDeviationReason() != null ? request.getDeviationReason() : "本次实际范围未选择"));
        }
        response.setWarnings(c.warnings);
        response.setNotices(c.notices);
        response.setReleaseProjectIds(c.releaseProjectIds);
        response.setPartialRelease(!c.releaseProjectIds.containsAll(c.deliverableCoverageProjectIds));
        if (versionProjects != null) {
            response.setCoverageProjects(versionProjects.selectCoverageViews(workspaceId, Collections.singletonList(versionId)));
        }
        response.setRequiresDeviationReason(!c.warnings.isEmpty() || c.coverageDeviation);
        ReleaseCheckResponse testCheck = evaluate(workspaceId, version, c.plan);
        response.setTestCheck(testCheck);
        boolean testBlocked = "block".equals(testCheck.getVerdict());
        response.setCanPublish(!request.getActualTaskIds().isEmpty()
                && (c.warnings.isEmpty() || request.getDeviationReason() != null)
                && (!c.coverageDeviation || request.getDeviationReason() != null)
                && (!testBlocked || request.getDeviationReason() != null));
        response.setScopeToken(token(version, c, request));
        return response;
    }

    @Transactional
    public VersionRelease confirm(String userId, String workspaceId, String versionId, ReleaseConfirmRequest request) {
        validate(request);
        if (!Arrays.asList("success", "failed").contains(request.getResult())) throw AppException.badRequest("发布结果无效");
        if (Texts.trimToNull(request.getIdempotencyKey()) == null || request.getIdempotencyKey().length() > 64
                || request.getScopeToken() == null || !request.getScopeToken().matches("[a-f0-9]{64}")
                || (request.getPlanId() != null && request.getPlanRevision() == null)) throw AppException.badRequest("请提交完整预览信息");
        ProjectVersion version = lockVersion(userId, workspaceId, versionId, request.getExecutorUserId());
        // Replay precedes all readiness and scope checks; current recorder authorization still applies.
        String hash = digest(encode(Arrays.asList(userId, versionId, request)));
        VersionRelease repeated = mapper.selectByKeyForUpdate(workspaceId, versionId, request.getIdempotencyKey());
        if (repeated != null) {
            if (!hash.equals(repeated.getRequestHash())) {
                throw new AppException(409, "重复提交标识已用于不同的发布内容");
            }
            repeated.setItems(mapper.selectItemsForUpdate(workspaceId, repeated.getId()));
            hydrateReleaseProjects(workspaceId, repeated);
            return repeated;
        }
        Context c = context(workspaceId, version, request);
        if ((c.plan != null && !Objects.equals(c.plan.getRevision(), request.getPlanRevision()))
                || !token(version, c, request).equals(request.getScopeToken())) throw new AppException(409, "确认上下文已变化，请重新预览");
        boolean success = "success".equals(request.getResult());
        if (c.scopeDeviation && request.getDeviationReason() == null) throw new AppException(422, "计划或任务版本偏离必须说明原因");
        /* 部分发布或含未就绪项目仍允许记录事实，但必须留下偏差原因 */
        if (success && c.coverageDeviation && request.getDeviationReason() == null) {
            String gap = coverageGapText(c);
            throw new AppException(422, "本次未覆盖全部需交付项目"
                    + (gap.isEmpty() ? "" : "：" + gap) + "，请填写偏差原因");
        }
        if (success && request.getActualTaskIds().isEmpty()) throw new AppException(422, "成功记录必须明确选择实际任务");
        if (success && !c.warnings.isEmpty() && request.getDeviationReason() == null) throw new AppException(422, "异常事实必须填写「未按计划发布的原因」");
        /* 发布检查阻断项不禁止记录事实，但必须留下未按计划发布的原因；结论随记录冻结 */
        ReleaseCheckResponse testCheck = evaluate(workspaceId, version, c.plan);
        if (success && "block".equals(testCheck.getVerdict()) && request.getDeviationReason() == null) {
            throw new AppException(422, "发布检查存在阻断项，请填写「未按计划发布的原因」后再确认");
        }
        String failure = Texts.trimToNull(request.getFailureReason());
        if (!success && failure == null) throw AppException.badRequest("失败记录必须说明原因");
        AppUser actor = userMapper.selectById(userId);
        VersionRelease record = new VersionRelease();
        record.setId(Ids.gen("RL"));
        record.setWorkspaceId(workspaceId);
        record.setReqId(version.getReqId());
        record.setVersionId(versionId);
        record.setPlanId(c.plan == null ? null : c.plan.getId());
        record.setPlanRevision(c.plan == null ? null : c.plan.getRevision());
        record.setResult(request.getResult());
        record.setOccurredAt(request.getOccurredAt().toLocalDateTime());
        record.setPublishedOn(record.getOccurredAt().toLocalDate());
        record.setRecordedAt(LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS));
        record.setEnvironment(request.getEnvironment()); record.setTargetKeys(request.getTargetKeys()); record.setCoverage(request.getCoverage());
        record.setArtifactRef(request.getArtifactRef()); record.setArtifactDigest(request.getArtifactDigest()); record.setOperation(request.getOperation());
        record.setRelatedReleaseId(request.getRelatedReleaseId()); record.setExecutorUserId(request.getExecutorUserId()); record.setExecutorName(c.executor.getDisplayName());
        record.setDeviationReason(request.getDeviationReason());
        record.setReleasedBy(userId);
        record.setReleasedByName(actor == null ? userId : actor.getDisplayName());
        record.setVersionName(version.getName());
        record.setProjectName(c.project.getName());
        record.setNotes(Texts.trimToNull(request.getNotes()));
        record.setFailureReason(success ? null : failure);
        record.setPublishedCount(success && !"rollback".equals(request.getOperation()) ? request.getActualTaskIds().size() : 0);
        record.setExcludedCount(c.omitted.size());
        record.setIdempotencyKey(request.getIdempotencyKey());
        record.setRequestHash(hash);
        record.setPlanSnapshot(planSnapshot(c.plan, testCheck));
        insertRecordWithNo(record);
        if (success && !"rollback".equals(request.getOperation())) {
            /* 成功发布事件在事务提交后异步触发 AI 代理（如自动起草发布说明） */
            publishAgentEvent(workspaceId, "version.published", record.getReqId());
        }
        if (releaseProjects != null && c.releaseProjectIds != null && !c.releaseProjectIds.isEmpty()) {
            releaseProjects.insertBatch(workspaceId, record.getId(), versionId, c.releaseProjectIds);
        }
        Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
        for (String id : request.getActualTaskIds()) {
            Task task = c.actual.get(id);
            VersionReleaseItem item = "rollback".equals(request.getOperation()) ? copy(c.relatedItems.get(id), record)
                    : snapshot(record, task, (task.getDemandId() == null ? null : c.demands.get(task.getDemandId())), "candidate");
            item.setDisposition(success ? ("rollback".equals(request.getOperation()) ? "rolled_back" : "published") : "candidate");
            item.setReason(request.getDeviationReason());
            insertItem(record, item);
            /* 只有成功且非回滚才是发布事实：失败记录与回滚不往工作项动态里写「已发布」 */
            if (success && !"rollback".equals(request.getOperation()) && task != null) {
                writeReleaseTaskLog(record, task, userId);
            }
            if (task != null && task.getOwnerUserId() != null && !userId.equals(task.getOwnerUserId()))
                counts.put(task.getOwnerUserId(), counts.getOrDefault(task.getOwnerUserId(), 0) + 1);
        }
        for (String id : c.omitted) {
            Task task = c.planned.get(id);
            VersionReleaseItem item = snapshot(record, task, (task.getDemandId() == null ? null : c.demands.get(task.getDemandId())), "not_selected");
            item.setReason(request.getDeviationReason() != null ? request.getDeviationReason() : Objects.toString(failure, "本次实际范围未选择"));
            insertItem(record, item);
        }
        /* 多版本计划只有计划内每个版本都按覆盖项目全量交付才收口；测试、预发、回滚与部分发布都不完成计划。
           已取消的计划保持取消：发布事实照常记录，只补一条「已取消计划发生发布」提醒，不把状态改回完成。 */
        if (success && c.plan != null && "production".equals(record.getEnvironment())
                && !"rollback".equals(request.getOperation())) {
            List<String> planVersionIds = c.plan.getVersionIds();
            if (planVersionIds == null || planVersionIds.isEmpty()) {
                planVersionIds = Texts.trimToNull(c.plan.getVersionId()) == null
                        ? Collections.<String>emptyList()
                        : Collections.singletonList(c.plan.getVersionId());
            }
            boolean allReleased = !planVersionIds.isEmpty();
            for (String planVersionId : planVersionIds) {
                if (!versionMapper.isVersionEffectivelyReleased(workspaceId, planVersionId)) {
                    allReleased = false;
                    break;
                }
            }
            if (allReleased) {
                String planStatus = c.plan.getStatus();
                if ("canceled".equals(planStatus)) {
                    releasePrep.notifyCanceledPlanReleased(userId, workspaceId, c.plan);
                } else if (!"completed".equals(planStatus)
                        && mapper.completePlan(workspaceId, c.plan.getId(), c.plan.getRevision()) != 1) {
                    throw new AppException(409, "计划状态写入冲突");
                }
                mapper.deleteAutoDemands(workspaceId, c.plan.getId());
            }
        }
        log(userId, workspaceId, versionId, "rollback".equals(request.getOperation()) ? "release_rollback" : success ? "release_success" : "release_failed",
                request.getDeviationReason() != null ? request.getDeviationReason() : success ? request.getNotes() : failure, null, record);
        /* 成功生产发布 / 回滚改变交付证据：同一事务内重新判定受影响需求，完成 ≠ 交付 */
        if (success && "production".equals(record.getEnvironment())) {
            java.util.LinkedHashSet<String> affected = new java.util.LinkedHashSet<String>();
            for (Task task : c.actual.values()) {
                if (task.getDemandId() != null) affected.add(task.getDemandId());
            }
            if ("rollback".equals(request.getOperation())) {
                /* 工作项可能已换需求：回滚同时按原发布条目快照的需求回判 */
                for (String taskId : request.getActualTaskIds()) {
                    VersionReleaseItem item = c.relatedItems.get(taskId);
                    if (item != null && item.getDemandId() != null) affected.add(item.getDemandId());
                }
            }
            demandCompletion.refreshCompletion(workspaceId, affected);
        }
        /* 版本收口与「计划自动完成」「内容只读」同一事实口径：生产 + 成功 + 部署/重部署，
           并且覆盖项目全部完成发布。部分发布不锁版本：保持进行中，剩余项目可继续补发或补入计划。 */
        if (success && "production".equals(record.getEnvironment()) && !"rollback".equals(record.getOperation())) {
            if (versionMapper.isVersionEffectivelyReleased(workspaceId, versionId)) {
                java.time.LocalDateTime releasedAt = record.getPublishedOn() == null ? null
                        : record.getPublishedOn().atStartOfDay();
                if (versionMapper.markReleased(workspaceId, versionId, releasedAt) == 1) {
                    Map<String, Object> before = new LinkedHashMap<String, Object>();
                    before.put("status", version.getStatus());
                    Map<String, Object> after = new LinkedHashMap<String, Object>();
                    after.put("status", "released");
                    after.put("releasedAt", record.getPublishedOn() == null ? null : record.getPublishedOn().toString());
                    after.put("releaseId", record.getId());
                    after.put("releaseNo", record.getReleaseNo());
                    log(userId, workspaceId, versionId, "release", null, before, after);
                }
            } else {
                log(userId, workspaceId, versionId, "release_partial",
                        "本次发布覆盖 " + c.releaseProjectIds.size() + "/" + c.deliverableCoverageProjectIds.size()
                                + " 个需交付项目，版本保持进行中，剩余项目可后续补发",
                        null, record);
            }
            /* 规则关闭只影响打扰，不影响发布事实与需求判定 */
            if (automation == null || automation.enabled(workspaceId, AutomationSettingsService.RELEASE_NOTIFY))
                scheduleNotifications(workspaceId, userId, version, counts);
            if (reports != null)
                reports.scheduleVersionReport(workspaceId, record.getVersionId(), record.getVersionName(),
                        record.getProjectName(), record.getPublishedCount());
        }
        /* 回滚即撤销发布事实：版本不再全量交付时退回进行中，已完成的计划同步重开，留出补发路径 */
        if (success && "production".equals(record.getEnvironment()) && "rollback".equals(request.getOperation())) {
            if (!versionMapper.isVersionEffectivelyReleased(workspaceId, versionId)) {
                java.time.LocalDateTime beforeReleasedAt = version.getReleasedAt();
                if (versionMapper.unmarkReleased(workspaceId, versionId) == 1) {
                    Map<String, Object> before = new LinkedHashMap<String, Object>();
                    before.put("status", version.getStatus());
                    before.put("releasedAt", beforeReleasedAt == null ? null : beforeReleasedAt.toString());
                    Map<String, Object> after = new LinkedHashMap<String, Object>();
                    after.put("status", "active");
                    after.put("releaseId", record.getId());
                    log(userId, workspaceId, versionId, "release_reverted", record.getDeviationReason(), before, after);
                }
                reopenCompletedPlans(userId, workspaceId, versionId, "回滚后计划内版本不再全量交付，计划已重开");
            }
        }
        VersionRelease saved = mapper.selectByKeyForUpdate(workspaceId, versionId, request.getIdempotencyKey());
        saved.setItems(mapper.selectItemsForUpdate(workspaceId, saved.getId()));
        hydrateReleaseProjects(workspaceId, saved);
        return saved;
    }

    /** 发布记录的实际覆盖项目；非集级版本没有行，保持空列表。 */
    private void hydrateReleaseProjects(String workspaceId, VersionRelease record) {
        if (releaseProjects != null && record != null && record.getId() != null) {
            record.setReleaseProjectIds(releaseProjects.selectProjectIds(workspaceId, record.getId()));
        }
    }

    public List<VersionRelease> records(String userId, String workspaceId, String versionId) {
        requireVersion(userId, workspaceId, versionId);
        return records(userId, workspaceId, versionId, null);
    }

    public List<VersionRelease> records(String userId, String workspaceId, String versionId, String key) {
        requireVersion(userId, workspaceId, versionId);
        VersionRelease found = key == null ? null : mapper.selectByKey(workspaceId, versionId, key);
        List<VersionRelease> records = key == null ? mapper.selectRecords(workspaceId, versionId)
                : found == null ? Collections.emptyList() : Collections.singletonList(found);
        for (VersionRelease record : records) {
            record.setItems(mapper.selectItems(workspaceId, record.getId()));
            hydrateReleaseProjects(workspaceId, record);
            if (record.getRelatedReleaseId() != null) {
                record.setRelatedReleaseNo(mapper.selectReleaseNo(workspaceId, record.getRelatedReleaseId()));
            }
        }
        return records;
    }

    /** 发布记录分页：指定幂等键时至多一条；不指定时按记录倒序分页，只对当前页补条目/覆盖项目/关联编号。 */
    public com.hourglass.dto.PageResult<VersionRelease> recordsPage(
            String userId, String workspaceId, String versionId, String key, Integer offset, Integer limit) {
        requireVersion(userId, workspaceId, versionId);
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        if (key != null) {
            VersionRelease found = mapper.selectByKey(workspaceId, versionId, key);
            List<VersionRelease> single = found == null
                    ? Collections.<VersionRelease>emptyList() : Collections.singletonList(found);
            int total = single.size();
            if (total == 0 || safeOffset >= total) {
                return com.hourglass.dto.PageResult.of(Collections.<VersionRelease>emptyList(),
                        total, safeOffset, safeLimit);
            }
            hydrateRecords(workspaceId, single);
            return com.hourglass.dto.PageResult.of(single, total, safeOffset, safeLimit);
        }
        int total = mapper.countRecords(workspaceId, versionId);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(Collections.<VersionRelease>emptyList(),
                    total, safeOffset, safeLimit);
        }
        List<VersionRelease> records = mapper.selectRecordsPage(workspaceId, versionId, safeOffset, safeLimit);
        hydrateRecords(workspaceId, records);
        return com.hourglass.dto.PageResult.of(records, total, safeOffset, safeLimit);
    }

    private void hydrateRecords(String workspaceId, List<VersionRelease> records) {
        for (VersionRelease record : records) {
            record.setItems(mapper.selectItems(workspaceId, record.getId()));
            hydrateReleaseProjects(workspaceId, record);
            if (record.getRelatedReleaseId() != null) {
                record.setRelatedReleaseNo(mapper.selectReleaseNo(workspaceId, record.getRelatedReleaseId()));
            }
        }
    }

    public List<Map<String, Object>> history(String userId, String workspaceId, String versionId) {
        requireVersion(userId, workspaceId, versionId);
        return mapper.selectLogs(workspaceId, versionId);
    }

    /** 版本发布审计历史分页。 */
    public com.hourglass.dto.PageResult<Map<String, Object>> historyPage(
            String userId, String workspaceId, String versionId, Integer offset, Integer limit) {
        requireVersion(userId, workspaceId, versionId);
        int safeOffset = com.hourglass.common.Paging.offset(offset);
        int safeLimit = com.hourglass.common.Paging.limit(limit);
        int total = mapper.countLogs(workspaceId, versionId);
        if (total == 0 || safeOffset >= total) {
            return com.hourglass.dto.PageResult.of(Collections.<Map<String, Object>>emptyList(),
                    total, safeOffset, safeLimit);
        }
        List<Map<String, Object>> logs = mapper.selectLogsPage(workspaceId, versionId, safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(logs, total, safeOffset, safeLimit);
    }

    public void log(String userId, String workspaceId, String versionId, String action, String reason, Object before, Object after) {
        Map<String, Object> change = new LinkedHashMap<String, Object>();
        change.put("before", before);
        change.put("after", after);
        if (mapper.insertLog(workspaceId, versionId, action, userId, Texts.cut(Texts.trimToNull(reason), 500), encode(change)) != 1) {
            throw new AppException(409, "发布审计写入冲突");
        }
    }

    public void logTaskVersionChange(String userId, String workspaceId, Task task, String versionId,
                                     String versionName, String reason) {
        Map<String, Object> before = new LinkedHashMap<String, Object>();
        before.put("versionIds", task.getVersionIds());
        before.put("versionNames", task.getVersionNames());
        Map<String, Object> after = new LinkedHashMap<String, Object>();
        after.put("versionIds", versionId == null ? Collections.emptyList() : Collections.singletonList(versionId));
        after.put("versionNames", versionName == null ? Collections.emptyList() : Collections.singletonList(versionName));
        Map<String, Object> change = new LinkedHashMap<String, Object>();
        change.put("before", before);
        change.put("after", after);
        change.put("reason", reason);
        mapper.insertTaskChangeLog(workspaceId, task.getId(), userId,
                Texts.cut("计划交付版本：" + Objects.toString(task.getVersionNames(), "无") + " → "
                        + Objects.toString(versionName, "无") + "；" + inline(reason), 255), encode(change));
    }

    /** 工作项动态是单行摘要；理由里的换行折叠成「；」，change_data 里仍留原文。 */
    private static String inline(String value) {
        return value == null ? null : value.replaceAll("\\s*[\\r\\n]+\\s*", "；");
    }

    /**
     * 分配项目内编号后写入发布记录（sql/82）。并发确认会抢到同一个号，由 uk_release_no 拒绝后重算重试；
     * 失败的 INSERT 不会让 InnoDB 事务失效。幂等键撞键是另一回事，直接抛出，不伪装成编号冲突。
     */
    /** 工作项动态的发布节点：文案给人看，change_data 留发布记录的结构化证据（可回查 REL 编号）。 */
    private void writeReleaseTaskLog(VersionRelease record, Task task, String userId) {
        Map<String, Object> change = new LinkedHashMap<String, Object>();
        change.put("releaseId", record.getId());
        change.put("releaseNo", record.getReleaseNo());
        change.put("versionId", record.getVersionId());
        change.put("versionName", record.getVersionName());
        change.put("environment", record.getEnvironment());
        change.put("operation", record.getOperation());
        change.put("occurredAt", record.getOccurredAt() == null ? null : record.getOccurredAt().atOffset(ZoneOffset.UTC).toString());
        change.put("executorUserId", record.getExecutorUserId());
        change.put("executorName", record.getExecutorName());
        TaskLog entry = new TaskLog();
        entry.setWorkspaceId(record.getWorkspaceId());
        entry.setTaskId(task.getId());
        entry.setActorId(userId);
        entry.setActorType(com.hourglass.common.AuditSourceContext.current());
        entry.setAction("release");
        entry.setDetail(Texts.cut("随版本「" + record.getVersionName() + "」发布到" + environmentName(record.getEnvironment())
                + " · 发布时间 " + releaseMinuteText(record.getOccurredAt())
                + " · 执行人 " + record.getExecutorName(), 255));
        entry.setChangeData(encode(change));
        taskLogMapper.insert(entry);
    }

    private static String environmentName(String environment) {
        if ("production".equals(environment)) {
            return "生产";
        }
        if ("staging".equals(environment)) {
            return "预发布";
        }
        if ("test".equals(environment)) {
            return "测试";
        }
        return environment == null ? "未记录环境" : environment;
    }

    /* occurredAt 存的是 UTC：动态文案按服务器时区还原到本地分钟，与页面显示一致 */
    private static String releaseMinuteText(LocalDateTime utc) {
        return utc == null ? "未记录"
                : utc.atOffset(ZoneOffset.UTC).atZoneSameInstant(ZoneId.systemDefault()).format(MINUTE);
    }

    private void insertRecordWithNo(VersionRelease record) {
        for (int attempt = 0; attempt < 3; attempt++) {
            record.setReleaseNo(mapper.selectNextReleaseNo(record.getWorkspaceId(), record.getReqId()));
            try {
                if (mapper.insertRecord(record) != 1) throw new AppException(409, "发布记录写入冲突");
                return;
            } catch (org.springframework.dao.DuplicateKeyException e) {
                String message = e.getMessage();
                if (message == null || !message.contains("uk_release_no")) throw e;
                log.warn("发布记录编号并发冲突，重试第 {} 次：project={}", attempt + 2, record.getReqId());
            }
        }
        throw AppException.badRequest("发布记录编号生成冲突，请重试");
    }

    private VersionReleaseItem snapshot(VersionRelease record, Task task, Demand demand, String disposition) {
        VersionReleaseItem item = new VersionReleaseItem();
        item.setWorkspaceId(record.getWorkspaceId());
        item.setReleaseId(record.getId());
        item.setTaskId(task.getId());
        /* 编号在记录当时定格：工作项之后换项目会重新取号，历史证据不跟着变（sql/83） */
        item.setTaskItemNo(task.getItemNo());
        item.setTitle(task.getTitle());
        item.setItemType(task.getItemType());
        item.setOwnerUserId(task.getOwnerUserId());
        item.setOwnerName(task.getOwner());
        item.setDemandId(task.getDemandId());
        if (demand != null) {
            item.setDemandNo(demand.getDemandNo());
            item.setDemandTitle(demand.getTitle());
            item.setTargetVersionId(demand.getVersionId());
            item.setTargetVersionName(demand.getVersionName());
        }
        item.setBoardColumn(task.getBoardColumn());
        item.setCompletedAt(task.getCompletedAt());
        item.setDisposition(disposition);
        item.setWorkMinutes(task.getTotalMinutes() == null ? 0 : task.getTotalMinutes());
        item.setEstimateMinutes(task.getEstimateMinutes());
        item.setContentSummary(Texts.cut(Texts.trimToNull(task.getDescription()), 2000));
        return item;
    }

    private void insertItem(VersionRelease record, VersionReleaseItem item) {
        if (mapper.insertItem(item) != 1) throw new AppException(409, "发布快照写入冲突");
        record.getItems().add(item);
    }

    private VersionReleaseItem copy(VersionReleaseItem source, VersionRelease record) {
        VersionReleaseItem item = json.convertValue(source, VersionReleaseItem.class);
        item.setId(null); item.setWorkspaceId(record.getWorkspaceId()); item.setReleaseId(record.getId());
        return item;
    }

    private static class Context {
        VersionReleasePlan plan;
        ProjectVersion plannedVersion;
        List<Task> plannedScope;
        Requirement project;
        AppUser executor;
        VersionRelease related;
        Map<String, Task> actual = new TreeMap<String, Task>();
        Map<String, Task> planned = new TreeMap<String, Task>();
        Map<String, Demand> demands = new TreeMap<String, Demand>();
        Map<String, VersionReleaseItem> relatedItems = new TreeMap<String, VersionReleaseItem>();
        List<String> omitted = new ArrayList<String>();
        List<String> warnings = new ArrayList<String>();
        /** 非阻断提示：只展示事实，不要求填写原因，也不影响 canPublish */
        List<String> notices = new ArrayList<String>();
        List<Task> scope;
        boolean scopeDeviation;
        /** 版本覆盖项目；没有显式覆盖行时只包含 version.reqId。 */
        List<String> coverageProjectIds;
        /** 覆盖项目事实：工作项数、完成/阻塞、是否已有发布条目。 */
        List<com.hourglass.dto.VersionCoverageView> coverageViews = new ArrayList<com.hourglass.dto.VersionCoverageView>();
        /** 挂了有效工作项的覆盖项目；零工作项项目只登记范围，不参与收口与偏差判断。 */
        List<String> deliverableCoverageProjectIds;
        /** 本次发布实际覆盖的项目。 */
        List<String> releaseProjectIds;
        /** 部分发布或含未就绪项目：成功时必须填写偏差原因。 */
        boolean coverageDeviation;
    }

    private Context context(String workspaceId, ProjectVersion version, ReleasePreviewRequest r) {
        Context c = new Context();
        c.coverageProjectIds = coverageProjectIds(workspaceId, version);
        c.coverageViews = coverageViews(workspaceId, version.getId());
        c.deliverableCoverageProjectIds = deliverableProjectIds(c.coverageProjectIds, c.coverageViews);
        for (com.hourglass.dto.VersionCoverageView view : c.coverageViews) {
            if (!c.deliverableCoverageProjectIds.contains(view.getProjectId())) {
                c.notices.add("覆盖项目「" + (view.getProjectName() == null ? view.getProjectId() : view.getProjectName())
                        + "」还没有工作项，不参与发布收口");
            }
        }
        c.project = mapper.selectProjectForUpdate(workspaceId, version.getReqId());
        if (c.project == null) throw AppException.notFound("项目不存在");
        Map<String, Object> membership = memberMapper.selectDeliveryAccessForUpdate(workspaceId, r.getExecutorUserId(), null);
        if (membership == null || membership.get("role") == null) throw AppException.badRequest("实际执行人必须是当前空间成员");
        c.executor = userMapper.selectById(r.getExecutorUserId());
        if (c.executor == null) throw AppException.badRequest("实际执行人不存在");
        if (Boolean.TRUE.equals(c.executor.getDisabled())) throw AppException.badRequest("实际执行人已停用");
        Map<String, Task> scope = taskMap(mapper.selectScope(workspaceId, version.getId()));
        c.scope = new ArrayList<Task>(scope.values());
        if (r.getPlanId() != null) {
            c.plan = mapper.selectPlanForUpdate(workspaceId, r.getPlanId());
            if (c.plan == null) throw AppException.notFound("发布计划不存在");
            hydratePlan(workspaceId, c.plan);
            List<String> planVersionIds = c.plan.getVersionIds();
            if (planVersionIds.isEmpty()) planVersionIds = Collections.singletonList(c.plan.getVersionId());
            if (!planVersionIds.contains(version.getId()))
                throw AppException.badRequest("实际版本必须属于计划包含的版本");
            if ("completed".equals(c.plan.getStatus())) throw new AppException(409, "完成计划不可复用，请新建计划或紧急记录");
            c.plannedVersion = version;
            c.plan.setPlannedTaskIds(mapper.selectPlannedTaskIdsForUpdate(workspaceId, c.plan.getId()));
            TreeSet<String> planProjects = new TreeSet<String>();
            for (PlanVersionRow row : c.plan.getVersions()) {
                planProjects.add(row.getReqId());
                /* 集级版本：计划任务可能来自任一覆盖项目，不能只认版本所属项目 */
                if (versionProjects != null && row.getVersionId() != null) {
                    List<String> covering = versionProjects.selectProjectIds(workspaceId, row.getVersionId());
                    if (covering != null) planProjects.addAll(covering);
                }
            }
            Map<String, Task> plannedScope = taskMap(mapper.selectScopeForVersions(workspaceId, planVersionIds));
            plannedScope.putAll(scope);
            c.plannedScope = new ArrayList<Task>(plannedScope.values());
            for (String id : c.plan.getPlannedTaskIds()) {
                Task task = plannedScope.get(id);
                if (task == null) task = mapper.selectTaskForUpdate(workspaceId, id);
                if (task == null || !workspaceId.equals(task.getWorkspaceId()) || !planProjects.contains(task.getReqId()))
                    throw new AppException(409, "计划任务身份或项目已变化");
                c.planned.put(id, task);
            }
            if (!"ready".equals(c.plan.getStatus())) c.warnings.add("计划非就绪状态，受控记录已发生事实");
            if (!Objects.equals(c.plan.getEnvironment(), r.getEnvironment()) || !Objects.equals(c.plan.getCoverage(), r.getCoverage())
                    || !new HashSet<String>(c.plan.getTargetKeys()).equals(new HashSet<String>(r.getTargetKeys()))) c.warnings.add("实际环境或目标范围偏离计划");
        }
        for (String projectId : c.coverageProjectIds) {
            for (Demand demand : mapper.selectDemandsByProjectForUpdate(workspaceId, projectId)) c.demands.put(demand.getId(), demand);
        }
        /* 存量跨项目关联（sql/106 口径 7）：任务的需求可能属于其他项目，
           快照仍要留下需求编号与标题；按空间批量补齐，只读展示，不改关联本身 */
        List<String> legacyDemandIds = new ArrayList<String>();
        List<Task> demandRefTasks = new ArrayList<Task>(c.scope);
        if (c.plannedScope != null) demandRefTasks.addAll(c.plannedScope);
        demandRefTasks.addAll(c.planned.values());
        for (Task task : demandRefTasks) {
            String demandId = Texts.trimToNull(task.getDemandId());
            if (demandId != null && !c.demands.containsKey(demandId) && !legacyDemandIds.contains(demandId))
                legacyDemandIds.add(demandId);
        }
        if (!legacyDemandIds.isEmpty()) {
            for (Demand demand : demandMapper.selectByIds(workspaceId, legacyDemandIds)) {
                if (demand != null && demand.getId() != null) c.demands.put(demand.getId(), demand);
            }
            log.debug("发布快照回填跨项目关联需求：version={} 需求数={}", version.getId(), legacyDemandIds.size());
        }
        if (r.getRelatedReleaseId() != null) {
            c.related = mapper.selectRecordForUpdate(workspaceId, r.getRelatedReleaseId());
            if (c.related == null || !version.getReqId().equals(c.related.getReqId())) throw AppException.badRequest("关联事件必须属于同一项目");
            c.related.setItems(mapper.selectItemsForUpdate(workspaceId, c.related.getId()));
            for (VersionReleaseItem item : c.related.getItems()) if ("published".equals(item.getDisposition())) c.relatedItems.put(item.getTaskId(), item);
            if (c.related.getOccurredAt().isAfter(r.getOccurredAt().toLocalDateTime())) throw AppException.badRequest("关联事件不能晚于本次实际时间");
        }
        validateRelation(version, r, c);
        for (String id : r.getActualTaskIds()) {
            Task task = scope.get(id);
            if ("rollback".equals(r.getOperation())) {
                if (!c.relatedItems.containsKey(id)) throw AppException.badRequest("回滚任务必须是关联成功事件的实际任务子集");
                task = mapper.selectTaskForUpdate(workspaceId, id);
                if (task != null && c.coverageProjectIds.contains(task.getReqId())) c.actual.put(id, task);
                continue;
            }
            if (task == null) throw AppException.badRequest("实际任务不存在或不在当前版本范围");
            if (!workspaceId.equals(task.getWorkspaceId()) || !c.coverageProjectIds.contains(task.getReqId())) throw AppException.badRequest("实际任务必须属于同一空间及版本覆盖项目");
            c.actual.put(id, task);
            if (c.plan != null && !c.planned.containsKey(id)) c.warnings.add("任务 " + id + " 不在计划范围");
            /* occurredAt 存的是 UTC：完成日是本地日，比较前先换算到同一时区，否则跨零点会误报完成日晚于实际时间 */
            if (!Consts.COL_DONE.equals(task.getBoardColumn()) || task.getCompletedAt() == null || task.getCompletedAt().toLocalDate().isAfter(r.getOccurredAt().atZoneSameInstant(ZoneId.systemDefault()).toLocalDate()))
                c.warnings.add("任务 " + id + " 未完成或完成日晚于实际时间");
            Demand demand = (task.getDemandId() == null ? null : c.demands.get(task.getDemandId()));
            /* 存量跨项目关联（sql/106 口径 7）只读保留：目标版本属于需求原项目，
               不拿本版本对比；集级版本覆盖该项目时按本版本核对 */
            if (demand != null && (version.getReqId().equals(demand.getReqId())
                    || c.coverageProjectIds.contains(demand.getReqId()))
                    && (("closed".equals(demand.getStatus()) || "canceled".equals(demand.getStatus()))
                    || !Objects.equals(version.getId(), demand.getVersionId()))) c.warnings.add("任务 " + id + " 的需求已关闭或目标版本不同");
        }
        if (c.plan != null) {
            c.omitted.addAll(c.plan.getPlannedTaskIds());
            /* 多版本计划：本次实际记录只对比当前版本的计划任务，其他版本在其自己的记录中核对。 */
            c.omitted.retainAll(scope.keySet());
            c.omitted.removeAll(r.getActualTaskIds());
            if (!c.omitted.isEmpty()) c.warnings.add("部分计划任务未包含在本次实际交付");
        }
        if ("production".equals(r.getEnvironment()) && !"rollback".equals(r.getOperation())) {
            Set<String> targets = new HashSet<String>(r.getTargetKeys());
            /* 制品留空时无法证明「同一制品」：既不据此判定重复，也不提示换制品，避免把两条未知记录硬说成相同 */
            boolean artifactKnown = r.getArtifactDigest() != null || r.getArtifactRef() != null;
            boolean artifactNoticed = false;
            for (VersionRelease prior : mapper.selectRecordsForUpdate(workspaceId, version.getId())) {
                if (!"success".equals(prior.getResult()) || !"production".equals(prior.getEnvironment())
                        || "rollback".equals(prior.getOperation())) continue;
                boolean sameArtifact = artifactKnown
                        && Objects.equals(prior.getArtifactDigest(), r.getArtifactDigest())
                        && Objects.equals(prior.getArtifactRef(), r.getArtifactRef());
                boolean priorArtifactKnown = prior.getArtifactDigest() != null || prior.getArtifactRef() != null;
                /* 同一版本换制品是异常信号，但不再硬拦：摆出已有事实让记录人确认，避免卡住补录 */
                if (artifactKnown && priorArtifactKnown && !sameArtifact && !artifactNoticed) {
                    String priorNo = Nos.release(mapper.selectReleaseNo(workspaceId, prior.getId()));
                    c.notices.add("已有成功生产事件" + (priorNo.isEmpty() ? "" : " " + priorNo)
                            + "使用的制品是「" + (prior.getArtifactRef() == null ? "未记录" : prior.getArtifactRef())
                            + "」，与本次记录的制品不同；同一版本更换制品属异常，请确认事实无误（重新部署可用「重部署」，补丁建议新建版本）");
                    artifactNoticed = true;
                }
                /* 同一计划、同一产物、同一目标集合的「部署」不是新事实：重复提交会虚增发布次数。
                   制品留空时，同版本同目标的无计划「部署」也视为重复，引导改用「重部署」。
                   重新部署用 redeploy，回滚后恢复也用 redeploy，均不受此限。 */
                boolean sameTargets = new HashSet<String>(prior.getTargetKeys()).equals(targets);
                boolean duplicate = sameArtifact
                        ? ("deploy".equals(r.getOperation()) && Objects.equals(prior.getPlanId(), r.getPlanId()) && sameTargets)
                        : (!artifactKnown && !priorArtifactKnown && r.getPlanId() == null && prior.getPlanId() == null && sameTargets);
                if (duplicate) {
                    Integer releaseNo = mapper.selectReleaseNo(workspaceId, prior.getId());
                    throw new AppException(409, "已有相同的成功生产事件"
                            + (releaseNo == null ? "" : "（记录 REL-" + (releaseNo < 100 ? (releaseNo < 10 ? "00" : "0") : "") + releaseNo + "）")
                            + "，请勿重复记录；如需重新部署请使用「重部署」");
                }
            }
        }
        List<Task> tokenTasks = new ArrayList<Task>(c.scope);
        if (c.plannedScope != null) tokenTasks.addAll(c.plannedScope);
        tokenTasks.addAll(c.planned.values());
        tokenTasks.addAll(c.actual.values());
        populateTaskVersions(workspaceId, tokenTasks);
        c.releaseProjectIds = selectReleaseProjects(c, r);
        /* 偏差只看需要交付的项目：零工作项的覆盖项目不参与，避免永远显示「部分发布」并要求填原因 */
        c.coverageDeviation = !c.releaseProjectIds.containsAll(c.deliverableCoverageProjectIds)
                || hasNotReadyProject(workspaceId, version.getId(), c.releaseProjectIds);
        if (c.coverageDeviation) {
            String gap = coverageGapText(c);
            if (!gap.isEmpty()) c.warnings.add("未覆盖全部需交付项目：" + gap);
        }
        return c;
    }

    private List<com.hourglass.dto.VersionCoverageView> coverageViews(String workspaceId, String versionId) {
        if (versionProjects == null) return new ArrayList<com.hourglass.dto.VersionCoverageView>();
        List<com.hourglass.dto.VersionCoverageView> rows =
                versionProjects.selectCoverageViews(workspaceId, Collections.singletonList(versionId));
        return rows == null ? new ArrayList<com.hourglass.dto.VersionCoverageView>() : rows;
    }

    /** 至少挂了一个有效工作项的覆盖项目，按版本覆盖顺序返回。 */
    private List<String> deliverableProjectIds(List<String> coverageIds,
                                               List<com.hourglass.dto.VersionCoverageView> views) {
        Set<String> deliverable = new HashSet<String>();
        for (com.hourglass.dto.VersionCoverageView view : views) {
            int tasks = view.getTaskCount() == null ? 0 : view.getTaskCount();
            if (tasks > 0) deliverable.add(view.getProjectId());
        }
        List<String> ordered = new ArrayList<String>();
        for (String projectId : coverageIds) {
            if (deliverable.contains(projectId)) ordered.add(projectId);
        }
        return ordered;
    }

    /** 本次未覆盖全部需交付项目的具体原因：点名项目与缺口，供 422 文案与记录页提示共用。 */
    private String coverageGapText(Context c) {
        Map<String, com.hourglass.dto.VersionCoverageView> views =
                new HashMap<String, com.hourglass.dto.VersionCoverageView>();
        for (com.hourglass.dto.VersionCoverageView view : c.coverageViews) views.put(view.getProjectId(), view);
        List<String> parts = new ArrayList<String>();
        for (String projectId : c.deliverableCoverageProjectIds) {
            com.hourglass.dto.VersionCoverageView view = views.get(projectId);
            int tasks = view == null || view.getTaskCount() == null ? 0 : view.getTaskCount();
            int done = view == null || view.getDoneCount() == null ? 0 : view.getDoneCount();
            int blocked = view == null || view.getBlockedCount() == null ? 0 : view.getBlockedCount();
            boolean included = c.releaseProjectIds.contains(projectId);
            String gap;
            if (!included) gap = "本次未包含发布";
            else if (blocked > 0) gap = "仍有 " + blocked + " 个阻塞";
            else if (done < tasks) gap = "仍有 " + (tasks - done) + " 项未完成";
            else continue;
            String name = view == null || view.getProjectName() == null
                    ? "项目 " + projectId : view.getProjectName();
            parts.add("「" + name + "」" + gap);
        }
        return String.join("；", parts);
    }

    /** 版本覆盖项目；没有显式覆盖行时回落为所属项目，保持旧版本口径。 */
    private List<String> coverageProjectIds(String workspaceId, ProjectVersion version) {
        if (versionProjects == null) {
            return Collections.singletonList(version.getReqId());
        }
        List<String> ids = versionProjects.selectProjectIds(workspaceId, version.getId());
        if (ids == null || ids.isEmpty()) {
            return Collections.singletonList(version.getReqId());
        }
        return ids;
    }

    /** 本次实际发布项目必须是覆盖范围的子集；不填时按实际任务所属项目派生。 */
    private List<String> selectReleaseProjects(Context c, ReleasePreviewRequest r) {
        List<String> requested = r.getReleaseProjectIds();
        if (requested == null || requested.isEmpty()) {
            /* 集级版本部分发布：只有实际带走了任务的覆盖项目才算本次发布，
               不能默认把所有覆盖项目标成已发布 */
            Set<String> derived = new HashSet<String>();
            for (Task task : c.actual.values()) {
                if (task.getReqId() != null && c.coverageProjectIds.contains(task.getReqId())) {
                    derived.add(task.getReqId());
                }
            }
            List<String> ordered = new ArrayList<String>();
            for (String projectId : c.coverageProjectIds) {
                if (derived.contains(projectId)) {
                    ordered.add(projectId);
                }
            }
            return ordered;
        }
        for (String projectId : requested) {
            if (!c.coverageProjectIds.contains(projectId)) {
                throw AppException.badRequest("发布项目不在版本覆盖范围内：" + projectId);
            }
        }
        return new ArrayList<String>(requested);
    }

    /** 项目就绪 = 有工作项、无阻塞且全部完成；未就绪仍可发布，但必须记录偏差原因。零工作项项目不参与。 */
    private boolean hasNotReadyProject(String workspaceId, String versionId, List<String> projectIds) {
        if (versionProjects == null) {
            return false;
        }
        Map<String, com.hourglass.dto.VersionCoverageView> views =
                new HashMap<String, com.hourglass.dto.VersionCoverageView>();
        for (com.hourglass.dto.VersionCoverageView view :
                versionProjects.selectCoverageViews(workspaceId, Collections.singletonList(versionId))) {
            views.put(view.getProjectId(), view);
        }
        for (String projectId : projectIds) {
            com.hourglass.dto.VersionCoverageView view = views.get(projectId);
            if (view == null) {
                continue;
            }
            int tasks = view.getTaskCount() == null ? 0 : view.getTaskCount();
            /* 没有工作项的覆盖项目没有可交付内容，不算未就绪 */
            if (tasks <= 0) {
                continue;
            }
            int done = view.getDoneCount() == null ? 0 : view.getDoneCount();
            int blocked = view.getBlockedCount() == null ? 0 : view.getBlockedCount();
            if (blocked > 0 || done < tasks) {
                return true;
            }
        }
        return false;
    }

    /** Hydrate every locked task instance from the same batched current binding reads. */
    private void populateTaskVersions(String workspaceId, List<Task> tasks) {
        Map<String, List<Task>> byId = new TreeMap<String, List<Task>>();
        for (Task task : tasks) byId.computeIfAbsent(task.getId(), id -> new ArrayList<Task>()).add(task);
        List<String> ids = new ArrayList<String>(byId.keySet());
        for (int start = 0; start < ids.size(); start += 500) {
            List<String> batch = ids.subList(start, Math.min(start + 500, ids.size()));
            Map<String, Map<String, String>> versions = new HashMap<String, Map<String, String>>();
            for (TaskVersionBinding row : mapper.selectTaskVersionRowsForUpdate(workspaceId, batch)) {
                versions.computeIfAbsent(row.getTaskId(), id -> new TreeMap<String, String>())
                        .put(row.getVersionId(), row.getVersionName());
            }
            for (String id : batch) {
                Map<String, String> bindings = versions.getOrDefault(id, Collections.emptyMap());
                for (Task task : byId.get(id)) {
                    task.setVersionIds(new ArrayList<String>(bindings.keySet()));
                    task.setVersionNames(new ArrayList<String>(bindings.values()));
                }
            }
        }
    }

    private void validateRelation(ProjectVersion version, ReleasePreviewRequest r, Context c) {
        boolean rollback = "rollback".equals(r.getOperation()), redeploy = "redeploy".equals(r.getOperation());
        if ((rollback || redeploy) && c.related == null) throw AppException.badRequest("重部署或回滚必须关联成功事件");
        if (c.related == null) return;
        if (rollback || redeploy) {
            /* 制品标识与实际目标键均已改为选填：重部署 / 回滚未填时沿用被引用事件，填了必须一致，
               既不丢同一制品的约束，也不逼用户手抄一遍 */
            if (r.getArtifactRef() == null) r.setArtifactRef(c.related.getArtifactRef());
            if (r.getArtifactDigest() == null) r.setArtifactDigest(c.related.getArtifactDigest());
            if (!"success".equals(c.related.getResult()) || "rollback".equals(c.related.getOperation()) || !r.getEnvironment().equals(c.related.getEnvironment())
                    || !Objects.equals(r.getArtifactRef(), c.related.getArtifactRef()) || !Objects.equals(r.getArtifactDigest(), c.related.getArtifactDigest())
                    || !c.related.getTargetKeys().containsAll(r.getTargetKeys())) throw AppException.badRequest("关联事件的环境、产物及目标范围不匹配（回滚 / 重部署须与被引用事件填相同的制品标识与 SHA256）");
            if (redeploy && !version.getId().equals(c.related.getVersionId())) throw AppException.badRequest("重部署必须使用相同版本");
            if (rollback && (r.getDeviationReason() == null || r.getTargetKeys().isEmpty())) throw AppException.badRequest("回滚必须说明原因并明确目标");
        } else if (!"failed".equals(c.related.getResult()) || r.getDeviationReason() == null) throw AppException.badRequest("真实重试必须关联失败事件并说明原因");
    }

    private void validate(ReleasePreviewRequest r) {
        if (r == null || r.getOccurredAt() == null || r.getOccurredAt().toInstant().isAfter(Instant.now())) throw AppException.badRequest("精确实际时间必填且不能在未来");
        r.setOccurredAt(r.getOccurredAt().withOffsetSameInstant(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS));
        r.setPlanId(Texts.trimToNull(r.getPlanId())); r.setRelatedReleaseId(Texts.trimToNull(r.getRelatedReleaseId())); r.setDeviationReason(Texts.trimToNull(r.getDeviationReason()));
        r.setActualTaskIds(identities(r.getActualTaskIds(), 32, "实际任务"));
        r.setReleaseProjectIds(r.getReleaseProjectIds() == null ? null
                : identities(r.getReleaseProjectIds(), 32, "发布项目"));
        r.setTargetKeys(identities(r.getTargetKeys() == null ? Collections.<String>emptyList() : r.getTargetKeys(), 128, "发布目标"));
        validateDimensions(r.getEnvironment(), r.getCoverage());
        String artifactRef = Texts.trimToNull(r.getArtifactRef());
        String artifactDigest = Texts.trimToNull(r.getArtifactDigest());
        /* 制品标识与实际目标键均选填：没有 CI 制品信息或说不清目标时，不该卡住事实记录；
           回滚仍要求明确目标，放到 validateRelation 里按操作类型判断 */
        if (!Arrays.asList("deploy", "redeploy", "rollback").contains(r.getOperation())
                || (artifactRef != null && artifactRef.length() > 500)
                || Texts.trimToNull(r.getExecutorUserId()) == null)
            throw AppException.badRequest("操作及实际执行人必填，制品标识不超过 500 字");
        /* 制品 SHA-256 选填：有 CI 的团队可填；填了仍必须是完整 64 位，不能拿 commit id 冒充 */
        if (artifactDigest != null && !artifactDigest.matches("[a-fA-F0-9]{64}"))
            throw AppException.badRequest("制品 SHA256 必须是 64 位十六进制，或留空表示未记录");
        r.setArtifactRef(artifactRef);
        r.setArtifactDigest(artifactDigest == null ? null : artifactDigest.toLowerCase(Locale.ROOT));
        if (r.getPlanId() == null && r.getDeviationReason() == null) throw AppException.badRequest("无计划紧急记录必须说明原因");
    }

    private List<String> identities(List<String> values, int length, String label) {
        if (values == null || values.size() > 500) throw AppException.badRequest(label + "必须显式提供且不超过500项");
        TreeSet<String> unique = new TreeSet<String>();
        for (String value : values) if (Texts.trimToNull(value) == null || value.length() > length || !value.equals(value.trim()) || !unique.add(value)) throw AppException.badRequest(label + "存在无效或重复标识");
        return new ArrayList<String>(unique);
    }

    private void dimensions(String environment, String coverage, List<String> targets) {
        validateDimensions(environment, coverage);
        if (!"unknown".equals(coverage) && targets.isEmpty()) throw AppException.badRequest("已知覆盖必须明确目标身份");
    }

    private void validateDimensions(String environment, String coverage) {
        if (!Arrays.asList("production", "staging", "test").contains(environment) || !Arrays.asList("full", "partial", "unknown").contains(coverage)) throw AppException.badRequest("环境或覆盖类型无效");
    }

    private Map<String, Task> taskMap(List<Task> tasks) {
        Map<String, Task> result = new TreeMap<String, Task>();
        for (Task task : tasks) result.put(task.getId(), task);
        return result;
    }

    private String token(ProjectVersion version, Context c, ReleasePreviewRequest r) {
        Map<String, Object> input = new LinkedHashMap<String, Object>();
        input.put("planId", r.getPlanId()); input.put("occurredAt", r.getOccurredAt()); input.put("environment", r.getEnvironment()); input.put("targetKeys", r.getTargetKeys()); input.put("coverage", r.getCoverage());
        input.put("artifactRef", r.getArtifactRef()); input.put("artifactDigest", r.getArtifactDigest()); input.put("operation", r.getOperation()); input.put("relatedReleaseId", r.getRelatedReleaseId());
        input.put("actualTaskIds", r.getActualTaskIds()); input.put("executorUserId", r.getExecutorUserId()); input.put("deviationReason", r.getDeviationReason());
        input.put("releaseProjectIds", c.releaseProjectIds != null ? c.releaseProjectIds : r.getReleaseProjectIds());
        return digest(encode(Arrays.asList(input, version, c.project, c.plan, c.plannedVersion, c.plannedScope, c.scope, c.planned, c.actual, c.demands, c.related, c.executor)));
    }

    private String encode(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private String digest(String value) {
        try {
            byte[] bytes = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder result = new StringBuilder(64);
            for (byte b : bytes) {
                result.append(String.format("%02x", b & 255));
            }
            return result.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private void scheduleNotifications(String workspaceId, String userId, ProjectVersion version, Map<String, Integer> counts) {
        String versionId = version.getId(), versionName = version.getName();
        final List<String> coverage = coverageProjectIds(workspaceId, version);
        Map<String, Integer> recipients = new LinkedHashMap<String, Integer>(counts);
        Runnable send = () -> notificationTx.execute(status -> {
            for (Map.Entry<String, Integer> count : recipients.entrySet()) {
                notifications.notifyLinkedAsAnyActor(userId, count.getKey(), workspaceId,
                        UserNotificationPreferenceService.DEMAND_STATUS,
                        "version_released",
                        "版本「" + versionName + "」已发布", "你负责的 " + count.getValue() + " 项任务已确认随该版本发布",
                        "version", versionId, version.getReqId(), coverage);
            }
            /* 手动名单与提测收件人也算相关人员；负责人已按任务条数单独收到，不重复推 */
            java.util.LinkedHashSet<String> others = new java.util.LinkedHashSet<String>();
            if (versionMembers != null) {
                others.addAll(versionMembers.selectManualUserIds(workspaceId, versionId));
                others.addAll(versionMembers.selectTesterUserIds(workspaceId, versionId));
                for (String related : others) {
                    if (related == null || related.equals(userId) || recipients.containsKey(related)) continue;
                    notifications.notifyLinkedAsAnyActor(userId, related, workspaceId,
                            UserNotificationPreferenceService.VERSION_WATCH,
                            "version_released",
                            "版本「" + versionName + "」已发布", "你是该版本的相关人员，版本已完成发布",
                            "version", versionId, version.getReqId(), coverage);
                }
            }
            /* 自关注人：已因负责人 / 相关人员身份收到的人不再重复推送 */
            if (versionWatches != null) {
                try {
                    for (String watcher : versionWatches.selectUserIdsByVersion(workspaceId, versionId)) {
                        if (watcher == null || watcher.equals(userId)
                                || recipients.containsKey(watcher) || others.contains(watcher)) continue;
                        notifications.notifyLinkedAsAnyActor(userId, watcher, workspaceId,
                                UserNotificationPreferenceService.VERSION_WATCH,
                                "version_released",
                                "版本「" + versionName + "」已发布", "你关注的版本已完成发布",
                                "version", versionId, version.getReqId(), coverage);
                    }
                } catch (Exception e) {
                    log.warn("版本关注人发布提醒发送失败：version={}", versionId, e);
                }
            }
            return null;
        });
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                try {
                    send.run();
                } catch (Exception e) {
                    log.warn("发布后的通知发送失败：version={}", versionId, e);
                }
            }
        });
    }
}

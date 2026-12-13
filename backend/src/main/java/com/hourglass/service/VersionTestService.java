package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Consts;
import com.hourglass.common.CurrentUser;
import com.hourglass.common.Ids;
import com.hourglass.common.Texts;
import com.hourglass.dto.MyTestSubmissionRow;
import com.hourglass.dto.TestPlanView;
import com.hourglass.dto.VersionCoverageView;
import com.hourglass.dto.VersionTestMemberOption;
import com.hourglass.dto.VersionTestOverviewResponse;
import com.hourglass.dto.VersionTestProjectRow;
import com.hourglass.dto.VersionTestRecipientView;
import com.hourglass.dto.VersionTestSubmissionRequest;
import com.hourglass.dto.VersionTestSubmissionView;
import com.hourglass.dto.VersionTestTaskRow;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.VersionTestSubmission;
import com.hourglass.entity.VersionTestSubmissionRecipient;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.AppNotificationMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TestPlanMapper;
import com.hourglass.mapper.VersionProjectMapper;
import com.hourglass.mapper.VersionTestSubmissionMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 版本级提测：生成提测单（主表存范围快照，收件人表存通知对象与接收状态）并投递通知。
 * 不改工作项看板列与 test_round_requested_at；接收状态不参与发布卡点。
 */
@Service
public class VersionTestService {

    /** 单次提测的范围与通知对象上限，与页面列表口径一致 */
    private static final int MAX_ITEMS = 100;
    /** 版本测试页签只展示最近 20 轮提测单 */
    private static final int MAX_ROUNDS = 20;

    private static final DateTimeFormatter NO_DATE = DateTimeFormatter.BASIC_ISO_DATE;

    private final VersionTestSubmissionMapper submissions;
    private final ProjectVersionMapper versionMapper;
    private final ProjectAccessService projectAccess;
    private final WorkspaceMemberMapper memberMapper;
    private final TaskMapper taskMapper;
    private final TestPlanMapper planMapper;
    private final VersionProjectMapper versionProjects;
    private final com.hourglass.mapper.VersionTaskMapper versionTasks;
    private final NumberSeqService numberSeq;
    private final NotificationEventService notifications;
    private final AppNotificationMapper appNotifications;
    private final AuditService auditService;
    private final VersionReleaseService releaseService;
    private final ProjectVersionService versionService;

    public VersionTestService(VersionTestSubmissionMapper submissions, ProjectVersionMapper versionMapper,
                              ProjectAccessService projectAccess, WorkspaceMemberMapper memberMapper,
                              TaskMapper taskMapper, TestPlanMapper planMapper, VersionProjectMapper versionProjects,
                              com.hourglass.mapper.VersionTaskMapper versionTasks,
                              NumberSeqService numberSeq,
                              NotificationEventService notifications, AppNotificationMapper appNotifications,
                              AuditService auditService, VersionReleaseService releaseService,
                              ProjectVersionService versionService) {
        this.submissions = submissions;
        this.versionMapper = versionMapper;
        this.projectAccess = projectAccess;
        this.memberMapper = memberMapper;
        this.taskMapper = taskMapper;
        this.planMapper = planMapper;
        this.versionProjects = versionProjects;
        this.versionTasks = versionTasks;
        this.numberSeq = numberSeq;
        this.notifications = notifications;
        this.appNotifications = appNotifications;
        this.auditService = auditService;
        this.releaseService = releaseService;
        this.versionService = versionService;
    }

    /* ---------- 版本测试页签聚合 ---------- */

    public VersionTestOverviewResponse overview(String userId, String workspaceId, String versionId) {
        ProjectVersion version = requireVersion(workspaceId, versionId);
        versionService.assertViewVersion(workspaceId, userId, version);

        /* 集级版本范围可能跨覆盖项目：只把当前用户可见项目的工作项放进清单，避免越权暴露 */
        List<VersionTestTaskRow> tasks = new ArrayList<VersionTestTaskRow>();
        for (VersionTestTaskRow row : submissions.selectVersionTasks(workspaceId, versionId)) {
            String reqId = Texts.trimToNull(row.getReqId());
            if (reqId == null || reqId.equals(version.getReqId())
                    || projectAccess.canView(workspaceId, userId, reqId)) {
                tasks.add(row);
            }
        }
        VersionTestOverviewResponse out = new VersionTestOverviewResponse();
        out.setVersionId(version.getId());
        out.setVersionName(version.getName());
        out.setVersionStatus(version.getStatus());
        out.setReqId(version.getReqId());
        out.setCurrentUserId(userId);
        out.setTasks(tasks);
        out.setTotal(tasks.size());
        for (VersionTestTaskRow row : tasks) {
            if (isQueue(row.getBoardColumn())) {
                out.setInQueue(out.getInQueue() + 1);
            } else if (Consts.COL_DONE.equals(row.getBoardColumn())) {
                out.setTested(out.getTested() + 1);
            } else {
                out.setDev(out.getDev() + 1);
            }
        }

        List<TestPlanView> plans = new ArrayList<TestPlanView>();
        for (TestPlanView plan : planMapper.selectViewByVersion(workspaceId, versionId)) {
            if (plan.getReqId() == null || plan.getReqId().equals(version.getReqId())
                    || projectAccess.canView(workspaceId, userId, plan.getReqId())) {
                plans.add(plan);
            }
        }
        out.setPlans(plans);
        for (TestPlanView plan : plans) {
            out.setCaseTotal(out.getCaseTotal() + plan.getCaseCount());
            out.setRequiredCount(out.getRequiredCount() + plan.getRequiredCount());
        }
        out.setProjects(buildProjects(userId, workspaceId, version, tasks, plans, caseCandidateCounts(workspaceId, versionId)));

        List<VersionTestSubmissionView> views = new ArrayList<VersionTestSubmissionView>();
        for (VersionTestSubmission s : submissions.selectByVersion(workspaceId, versionId, MAX_ROUNDS)) {
            views.add(toView(s, submissions.selectRecipients(s.getId()), userId));
        }
        out.setSubmissions(views);

        List<String> coverageProjects = versionService.coverageProjectIds(workspaceId, version);
        List<VersionTestMemberOption> members = new ArrayList<VersionTestMemberOption>();
        for (WorkspaceMember m : memberMapper.selectByWorkspace(workspaceId)) {
            if (!versionService.canViewVersion(workspaceId, m.getUserId(), version)) {
                continue;
            }
            VersionTestMemberOption option = new VersionTestMemberOption();
            option.setUserId(m.getUserId());
            option.setUserName(displayName(m));
            option.setCompanyName(m.getCompanyName());
            option.setDepartment(m.getDepartment());
            option.setJobTitle(m.getJobTitle());
            option.setRole(m.getRole());
            option.setCanTest(canTestAny(workspaceId, m.getUserId(), coverageProjects));
            option.setIsSelf(m.getUserId().equals(userId));
            members.add(option);
        }
        out.setMembers(members);
        out.setCanSubmit("planned".equals(version.getStatus()) || "active".equals(version.getStatus()));
        if (out.getCanSubmit() && versionMapper.isVersionEffectivelyReleased(workspaceId, versionId)) {
            out.setCanSubmit(false);
        }
        return out;
    }

    /** 覆盖项目测试编排：只统计当前用户可见项目，缺计划的覆盖项目由前端一键补建。 */
    private List<VersionTestProjectRow> buildProjects(String userId, String workspaceId, ProjectVersion version,
                                                      List<VersionTestTaskRow> tasks, List<TestPlanView> plans,
                                                      Map<String, Integer> candidateCounts) {
        List<VersionTestProjectRow> rows = new ArrayList<VersionTestProjectRow>();
        List<String> versionIds = new ArrayList<String>();
        versionIds.add(version.getId());
        for (VersionCoverageView cov : versionProjects.selectCoverageViews(workspaceId, versionIds)) {
            String pid = Texts.trimToNull(cov.getProjectId());
            if (pid == null || !projectAccess.canView(workspaceId, userId, pid)) {
                continue;
            }
            VersionTestProjectRow row = new VersionTestProjectRow();
            row.setProjectId(pid);
            row.setProjectName(cov.getProjectName() == null ? pid : cov.getProjectName());
            Integer candidates = candidateCounts.get(pid);
            row.setCandidateCount(candidates == null ? 0 : candidates);
            row.setCanCreate(projectAccess.can(workspaceId, userId, pid,
                    AccessPolicyService.CAP_MANAGE_TEST_PLAN));
            for (VersionTestTaskRow task : tasks) {
                String taskReq = Texts.trimToNull(task.getReqId());
                if (taskReq == null) {
                    taskReq = version.getReqId();
                }
                if (!pid.equals(taskReq)) {
                    continue;
                }
                row.setTaskCount(row.getTaskCount() + 1);
                if (isQueue(task.getBoardColumn())) {
                    row.setInQueue(row.getInQueue() + 1);
                } else if (Consts.COL_DONE.equals(task.getBoardColumn())) {
                    row.setTested(row.getTested() + 1);
                } else {
                    row.setDev(row.getDev() + 1);
                }
            }
            TestPlanView latest = null;
            for (TestPlanView plan : plans) {
                if (!pid.equals(plan.getReqId())) {
                    continue;
                }
                row.setPlanCount(row.getPlanCount() + 1);
                row.setCaseCount(row.getCaseCount() + plan.getCaseCount());
                row.setRequiredCount(row.getRequiredCount() + plan.getRequiredCount());
                if (latest == null || isNewer(plan, latest)) {
                    latest = plan;
                }
            }
            if (latest != null) {
                row.setFirstPlanId(latest.getId());
            }
            rows.add(row);
        }
        return rows;
    }

    private boolean canTestAny(String workspaceId, String userId, List<String> projectIds) {
        for (String projectId : projectIds) {
            if (projectAccess.canTest(workspaceId, userId, projectId)) {
                return true;
            }
        }
        return false;
    }

    private Map<String, Integer> caseCandidateCounts(String workspaceId, String versionId) {
        Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
        for (Map<String, Object> item : versionTasks.selectCaseCandidateCountsByVersion(workspaceId, versionId)) {
            Object pid = item.get("projectId");
            Object n = item.get("caseCount");
            if (pid != null) {
                counts.put(String.valueOf(pid), n instanceof Number ? ((Number) n).intValue() : 0);
            }
        }
        return counts;
    }

    private static boolean isNewer(TestPlanView a, TestPlanView b) {
        java.time.LocalDateTime at = a.getUpdatedAt() != null ? a.getUpdatedAt() : a.getCreatedAt();
        java.time.LocalDateTime bt = b.getUpdatedAt() != null ? b.getUpdatedAt() : b.getCreatedAt();
        if (at == null) {
            return false;
        }
        return bt == null || at.isAfter(bt);
    }

    /* ---------- 我的工作：待我接收的提测 ---------- */

    /** 收件人是我、尚未接收的提测单；先按项目可见性过滤，再做内存分页 */
    public Map<String, Object> myPending(String userId, String workspaceId, int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(MAX_ITEMS, limit));
        List<MyTestSubmissionRow> visible = visiblePending(userId, workspaceId);
        int total = visible.size();
        List<MyTestSubmissionRow> items = safeOffset >= total
                ? new ArrayList<MyTestSubmissionRow>()
                : new ArrayList<MyTestSubmissionRow>(visible.subList(safeOffset, Math.min(total, safeOffset + safeLimit)));
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("items", items);
        res.put("total", total);
        res.put("offset", safeOffset);
        res.put("limit", safeLimit);
        res.put("hasMore", safeOffset + items.size() < total);
        return res;
    }

    public int countMyPending(String userId, String workspaceId) {
        return visiblePending(userId, workspaceId).size();
    }

    private List<MyTestSubmissionRow> visiblePending(String userId, String workspaceId) {
        List<MyTestSubmissionRow> rows = submissions.selectMyPending(workspaceId, userId, MAX_ITEMS * 2);
        Map<String, ProjectVersion> versions = new HashMap<String, ProjectVersion>();
        List<MyTestSubmissionRow> out = new ArrayList<MyTestSubmissionRow>();
        for (MyTestSubmissionRow row : rows) {
            ProjectVersion version = versions.get(row.getVersionId());
            if (version == null) {
                version = versionMapper.selectById(row.getVersionId());
                versions.put(row.getVersionId(), version);
            }
            if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
                continue;
            }
            /* 集级版本的覆盖项目可能是别的项目，需与版本页签同一可见性口径 */
            if (!versionService.canViewVersion(workspaceId, userId, version)) {
                continue;
            }
            out.add(row);
        }
        return out;
    }

    /* ---------- 发起提测 ---------- */
    @Transactional
    public VersionTestSubmissionView create(String userId, String workspaceId, String versionId,
                                            VersionTestSubmissionRequest req) {
        ProjectVersion version = requireVersion(workspaceId, versionId);
        versionService.assertViewVersion(workspaceId, userId, version);
        projectAccess.assertWrite(workspaceId, userId, version.getReqId());
        if (!"planned".equals(version.getStatus()) && !"active".equals(version.getStatus())) {
            throw AppException.badRequest("已结束或已发布的版本不能再发起提测");
        }
        if (versionMapper.isVersionEffectivelyReleased(workspaceId, versionId)) {
            throw new AppException(422, "版本已按覆盖项目全量发布，内容已冻结，不能再发起提测");
        }

        /* 范围必须落在版本当前绑定的工作项内：不接受已取消、已删除或别的工作项 */
        Set<String> scope = new HashSet<String>();
        for (VersionTestTaskRow row : submissions.selectVersionTasks(workspaceId, versionId)) {
            scope.add(row.getId());
        }
        LinkedHashSet<String> taskIds = cleanIds(req.getTaskIds(), "本轮范围不能为空");
        if (taskIds.size() > MAX_ITEMS) {
            throw AppException.badRequest("单轮提测范围最多 " + MAX_ITEMS + " 条");
        }
        for (String taskId : taskIds) {
            if (!scope.contains(taskId)) {
                throw AppException.badRequest("工作项不在该版本范围内、已取消或已删除：" + taskId);
            }
        }

        LinkedHashSet<String> userIds = cleanIds(req.getUserIds(), "请至少选择一位要通知的测试人员");
        if (userIds.size() > MAX_ITEMS) {
            throw AppException.badRequest("单次通知最多 " + MAX_ITEMS + " 人");
        }
        List<String> coverageProjects = versionService.coverageProjectIds(workspaceId, version);
        Map<String, WorkspaceMember> memberById = new LinkedHashMap<String, WorkspaceMember>();
        for (String uid : userIds) {
            WorkspaceMember member = memberMapper.selectMember(workspaceId, uid);
            if (member == null) {
                throw AppException.badRequest("通知对象不是当前空间成员：" + uid);
            }
            if (!versionService.canViewVersion(workspaceId, uid, version)) {
                throw AppException.badRequest("通知对象对该版本覆盖的项目均不可见：" + uid);
            }
            memberById.put(uid, member);
        }

        List<String> channels = new ArrayList<String>();
        if (!Boolean.FALSE.equals(req.getInApp())) {
            channels.add("inapp");
        }
        if (!Boolean.FALSE.equals(req.getEmail())) {
            channels.add("mail");
        }
        if (!Boolean.FALSE.equals(req.getWecom())) {
            channels.add("wecom");
        }
        String channelText = String.join(",", channels);
        String note = Texts.cut(Texts.trimToNull(req.getNote()), 1000);

        Integer maxRound = submissions.selectMaxRound(versionId);
        int round = (maxRound == null ? 0 : maxRound) + 1;
        VersionTestSubmission submission = new VersionTestSubmission();
        submission.setId(Ids.gen("TS"));
        submission.setWorkspaceId(workspaceId);
        submission.setReqId(version.getReqId());
        submission.setVersionId(versionId);
        submission.setSubmissionNo(nextNo(workspaceId));
        submission.setRoundNo(round);
        submission.setNote(note);
        submission.setChannels(channelText);
        submission.setScopeTaskIds(new ArrayList<String>(taskIds));
        submission.setScopeCount(taskIds.size());
        submission.setCreatedByUserId(userId);
        submission.setCreatedByName(operatorName());
        submissions.insertSubmission(submission);
        submission.setCreatedAt(java.time.LocalDateTime.now());

        String title = "版本「" + version.getName() + "」第 " + round + " 轮提测";
        String body = submission.getCreatedByName() + " 发起 " + submission.getSubmissionNo()
                + " · 范围快照 " + taskIds.size() + " 条"
                + (note == null ? "" : "。补充说明：" + note)
                + "。请在消息中心接收，接收代表认领本轮提测，不代表已测完。";
        List<VersionTestSubmissionRecipient> recipients = new ArrayList<VersionTestSubmissionRecipient>();
        for (Map.Entry<String, WorkspaceMember> entry : memberById.entrySet()) {
            VersionTestSubmissionRecipient recipient = new VersionTestSubmissionRecipient();
            recipient.setId(Ids.gen("VTR"));
            recipient.setWorkspaceId(workspaceId);
            recipient.setSubmissionId(submission.getId());
            recipient.setUserId(entry.getKey());
            recipient.setUserName(displayName(entry.getValue()));
            recipient.setStatus("pending");
            recipient.setDelivered(Boolean.FALSE);
            submissions.insertRecipient(recipient);
            boolean delivered = notifications.notifySubmissionAny(entry.getKey(), workspaceId, title, body,
                    submission.getId(), version.getReqId(), coverageProjects,
                    channels.contains("inapp"), channels.contains("mail"), channels.contains("wecom"));
            if (delivered) {
                submissions.markDelivered(workspaceId, submission.getId(), entry.getKey(), true);
                recipient.setDelivered(Boolean.TRUE);
            }
            recipients.add(recipient);
        }

        auditService.recordCurrent(workspaceId, "version_test_submit", "project_version", versionId,
                version.getName(), true,
                "发起版本提测 " + submission.getSubmissionNo() + "（第 " + round + " 轮，范围快照 "
                        + taskIds.size() + " 条，通知 " + userIds.size() + " 人"
                        + (channelText.isEmpty() ? "，仅留痕不发送" : "，渠道 " + channelText) + "）", null);
        Map<String, Object> payload = new LinkedHashMap<String, Object>();
        payload.put("submissionNo", submission.getSubmissionNo());
        payload.put("roundNo", round);
        payload.put("scopeCount", taskIds.size());
        payload.put("recipientCount", userIds.size());
        payload.put("channels", channelText);
        releaseService.log(userId, workspaceId, versionId, "version_test_submit", note, null, payload);

        return toView(submission, recipients, userId);
    }

    /* ---------- 提测单详情与接收 ---------- */

    public VersionTestSubmissionView detail(String userId, String workspaceId, String submissionId) {
        VersionTestSubmission submission = requireSubmission(workspaceId, submissionId);
        versionService.assertViewVersion(workspaceId, userId, requireVersion(workspaceId, submission.getVersionId()));
        return toView(submission, submissions.selectRecipients(submissionId), userId);
    }

    /** 接收：只允许本单收件人；已接收幂等返回；同时把该条站内提醒标为已读。 */
    @Transactional
    public VersionTestSubmissionView receive(String userId, String workspaceId, String submissionId) {
        VersionTestSubmission submission = requireSubmission(workspaceId, submissionId);
        versionService.assertViewVersion(workspaceId, userId, requireVersion(workspaceId, submission.getVersionId()));
        VersionTestSubmissionRecipient recipient = submissions.selectRecipient(submissionId, userId);
        if (recipient == null) {
            throw new AppException(403, "你不在该轮提测的通知名单里");
        }
        if ("pending".equals(recipient.getStatus())
                && submissions.markReceived(workspaceId, submissionId, userId) == 1) {
            auditService.recordCurrent(workspaceId, "version_test_receive", "version_test_submission",
                    submissionId, submission.getSubmissionNo(), true,
                    "接收版本提测 " + submission.getSubmissionNo() + "（第 " + submission.getRoundNo() + " 轮）", null);
            Map<String, Object> payload = new LinkedHashMap<String, Object>();
            payload.put("submissionNo", submission.getSubmissionNo());
            payload.put("roundNo", submission.getRoundNo());
            payload.put("receivedBy", userId);
            releaseService.log(userId, workspaceId, submission.getVersionId(), "version_test_receive",
                    null, null, payload);
        }
        /* 接收后这条提测提醒不再算未读；接收动作本身不需要额外生成站内信 */
        appNotifications.markReadByRef(workspaceId, userId,
                UserNotificationPreferenceService.VERSION_TEST_SUBMISSION, submissionId);
        return toView(submission, submissions.selectRecipients(submissionId), userId);
    }

    /* ---------- 内部 ---------- */

    private VersionTestSubmissionView toView(VersionTestSubmission submission,
                                             List<VersionTestSubmissionRecipient> recipients,
                                             String currentUserId) {
        VersionTestSubmissionView view = new VersionTestSubmissionView();
        view.setId(submission.getId());
        view.setVersionId(submission.getVersionId());
        view.setReqId(submission.getReqId());
        view.setSubmissionNo(submission.getSubmissionNo());
        view.setRoundNo(submission.getRoundNo());
        view.setNote(submission.getNote());
        view.setChannels(submission.getChannels());
        view.setScopeCount(submission.getScopeCount());
        view.setScopeTaskIds(submission.getScopeTaskIds());
        view.setCreatedByUserId(submission.getCreatedByUserId());
        view.setCreatedByName(submission.getCreatedByName());
        view.setCreatedAt(submission.getCreatedAt());
        int received = 0;
        List<VersionTestRecipientView> rows = new ArrayList<VersionTestRecipientView>();
        for (VersionTestSubmissionRecipient r : recipients) {
            VersionTestRecipientView row = new VersionTestRecipientView();
            row.setUserId(r.getUserId());
            row.setUserName(r.getUserName());
            row.setStatus(r.getStatus());
            row.setReceivedAt(r.getReceivedAt());
            row.setDelivered(r.getDelivered());
            rows.add(row);
            if ("received".equals(r.getStatus())) {
                received++;
            }
            if (currentUserId != null && currentUserId.equals(r.getUserId())) {
                view.setCurrentUserReceived("received".equals(r.getStatus()));
            }
        }
        view.setRecipients(rows);
        view.setRecipientCount(rows.size());
        view.setReceivedCount(received);
        return view;
    }

    private ProjectVersion requireVersion(String workspaceId, String versionId) {
        ProjectVersion version = versionMapper.selectById(versionId);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + versionId);
        }
        return version;
    }

    private VersionTestSubmission requireSubmission(String workspaceId, String submissionId) {
        VersionTestSubmission submission = submissions.selectSubmission(workspaceId, submissionId);
        if (submission == null) {
            throw AppException.notFound("提测单不存在：" + submissionId);
        }
        return submission;
    }

    private static LinkedHashSet<String> cleanIds(List<String> raw, String emptyMessage) {
        LinkedHashSet<String> ids = new LinkedHashSet<String>();
        if (raw != null) {
            for (String value : raw) {
                String id = Texts.trimToNull(value);
                if (id != null) {
                    ids.add(id);
                }
            }
        }
        if (ids.isEmpty()) {
            throw AppException.badRequest(emptyMessage);
        }
        return ids;
    }

    private String nextNo(String workspaceId) {
        int seq = numberSeq.nextTestSubmission(workspaceId);
        return "TS-" + LocalDate.now().format(NO_DATE) + "-" + (seq < 10 ? "0" + seq : String.valueOf(seq));
    }

    private static boolean isQueue(String column) {
        return Consts.COL_TEST.equals(column) || Consts.COL_TESTING.equals(column);
    }

    private static String displayName(WorkspaceMember member) {
        String name = Texts.trimToNull(member.getDisplayName());
        return name == null ? member.getUserId() : name;
    }

    private static String operatorName() {
        try {
            String name = Texts.trimToNull(CurrentUser.get().getDisplayName());
            return name == null ? "系统" : name;
        } catch (Exception e) {
            return "系统";
        }
    }
}

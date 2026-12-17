package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.SimilarityText;
import com.hourglass.common.Texts;
import com.hourglass.dto.DemandMergeSuggestResponse;
import com.hourglass.dto.DocLinkSuggestResponse;
import com.hourglass.dto.RelevanceSuggestResponse;
import com.hourglass.dto.RelevanceTaskRow;
import com.hourglass.dto.SimilarSourceRow;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Task;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.TestBugLink;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.TestBugLinkMapper;
import com.hourglass.mapper.VersionTaskMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 关联推荐的统一规则实现：缺陷→用例、文档→需求/工作项、工作项→依赖/分支、版本→工作项。
 *
 * <p>只做字面匹配（{@link SimilarityText}），不调用模型、不落库（缺陷关联来源用例除外）；
 * 候选可见范围按项目成员口径过滤，结果只用于置顶提示，不替用户做决定。
 */
@Service
public class RelevanceService {

    private static final int TITLE_MAX = 200;
    private static final int DESC_MAX = 400;
    private static final int MAX_ITEMS = 3;
    private static final int MIN_TITLE_CHARS = 3;
    private static final int SCAN_LIMIT = 1200;
    private static final double MIN_SCORE = 0.3;
    private static final double LOW_CONFIDENCE = 0.6;
    private static final double CASE_MIN_SCORE = 0.35;
    private static final int MERGE_SCAN_LIMIT = 400;
    private static final int MERGE_MAX_PAIRS = 20;
    private static final double MERGE_MIN_SCORE = 0.62;
    private static final double MERGE_LOW_CONFIDENCE = 0.75;

    private final TaskMapper taskMapper;
    private final TestCaseMapper caseMapper;
    private final DemandMapper demandMapper;
    private final RequirementDocMapper docMapper;
    private final RequirementDocService docService;
    private final BranchService branchService;
    private final ProjectVersionMapper versionMapper;
    private final ProjectVersionService versionService;
    private final VersionTaskMapper versionTaskMapper;
    private final TestBugLinkMapper bugLinkMapper;
    private final ProjectAccessService projectAccess;

    public RelevanceService(TaskMapper taskMapper, TestCaseMapper caseMapper, DemandMapper demandMapper,
                            RequirementDocMapper docMapper, RequirementDocService docService,
                            BranchService branchService, ProjectVersionMapper versionMapper,
                            ProjectVersionService versionService, VersionTaskMapper versionTaskMapper,
                            TestBugLinkMapper bugLinkMapper, ProjectAccessService projectAccess) {
        this.taskMapper = taskMapper;
        this.caseMapper = caseMapper;
        this.demandMapper = demandMapper;
        this.docMapper = docMapper;
        this.docService = docService;
        this.branchService = branchService;
        this.versionMapper = versionMapper;
        this.versionService = versionService;
        this.versionTaskMapper = versionTaskMapper;
        this.bugLinkMapper = bugLinkMapper;
        this.projectAccess = projectAccess;
    }

    /* ==================== 缺陷 → 关联用例 ==================== */

    public RelevanceSuggestResponse suggestCasesForDefect(String workspaceId, String userId, String title,
                                                          String description, String projectId, String excludeIds) {
        RelevanceSuggestResponse res = new RelevanceSuggestResponse();
        String t = trim(title, TITLE_MAX);
        if (SimilarityText.normalize(t).length() < MIN_TITLE_CHARS) {
            return res;
        }
        String pid = Texts.trimToNull(projectId);
        if (pid != null) {
            projectAccess.assertView(workspaceId, userId, pid);
        }
        Set<String> exclude = new HashSet<String>(splitCsv(excludeIds));
        List<SimilarSourceRow> rows = caseMapper.selectSimilarCases(workspaceId, userId, null, SCAN_LIMIT);
        String normTitle = SimilarityText.normalize(t);
        String normDesc = SimilarityText.normalize(trim(description, DESC_MAX));
        List<ScoredRow> hits = new ArrayList<ScoredRow>();
        Set<String> seen = new HashSet<String>();
        for (SimilarSourceRow row : rows == null ? Collections.<SimilarSourceRow>emptyList() : rows) {
            if (row == null || row.getId() == null || row.getTitle() == null || exclude.contains(row.getId())) {
                continue;
            }
            String norm = SimilarityText.normalize(row.getTitle());
            if (norm.isEmpty() || !seen.add(norm)) {
                continue;
            }
            double score = SimilarItemService.score(normTitle, normDesc, row.getTitle(), row.getDescription());
            if (score < CASE_MIN_SCORE) {
                continue;
            }
            hits.add(new ScoredRow(row, score));
        }
        sortAndTrim(hits, MAX_ITEMS);
        for (ScoredRow h : hits) {
            SimilarSourceRow row = h.row;
            RelevanceSuggestResponse.Item item = new RelevanceSuggestResponse.Item();
            item.setId(row.getId());
            item.setItemNo(noText("TC", row.getItemNo()));
            item.setTitle(row.getTitle());
            item.setStatus(row.getStatus());
            item.setStatusName(fallback(row.getStatusName(), row.getStatus()));
            item.setProjectId(row.getProjectId());
            item.setProjectName(fallback(row.getProjectName(), "未归属项目"));
            item.setSnippet(SimilarityText.plainSnippet(row.getDescription(), 80));
            item.setConfidence(round2(h.score));
            item.setReason("标题与前置条件字面重合 " + pct(h.score) + "%");
            item.setLowConfidence(h.score < LOW_CONFIDENCE);
            res.getItems().add(item);
        }
        return res;
    }

    /** 手工把用例关联为缺陷的来源用例：幂等，写 test_bug_link 一条追溯记录 */
    public void linkCaseToBug(String workspaceId, String userId, String bugTaskId, String caseId) {
        String bid = Texts.trimToNull(bugTaskId);
        String cid = Texts.trimToNull(caseId);
        if (bid == null || cid == null) {
            throw AppException.badRequest("缺少缺陷或用例参数");
        }
        Task bug = taskMapper.selectById(bid);
        if (bug == null || bug.getDeletedAt() != null || !workspaceId.equals(bug.getWorkspaceId())
                || !"bug".equals(bug.getItemType())) {
            throw AppException.notFound("缺陷工作项不存在");
        }
        if (bug.getReqId() == null) {
            throw AppException.badRequest("缺陷未归属项目，无法关联用例");
        }
        projectAccess.assertWrite(workspaceId, userId, bug.getReqId());
        TestCase c = caseMapper.selectById(cid);
        if (c == null || !workspaceId.equals(c.getWorkspaceId())) {
            throw AppException.notFound("用例不存在");
        }
        if (c.getReqId() != null) {
            projectAccess.assertView(workspaceId, userId, c.getReqId());
        }
        if (bugLinkMapper.countByBugAndCase(workspaceId, bid, cid) > 0) {
            return;
        }
        TestBugLink link = new TestBugLink();
        link.setId(Ids.gen("TBL"));
        link.setWorkspaceId(workspaceId);
        link.setReqId(c.getReqId() != null ? c.getReqId() : bug.getReqId());
        link.setBugTaskId(bid);
        link.setCaseId(cid);
        link.setCreatedByUserId(userId);
        bugLinkMapper.insert(link);
    }

    /* ==================== 文档 → 需求 / 工作项 ==================== */

    public DocLinkSuggestResponse suggestForDoc(String workspaceId, String userId, String docId) {
        RequirementDoc doc = docService.getVisible(workspaceId, userId, docId);
        DocLinkSuggestResponse res = new DocLinkSuggestResponse();
        String title = trim(doc.getTitle(), TITLE_MAX);
        String descRaw = Texts.trimToNull(doc.getContentBrief());
        if (descRaw == null) {
            descRaw = doc.getContent();
        }
        String desc = trim(SimilarityText.plainSnippet(descRaw, DESC_MAX), DESC_MAX);
        String normTitle = SimilarityText.normalize(title);
        if (normTitle.isEmpty() && SimilarityText.normalize(desc).isEmpty()) {
            return res;
        }
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        String docReqId = Texts.trimToNull(doc.getReqId());
        String normDesc = SimilarityText.normalize(desc);

        /* 已关联的需求 / 工作项不再推荐 */
        Set<String> linkedDemands = new HashSet<String>();
        List<Map<String, Object>> linkedRows = docMapper.selectDemandsByDoc(workspaceId, docId, 0, 200);
        for (Map<String, Object> row : linkedRows == null ? Collections.<Map<String, Object>>emptyList() : linkedRows) {
            Object id = row == null ? null : row.get("id");
            if (id != null) {
                linkedDemands.add(String.valueOf(id));
            }
        }
        Set<String> linkedTasks = new HashSet<String>(taskMapper.selectIdsByReqDoc(workspaceId, docId));

        List<SimilarSourceRow> demandRows = demandMapper.selectSimilarSources(workspaceId, userId, null, SCAN_LIMIT);
        List<ScoredRow> demandHits = new ArrayList<ScoredRow>();
        Set<String> seenDemandTitles = new HashSet<String>();
        for (SimilarSourceRow row : demandRows == null ? Collections.<SimilarSourceRow>emptyList() : demandRows) {
            if (row == null || row.getId() == null || row.getTitle() == null
                    || linkedDemands.contains(row.getId())
                    || (docReqId != null && !docReqId.equals(row.getProjectId()))
                    || !demandActive(row.getStatus())) {
                continue;
            }
            String norm = SimilarityText.normalize(row.getTitle());
            if (norm.isEmpty() || !seenDemandTitles.add(norm)) {
                continue;
            }
            double score = SimilarItemService.score(normTitle, normDesc, row.getTitle(), row.getDescription());
            if (score >= MIN_SCORE) {
                demandHits.add(new ScoredRow(row, score));
            }
        }
        sortAndTrim(demandHits, MAX_ITEMS);
        for (ScoredRow h : demandHits) {
            SimilarSourceRow row = h.row;
            RelevanceSuggestResponse.Item item = new RelevanceSuggestResponse.Item();
            item.setId(row.getId());
            item.setItemNo(noText("DM", row.getItemNo()));
            item.setTitle(row.getTitle());
            item.setStatus(row.getStatus());
            item.setStatusName(demandStatusName(row.getStatus()));
            item.setProjectId(row.getProjectId());
            item.setProjectName(fallback(row.getProjectName(), "未归属项目"));
            item.setSnippet(SimilarityText.plainSnippet(row.getDescription(), 80));
            item.setConfidence(round2(h.score));
            item.setReason("标题与摘要字面重合 " + pct(h.score) + "%");
            item.setLowConfidence(h.score < LOW_CONFIDENCE);
            res.getDemands().add(item);
        }

        List<RelevanceTaskRow> taskRows = taskMapper.selectRelevanceCandidates(
                workspaceId, viewerId, docReqId, null, SCAN_LIMIT);
        List<ScoredRow> taskHits = new ArrayList<ScoredRow>();
        Set<String> seenTaskTitles = new HashSet<String>();
        for (RelevanceTaskRow row : taskRows == null ? Collections.<RelevanceTaskRow>emptyList() : taskRows) {
            if (row == null || row.getId() == null || row.getTitle() == null
                    || linkedTasks.contains(row.getId()) || "canceled".equals(row.getStatus())) {
                continue;
            }
            String norm = SimilarityText.normalize(row.getTitle());
            if (norm.isEmpty() || !seenTaskTitles.add(norm)) {
                continue;
            }
            double score = SimilarItemService.score(normTitle, normDesc, row.getTitle(), row.getDescription());
            if (score >= MIN_SCORE) {
                taskHits.add(new ScoredRow(toSimilarRow(row), score));
            }
        }
        sortAndTrim(taskHits, MAX_ITEMS);
        for (ScoredRow h : taskHits) {
            SimilarSourceRow row = h.row;
            RelevanceSuggestResponse.Item item = new RelevanceSuggestResponse.Item();
            item.setId(row.getId());
            item.setItemNo(noText("WI", row.getItemNo()));
            item.setTitle(row.getTitle());
            item.setStatus(row.getStatus());
            item.setStatusName(fallback(row.getStatusName(), row.getStatus()));
            item.setProjectId(row.getProjectId());
            item.setProjectName(fallback(row.getProjectName(), "未归属项目"));
            item.setSnippet(SimilarityText.plainSnippet(row.getDescription(), 80));
            item.setConfidence(round2(h.score));
            item.setReason("标题与摘要字面重合 " + pct(h.score) + "%");
            item.setLowConfidence(h.score < LOW_CONFIDENCE);
            item.setReqDocId(row.getReqDocId());
            res.getTasks().add(item);
        }
        return res;
    }

    /* ==================== 工作项 → 依赖 / 关联选择器 ==================== */

    public RelevanceSuggestResponse suggestTasksForLink(String workspaceId, String userId, String title,
                                                        String description, String projectId, String demandId,
                                                        String excludeId) {
        RelevanceSuggestResponse res = new RelevanceSuggestResponse();
        String t = trim(title, TITLE_MAX);
        String did = Texts.trimToNull(demandId);
        String pid = Texts.trimToNull(projectId);
        String excl = Texts.trimToNull(excludeId);
        String normTitle = SimilarityText.normalize(t);
        if (normTitle.length() < MIN_TITLE_CHARS && did == null) {
            return res;
        }
        if (pid != null) {
            projectAccess.assertView(workspaceId, userId, pid);
        }
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        List<RelevanceTaskRow> rows = taskMapper.selectRelevanceCandidates(
                workspaceId, viewerId, pid, excl, SCAN_LIMIT);
        String normDesc = SimilarityText.normalize(trim(description, DESC_MAX));
        List<ScoredRow> hits = new ArrayList<ScoredRow>();
        Set<String> seen = new HashSet<String>();
        for (RelevanceTaskRow row : rows == null ? Collections.<RelevanceTaskRow>emptyList() : rows) {
            if (row == null || row.getId() == null || row.getTitle() == null || "canceled".equals(row.getStatus())) {
                continue;
            }
            String norm = SimilarityText.normalize(row.getTitle());
            if (norm.isEmpty() || !seen.add(norm)) {
                continue;
            }
            boolean sameDemand = did != null && did.equals(row.getDemandId());
            double sim = normTitle.length() < MIN_TITLE_CHARS ? 0
                    : SimilarItemService.score(normTitle, normDesc, row.getTitle(), row.getDescription());
            double score;
            String reason;
            boolean low;
            if (sameDemand) {
                score = Math.max(0.5, 0.35 + sim * 0.65);
                reason = "同需求下" + (sim >= MIN_SCORE ? " · 标题字面重合 " + pct(sim) + "%" : "");
                low = false;
            } else if (sim >= MIN_SCORE) {
                boolean sameProject = pid != null && pid.equals(row.getProjectId());
                score = sim * (sameProject ? 1.0 : 0.85);
                reason = (sameProject ? "同项目" : "同空间") + " · 标题字面重合 " + pct(sim) + "%";
                low = score < LOW_CONFIDENCE;
            } else {
                continue;
            }
            hits.add(new ScoredRow(toSimilarRow(row), score, reason, low));
        }
        sortAndTrim(hits, 5);
        for (ScoredRow h : hits) {
            SimilarSourceRow row = h.row;
            RelevanceSuggestResponse.Item item = new RelevanceSuggestResponse.Item();
            item.setId(row.getId());
            item.setItemNo(noText("WI", row.getItemNo()));
            item.setTitle(row.getTitle());
            item.setStatus(row.getStatus());
            item.setStatusName(fallback(row.getStatusName(), row.getStatus()));
            item.setProjectId(row.getProjectId());
            item.setProjectName(fallback(row.getProjectName(), "未归属项目"));
            item.setSnippet(SimilarityText.plainSnippet(row.getDescription(), 80));
            item.setConfidence(round2(h.score));
            item.setReason(h.reason);
            item.setLowConfidence(h.low);
            res.getItems().add(item);
        }
        return res;
    }

    /* ==================== 分支绑定 ==================== */

    public RelevanceSuggestResponse suggestBranches(String workspaceId, String userId, String title,
                                                    String reqId, String excludeId) {
        RelevanceSuggestResponse res = new RelevanceSuggestResponse();
        String t = trim(title, TITLE_MAX);
        String normTitle = SimilarityText.normalize(t);
        if (normTitle.length() < MIN_TITLE_CHARS) {
            return res;
        }
        String pid = Texts.trimToNull(reqId);
        if (pid != null) {
            projectAccess.assertView(workspaceId, userId, pid);
        }
        String excl = Texts.trimToNull(excludeId);
        List<DevBranch> branches = branchService.listVisibleCore(workspaceId, userId, pid);
        List<BranchHit> hits = new ArrayList<BranchHit>();
        for (DevBranch b : branches == null ? Collections.<DevBranch>emptyList() : branches) {
            if (b == null || b.getId() == null || b.getName() == null || b.getId().equals(excl)) {
                continue;
            }
            double score = SimilarityText.titleScore(normTitle, branchStem(b.getName()));
            if (score >= MIN_SCORE) {
                hits.add(new BranchHit(b, score));
            }
        }
        Collections.sort(hits, new Comparator<BranchHit>() {
            @Override
            public int compare(BranchHit a, BranchHit b) {
                return Double.compare(b.score, a.score);
            }
        });
        for (int i = 0; i < hits.size() && i < MAX_ITEMS; i++) {
            BranchHit h = hits.get(i);
            RelevanceSuggestResponse.Item item = new RelevanceSuggestResponse.Item();
            item.setId(h.branch.getId());
            item.setTitle(h.branch.getName());
            item.setStatus(h.branch.getStatus());
            item.setStatusName(branchStatusName(h.branch.getStatus()));
            item.setProjectId(h.branch.getReqId() != null ? h.branch.getReqId() : pid);
            item.setProjectName(h.branch.getTargetBranch() != null ? ("→ " + h.branch.getTargetBranch()) : null);
            item.setConfidence(round2(h.score));
            item.setReason("分支名与标题字面重合 " + pct(h.score) + "%");
            item.setLowConfidence(h.score < LOW_CONFIDENCE);
            res.getItems().add(item);
        }
        return res;
    }

    /* ==================== 版本 → 工作项范围 ==================== */

    /** 版本「管理工作项」弹窗：建议纳入但尚未勾选的工作项及原因 */
    public RelevanceSuggestResponse suggestVersionScope(String workspaceId, String userId, String versionId) {
        RelevanceSuggestResponse res = new RelevanceSuggestResponse();
        ProjectVersion v = versionMapper.selectById(versionId);
        if (v == null || !workspaceId.equals(v.getWorkspaceId())) {
            throw AppException.notFound("版本不存在");
        }
        versionService.assertViewVersion(workspaceId, userId, v);
        Set<String> coverage = new HashSet<String>(versionService.coverageProjectIds(workspaceId, v));
        if (v.getReqId() != null && !v.getReqId().isEmpty()) {
            coverage.add(v.getReqId());
        }
        Set<String> linkedTasks = new HashSet<String>(versionTaskMapper.selectTaskIdsByVersion(workspaceId, versionId));
        Set<String> linkedDemands = new HashSet<String>(demandMapper.selectIdsByVersion(workspaceId, versionId));
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        List<RelevanceTaskRow> rows = taskMapper.selectRelevanceCandidates(
                workspaceId, viewerId, null, null, SCAN_LIMIT);
        String normName = SimilarityText.normalize(v.getName());
        String normDesc = SimilarityText.normalize(trim(v.getDescription(), DESC_MAX));
        LocalDate vStart = v.getStartDate();
        LocalDate vTarget = v.getTargetDate();
        List<ScoredRow> hits = new ArrayList<ScoredRow>();
        for (RelevanceTaskRow row : rows == null ? Collections.<RelevanceTaskRow>emptyList() : rows) {
            if (row == null || row.getId() == null || row.getTitle() == null
                    || linkedTasks.contains(row.getId()) || "canceled".equals(row.getStatus())
                    || row.getProjectId() == null || !coverage.contains(row.getProjectId())) {
                continue;
            }
            double score = 0;
            String reason = "";
            boolean low = false;
            if (row.getDemandId() != null && linkedDemands.contains(row.getDemandId())) {
                score = 0.9;
                reason = "所属需求已排入本版本";
            } else if (inVersionWindow(row.getDueDate(), vStart, vTarget)) {
                score = 0.8;
                reason = "截止日期在版本窗口内";
            } else if (normName.length() >= MIN_TITLE_CHARS) {
                double sim = SimilarItemService.score(normName, normDesc, row.getTitle(), row.getDescription());
                if (sim >= 0.45) {
                    score = Math.min(0.75, sim * 0.85);
                    reason = "标题与版本名相近 " + pct(sim) + "%";
                    low = score < LOW_CONFIDENCE;
                }
            }
            if (score > 0) {
                hits.add(new ScoredRow(toSimilarRow(row), score, reason, low));
            }
        }
        sortAndTrim(hits, 5);
        for (ScoredRow h : hits) {
            SimilarSourceRow row = h.row;
            RelevanceSuggestResponse.Item item = new RelevanceSuggestResponse.Item();
            item.setId(row.getId());
            item.setItemNo(noText("WI", row.getItemNo()));
            item.setTitle(row.getTitle());
            item.setStatus(row.getStatus());
            item.setStatusName(fallback(row.getStatusName(), row.getStatus()));
            item.setProjectId(row.getProjectId());
            item.setProjectName(fallback(row.getProjectName(), "未归属项目"));
            item.setSnippet(SimilarityText.plainSnippet(row.getDescription(), 80));
            item.setConfidence(round2(h.score));
            item.setReason(h.reason);
            item.setLowConfidence(h.low);
            res.getItems().add(item);
        }
        return res;
    }

    /* ==================== 批量改版本 → 推荐版本 ==================== */

    public RelevanceSuggestResponse suggestVersionsForTasks(String workspaceId, String userId, String taskIdsCsv) {
        RelevanceSuggestResponse res = new RelevanceSuggestResponse();
        List<String> taskIds = splitCsv(taskIdsCsv);
        if (taskIds.isEmpty()) {
            return res;
        }
        if (taskIds.size() > 100) {
            taskIds = taskIds.subList(0, 100);
        }
        List<Task> tasks = taskMapper.selectByIdsInWorkspace(workspaceId, taskIds);
        List<String> reqIds = new ArrayList<String>();
        List<String> demandIds = new ArrayList<String>();
        List<LocalDate> dueDates = new ArrayList<LocalDate>();
        for (Task task : tasks == null ? Collections.<Task>emptyList() : tasks) {
            if (task == null || task.getDeletedAt() != null || task.getReqId() == null
                    || !projectAccess.canView(workspaceId, userId, task.getReqId())) {
                continue;
            }
            if (!reqIds.contains(task.getReqId())) {
                reqIds.add(task.getReqId());
            }
            if (task.getDemandId() != null && !demandIds.contains(task.getDemandId())) {
                demandIds.add(task.getDemandId());
            }
            if (task.getDueDate() != null) {
                dueDates.add(task.getDueDate());
            }
        }
        if (reqIds.isEmpty()) {
            return res;
        }
        Map<String, ProjectVersion> candidates = new LinkedHashMap<String, ProjectVersion>();
        for (int i = 0; i < reqIds.size(); i++) {
            List<ProjectVersion> list = versionService.list(workspaceId, reqIds.get(i), userId, true);
            if (i == 0) {
                for (ProjectVersion v : list == null ? Collections.<ProjectVersion>emptyList() : list) {
                    if (v != null && v.getId() != null) {
                        candidates.put(v.getId(), v);
                    }
                }
            } else {
                Set<String> ids = new HashSet<String>();
                for (ProjectVersion v : list == null ? Collections.<ProjectVersion>emptyList() : list) {
                    if (v != null && v.getId() != null) {
                        ids.add(v.getId());
                    }
                }
                List<String> drop = new ArrayList<String>();
                for (String id : candidates.keySet()) {
                    if (!ids.contains(id)) {
                        drop.add(id);
                    }
                }
                for (String id : drop) {
                    candidates.remove(id);
                }
            }
        }
        Map<String, String> demandVersion = new HashMap<String, String>();
        if (!demandIds.isEmpty()) {
            List<Demand> demands = demandMapper.selectByIds(workspaceId, demandIds);
            for (Demand d : demands == null ? Collections.<Demand>emptyList() : demands) {
                if (d != null && d.getId() != null && d.getVersionId() != null) {
                    demandVersion.put(d.getId(), d.getVersionId());
                }
            }
        }
        Set<String> demandVersions = new HashSet<String>(demandVersion.values());
        List<VersionHit> hits = new ArrayList<VersionHit>();
        for (ProjectVersion v : candidates.values()) {
            if ("closed".equals(v.getStatus()) || "canceled".equals(v.getStatus())) {
                continue;
            }
            double score = 0;
            String reason = "";
            boolean low = false;
            if (demandVersions.contains(v.getId())) {
                score = 0.92;
                reason = "所选工作项的所属需求排在这个版本";
            } else if (dueNearVersion(dueDates, v)) {
                score = 0.82;
                reason = "工作项截止日期接近版本目标日期";
            } else if ("active".equals(v.getStatus())) {
                score = 0.52;
                reason = "所在项目进行中的版本";
                low = true;
            }
            if (score > 0) {
                hits.add(new VersionHit(v, score, reason, low));
            }
        }
        Collections.sort(hits, new Comparator<VersionHit>() {
            @Override
            public int compare(VersionHit a, VersionHit b) {
                int c = Double.compare(b.score, a.score);
                if (c != 0) {
                    return c;
                }
                LocalDate da = a.version.getTargetDate();
                LocalDate db = b.version.getTargetDate();
                if (da == null && db == null) {
                    return 0;
                }
                if (da == null) {
                    return 1;
                }
                if (db == null) {
                    return -1;
                }
                return da.compareTo(db);
            }
        });
        for (int i = 0; i < hits.size() && i < MAX_ITEMS; i++) {
            VersionHit h = hits.get(i);
            RelevanceSuggestResponse.Item item = new RelevanceSuggestResponse.Item();
            item.setId(h.version.getId());
            item.setTitle(h.version.getName());
            item.setStatus(h.version.getStatus());
            item.setStatusName(versionStatusName(h.version.getStatus()));
            item.setProjectId(h.version.getReqId());
            item.setConfidence(round2(h.score));
            item.setReason(h.reason);
            item.setLowConfidence(h.low);
            res.getItems().add(item);
        }
        return res;
    }

    /* ==================== 需求池 → 可合并需求 ==================== */

    /** 同项目内活跃需求的字面高度相近配对；只提示，合并仍由用户在需求详情里手工操作。 */
    public DemandMergeSuggestResponse suggestMergeableDemands(String workspaceId, String userId, String projectId) {
        DemandMergeSuggestResponse res = new DemandMergeSuggestResponse();
        String pid = Texts.trimToNull(projectId);
        if (pid != null) {
            projectAccess.assertView(workspaceId, userId, pid);
        }
        List<SimilarSourceRow> rows = demandMapper.selectMergeCandidates(
                workspaceId, userId, pid, MERGE_SCAN_LIMIT);
        List<DemandRow> pool = new ArrayList<DemandRow>();
        Set<String> seenIds = new HashSet<String>();
        for (SimilarSourceRow row : rows == null ? Collections.<SimilarSourceRow>emptyList() : rows) {
            if (row == null || row.getId() == null || row.getTitle() == null
                    || !demandActive(row.getStatus()) || !seenIds.add(row.getId())) {
                continue;
            }
            String rowPid = Texts.trimToNull(row.getProjectId());
            if (rowPid == null || (pid != null && !pid.equals(rowPid))) {
                continue;
            }
            SimilarityText.Prepared title = SimilarityText.prepare(row.getTitle());
            if (title.norm().length() < MIN_TITLE_CHARS) {
                continue;
            }
            pool.add(new DemandRow(row, rowPid, title,
                    SimilarityText.prepare(SimilarityText.plainSnippet(row.getDescription(), DESC_MAX))));
        }
        List<MergeHit> hits = new ArrayList<MergeHit>();
        for (int i = 0; i < pool.size(); i++) {
            DemandRow a = pool.get(i);
            for (int j = i + 1; j < pool.size(); j++) {
                DemandRow b = pool.get(j);
                if (!a.reqId.equals(b.reqId)) {
                    continue;
                }
                double score = SimilarItemService.scorePrepared(a.title, a.desc, b.title, b.desc);
                if (score >= MERGE_MIN_SCORE) {
                    hits.add(new MergeHit(a, b, score));
                }
            }
        }
        Collections.sort(hits, new Comparator<MergeHit>() {
            @Override
            public int compare(MergeHit x, MergeHit y) {
                return Double.compare(y.score, x.score);
            }
        });
        int total = hits.size();
        if (hits.size() > MERGE_MAX_PAIRS) {
            hits = new ArrayList<MergeHit>(hits.subList(0, MERGE_MAX_PAIRS));
        }
        res.setTotal(total);
        res.setTruncated(total > hits.size());
        for (MergeHit h : hits) {
            DemandRow first = h.a;
            DemandRow second = h.b;
            if (first.row.getId().compareTo(second.row.getId()) > 0) {
                DemandRow tmp = first;
                first = second;
                second = tmp;
            }
            DemandMergeSuggestResponse.Pair pair = new DemandMergeSuggestResponse.Pair();
            pair.setKey(first.row.getId() + "_" + second.row.getId());
            pair.setA(toMergeRef(first.row));
            pair.setB(toMergeRef(second.row));
            pair.setConfidence(round2(h.score));
            pair.setReason(h.a.title.norm().equals(h.b.title.norm())
                    ? "标题完全一致（同项目）"
                    : "标题与描述字面重合 " + pct(h.score) + "%");
            pair.setLowConfidence(h.score < MERGE_LOW_CONFIDENCE);
            res.getItems().add(pair);
        }
        return res;
    }

    private static DemandMergeSuggestResponse.Ref toMergeRef(SimilarSourceRow row) {
        DemandMergeSuggestResponse.Ref ref = new DemandMergeSuggestResponse.Ref();
        ref.setId(row.getId());
        ref.setItemNo(noText("DM", row.getItemNo()));
        ref.setTitle(row.getTitle());
        ref.setStatus(row.getStatus());
        ref.setStatusName(demandStatusName(row.getStatus()));
        ref.setProjectId(row.getProjectId());
        ref.setProjectName(fallback(row.getProjectName(), "未归属项目"));
        ref.setSnippet(SimilarityText.plainSnippet(row.getDescription(), 80));
        return ref;
    }

    /* ==================== 工具方法 ==================== */

    private static boolean inVersionWindow(LocalDate due, LocalDate start, LocalDate target) {
        if (due == null || target == null) {
            return false;
        }
        if (due.isAfter(target)) {
            return false;
        }
        return start == null || !due.isBefore(start);
    }

    private static boolean dueNearVersion(List<LocalDate> dueDates, ProjectVersion v) {
        LocalDate target = v.getTargetDate();
        if (target == null || dueDates == null || dueDates.isEmpty()) {
            return false;
        }
        for (LocalDate d : dueDates) {
            if (d == null) {
                continue;
            }
            if (!d.isBefore(target.minusDays(7)) && !d.isAfter(target.plusDays(7))) {
                return true;
            }
            if (inVersionWindow(d, v.getStartDate(), target)) {
                return true;
            }
        }
        return false;
    }

    private static boolean demandActive(String status) {
        return !("done".equals(status) || "closed".equals(status) || "rej".equals(status)
                || "canceled".equals(status) || "cancelled".equals(status));
    }

    private static String branchStem(String name) {
        String s = name == null ? "" : name.trim();
        return s.replaceFirst("(?i)^(feature|feat|bugfix|fix|hotfix|release|chore|refactor)[/_-]+", "");
    }

    private static String branchStatusName(String status) {
        if ("dev".equals(status)) {
            return "开发中";
        }
        if ("testing".equals(status)) {
            return "待测试";
        }
        if ("merging".equals(status)) {
            return "待合并";
        }
        if ("released".equals(status)) {
            return "已发布";
        }
        return fallback(status, "进行中");
    }

    private static String versionStatusName(String status) {
        if ("planned".equals(status)) {
            return "计划中";
        }
        if ("active".equals(status)) {
            return "进行中";
        }
        if ("released".equals(status)) {
            return "已发布";
        }
        if ("closed".equals(status)) {
            return "已关闭";
        }
        if ("canceled".equals(status)) {
            return "已取消";
        }
        return fallback(status, "版本");
    }

    private static String demandStatusName(String status) {
        if ("review".equals(status)) {
            return "待评审";
        }
        if ("pass".equals(status)) {
            return "已通过";
        }
        if ("plan".equals(status)) {
            return "已排期";
        }
        if ("done".equals(status)) {
            return "已完成";
        }
        if ("closed".equals(status) || "rej".equals(status)) {
            return "已关闭";
        }
        if ("canceled".equals(status) || "cancelled".equals(status)) {
            return "已取消";
        }
        return fallback(status, "状态未知");
    }

    private static SimilarSourceRow toSimilarRow(RelevanceTaskRow row) {
        SimilarSourceRow s = new SimilarSourceRow();
        s.setId(row.getId());
        s.setItemNo(row.getItemNo());
        s.setTitle(row.getTitle());
        s.setDescription(row.getDescription());
        s.setProjectId(row.getProjectId());
        s.setProjectName(row.getProjectName());
        s.setStatus(row.getStatus());
        s.setStatusName(row.getStatusName());
        s.setReqDocId(row.getReqDocId());
        return s;
    }

    private static String noText(String prefix, Integer no) {
        if (no == null || no <= 0) {
            return null;
        }
        String s = String.valueOf(no);
        while (s.length() < 3) {
            s = "0" + s;
        }
        return prefix + "-" + s;
    }

    private static int pct(double score) {
        return (int) Math.round(score * 100);
    }

    private static double round2(double score) {
        return Math.round(score * 100) / 100.0;
    }

    private static String fallback(String value, String fallback) {
        return value == null || value.trim().isEmpty() ? fallback : value;
    }

    private static String trim(String value, int max) {
        if (value == null) {
            return "";
        }
        String t = value.trim();
        return t.length() > max ? t.substring(0, max) : t;
    }

    private static List<String> splitCsv(String csv) {
        List<String> out = new ArrayList<String>();
        if (csv == null) {
            return out;
        }
        for (String part : csv.split(",")) {
            String p = part == null ? "" : part.trim();
            if (!p.isEmpty() && !out.contains(p)) {
                out.add(p);
            }
        }
        return out;
    }

    private static void sortAndTrim(List<ScoredRow> hits, int max) {
        Collections.sort(hits, new Comparator<ScoredRow>() {
            @Override
            public int compare(ScoredRow a, ScoredRow b) {
                return Double.compare(b.score, a.score);
            }
        });
        if (hits.size() > max) {
            hits.subList(max, hits.size()).clear();
        }
    }

    private static class ScoredRow {
        final SimilarSourceRow row;
        final double score;
        final String reason;
        final boolean low;

        ScoredRow(SimilarSourceRow row, double score) {
            this(row, score, null, score < LOW_CONFIDENCE);
        }

        ScoredRow(SimilarSourceRow row, double score, String reason, boolean low) {
            this.row = row;
            this.score = score;
            this.reason = reason;
            this.low = low;
        }
    }

    private static class DemandRow {
        final SimilarSourceRow row;
        final String reqId;
        final SimilarityText.Prepared title;
        final SimilarityText.Prepared desc;

        DemandRow(SimilarSourceRow row, String reqId, SimilarityText.Prepared title, SimilarityText.Prepared desc) {
            this.row = row;
            this.reqId = reqId;
            this.title = title;
            this.desc = desc;
        }
    }

    private static class MergeHit {
        final DemandRow a;
        final DemandRow b;
        final double score;

        MergeHit(DemandRow a, DemandRow b, double score) {
            this.a = a;
            this.b = b;
            this.score = score;
        }
    }

    private static class BranchHit {
        final DevBranch branch;
        final double score;

        BranchHit(DevBranch branch, double score) {
            this.branch = branch;
            this.score = score;
        }
    }

    private static class VersionHit {
        final ProjectVersion version;
        final double score;
        final String reason;
        final boolean low;

        VersionHit(ProjectVersion version, double score, String reason, boolean low) {
            this.version = version;
            this.score = score;
            this.reason = reason;
            this.low = low;
        }
    }
}

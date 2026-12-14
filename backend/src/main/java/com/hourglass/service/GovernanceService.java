package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.SimilarityText;
import com.hourglass.common.Texts;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiUsage;
import com.hourglass.dto.DemandCandidateRow;
import com.hourglass.dto.GovernanceApplyRequest;
import com.hourglass.dto.GovernanceApplyResponse;
import com.hourglass.dto.GovernanceBatchRow;
import com.hourglass.dto.GovernanceDemandView;
import com.hourglass.dto.GovernanceIgnoreBatchRequest;
import com.hourglass.dto.GovernanceIgnoreBatchResponse;
import com.hourglass.dto.GovernanceOverview;
import com.hourglass.dto.GovernanceSuggestRequest;
import com.hourglass.dto.GovernanceSuggestResponse;
import com.hourglass.dto.GovernanceTaskRow;
import com.hourglass.dto.GovernanceUndoResponse;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Demand;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.GovernanceMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.UserMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 关联治理：三类缺口清单 + 归因建议 + 批量写入与撤销。
 *
 * <p>分工固定：清单与候选完全由规则与可见范围决定，模型只给候选补置信度和理由；
 * 模型不可用时规则结果照常可用（degraded）。写入只在人工勾选后执行，人员只推荐不自动指派。
 */
@Service
public class GovernanceService {

    private static final Logger log = LoggerFactory.getLogger(GovernanceService.class);

    public static final String KIND_TASK_UNLINKED = "task_unlinked";
    public static final String KIND_DEMAND_NO_TASK = "demand_no_task";
    public static final String KIND_DEMAND_NO_DOC = "demand_no_doc";
    private static final List<String> KINDS =
            Arrays.asList(KIND_TASK_UNLINKED, KIND_DEMAND_NO_TASK, KIND_DEMAND_NO_DOC);

    public static final int PAGE_SIZE = 30;
    private static final int MAX_PAGE_SIZE = 100;
    private static final int EXPORT_LIMIT = 10000;
    private static final int MAX_SUGGEST = 20;
    private static final int MAX_APPLY = 50;
    private static final int MAX_IGNORE_BATCH = 500;
    private static final int CANDIDATES_PER_TASK = 3;
    private static final int CANDIDATE_POOL = 200;
    private static final double LOW_CONFIDENCE = 0.6;

    private static final long RATE_WINDOW_MS = 10L * 60L * 1000L;
    private static final int RATE_LIMIT = 10;
    private static final Map<String, long[]> RATE = new ConcurrentHashMap<String, long[]>();
    private static final DateTimeFormatter BATCH_STAMP = DateTimeFormatter.ofPattern("MMdd-HHmmss");

    private final GovernanceMapper governanceMapper;
    private final DemandMapper demandMapper;
    private final RequirementMapper requirementMapper;
    private final UserMapper userMapper;
    private final TaskQueryService taskQuery;
    private final TaskCommandService taskService;
    private final ProjectAccessService projectAccess;
    private final AiConfigService configService;
    private final AiClient client;
    private final ObjectMapper om = new ObjectMapper();

    public GovernanceService(GovernanceMapper governanceMapper, DemandMapper demandMapper,
                             RequirementMapper requirementMapper, UserMapper userMapper,
                             TaskQueryService taskQuery, TaskCommandService taskService,
                             ProjectAccessService projectAccess, AiConfigService configService,
                             AiClient client) {
        this.governanceMapper = governanceMapper;
        this.demandMapper = demandMapper;
        this.requirementMapper = requirementMapper;
        this.userMapper = userMapper;
        this.taskQuery = taskQuery;
        this.taskService = taskService;
        this.projectAccess = projectAccess;
        this.configService = configService;
        this.client = client;
    }

    /* ==================== 清单 ==================== */

    public GovernanceOverview overview(String userId, String workspaceId, String kind,
                                       String projectId, boolean includeIgnored) {
        return overview(userId, workspaceId, kind, projectId, null, includeIgnored, 1, PAGE_SIZE);
    }

    public GovernanceOverview overview(String userId, String workspaceId, String kind,
                                       String projectId, boolean includeIgnored,
                                       int page, int pageSize) {
        return overview(userId, workspaceId, kind, projectId, null, includeIgnored, page, pageSize);
    }

    public GovernanceOverview overview(String userId, String workspaceId, String kind,
                                       String projectId, String ownerId, boolean includeIgnored,
                                       int page, int pageSize) {
        String k = normalizeKind(kind);
        String pid = Texts.trimToNull(projectId);
        String oid = Texts.trimToNull(ownerId);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        int size = Math.max(1, Math.min(MAX_PAGE_SIZE, pageSize));

        GovernanceOverview out = new GovernanceOverview();
        out.getCounts().put(KIND_TASK_UNLINKED,
                governanceMapper.countUnlinkedTasks(workspaceId, viewerId, pid, oid, false));
        out.getCounts().put(KIND_DEMAND_NO_TASK,
                governanceMapper.countDemandsWithoutTask(workspaceId, viewerId, pid, oid, false));
        out.getCounts().put(KIND_DEMAND_NO_DOC,
                governanceMapper.countDemandsWithoutDoc(workspaceId, viewerId, pid, oid, false));

        int total = KIND_DEMAND_NO_TASK.equals(k)
                ? governanceMapper.countDemandsWithoutTask(workspaceId, viewerId, pid, oid, includeIgnored)
                : KIND_DEMAND_NO_DOC.equals(k)
                    ? governanceMapper.countDemandsWithoutDoc(workspaceId, viewerId, pid, oid, includeIgnored)
                    : governanceMapper.countUnlinkedTasks(workspaceId, viewerId, pid, oid, includeIgnored);
        int pages = total <= 0 ? 1 : (total + size - 1) / size;
        int current = Math.max(1, Math.min(page, pages));
        int offset = (current - 1) * size;

        if (KIND_DEMAND_NO_TASK.equals(k)) {
            out.setRows(governanceMapper.selectDemandsWithoutTask(workspaceId, viewerId, pid, oid, includeIgnored, size, offset));
        } else if (KIND_DEMAND_NO_DOC.equals(k)) {
            out.setRows(governanceMapper.selectDemandsWithoutDoc(workspaceId, viewerId, pid, oid, includeIgnored, size, offset));
        } else {
            out.setRows(governanceMapper.selectUnlinkedTasks(workspaceId, viewerId, pid, oid, includeIgnored, size, offset));
        }
        /* 负责人选项按类型 + 项目取，不随所选负责人和忽略状态变化；ownerUserId 传空避免复用片段取不到参数 */
        List<GovernanceOverview.OwnerCount> owners;
        if (KIND_DEMAND_NO_TASK.equals(k)) {
            owners = governanceMapper.selectDemandTaskOwners(workspaceId, viewerId, pid, null);
        } else if (KIND_DEMAND_NO_DOC.equals(k)) {
            owners = governanceMapper.selectDemandDocOwners(workspaceId, viewerId, pid, null);
        } else {
            owners = governanceMapper.selectUnlinkedTaskOwners(workspaceId, viewerId, pid, null);
        }
        out.setOwners(owners == null ? new ArrayList<GovernanceOverview.OwnerCount>() : owners);
        out.setTotal(total);
        out.setPage(current);
        out.setPageSize(size);
        return out;
    }

    /** 当前筛选下的全部行（上限 1 万），供 CSV 导出；列与清单一致。 */
    public String exportCsv(String userId, String workspaceId, String kind,
                            String projectId, boolean includeIgnored) {
        return exportCsv(userId, workspaceId, kind, projectId, null, includeIgnored);
    }

    public String exportCsv(String userId, String workspaceId, String kind,
                            String projectId, String ownerId, boolean includeIgnored) {
        String k = normalizeKind(kind);
        String pid = Texts.trimToNull(projectId);
        String oid = Texts.trimToNull(ownerId);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        List<GovernanceOverview.GovernanceRow> rows;
        if (KIND_DEMAND_NO_TASK.equals(k)) {
            rows = governanceMapper.selectDemandsWithoutTask(workspaceId, viewerId, pid, oid, includeIgnored, EXPORT_LIMIT, 0);
        } else if (KIND_DEMAND_NO_DOC.equals(k)) {
            rows = governanceMapper.selectDemandsWithoutDoc(workspaceId, viewerId, pid, oid, includeIgnored, EXPORT_LIMIT, 0);
        } else {
            rows = governanceMapper.selectUnlinkedTasks(workspaceId, viewerId, pid, oid, includeIgnored, EXPORT_LIMIT, 0);
        }
        boolean task = KIND_TASK_UNLINKED.equals(k);
        StringBuilder sb = new StringBuilder("类型,标题,需求编号,项目,状态,负责人,更新时间,已忽略\r\n");
        for (GovernanceOverview.GovernanceRow r : rows) {
            sb.append(csvCell(task ? "工作项" : "需求")).append(',')
                    .append(csvCell(r.getTitle())).append(',')
                    .append(csvCell(r.getDemandNo())).append(',')
                    .append(csvCell(r.getProjectName())).append(',')
                    .append(csvCell(r.getStatus())).append(',')
                    .append(csvCell(r.getOwner())).append(',')
                    .append(csvCell(r.getUpdatedAt())).append(',')
                    .append(csvCell(r.isIgnored() ? "是" : "否")).append("\r\n");
        }
        return sb.toString();
    }

    /** 标准 CSV 转义；同时防公式注入（= + - @ 开头加单引号）。 */
    private String csvCell(String raw) {
        String s = raw == null ? "" : raw;
        if (!s.isEmpty() && "=+-@\t\r".indexOf(s.charAt(0)) >= 0) {
            s = "'" + s;
        }
        if (s.indexOf(',') >= 0 || s.indexOf('"') >= 0 || s.indexOf('\n') >= 0 || s.indexOf('\r') >= 0) {
            s = '"' + s.replace("\"", "\"\"") + '"';
        }
        return s;
    }

    private String normalizeKind(String kind) {
        String k = Texts.trimToNull(kind);
        return k != null && KINDS.contains(k) ? k : KIND_TASK_UNLINKED;
    }

    /* ==================== 归因建议 ==================== */

    public GovernanceSuggestResponse suggest(String userId, String workspaceId, GovernanceSuggestRequest req) {
        List<String> ids = cleanIds(req == null ? null : req.getTaskIds(), MAX_SUGGEST, "一次最多为 20 个工作项生成建议");
        if (ids.isEmpty()) {
            throw AppException.badRequest("请先选择要归因的工作项");
        }
        checkRate(userId);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        List<GovernanceTaskRow> tasks = governanceMapper.selectTaskRows(workspaceId, ids, viewerId);
        Map<String, GovernanceTaskRow> byId = new HashMap<String, GovernanceTaskRow>();
        for (GovernanceTaskRow t : tasks) {
            byId.put(t.getId(), t);
        }

        GovernanceSuggestResponse out = new GovernanceSuggestResponse();
        Map<String, List<DemandCandidateRow>> pool = new HashMap<String, List<DemandCandidateRow>>();
        Map<String, Requirement> projects = new HashMap<String, Requirement>();
        Set<String> ownerHints = new LinkedHashSet<String>();
        for (String id : ids) {
            GovernanceTaskRow task = byId.get(id);
            if (task == null || task.getDemandId() != null || Texts.trimToNull(task.getProjectId()) == null) {
                continue;
            }
            List<DemandCandidateRow> candidates = pool.get(task.getProjectId());
            if (candidates == null) {
                candidates = governanceMapper.selectDemandCandidates(
                        workspaceId, task.getProjectId(), viewerId, CANDIDATE_POOL);
                pool.put(task.getProjectId(), candidates);
            }
            GovernanceSuggestResponse.Item item = new GovernanceSuggestResponse.Item();
            item.setTaskId(task.getId());
            item.setTitle(task.getTitle());
            item.setProjectId(task.getProjectId());
            item.setProjectName(task.getProjectName());
            item.setCandidates(ruleCandidates(task, candidates));
            item.setOwner(ownerRecommendation(workspaceId, task, candidates, item.getCandidates(), projects, ownerHints));
            out.getItems().add(item);
        }
        if (out.getItems().isEmpty()) {
            return out;
        }
        /* 模型只复核规则候选；失败一律回落到规则结果，不让 AI 故障阻塞治理 */
        try {
            AiConfig cfg = configService.resolve(userId, workspaceId);
            AiClient.Reply reply = client.chat(cfg, systemPrompt(), userPrompt(out), true);
            if (mergeModelPicks(out, reply == null ? null : reply.content)) {
                out.setModelUsed(true);
                out.setUsage(AiUsage.of(reply));
            } else {
                out.setDegraded(true);
                out.setDegradedReason("模型返回无法解析，已按规则排序");
                out.setUsage(reply == null ? null : AiUsage.of(reply));
            }
        } catch (AppException e) {
            out.setDegraded(true);
            out.setDegradedReason(e.getMessage());
        } catch (RuntimeException e) {
            log.warn("关联归因模型调用失败，回落规则结果：{}", e.getMessage());
            out.setDegraded(true);
            out.setDegradedReason("模型暂时不可用，已按规则排序");
        }
        return out;
    }

    private List<GovernanceSuggestResponse.Candidate> ruleCandidates(GovernanceTaskRow task,
                                                                     List<DemandCandidateRow> demands) {
        List<GovernanceSuggestResponse.Candidate> scored = new ArrayList<GovernanceSuggestResponse.Candidate>();
        String taskDesc = SimilarityText.normalize(SimilarityText.plainSnippet(task.getDescription(), 300));
        for (DemandCandidateRow d : demands) {
            double title = SimilarityText.titleScore(d.getTitle(), task.getTitle());
            double desc = taskDesc.isEmpty() ? 0 : SimilarityText.dice(taskDesc,
                    SimilarityText.normalize(SimilarityText.plainSnippet(d.getDescription(), 300)));
            double score = round(title * 0.85 + desc * 0.15);
            if (score <= 0) {
                continue;
            }
            GovernanceSuggestResponse.Candidate c = new GovernanceSuggestResponse.Candidate();
            c.setDemandId(d.getId());
            c.setDemandNo(d.getDemandNo());
            c.setTitle(d.getTitle());
            c.setProjectId(d.getProjectId());
            c.setProjectName(d.getProjectName());
            c.setScore(score);
            c.setConfidence(score);
            c.setReason("标题字面重合 " + Math.round(score * 100) + "%");
            c.setLowConfidence(score < LOW_CONFIDENCE);
            scored.add(c);
        }
        Collections.sort(scored, new java.util.Comparator<GovernanceSuggestResponse.Candidate>() {
            @Override
            public int compare(GovernanceSuggestResponse.Candidate a, GovernanceSuggestResponse.Candidate b) {
                return Double.compare(b.getScore(), a.getScore());
            }
        });
        return scored.size() <= CANDIDATES_PER_TASK
                ? scored : new ArrayList<GovernanceSuggestResponse.Candidate>(scored.subList(0, CANDIDATES_PER_TASK));
    }

    /**
     * 负责人只做推荐：优先取最高候选需求的评审人，其次项目负责人；
     * 两者都可能为空，空就不给建议，绝不退回「指派给当前操作人」。
     */
    private GovernanceSuggestResponse.Owner ownerRecommendation(String workspaceId, GovernanceTaskRow task,
                                                                List<DemandCandidateRow> rows,
                                                                List<GovernanceSuggestResponse.Candidate> candidates,
                                                                Map<String, Requirement> projects,
                                                                Set<String> ownerHints) {
        String topDemandId = candidates.isEmpty() ? null : candidates.get(0).getDemandId();
        String reviewerId = null;
        String reviewerName = null;
        if (topDemandId != null) {
            for (DemandCandidateRow c : rows) {
                if (topDemandId.equals(c.getId())) {
                    reviewerId = Texts.trimToNull(c.getReviewerUserId());
                    reviewerName = Texts.trimToNull(c.getReviewerName());
                    break;
                }
            }
        }
        String ownerId = reviewerId;
        String ownerName = reviewerName;
        String reason = "该需求评审人";
        if (ownerId == null) {
            Requirement project = projects.get(task.getProjectId());
            if (project == null && !projects.containsKey(task.getProjectId())) {
                project = requirementMapper.selectById(task.getProjectId());
                if (project != null && !workspaceId.equals(project.getWorkspaceId())) {
                    project = null;
                }
                projects.put(task.getProjectId(), project);
            }
            if (project != null) {
                ownerId = Texts.trimToNull(project.getOwnerUserId());
                ownerName = ownerNameOf(ownerId);
                reason = "项目负责人";
            }
        }
        if (ownerId == null) {
            return null;
        }
        ownerHints.add(ownerId);
        GovernanceSuggestResponse.Owner owner = new GovernanceSuggestResponse.Owner();
        owner.setUserId(ownerId);
        owner.setName(ownerName == null ? ownerId : ownerName);
        owner.setConfidence(candidates.isEmpty() ? 0.5 : candidates.get(0).getConfidence());
        owner.setReason(reason);
        return owner;
    }

    private String ownerNameOf(String userId) {
        if (userId == null) {
            return null;
        }
        AppUser u = userMapper.selectById(userId);
        if (u == null) {
            return null;
        }
        String name = Texts.trimToNull(u.getDisplayName());
        return name == null ? u.getUsername() : name;
    }

    private String systemPrompt() {
        return "你是沙漏的关联治理助手。任务：只能从给定的同项目需求候选里，为未关联需求的工作项挑选最合适的需求，"
                + "并给出 0~1 的置信度与 40 字内理由；不确定就给低置信度，不要编造候选之外的需求。"
                + "同时可推荐负责人，但只能从给定的候选账号里选。只输出 JSON，不要 Markdown、不要解释。";
    }

    private String userPrompt(GovernanceSuggestResponse out) {
        StringBuilder sb = new StringBuilder();
        sb.append("工作项（taskId｜标题）：\n");
        for (GovernanceSuggestResponse.Item item : out.getItems()) {
            sb.append(shorten(item.getTaskId(), 32)).append("｜")
                    .append(shorten(item.getTitle(), 80)).append('\n');
        }
        for (GovernanceSuggestResponse.Item item : out.getItems()) {
            if (item.getCandidates().isEmpty()) {
                continue;
            }
            sb.append("\n工作项 ").append(item.getTaskId()).append(" 的候选需求（demandId｜编号｜标题）：\n");
            for (GovernanceSuggestResponse.Candidate c : item.getCandidates()) {
                sb.append(c.getDemandId()).append('｜')
                        .append(shorten(c.getDemandNo(), 24)).append('｜')
                        .append(shorten(c.getTitle(), 60)).append('\n');
            }
            if (item.getOwner() != null) {
                sb.append("可推荐负责人：").append(item.getOwner().getUserId()).append('（')
                        .append(item.getOwner().getName()).append("，").append(item.getOwner().getReason())
                        .append("）\n");
            }
        }
        sb.append("\n返回 JSON：{\"items\":[{\"taskId\":\"\",\"picks\":[{\"demandId\":\"\",\"confidence\":0.0,\"reason\":\"\"}],"
                + "\"owner\":{\"userId\":\"\",\"confidence\":0.0,\"reason\":\"\"}}]}；"
                + "每个工作项最多 2 个 picks，按置信度从高到低。");
        return sb.toString();
    }

    /** 只接受候选池里出现过的需求与推荐人，其余忽略；返回是否有可用内容 */
    private boolean mergeModelPicks(GovernanceSuggestResponse out, String content) {
        if (content == null || content.trim().isEmpty()) {
            return false;
        }
        JsonNode root;
        try {
            String json = content.trim();
            int start = json.indexOf('{');
            int end = json.lastIndexOf('}');
            if (start < 0 || end <= start) {
                return false;
            }
            root = om.readTree(json.substring(start, end + 1));
        } catch (Exception e) {
            return false;
        }
        JsonNode items = root.get("items");
        if (items == null || !items.isArray()) {
            return false;
        }
        Map<String, GovernanceSuggestResponse.Item> byId = new HashMap<String, GovernanceSuggestResponse.Item>();
        for (GovernanceSuggestResponse.Item item : out.getItems()) {
            byId.put(item.getTaskId(), item);
        }
        boolean any = false;
        for (JsonNode node : items) {
            String taskId = node.path("taskId").asText("");
            GovernanceSuggestResponse.Item item = byId.get(taskId);
            if (item == null) {
                continue;
            }
            Map<String, GovernanceSuggestResponse.Candidate> allowed = new HashMap<String, GovernanceSuggestResponse.Candidate>();
            for (GovernanceSuggestResponse.Candidate c : item.getCandidates()) {
                allowed.put(c.getDemandId(), c);
            }
            JsonNode picks = node.get("picks");
            if (picks != null && picks.isArray()) {
                for (JsonNode pick : picks) {
                    GovernanceSuggestResponse.Candidate c = allowed.get(pick.path("demandId").asText(""));
                    if (c == null) {
                        continue;
                    }
                    double confidence = clamp(pick.path("confidence").asDouble(c.getConfidence()));
                    c.setConfidence(round(confidence));
                    c.setLowConfidence(c.getConfidence() < LOW_CONFIDENCE);
                    String reason = Texts.trimToNull(pick.path("reason").asText(null));
                    if (reason != null) {
                        c.setReason(shorten(reason, 40));
                    }
                    any = true;
                }
            }
            JsonNode owner = node.get("owner");
            if (owner != null && item.getOwner() != null) {
                String uid = owner.path("userId").asText("");
                if (uid.equals(item.getOwner().getUserId())) {
                    double confidence = clamp(owner.path("confidence").asDouble(item.getOwner().getConfidence()));
                    item.getOwner().setConfidence(round(confidence));
                    String reason = Texts.trimToNull(owner.path("reason").asText(null));
                    if (reason != null) {
                        item.getOwner().setReason(shorten(reason, 40));
                    }
                    any = true;
                }
            }
        }
        return any;
    }

    private void checkRate(String userId) {
        long now = System.currentTimeMillis();
        synchronized (RATE) {
            long[] slot = RATE.get(userId);
            if (slot == null || now - slot[0] >= RATE_WINDOW_MS) {
                RATE.put(userId, new long[]{now, 1L});
                return;
            }
            if (slot[1] >= RATE_LIMIT) {
                throw AppException.tooManyRequests("归因建议调用过于频繁，请 10 分钟后再试");
            }
            slot[1]++;
        }
        if (RATE.size() > 500) {
            RATE.clear();
        }
    }

    /* ==================== 批量写入 / 撤销 ==================== */

    public GovernanceApplyResponse apply(String userId, String workspaceId, GovernanceApplyRequest req) {
        List<GovernanceApplyRequest.Item> items = req == null ? null : req.getItems();
        if (items == null || items.isEmpty()) {
            throw AppException.badRequest("请先勾选要写入的归因");
        }
        if (items.size() > MAX_APPLY) {
            throw AppException.badRequest("一次最多写入 50 个工作项");
        }
        String batchId = Ids.gen("GV");
        String batchNo = "GOV-" + LocalDateTime.now().format(BATCH_STAMP);
        List<GovernanceBatchRow> changes = new ArrayList<GovernanceBatchRow>();
        GovernanceApplyResponse out = new GovernanceApplyResponse();
        Set<String> seen = new HashSet<String>();

        for (GovernanceApplyRequest.Item item : items) {
            String taskId = Texts.trimToNull(item == null ? null : item.getTaskId());
            String demandId = Texts.trimToNull(item == null ? null : item.getDemandId());
            if (taskId == null || !seen.add(taskId)) {
                continue;
            }
            String title = taskId;
            try {
                if (demandId == null) {
                    throw AppException.badRequest("请选择目标需求");
                }
                Task old = taskQuery.forDeepLink(userId, taskId);
                if (old == null || !workspaceId.equals(old.getWorkspaceId()) || old.getDeletedAt() != null) {
                    throw AppException.notFound("工作项不存在或你没有访问权限");
                }
                title = old.getTitle();
                if (Texts.trimToNull(old.getReqId()) == null) {
                    throw AppException.badRequest("工作项还没有所属项目，无法关联需求");
                }
                if (old.getDemandId() != null) {
                    throw AppException.badRequest("工作项已关联需求，请刷新清单");
                }
                Demand demand = demandMapper.selectById(demandId);
                if (demand == null || !workspaceId.equals(demand.getWorkspaceId())
                        || (demand.getReqId() != null && !projectAccess.canView(workspaceId, userId, demand.getReqId()))) {
                    throw AppException.notFound("需求不存在或你没有访问权限");
                }
                if (!old.getReqId().equals(demand.getReqId())) {
                    throw AppException.badRequest("所选需求不属于该项目");
                }
                if (isClosedStatus(demand.getStatus())) {
                    throw AppException.badRequest("已关闭或已完成的需求不能新建关联任务");
                }

                String ownerUserId = Texts.trimToNull(item.getOwnerUserId());
                String ownerName = Texts.trimToNull(item.getOwnerName());
                if (ownerUserId != null) {
                    AppUser owner = userMapper.selectById(ownerUserId);
                    if (owner == null) {
                        throw AppException.badRequest("推荐负责人账号不存在");
                    }
                    if (ownerName == null) {
                        ownerName = ownerNameOf(ownerUserId);
                    }
                }

                TaskSaveRequest save = new TaskSaveRequest();
                BeanUtils.copyProperties(old, save);
                save.setOldUpdatedAt(old.getUpdatedAt());
                save.setDemandId(demand.getId());
                if (ownerUserId != null) {
                    save.setOwnerUserId(ownerUserId);
                    save.setOwner(ownerName);
                }
                taskService.update(userId, workspaceId, taskId, save);

                GovernanceApplyResponse.Applied applied = new GovernanceApplyResponse.Applied();
                applied.setTaskId(taskId);
                applied.setTitle(title);
                applied.setDemandId(demand.getId());
                applied.setDemandTitle(demand.getTitle());
                if (ownerUserId != null) {
                    applied.setOwnerUserId(ownerUserId);
                    applied.setOwnerName(ownerName);
                }
                out.getApplied().add(applied);

                Demand before = Texts.trimToNull(old.getDemandId()) == null
                        ? null : demandMapper.selectById(old.getDemandId());
                changes.add(changeRow("demand", taskId, old.getDemandId(), before == null ? null : before.getTitle(),
                        demand.getId(), demand.getTitle()));
                if (ownerUserId != null && !Objects.equals(ownerUserId, old.getOwnerUserId())) {
                    changes.add(changeRow("owner", taskId, old.getOwnerUserId(), old.getOwner(),
                            ownerUserId, ownerName));
                }
            } catch (RuntimeException e) {
                out.getFailed().add(new GovernanceApplyResponse.Failure(taskId, title,
                        e.getMessage() == null ? "写入失败" : e.getMessage()));
            }
        }

        out.setUpdated(out.getApplied().size());
        if (!out.getApplied().isEmpty()) {
            governanceMapper.insertBatch(batchId, workspaceId, userId, batchNo, out.getApplied().size());
            for (GovernanceBatchRow row : changes) {
                governanceMapper.insertBatchItem(batchId, row.getTargetType(), row.getTargetId(), row.getField(),
                        row.getBeforeValue(), row.getBeforeLabel(), row.getAfterValue(), row.getAfterLabel());
            }
            out.setBatchId(batchId);
            out.setBatchNo(batchNo);
        }
        return out;
    }

    public GovernanceUndoResponse undo(String userId, String workspaceId, String batchId) {
        String id = Texts.trimToNull(batchId);
        if (id == null) {
            throw AppException.badRequest("缺少批次号");
        }
        GovernanceBatchRow batch = governanceMapper.selectBatch(workspaceId, id);
        if (batch == null) {
            throw AppException.notFound("写入批次不存在");
        }
        if (!userId.equals(batch.getUserId())) {
            throw new AppException(403, "只能撤销自己确认的写入");
        }
        if (batch.getUndoneAt() != null) {
            throw AppException.badRequest("该批次已经撤销过");
        }
        List<GovernanceBatchRow> rows = governanceMapper.selectBatchItems(id);
        Map<String, List<GovernanceBatchRow>> byTask = new LinkedHashMap<String, List<GovernanceBatchRow>>();
        for (GovernanceBatchRow row : rows) {
            List<GovernanceBatchRow> list = byTask.get(row.getTargetId());
            if (list == null) {
                list = new ArrayList<GovernanceBatchRow>();
                byTask.put(row.getTargetId(), list);
            }
            list.add(row);
        }
        GovernanceUndoResponse out = new GovernanceUndoResponse();
        out.setBatchId(id);
        for (Map.Entry<String, List<GovernanceBatchRow>> entry : byTask.entrySet()) {
            String taskId = entry.getKey();
            String title = taskId;
            try {
                Task current = taskQuery.forDeepLink(userId, taskId);
                if (current == null || !workspaceId.equals(current.getWorkspaceId())) {
                    throw AppException.notFound("工作项不存在或你没有访问权限");
                }
                title = current.getTitle();
                GovernanceBatchRow demandChange = null;
                GovernanceBatchRow ownerChange = null;
                for (GovernanceBatchRow row : entry.getValue()) {
                    if ("demand".equals(row.getField())) {
                        demandChange = row;
                    } else if ("owner".equals(row.getField())) {
                        ownerChange = row;
                    }
                }
                if (demandChange != null && !sameValue(demandChange.getAfterValue(), current.getDemandId())) {
                    throw AppException.conflict("需求关联已被他人修改，未撤销");
                }
                if (ownerChange != null && !sameValue(ownerChange.getAfterValue(), current.getOwnerUserId())) {
                    throw AppException.conflict("负责人已被他人修改，未撤销");
                }
                String demandId = demandChange == null ? current.getDemandId() : demandChange.getBeforeValue();
                String ownerUserId = ownerChange == null ? current.getOwnerUserId() : ownerChange.getBeforeValue();
                String ownerName = ownerChange == null ? current.getOwner() : ownerChange.getBeforeLabel();
                taskService.restoreGovernance(userId, workspaceId, taskId, demandId, ownerUserId, ownerName);
                out.setRestored(out.getRestored() + 1);
            } catch (RuntimeException e) {
                out.getSkipped().add(new GovernanceUndoResponse.Skipped(taskId, title,
                        e.getMessage() == null ? "撤销失败" : e.getMessage()));
            }
        }
        governanceMapper.markBatchUndone(workspaceId, id);
        return out;
    }

    private GovernanceBatchRow changeRow(String field, String taskId, String beforeValue, String beforeLabel,
                                         String afterValue, String afterLabel) {
        GovernanceBatchRow row = new GovernanceBatchRow();
        row.setTargetType("task");
        row.setTargetId(taskId);
        row.setField(field);
        row.setBeforeValue(beforeValue);
        row.setBeforeLabel(beforeLabel);
        row.setAfterValue(afterValue);
        row.setAfterLabel(afterLabel);
        return row;
    }

    /* ==================== 忽略名单 ==================== */

    public void ignore(String userId, String workspaceId, String kind, String targetId,
                       boolean ignored, String reason) {
        String k = normalizeIgnoreKind(kind);
        String id = Texts.trimToNull(targetId);
        if (id == null) {
            throw AppException.badRequest("缺少目标 ID");
        }
        writeIgnore(userId, workspaceId, k, id, ignored, reason);
    }

    /** 批量忽略 / 恢复（跨页全选只走这里）；逐项失败不影响其他项。 */
    public GovernanceIgnoreBatchResponse ignoreBatch(String userId, String workspaceId,
                                                     GovernanceIgnoreBatchRequest req) {
        if (req == null) {
            throw AppException.badRequest("缺少忽略参数");
        }
        String k = normalizeIgnoreKind(req.getKind());
        List<String> ids = cleanIds(req.getTargetIds(), MAX_IGNORE_BATCH,
                "一次最多处理 " + MAX_IGNORE_BATCH + " 项，请分批操作");
        if (ids.isEmpty()) {
            throw AppException.badRequest("请先勾选要处理的项");
        }
        GovernanceIgnoreBatchResponse out = new GovernanceIgnoreBatchResponse();
        for (String id : ids) {
            try {
                writeIgnore(userId, workspaceId, k, id, req.isIgnored(), req.getReason());
                out.setUpdated(out.getUpdated() + 1);
            } catch (RuntimeException e) {
                out.getFailed().add(new GovernanceIgnoreBatchResponse.Failure(id,
                        e.getMessage() == null ? "处理失败" : e.getMessage()));
            }
        }
        return out;
    }

    private String normalizeIgnoreKind(String kind) {
        String k = Texts.trimToNull(kind);
        if (k == null || !KINDS.contains(k)) {
            throw AppException.badRequest("未知的治理类型");
        }
        return k;
    }

    private void writeIgnore(String userId, String workspaceId, String kind, String targetId,
                             boolean ignored, String reason) {
        if (KIND_TASK_UNLINKED.equals(kind)) {
            Task task = taskQuery.forDeepLink(userId, targetId);
            if (task == null || !workspaceId.equals(task.getWorkspaceId())) {
                throw AppException.notFound("工作项不存在或你没有访问权限");
            }
        } else {
            Demand demand = demandMapper.selectById(targetId);
            if (demand == null || !workspaceId.equals(demand.getWorkspaceId())
                    || (demand.getReqId() != null && !projectAccess.canView(workspaceId, userId, demand.getReqId()))) {
                throw AppException.notFound("需求不存在或你没有访问权限");
            }
        }
        if (ignored) {
            governanceMapper.upsertIgnore(workspaceId, kind, targetId,
                    shorten(Texts.trimToNull(reason), 200), userId);
        } else {
            governanceMapper.deleteIgnore(workspaceId, kind, targetId);
        }
    }

    /* ==================== 需求详情：关联与覆盖 ==================== */

    public GovernanceDemandView demandView(String userId, String workspaceId, String demandId) {
        Demand d = demandMapper.selectById(Texts.trimToNull(demandId));
        if (d == null || !workspaceId.equals(d.getWorkspaceId())
                || (d.getReqId() != null && !projectAccess.canView(workspaceId, userId, d.getReqId()))) {
            throw AppException.notFound("需求不存在或你没有访问权限");
        }
        GovernanceDemandView out = new GovernanceDemandView();
        out.setDemandId(d.getId());
        out.setDemandNo(d.getDemandNo() == null ? null : String.valueOf(d.getDemandNo()));
        out.setTitle(d.getTitle());
        out.setStatus(d.getStatus());
        out.setProjectId(d.getReqId());
        out.setProjectName(d.getReqId() == null ? null : projectName(d.getReqId()));
        out.setTaskCount(governanceMapper.countDemandTasks(workspaceId, d.getId()));
        out.setDocCount(governanceMapper.countDemandDocs(workspaceId, d.getId()));
        if (d.getReqId() == null || isClosedStatus(d.getStatus())) {
            return out;
        }
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        List<GovernanceTaskRow> tasks = governanceMapper.selectProjectUnlinkedTasks(
                workspaceId, d.getReqId(), viewerId, 100);
        List<GovernanceDemandView.TaskSuggestion> scored = new ArrayList<GovernanceDemandView.TaskSuggestion>();
        String demandDesc = SimilarityText.normalize(SimilarityText.plainSnippet(d.getDescription(), 300));
        for (GovernanceTaskRow t : tasks) {
            double title = SimilarityText.titleScore(d.getTitle(), t.getTitle());
            double desc = demandDesc.isEmpty() ? 0 : SimilarityText.dice(demandDesc,
                    SimilarityText.normalize(SimilarityText.plainSnippet(t.getDescription(), 300)));
            double score = round(title * 0.85 + desc * 0.15);
            if (score <= 0) {
                continue;
            }
            GovernanceDemandView.TaskSuggestion s = new GovernanceDemandView.TaskSuggestion();
            s.setTaskId(t.getId());
            s.setTitle(t.getTitle());
            s.setItemType(t.getItemType());
            s.setStatus(t.getStatus());
            s.setOwner(t.getOwner());
            s.setScore(score);
            s.setConfidence(score);
            s.setReason("标题字面重合 " + Math.round(score * 100) + "%");
            s.setLowConfidence(score < LOW_CONFIDENCE);
            scored.add(s);
        }
        Collections.sort(scored, new java.util.Comparator<GovernanceDemandView.TaskSuggestion>() {
            @Override
            public int compare(GovernanceDemandView.TaskSuggestion a, GovernanceDemandView.TaskSuggestion b) {
                return Double.compare(b.getScore(), a.getScore());
            }
        });
        out.setSuggestions(scored.size() <= 5 ? scored : scored.subList(0, 5));
        return out;
    }

    private String projectName(String reqId) {
        Requirement r = requirementMapper.selectById(reqId);
        return r == null ? null : r.getName();
    }

    /* ==================== 工具 ==================== */

    private boolean isClosedStatus(String status) {
        return "closed".equals(status) || "done".equals(status)
                || "canceled".equals(status) || "rej".equals(status);
    }

    private List<String> cleanIds(List<String> raw, int max, String overflowMessage) {
        List<String> out = new ArrayList<String>();
        if (raw == null) {
            return out;
        }
        Set<String> seen = new LinkedHashSet<String>();
        for (String v : raw) {
            String id = Texts.trimToNull(v);
            if (id != null && seen.add(id)) {
                out.add(id);
            }
        }
        if (out.size() > max) {
            throw AppException.badRequest(overflowMessage);
        }
        return out;
    }

    private boolean sameValue(String a, String b) {
        return Objects.equals(Texts.trimToNull(a), Texts.trimToNull(b));
    }

    private double clamp(double v) {
        return v < 0 ? 0 : (v > 1 ? 1 : v);
    }

    private double round(double v) {
        return Math.round(clamp(v) * 100.0) / 100.0;
    }

    private String shorten(String s, int max) {
        if (s == null) {
            return "";
        }
        String t = s.replace('\n', ' ').trim();
        return t.length() <= max ? t : t.substring(0, max) + "…";
    }
}

package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.common.Nos;
import com.hourglass.common.SimilarityText;
import com.hourglass.common.Texts;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDefectAssignRequest;
import com.hourglass.dto.AiDefectAssignResponse;
import com.hourglass.dto.AiDefectAssignRow;
import com.hourglass.dto.AiDefectOwnerContextRow;
import com.hourglass.dto.AiDefectOwnerLoadRow;
import com.hourglass.dto.AiDefectOwnerMemberRow;
import com.hourglass.dto.AiDefectOwnerSimilarRow;
import com.hourglass.dto.AiDefectOwnerSuggestRequest;
import com.hourglass.dto.AiDefectOwnerSuggestResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.entity.AppUser;
import com.hourglass.mapper.AiDefectAssignMapper;
import com.hourglass.mapper.UserMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 缺陷改派建议：规则层出候选，模型只复核，写入仍走既有工作项保存接口。
 *
 * <p>分工与关联治理一致：候选完全由规则与可见范围决定，模型只挑人、调置信度、改理由，
 * 且只能从候选里挑；模型不可用时规则结果照常可用（degraded）。人员只推荐不自动指派。
 *
 * <p>信号按优先级：关联需求评审人 → 需求创建人 → 同模块历史缺陷指派众数。
 * 需求没有负责人字段，评审人与创建人是需求侧最接近「该找谁」的事实。
 */
@Service
public class AiDefectAssignService {

    private static final Logger log = LoggerFactory.getLogger(AiDefectAssignService.class);

    private static final int MAX_SUGGEST = 20;
    private static final int HISTORY_POOL = 200;
    private static final int SIMILAR_POOL = 200;
    private static final double LOW_CONFIDENCE = 0.6;
    private static final double SIMILAR_THRESHOLD = 0.55;
    private static final int HIGH_LOAD = 10;

    public static final String SRC_DEMAND_REVIEWER = "demand_reviewer";
    public static final String SRC_DEMAND_CREATOR = "demand_creator";
    public static final String SRC_CATEGORY_HISTORY = "category_history";
    public static final String SRC_SIMILAR_DEFECT = "similar_defect";

    private final AiDefectAssignMapper mapper;
    private final UserMapper userMapper;
    private final ProjectAccessService projectAccess;
    private final AiConfigService configService;
    private final AiClient client;
    private final ObjectMapper om = new ObjectMapper();

    public AiDefectAssignService(AiDefectAssignMapper mapper, UserMapper userMapper,
                                 ProjectAccessService projectAccess, AiConfigService configService,
                                 AiClient client) {
        this.mapper = mapper;
        this.userMapper = userMapper;
        this.projectAccess = projectAccess;
        this.configService = configService;
        this.client = client;
    }

    public AiDefectAssignResponse suggest(String userId, String workspaceId, AiDefectAssignRequest req) {
        List<String> ids = cleanIds(req == null ? null : req.getTaskIds());
        if (ids.isEmpty()) {
            throw AppException.badRequest("请先选择要改派的缺陷");
        }
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        List<AiDefectAssignRow> rows = mapper.selectDefectRows(workspaceId, ids, viewerId);
        Map<String, AiDefectAssignRow> byId = new HashMap<String, AiDefectAssignRow>();
        for (AiDefectAssignRow r : rows) {
            byId.put(r.getId(), r);
        }

        AiDefectAssignResponse out = new AiDefectAssignResponse();
        Map<String, List<String>> historyCache = new HashMap<String, List<String>>();
        Map<String, String> nameCache = new HashMap<String, String>();
        boolean anyCandidate = false;
        for (String id : ids) {
            AiDefectAssignRow row = byId.get(id);
            if (row == null) {
                continue;
            }
            AiDefectAssignResponse.Item item = new AiDefectAssignResponse.Item();
            item.setTaskId(row.getId());
            item.setTitle(row.getTitle());
            item.setSeverity(row.getSeverity());
            item.setStatus(row.getStatus());
            item.setProjectId(row.getProjectId());
            item.setProjectName(row.getProjectName());
            item.setCurrentOwnerUserId(row.getOwnerUserId());
            item.setCurrentOwner(row.getOwner());
            List<AiDefectAssignResponse.Candidate> candidates =
                    ruleCandidates(workspaceId, row, historyCache, nameCache);
            item.setCandidates(candidates);
            if (!candidates.isEmpty()) {
                item.setRecommendation(candidates.get(0));
                anyCandidate = true;
            }
            out.getItems().add(item);
        }
        if (!anyCandidate) {
            return out;
        }
        /* 模型只复核规则候选；失败一律回落到规则结果，不让 AI 故障阻塞改派 */
        try {
            AiConfig cfg = configService.resolve(userId, workspaceId);
            AiClient.Reply reply = client.chat(cfg, systemPrompt(), userPrompt(out), true);
            if (mergeModelPicks(out, reply == null ? null : reply.content)) {
                out.setModelUsed(true);
                out.setUsage(AiUsage.of(reply));
            } else {
                out.setDegraded(true);
                out.setDegradedReason("模型返回无法解析，已按规则推荐");
                out.setUsage(reply == null ? null : AiUsage.of(reply));
            }
        } catch (AppException e) {
            out.setDegraded(true);
            out.setDegradedReason(e.getMessage());
        } catch (RuntimeException e) {
            log.warn("缺陷改派模型调用失败，回落规则结果：{}", e.getMessage());
            out.setDegraded(true);
            out.setDegradedReason("模型暂时不可用，已按规则推荐");
        }
        return out;
    }

    /**
     * 单缺陷负责人建议（转缺陷弹窗 / 待领取缺陷详情）：规则信号出候选，模型只复核候选内的人。
     * 只读不落库；采纳由前端另走创建缺陷或工作项保存接口，并由人确认。
     */
    public AiDefectOwnerSuggestResponse suggestOwner(String userId, String workspaceId,
                                                     AiDefectOwnerSuggestRequest req) {
        AiDefectOwnerSuggestResponse out = buildOwnerSuggest(userId, workspaceId, req);
        if (!out.isFound() || out.getCandidates().isEmpty()) {
            return out;
        }
        /* 模型只复核规则候选；失败一律回落到规则结果，不让 AI 故障阻塞转缺陷与待领取归位 */
        try {
            AiConfig cfg = configService.resolve(userId, workspaceId);
            AiClient.Reply reply = client.chat(cfg, ownerSystemPrompt(), ownerUserPrompt(out), true);
            if (mergeOwnerPick(out, reply == null ? null : reply.content)) {
                out.setModelUsed(true);
                out.setUsage(AiUsage.of(reply));
            } else {
                out.setDegraded(true);
                out.setDegradedReason("模型返回无法解析，已按规则推荐");
                out.setUsage(reply == null ? null : AiUsage.of(reply));
            }
        } catch (AppException e) {
            out.setDegraded(true);
            out.setDegradedReason(e.getMessage());
        } catch (RuntimeException e) {
            log.warn("缺陷负责人推荐模型调用失败，回落规则结果：{}", e.getMessage());
            out.setDegraded(true);
            out.setDegradedReason("模型暂时不可用，已按规则推荐");
        }
        return out;
    }

    /** 能力域关闭或额度用尽时的规则结果：不调模型，明确标记 degraded */
    public AiDefectOwnerSuggestResponse suggestOwnerRuleOnly(String userId, String workspaceId,
                                                             AiDefectOwnerSuggestRequest req, String reason) {
        AiDefectOwnerSuggestResponse out = buildOwnerSuggest(userId, workspaceId, req);
        if (out.isFound() && !out.getCandidates().isEmpty()) {
            out.setDegraded(true);
            out.setDegradedReason(Texts.trimToNull(reason) == null ? "模型暂时不可用，已按规则推荐" : reason);
        }
        return out;
    }

    private AiDefectOwnerSuggestResponse buildOwnerSuggest(String userId, String workspaceId,
                                                           AiDefectOwnerSuggestRequest req) {
        String caseId = Texts.trimToNull(req == null ? null : req.getCaseId());
        String taskId = Texts.trimToNull(req == null ? null : req.getTaskId());
        if (caseId == null && taskId == null) {
            throw AppException.badRequest("缺少用例或缺陷标识");
        }
        boolean taskContext = taskId != null;
        AiDefectOwnerSuggestResponse out = new AiDefectOwnerSuggestResponse();
        out.setObjectType(taskContext ? "task" : "case");
        out.setObjectId(taskContext ? taskId : caseId);
        String myRole = projectAccess.roleOf(workspaceId, userId);
        if (myRole == null) {
            throw AppException.badRequest("你不在该空间，无法查看");
        }
        AiDefectOwnerContextRow ctx = taskContext
                ? mapper.selectTaskContext(workspaceId, taskId)
                : mapper.selectCaseContext(workspaceId, caseId);
        if (ctx == null) {
            return out;
        }
        String reqId = Texts.trimToNull(ctx.getReqId());
        if (!projectAccess.canView(workspaceId, userId, reqId)) {
            return out;
        }
        if (taskContext) {
            if (!"bug".equals(Texts.trimToNull(ctx.getItemType()))) {
                return out;
            }
            if (Texts.trimToNull(ctx.getOwnerUserId()) != null || Texts.trimToNull(ctx.getOwner()) != null) {
                return out;
            }
            if (Integer.valueOf(1).equals(ctx.getClosed())) {
                return out;
            }
        }
        String title = taskContext ? null : Texts.trimToNull(req.getTitle());
        if (title == null) {
            title = Texts.trimToNull(ctx.getTitle());
        }
        if (title == null) {
            title = "";
        }
        out.setFound(true);
        out.setTitle(shorten(title, 120));
        out.setProjectId(reqId);
        out.setProjectName(Texts.trimToNull(ctx.getReqName()));
        String demandId = Texts.trimToNull(ctx.getDemandId());
        String categoryId = Texts.trimToNull(ctx.getCategoryId());
        out.setDemandId(demandId);
        out.setCategoryId(categoryId);
        String currentOwner = taskContext ? Texts.trimToNull(ctx.getOwnerUserId()) : null;
        out.setCurrentOwnerUserId(currentOwner);
        out.setCurrentOwner(currentOwner == null ? null : Texts.trimToNull(ctx.getOwner()));
        String capability = taskContext
                ? AccessPolicyService.CAP_EDIT_WORKITEM : AccessPolicyService.CAP_FILE_DEFECT;
        boolean canAssign = !ProjectAccessService.isViewer(myRole)
                && projectAccess.can(workspaceId, userId, reqId, capability);
        out.setCanAssign(canAssign);
        if (!canAssign) {
            out.setReadonlyReason("你对该项目只有查看权限，不能指派负责人");
        }
        out.setNote("建议只读生成，只提示不自动指派；采纳后才会写入负责人。");

        Map<String, OwnerDraft> drafts = collectOwnerDrafts(workspaceId, ctx, title, currentOwner,
                demandId, categoryId, taskContext);
        if (drafts.isEmpty()) {
            return out;
        }
        List<String> ids = new ArrayList<String>(drafts.keySet());
        Map<String, Integer> loads = new HashMap<String, Integer>();
        List<AiDefectOwnerLoadRow> loadRows = mapper.selectOpenLoadRows(workspaceId, ids);
        if (loadRows != null) {
            for (AiDefectOwnerLoadRow l : loadRows) {
                if (l.getUserId() != null) {
                    loads.put(l.getUserId(), l.getOpenCount() == null ? 0 : l.getOpenCount());
                }
            }
        }
        Map<String, AiDefectOwnerMemberRow> members = new HashMap<String, AiDefectOwnerMemberRow>();
        List<AiDefectOwnerMemberRow> memberRows = mapper.selectOwnerMembers(workspaceId, ids);
        if (memberRows != null) {
            for (AiDefectOwnerMemberRow m : memberRows) {
                if (m.getUserId() != null) {
                    members.put(m.getUserId(), m);
                }
            }
        }
        /* 候选必须仍是可指派的人：空间成员、未停用、非查看者、能看到该项目 */
        for (OwnerDraft d : drafts.values()) {
            AiDefectOwnerMemberRow m = members.get(d.userId);
            if (m == null || Boolean.TRUE.equals(m.getDisabled())
                    || ProjectAccessService.isViewer(m.getRole())) {
                continue;
            }
            if (reqId != null && !projectAccess.canView(workspaceId, d.userId, reqId)) {
                continue;
            }
            int open = loads.containsKey(d.userId) ? loads.get(d.userId) : 0;
            double confidence = d.confidence;
            String loadSignal = "当前负载 " + open + " 个未完成工作项";
            if (open >= HIGH_LOAD) {
                confidence = Math.max(0.05, confidence - 0.05);
                loadSignal += "（偏高）";
            }
            String name = Texts.trimToNull(m.getName());
            if (name == null) {
                name = Texts.trimToNull(m.getUsername());
            }
            AiDefectOwnerSuggestResponse.Candidate c = ownerCandidate(d.userId,
                    name == null ? d.userId : name, d.source, confidence, d.reason);
            c.setSourceLabel(sourceLabel(d.source));
            c.setRoleLabel(Texts.trimToNull(m.getJobTitle()));
            c.setSignals(new ArrayList<String>(d.signals));
            c.getSignals().add(loadSignal);
            c.setOpenCount(open);
            out.getCandidates().add(c);
        }
        if (!out.getCandidates().isEmpty()) {
            out.setRecommendation(out.getCandidates().get(0));
        }
        return out;
    }

    /**
     * 规则信号顺序：关联需求评审人 → 需求创建人 → 同模块近期缺陷指派众数 → 相似缺陷负责人；
     * 当前负载作为所有候选的附加依据与轻度降权。同一人命中多条信号时保留优先级最高的来源并合并依据。
     */
    private Map<String, OwnerDraft> collectOwnerDrafts(String workspaceId, AiDefectOwnerContextRow ctx,
                                                       String title, String currentOwner, String demandId,
                                                       String categoryId, boolean taskContext) {
        Map<String, OwnerDraft> drafts = new LinkedHashMap<String, OwnerDraft>();
        if (demandId != null) {
            String demandLabel = demandLabel(ctx);
            String reviewerId = Texts.trimToNull(ctx.getDemandReviewerUserId());
            if (reviewerId != null && !reviewerId.equals(currentOwner)) {
                String signal = "关联需求评审人「" + demandLabel + "」";
                addDraft(drafts, reviewerId, SRC_DEMAND_REVIEWER, 0.8, signal, signal);
            }
            String creatorId = Texts.trimToNull(ctx.getDemandCreatedBy());
            if (creatorId != null && !creatorId.equals(currentOwner)) {
                String signal = "关联需求创建人「" + demandLabel + "」";
                addDraft(drafts, creatorId, SRC_DEMAND_CREATOR, 0.65, signal, signal);
            }
        }
        if (categoryId != null) {
            List<String> owners = mapper.selectCategoryRecentOwners(workspaceId, categoryId, HISTORY_POOL);
            Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
            String modeUserId = null;
            int modeCount = 0;
            int sampled = 0;
            if (owners != null) {
                for (String raw : owners) {
                    String uid = Texts.trimToNull(raw);
                    if (uid == null || uid.equals(currentOwner)) {
                        continue;
                    }
                    sampled++;
                    Integer prev = counts.get(uid);
                    int next = prev == null ? 1 : prev + 1;
                    counts.put(uid, next);
                    if (next > modeCount) {
                        modeCount = next;
                        modeUserId = uid;
                    }
                }
            }
            if (modeUserId != null) {
                double confidence = Math.min(0.7, 0.45 + modeCount * 0.05);
                String signal = "同模块近期缺陷指派 " + modeCount + "/" + sampled;
                addDraft(drafts, modeUserId, SRC_CATEGORY_HISTORY, confidence,
                        "同模块近期缺陷指派最多（" + modeCount + "/" + sampled + "）", signal);
            }
        }
        String reqId = Texts.trimToNull(ctx.getReqId());
        String normTitle = SimilarityText.normalize(title);
        String normDesc = SimilarityText.normalize(plainText(ctx.getDescription()));
        if (reqId != null && !normTitle.isEmpty()) {
            List<AiDefectOwnerSimilarRow> rows = mapper.selectSimilarDefectRows(workspaceId, reqId,
                    taskContext ? ctx.getId() : null, SIMILAR_POOL);
            Map<String, SimilarGroup> groups = new HashMap<String, SimilarGroup>();
            if (rows != null) {
                for (AiDefectOwnerSimilarRow r : rows) {
                    String ownerId = Texts.trimToNull(r.getOwnerUserId());
                    String otherTitle = Texts.trimToNull(r.getTitle());
                    if (ownerId == null || ownerId.equals(currentOwner) || otherTitle == null) {
                        continue;
                    }
                    double score = SimilarItemService.score(normTitle, normDesc, otherTitle,
                            plainText(r.getDescription()));
                    if (score < SIMILAR_THRESHOLD) {
                        continue;
                    }
                    SimilarGroup g = groups.get(ownerId);
                    if (g == null) {
                        g = new SimilarGroup();
                        groups.put(ownerId, g);
                    }
                    g.count++;
                    if (score > g.bestScore) {
                        g.bestScore = score;
                        g.bestTitle = otherTitle;
                        g.bestNo = r.getItemNo();
                    }
                }
            }
            for (Map.Entry<String, SimilarGroup> e : groups.entrySet()) {
                SimilarGroup g = e.getValue();
                double confidence = Math.min(0.7, 0.5 + 0.05 * g.count + 0.05 * g.bestScore);
                String no = Nos.workItem(g.bestNo);
                String label = (no.isEmpty() ? "" : no + " ") + shorten(g.bestTitle, 24);
                String signal = "相似缺陷负责人：" + label
                        + (g.count > 1 ? "（共 " + g.count + " 条相似缺陷）" : "");
                addDraft(drafts, e.getKey(), SRC_SIMILAR_DEFECT, confidence,
                        "相似缺陷「" + label + "」的负责人", signal);
            }
        }
        return drafts;
    }

    private void addDraft(Map<String, OwnerDraft> drafts, String userId, String source, double confidence,
                          String reason, String signal) {
        OwnerDraft d = drafts.get(userId);
        if (d == null) {
            d = new OwnerDraft();
            d.userId = userId;
            d.source = source;
            d.confidence = confidence;
            d.reason = reason;
            drafts.put(userId, d);
        }
        if (signal != null && !d.signals.contains(signal)) {
            d.signals.add(signal);
        }
    }

    private String demandLabel(AiDefectOwnerContextRow ctx) {
        String no = Nos.demand(ctx.getDemandNo());
        String t = ctx.getDemandTitle() == null ? "" : shorten(ctx.getDemandTitle(), 30);
        String label = ((no.isEmpty() ? "" : no + " ") + t).trim();
        return label.isEmpty() ? "关联需求" : label;
    }

    private String sourceLabel(String source) {
        if (SRC_DEMAND_REVIEWER.equals(source)) {
            return "关联需求评审人";
        }
        if (SRC_DEMAND_CREATOR.equals(source)) {
            return "关联需求创建人";
        }
        if (SRC_CATEGORY_HISTORY.equals(source)) {
            return "同模块近期缺陷指派";
        }
        if (SRC_SIMILAR_DEFECT.equals(source)) {
            return "相似缺陷负责人";
        }
        return "规则信号";
    }

    private String ownerSystemPrompt() {
        return "你是沙漏的缺陷负责人推荐助手。任务：只能从给定的候选负责人里，为这条缺陷挑选最合适的处理人，"
                + "并给出 0~1 的置信度与 40 字内理由；不确定就给低置信度，不要编造候选之外的人。"
                + "只输出 JSON，不要 Markdown、不要解释。";
    }

    private String ownerUserPrompt(AiDefectOwnerSuggestResponse out) {
        StringBuilder sb = new StringBuilder();
        sb.append("待指派缺陷\n");
        sb.append("标题：").append(shorten(out.getTitle(), 80)).append('\n');
        if (out.getProjectName() != null) {
            sb.append("项目：").append(shorten(out.getProjectName(), 30)).append('\n');
        }
        if (out.getDemandId() != null) {
            sb.append("关联需求：").append(out.getDemandId()).append('\n');
        }
        if (out.getCurrentOwner() != null) {
            sb.append("当前负责人：").append(shorten(out.getCurrentOwner(), 20)).append('\n');
        }
        sb.append("\n候选负责人（userId｜姓名｜来源｜推荐依据｜置信度｜规则依据）：\n");
        for (AiDefectOwnerSuggestResponse.Candidate c : out.getCandidates()) {
            sb.append(c.getUserId()).append('｜')
                    .append(shorten(c.getName(), 20)).append('｜')
                    .append(c.getSource()).append('｜')
                    .append(shorten(c.getReason(), 60)).append('｜')
                    .append(c.getConfidence()).append('｜')
                    .append(shorten(joinSignals(c.getSignals()), 120)).append('\n');
        }
        sb.append("\n返回 JSON：{\"userId\":\"\",\"confidence\":0.0,\"reason\":\"\"}；"
                + "userId 只能取候选里出现过的值。");
        return sb.toString();
    }

    /** 只接受候选里出现过的负责人，其余忽略；返回是否有可用内容 */
    private boolean mergeOwnerPick(AiDefectOwnerSuggestResponse out, String content) {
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
        String uid = Texts.trimToNull(root.path("userId").asText(""));
        if (uid == null) {
            return false;
        }
        AiDefectOwnerSuggestResponse.Candidate pick = null;
        for (AiDefectOwnerSuggestResponse.Candidate c : out.getCandidates()) {
            if (uid.equals(c.getUserId())) {
                pick = c;
                break;
            }
        }
        if (pick == null) {
            return false;
        }
        double confidence = clamp(root.path("confidence").asDouble(pick.getConfidence()));
        pick.setConfidence(confidence);
        pick.setLowConfidence(confidence < LOW_CONFIDENCE);
        String reason = Texts.trimToNull(root.path("reason").asText(null));
        if (reason != null) {
            pick.setReason(shorten(reason, 40));
        }
        out.setRecommendation(pick);
        return true;
    }

    private String joinSignals(List<String> signals) {
        if (signals == null || signals.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (String s : signals) {
            if (s == null || s.trim().isEmpty()) {
                continue;
            }
            if (sb.length() > 0) {
                sb.append("；");
            }
            sb.append(s);
        }
        return sb.toString();
    }

    private static String plainText(String html) {
        if (html == null) {
            return "";
        }
        return html.replaceAll("(?is)<(script|style)[^>]*>.*?</\\1>", " ")
                .replaceAll("<[^>]+>", " ")
                .replaceAll("&nbsp;", " ")
                .replaceAll("\\s+", " ")
                .trim();
    }

    private static final class OwnerDraft {
        String userId;
        String source;
        double confidence;
        String reason;
        final List<String> signals = new ArrayList<String>();
    }

    private static final class SimilarGroup {
        int count;
        double bestScore;
        String bestTitle;
        Integer bestNo;
    }

    /**
     * 规则候选：先需求评审人，再需求创建人，最后同模块历史指派众数；
     * 一律跳过当前负责人——改派建议要给的是「另一个人」。
     */
    private List<AiDefectAssignResponse.Candidate> ruleCandidates(String workspaceId, AiDefectAssignRow row,
                                                                  Map<String, List<String>> historyCache,
                                                                  Map<String, String> nameCache) {
        List<AiDefectAssignResponse.Candidate> out = new ArrayList<AiDefectAssignResponse.Candidate>();
        String currentOwner = Texts.trimToNull(row.getOwnerUserId());
        if (row.getDemandId() != null) {
            String reviewerId = Texts.trimToNull(row.getDemandReviewerUserId());
            if (reviewerId != null && !reviewerId.equals(currentOwner)) {
                out.add(candidate(reviewerId, nameOf(workspaceId, reviewerId, nameCache),
                        SRC_DEMAND_REVIEWER, 0.8, "关联需求的评审人"));
            }
            String creatorId = Texts.trimToNull(row.getDemandCreatedBy());
            if (creatorId != null && !creatorId.equals(currentOwner) && !contains(out, creatorId)) {
                out.add(candidate(creatorId, nameOf(workspaceId, creatorId, nameCache),
                        SRC_DEMAND_CREATOR, 0.65, "关联需求的创建人"));
            }
        }
        String categoryId = Texts.trimToNull(row.getCategoryId());
        if (categoryId != null) {
            List<String> owners = historyCache.get(categoryId);
            if (owners == null) {
                owners = mapper.selectCategoryRecentOwners(workspaceId, categoryId, HISTORY_POOL);
                historyCache.put(categoryId, owners);
            }
            String modeUserId = null;
            int modeCount = 0;
            int sampled = 0;
            Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
            for (String uid : owners) {
                String normalized = Texts.trimToNull(uid);
                if (normalized == null || normalized.equals(currentOwner)) {
                    continue;
                }
                sampled++;
                Integer prev = counts.get(normalized);
                int next = prev == null ? 1 : prev + 1;
                counts.put(normalized, next);
                if (next > modeCount) {
                    modeCount = next;
                    modeUserId = normalized;
                }
            }
            if (modeUserId != null && !contains(out, modeUserId)) {
                double confidence = Math.min(0.7, 0.45 + modeCount * 0.05);
                out.add(candidate(modeUserId, nameOf(workspaceId, modeUserId, nameCache),
                        SRC_CATEGORY_HISTORY, confidence,
                        "同模块近期缺陷指派最多（" + modeCount + "/" + sampled + "）"));
            }
        }
        return out;
    }

    private AiDefectAssignResponse.Candidate candidate(String userId, String name, String source,
                                                       double confidence, String reason) {
        AiDefectAssignResponse.Candidate c = new AiDefectAssignResponse.Candidate();
        c.setUserId(userId);
        c.setName(name == null || name.isEmpty() ? userId : name);
        c.setSource(source);
        c.setConfidence(confidence);
        c.setReason(reason);
        c.setLowConfidence(confidence < LOW_CONFIDENCE);
        return c;
    }

    private AiDefectOwnerSuggestResponse.Candidate ownerCandidate(String userId, String name, String source,
                                                                 double confidence, String reason) {
        AiDefectOwnerSuggestResponse.Candidate c = new AiDefectOwnerSuggestResponse.Candidate();
        c.setUserId(userId);
        c.setName(name == null || name.isEmpty() ? userId : name);
        c.setSource(source);
        c.setConfidence(confidence);
        c.setReason(reason);
        c.setLowConfidence(confidence < LOW_CONFIDENCE);
        return c;
    }

    private boolean contains(List<AiDefectAssignResponse.Candidate> candidates, String userId) {
        for (AiDefectAssignResponse.Candidate c : candidates) {
            if (userId.equals(c.getUserId())) {
                return true;
            }
        }
        return false;
    }

    private String nameOf(String workspaceId, String userId, Map<String, String> nameCache) {
        if (nameCache.containsKey(userId)) {
            return nameCache.get(userId);
        }
        String name = null;
        AppUser u = userMapper.selectById(userId);
        if (u != null) {
            String displayName = Texts.trimToNull(u.getDisplayName());
            name = displayName == null ? u.getUsername() : displayName;
        }
        nameCache.put(userId, name);
        return name;
    }

    private String systemPrompt() {
        return "你是沙漏的缺陷改派助手。任务：只能从给定的候选负责人里，为每个缺陷挑选最合适的处理人，"
                + "并给出 0~1 的置信度与 40 字内理由；不确定就给低置信度，不要编造候选之外的人。"
                + "只输出 JSON，不要 Markdown、不要解释。";
    }

    private String userPrompt(AiDefectAssignResponse out) {
        StringBuilder sb = new StringBuilder();
        sb.append("缺陷（taskId｜严重度｜标题｜当前负责人）：\n");
        for (AiDefectAssignResponse.Item item : out.getItems()) {
            sb.append(item.getTaskId()).append('｜')
                    .append(shorten(item.getSeverity(), 12)).append('｜')
                    .append(shorten(item.getTitle(), 80)).append('｜')
                    .append(shorten(item.getCurrentOwner(), 20)).append('\n');
        }
        for (AiDefectAssignResponse.Item item : out.getItems()) {
            if (item.getCandidates().isEmpty()) {
                continue;
            }
            sb.append("\n缺陷 ").append(item.getTaskId()).append(" 的候选负责人（userId｜姓名｜来源｜理由｜置信度）：\n");
            for (AiDefectAssignResponse.Candidate c : item.getCandidates()) {
                sb.append(c.getUserId()).append('｜')
                        .append(shorten(c.getName(), 20)).append('｜')
                        .append(c.getSource()).append('｜')
                        .append(shorten(c.getReason(), 40)).append('｜')
                        .append(c.getConfidence()).append('\n');
            }
        }
        sb.append("\n返回 JSON：{\"items\":[{\"taskId\":\"\",\"userId\":\"\",\"confidence\":0.0,\"reason\":\"\"}]}；"
                + "userId 只能取该缺陷候选里出现过的值。");
        return sb.toString();
    }

    /** 只接受候选里出现过的负责人，其余忽略；返回是否有可用内容 */
    private boolean mergeModelPicks(AiDefectAssignResponse out, String content) {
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
        Map<String, AiDefectAssignResponse.Item> byId = new HashMap<String, AiDefectAssignResponse.Item>();
        for (AiDefectAssignResponse.Item item : out.getItems()) {
            byId.put(item.getTaskId(), item);
        }
        boolean any = false;
        for (JsonNode node : items) {
            String taskId = node.path("taskId").asText("");
            AiDefectAssignResponse.Item item = byId.get(taskId);
            if (item == null || item.getCandidates().isEmpty()) {
                continue;
            }
            AiDefectAssignResponse.Candidate pick = null;
            String uid = node.path("userId").asText("");
            for (AiDefectAssignResponse.Candidate c : item.getCandidates()) {
                if (uid.equals(c.getUserId())) {
                    pick = c;
                    break;
                }
            }
            if (pick == null) {
                continue;
            }
            double confidence = clamp(node.path("confidence").asDouble(pick.getConfidence()));
            pick.setConfidence(confidence);
            pick.setLowConfidence(confidence < LOW_CONFIDENCE);
            String reason = Texts.trimToNull(node.path("reason").asText(null));
            if (reason != null) {
                pick.setReason(shorten(reason, 40));
            }
            item.setRecommendation(pick);
            any = true;
        }
        return any;
    }

    private List<String> cleanIds(List<String> raw) {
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
        if (out.size() > MAX_SUGGEST) {
            throw AppException.badRequest("一次最多为 20 个缺陷生成建议");
        }
        return out;
    }

    private double clamp(double v) {
        return v < 0 ? 0 : (v > 1 ? 1 : v);
    }

    private String shorten(String s, int max) {
        if (s == null) {
            return "";
        }
        String t = s.replace('\n', ' ').trim();
        return t.length() <= max ? t : t.substring(0, max) + "…";
    }
}

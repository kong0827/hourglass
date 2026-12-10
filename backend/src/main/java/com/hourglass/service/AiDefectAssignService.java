package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.common.Texts;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDefectAssignRequest;
import com.hourglass.dto.AiDefectAssignResponse;
import com.hourglass.dto.AiDefectAssignRow;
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
    private static final double LOW_CONFIDENCE = 0.6;

    public static final String SRC_DEMAND_REVIEWER = "demand_reviewer";
    public static final String SRC_DEMAND_CREATOR = "demand_creator";
    public static final String SRC_CATEGORY_HISTORY = "category_history";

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

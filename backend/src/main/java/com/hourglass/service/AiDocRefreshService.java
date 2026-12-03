package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDocRefreshResponse;
import com.hourglass.dto.AiDocStalenessResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.entity.RequirementDoc;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 文档过时内容修订草稿：按章节给「改前 → 改后」，人工勾选后才写回。
 *
 * <p>三条硬约束（改之前先读）：
 * <ol>
 *   <li><b>只回预览，不落库。</b>前端用原 preamble + 标题行 + 选中章节的新正文拼回，
 *       未选中章节原样保留；保存走原有文档接口并进历史版本。</li>
 *   <li><b>只改有变更依据的章节。</b>变更清单来自规则陈旧检测；模型只能重写给定章节，
 *       不新增 / 删除章节，不改标题；没把握就原样返回。</li>
 *   <li><b>仅 Markdown。</b>富文本与在线文档按块精准替换的边界更大，本期不做（与目录重排一致）。</li>
 * </ol>
 */
@Service
public class AiDocRefreshService {

    static final int MAX_SECTIONS = 40;
    static final int MAX_UPDATES = 12;
    static final int EXCERPT_CHARS = 600;
    static final int MAX_NEW_BODY = 4000;

    private static final Pattern MD_HEADING = Pattern.compile("^(#{1,6})\\s+(.*)$");

    private static final String SYSTEM = "你是中文需求文档的维护编辑。文档关联的需求或工作项发生了变化，"
            + "需要只修订受影响的章节，其余章节保持原文。\n"
            + "硬性要求：\n"
            + "1. 只使用输入给出的变更清单与章节正文；不发明新事实、不写入输入没有的数字或状态。\n"
            + "2. 不能新增、删除、合并章节，也不能改章节标题；只返回需要修改的章节 id 与新正文。\n"
            + "3. 新正文保持原有 Markdown 风格（列表 / 段落），未受影响的章节不要返回。\n"
            + "4. 变更无法可靠落到某章时宁可不改；最多返回 12 节。\n"
            + "5. 只输出 JSON，不要解释文字：{\"sections\":[{\"id\":1,\"content\":\"\"}],\"reason\":\"一句话\"}。";

    private final RequirementDocService docService;
    private final DocStalenessService stalenessService;
    private final AiConfigService configService;
    private final AiClient client;
    private final ObjectMapper om = new ObjectMapper();

    public AiDocRefreshService(RequirementDocService docService, DocStalenessService stalenessService,
                               AiConfigService configService, AiClient client) {
        this.docService = docService;
        this.stalenessService = stalenessService;
        this.configService = configService;
        this.client = client;
    }

    public AiDocRefreshResponse propose(String userId, String workspaceId, String docId) {
        RequirementDoc doc = docService.getVisible(workspaceId, userId, docId);
        String format = doc.getFormat() == null ? "html" : doc.getFormat();
        if (!"markdown".equals(format)) {
            throw AppException.badRequest("AI 修订草稿暂只支持 Markdown 文档，请切换到 Markdown 版本或手动修改");
        }
        AiDocRefreshResponse res = new AiDocRefreshResponse();
        res.setDocId(docId);
        res.setTitle(doc.getTitle());

        AiDocStalenessResponse stale = stalenessService.evaluate(workspaceId, doc);
        res.setStale(stale.isStale());
        if (!stale.isStale()) {
            res.setReason("关联需求与工作项最近没有变化，暂不需要修订");
            return res;
        }

        Parsed parsed = parse(doc.getContent() == null ? "" : doc.getContent());
        res.setPreamble(parsed.preamble);
        if (parsed.blocks.isEmpty()) {
            res.setReason("文档没有可定位的标题章节，请手动补充内容");
            return res;
        }
        if (parsed.blocks.size() > MAX_SECTIONS) {
            throw AppException.badRequest("章节超过 " + MAX_SECTIONS + " 个，先精简再修订");
        }

        AiConfig cfg = configService.resolve(userId, workspaceId);
        AiClient.Reply reply = client.chat(cfg, SYSTEM, buildPrompt(stale, parsed), true);
        res.setUsage(AiUsage.of(reply));
        JsonNode root = parseJson(reply.content);
        if (root == null) {
            throw new AppException(502, "AI 没有返回可用的修订建议，请重试一次");
        }

        List<Update> updates = parseUpdates(root, parsed);
        res.setReason(text(root.path("reason"), "已按最新变更给出 " + updates.size() + " 节修订草稿"));

        Set<Integer> updated = new HashSet<Integer>();
        for (Update u : updates) {
            updated.add(u.id);
        }
        for (Block b : parsed.blocks) {
            AiDocRefreshResponse.Section sec = new AiDocRefreshResponse.Section();
            sec.setId(b.id);
            sec.setLevel(b.level);
            sec.setTitle(b.title);
            sec.setHeading(b.heading);
            sec.setBefore(b.body);
            String after = null;
            for (Update u : updates) {
                if (u.id == b.id) {
                    after = u.content;
                    break;
                }
            }
            sec.setChanged(after != null && !after.equals(b.body));
            sec.setAfter(sec.isChanged() ? after : b.body);
            res.getSections().add(sec);
        }
        return res;
    }

    // ==================== 解析正文 ====================

    static class Parsed {
        String preamble = "";
        List<Block> blocks = new ArrayList<Block>();
    }

    static class Block {
        final int id;
        final int level;
        final String title;
        final String heading;
        String body = "";

        Block(int id, int level, String title, String heading) {
            this.id = id;
            this.level = level;
            this.title = title;
            this.heading = heading;
        }
    }

    static Parsed parse(String content) {
        Parsed p = new Parsed();
        if (content.isEmpty()) {
            return p;
        }
        String[] lines = content.split("\n", -1);
        StringBuilder pre = new StringBuilder();
        Block cur = null;
        StringBuilder body = new StringBuilder();
        int id = 0;
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            Matcher m = MD_HEADING.matcher(line);
            if (m.matches()) {
                if (cur != null) {
                    cur.body = body.toString();
                    p.blocks.add(cur);
                }
                cur = new Block(++id, m.group(1).length(), m.group(2).trim(), line);
                body = new StringBuilder();
                continue;
            }
            if (cur == null) {
                pre.append(line);
                if (i < lines.length - 1) {
                    pre.append('\n');
                }
            } else {
                body.append(line);
                if (i < lines.length - 1) {
                    body.append('\n');
                }
            }
        }
        if (cur != null) {
            cur.body = body.toString();
            p.blocks.add(cur);
        }
        p.preamble = pre.toString();
        return p;
    }

    // ==================== 模型建议 ====================

    static class Update {
        final int id;
        final String content;

        Update(int id, String content) {
            this.id = id;
            this.content = content;
        }
    }

    private List<Update> parseUpdates(JsonNode root, Parsed parsed) {
        List<Update> out = new ArrayList<Update>();
        JsonNode arr = root.path("sections");
        if (!arr.isArray()) {
            return out;
        }
        Set<Integer> seen = new HashSet<Integer>();
        for (JsonNode node : arr) {
            if (out.size() >= MAX_UPDATES) {
                break;
            }
            int id = node.path("id").asInt(-1);
            String content = node.path("content").asText("").trim();
            if (id < 1 || id > parsed.blocks.size() || seen.contains(id) || content.isEmpty()) {
                continue;
            }
            if (content.length() > MAX_NEW_BODY) {
                content = content.substring(0, MAX_NEW_BODY);
            }
            seen.add(id);
            out.add(new Update(id, content));
        }
        return out;
    }

    private String buildPrompt(AiDocStalenessResponse stale, Parsed parsed) {
        StringBuilder sb = new StringBuilder();
        sb.append("变更清单：\n");
        for (AiDocStalenessResponse.Item item : stale.getItems()) {
            sb.append("- [").append(item.getKind()).append("] ").append(item.getTitle());
            if (item.getDetail() != null && !item.getDetail().isEmpty()) {
                sb.append(" —— ").append(item.getDetail());
            }
            sb.append('\n');
        }
        sb.append("\n文档章节（id 是序号，不是标题里的编号）：\n");
        for (Block b : parsed.blocks) {
            sb.append(b.id).append(". H").append(b.level).append(' ').append(b.title).append('\n');
            String excerpt = b.body.trim();
            if (excerpt.length() > EXCERPT_CHARS) {
                excerpt = excerpt.substring(0, EXCERPT_CHARS) + "…";
            }
            if (!excerpt.isEmpty()) {
                sb.append(excerpt).append('\n');
            }
            sb.append('\n');
        }
        sb.append("请只返回需要修改的章节：{\"sections\":[{\"id\":1,\"content\":\"\"}],\"reason\":\"\"}");
        return sb.toString();
    }

    private JsonNode parseJson(String raw) {
        if (raw == null) {
            return null;
        }
        int start = raw.indexOf('{');
        int end = raw.lastIndexOf('}');
        if (start < 0 || end <= start) {
            return null;
        }
        try {
            return om.readTree(raw.substring(start, end + 1));
        } catch (Exception e) {
            return null;
        }
    }

    private static String text(JsonNode node, String fallback) {
        if (node == null || node.isMissingNode() || node.isNull()) {
            return fallback;
        }
        String v = node.asText("").trim();
        return v.isEmpty() ? fallback : v;
    }
}

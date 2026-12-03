package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiTocResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.entity.RequirementDoc;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.HashSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 文档目录重排建议：读标题树 → 让模型给顺序 / 层级 / 合并建议 → 程序按建议整块移动正文。
 *
 * <p>四条硬约束（改之前先读）：
 * <ol>
 *   <li><b>只回预览，不落库。</b>目录与正文都由前端展示，人点「应用移动」后才走原有保存；
 *       保存时服务端自动留历史版本，可一步撤销。</li>
 *   <li><b>只动标题与块的位置，不改写块内文字。</b>模型只返回 id 的排列 / 层级 / 合并关系，
 *       正文按块原样搬运；编号前缀只在原文本身带编号时按新位置重排。</li>
 *   <li><b>模型返回必须自洽。</b>order 必须是全部 id 的一个排列；不合法整单拒绝并提示重试，
 *       不在脏数据上做「尽力而为」的移动。</li>
 *   <li><b>表格 / 在线文档不支持。</b>与查找替换的既有边界一致，直接 400 说明。</li>
 * </ol>
 */
@Service
public class AiDocTocService {

    /** 一次最多分析的章节数：再多标题清单本身就会挤爆提示词 */
    static final int MAX_SECTIONS = 40;
    /** 每节给模型的摘录上限，仅用于判断主题，不用于改写 */
    static final int EXCERPT_CHARS = 100;
    /** 合并建议最多采纳几组，避免模型把整篇压成两节 */
    static final int MAX_MERGES = 3;

    private static final Pattern MD_HEADING = Pattern.compile("^(#{1,6})\\s+(.*)$");
    private static final Pattern NUM_HEAD = Pattern.compile("^\\d+(?:\\.\\d+)*");

    private static final String SYSTEM = "你是中文需求文档的结构编辑，任务只调整章节顺序、层级与合并关系，不改写正文。\n"
            + "硬性要求：\n"
            + "1. 只依据给出的章节标题与摘录判断，不补充文档没有的内容，不发明章节。\n"
            + "2. order 必须是全部 id 的一个排列，一个不漏、不重复；保持原样也合法。\n"
            + "3. levels 只列需要改层级的 id，值 1~4；没有把握就不要列。\n"
            + "4. merges 仅在两节主题重复且合并后更清楚时给出，keep 是被保留的 id，drop 是被并入的 id 列表；最多 3 组。\n"
            + "5. 每次最多调整 8 个章节；没有明确收益就原样返回，不要为了「看起来更整齐」硬改。\n"
            + "6. 只输出 JSON，不要解释文字：{\"order\":[1,2,3],\"levels\":{\"4\":3},"
            + "\"merges\":[{\"keep\":5,\"drop\":[6],\"title\":\"5 风险与依赖\"}],\"reason\":\"一句话理由\"}";

    private final RequirementDocService docService;
    private final AiConfigService configService;
    private final AiClient client;
    private final ObjectMapper om = new ObjectMapper();

    public AiDocTocService(RequirementDocService docService, AiConfigService configService, AiClient client) {
        this.docService = docService;
        this.configService = configService;
        this.client = client;
    }

    public AiTocResponse propose(String userId, String workspaceId, String docId) {
        AiConfig cfg = configService.resolve(userId, workspaceId);
        RequirementDoc doc = docService.getVisible(workspaceId, userId, docId);
        String format = doc.getFormat() == null ? "html" : doc.getFormat();
        boolean markdown = "markdown".equals(format);
        if (!markdown && !"html".equals(format)) {
            throw AppException.badRequest("在线文档与表格暂不支持目录重排，请改用 Markdown 或富文本文档");
        }

        Parsed parsed = markdown
                ? parseMarkdown(doc.getContent() == null ? "" : doc.getContent())
                : parseHtml(doc.getContent() == null ? "" : doc.getContent());
        if (parsed.blocks.size() < 2) {
            throw AppException.badRequest("标题太少，没有可调整的目录");
        }
        if (parsed.blocks.size() > MAX_SECTIONS) {
            throw AppException.badRequest("章节超过 " + MAX_SECTIONS + " 个，先精简再重排");
        }

        AiClient.Reply reply = client.chat(cfg, SYSTEM, buildPrompt(doc, parsed), true);
        Plan plan = parsePlan(reply.content, parsed.blocks.size());

        AiTocResponse res = new AiTocResponse();
        res.setDocId(docId);
        res.setTitle(doc.getTitle());
        res.setFormat(format);
        res.setUsage(AiUsage.of(reply));
        for (Block b : parsed.blocks) {
            res.getBefore().add(section(b, ""));
        }

        Applied applied = apply(parsed, plan);
        for (Block b : applied.kept) {
            res.getAfter().add(section(b, applied.notes.get(b.id)));
        }
        for (String[] op : applied.ops) {
            AiTocResponse.Op o = new AiTocResponse.Op();
            o.setKind(op[0]);
            o.setTitle(op[1]);
            o.setDetail(op[2]);
            res.getOps().add(o);
        }
        /* 没有调整就原样回原文，避免 jsoup 序列化带来的空白差异被当成修改 */
        res.setContent(applied.ops.isEmpty() ? parsed.original : rebuild(parsed, applied.kept));
        return res;
    }

    // ==================== 解析正文 ====================

    static class Parsed {
        String original;
        String preamble = "";
        String format;
        List<Block> blocks = new ArrayList<Block>();
    }

    static class Block {
        final int id;
        final int originalIndex;
        final int originalLevel;
        int level;
        String title;
        /** 正文（不含本节标题） */
        StringBuilder body = new StringBuilder();
        /** 富文本标题节点；Markdown 为 null */
        Element headingEl;

        Block(int id, int level, String title, int originalIndex) {
            this.id = id;
            this.level = level;
            this.originalLevel = level;
            this.title = title;
            this.originalIndex = originalIndex;
        }
    }

    private static boolean isHeading(Element el) {
        return el.tagName().matches("h[1-6]");
    }

    static Parsed parseHtml(String content) {
        Parsed p = new Parsed();
        p.original = content;
        p.format = "html";
        if (content.trim().isEmpty()) {
            return p;
        }
        Document dom = Jsoup.parseBodyFragment(content);
        StringBuilder pre = new StringBuilder();
        Block cur = null;
        int id = 0;
        for (Node n : dom.body().childNodes()) {
            if (n instanceof Element && isHeading((Element) n)) {
                Element el = (Element) n;
                cur = new Block(++id, levelOf(el), el.text().trim(), id - 1);
                cur.headingEl = el;
                p.blocks.add(cur);
                continue;
            }
            if (cur == null) {
                pre.append(n.outerHtml());
            } else {
                cur.body.append(n.outerHtml());
            }
        }
        p.preamble = pre.toString();
        return p;
    }

    static Parsed parseMarkdown(String content) {
        Parsed p = new Parsed();
        p.original = content;
        p.format = "markdown";
        StringBuilder pre = new StringBuilder();
        Block cur = null;
        int id = 0;
        String[] lines = content.split("\n", -1);
        for (String line : lines) {
            Matcher m = MD_HEADING.matcher(line);
            if (m.matches()) {
                cur = new Block(++id, m.group(1).length(), m.group(2).trim(), id - 1);
                p.blocks.add(cur);
                continue;
            }
            if (cur == null) {
                pre.append(line).append('\n');
            } else {
                cur.body.append(line).append('\n');
            }
        }
        p.preamble = pre.toString();
        return p;
    }

    private static int levelOf(Element el) {
        return el.tagName().charAt(1) - '0';
    }

    // ==================== 模型建议 ====================

    static class Plan {
        List<Integer> order = new ArrayList<Integer>();
        Map<Integer, Integer> levels = new HashMap<Integer, Integer>();
        List<Merge> merges = new ArrayList<Merge>();
    }

    static class Merge {
        int keep;
        List<Integer> drop = new ArrayList<Integer>();
        String title = "";
    }

    private String buildPrompt(RequirementDoc doc, Parsed parsed) {
        StringBuilder sb = new StringBuilder();
        sb.append("文档：").append(doc.getTitle() == null ? "未命名文档" : doc.getTitle())
                .append("（类型 ").append(doc.getDocType() == null ? "other" : doc.getDocType())
                .append("，共 ").append(parsed.blocks.size()).append(" 节）\n");
        sb.append("编号说明：下面的序号是 id，不是正文里的章节号；请按 id 返回。\n");
        for (Block b : parsed.blocks) {
            sb.append(b.id).append(". H").append(b.level).append(' ').append(b.title);
            String excerpt = excerpt(b, parsed.format);
            if (!excerpt.isEmpty()) {
                sb.append("｜摘录：").append(excerpt);
            }
            sb.append('\n');
        }
        sb.append("\n请输出目录重排建议。没有把握就原样返回 order。只输出 JSON。");
        return sb.toString();
    }

    private static String excerpt(Block b, String format) {
        String text = "html".equals(format)
                ? Jsoup.parseBodyFragment(b.body.toString()).text()
                : b.body.toString().replaceAll("[#>*_`\\[\\]()~-]", " ");
        text = text.replaceAll("\\s+", " ").trim();
        if (text.length() <= EXCERPT_CHARS) {
            return text;
        }
        return text.substring(0, EXCERPT_CHARS) + "…";
    }

    private Plan parsePlan(String raw, int n) {
        String json = extractJson(raw);
        if (json == null) {
            throw new AppException(502, "AI 没有返回可用的目录建议，请重试一次");
        }
        JsonNode root;
        try {
            root = om.readTree(json);
        } catch (Exception e) {
            throw new AppException(502, "AI 返回的目录建议格式不正确，请重试一次");
        }
        Plan plan = new Plan();

        JsonNode arr = root.path("order");
        if (arr.isArray()) {
            for (JsonNode x : arr) {
                if (x.canConvertToInt()) {
                    plan.order.add(x.asInt());
                }
            }
        }
        if (plan.order.isEmpty()) {
            for (int i = 1; i <= n; i++) {
                plan.order.add(i);
            }
        } else {
            if (plan.order.size() != n) {
                throw new AppException(502, "AI 返回的目录顺序不完整，请重试一次");
            }
            boolean[] seen = new boolean[n + 1];
            for (Integer id : plan.order) {
                if (id == null || id < 1 || id > n || seen[id]) {
                    throw new AppException(502, "AI 返回的目录顺序不完整，请重试一次");
                }
                seen[id] = true;
            }
        }

        JsonNode lv = root.path("levels");
        if (lv.isObject()) {
            Iterator<Map.Entry<String, JsonNode>> it = lv.fields();
            while (it.hasNext()) {
                Map.Entry<String, JsonNode> e = it.next();
                int id;
                try {
                    id = Integer.parseInt(e.getKey().trim());
                } catch (NumberFormatException ignored) {
                    continue;
                }
                int level = e.getValue().asInt(-1);
                if (id >= 1 && id <= n && level >= 1 && level <= 4) {
                    plan.levels.put(id, level);
                }
            }
        }

        JsonNode mg = root.path("merges");
        if (mg.isArray()) {
            Set<Integer> dropped = new HashSet<Integer>();
            for (JsonNode node : mg) {
                if (plan.merges.size() >= MAX_MERGES) {
                    break;
                }
                Merge merge = new Merge();
                merge.keep = node.path("keep").asInt(-1);
                JsonNode drops = node.path("drop");
                if (drops.isArray()) {
                    for (JsonNode d : drops) {
                        if (d.canConvertToInt()) {
                            merge.drop.add(d.asInt());
                        }
                    }
                }
                if (merge.keep < 1 || merge.keep > n || merge.drop.isEmpty()) {
                    continue;
                }
                boolean ok = true;
                for (Integer d : merge.drop) {
                    if (d == null || d < 1 || d > n || d == merge.keep || dropped.contains(d)
                            || dropped.contains(merge.keep)) {
                        ok = false;
                        break;
                    }
                }
                if (!ok) {
                    continue;
                }
                merge.title = node.path("title").asText("").trim();
                if (merge.title.length() > 60) {
                    merge.title = merge.title.substring(0, 60);
                }
                dropped.addAll(merge.drop);
                dropped.add(merge.keep);
                plan.merges.add(merge);
            }
        }
        return plan;
    }

    private static String extractJson(String raw) {
        if (raw == null) {
            return null;
        }
        int start = raw.indexOf('{');
        int end = raw.lastIndexOf('}');
        if (start < 0 || end <= start) {
            return null;
        }
        return raw.substring(start, end + 1);
    }

    // ==================== 应用建议 ====================

    static class Applied {
        List<Block> kept = new ArrayList<Block>();
        Map<Integer, String> notes = new HashMap<Integer, String>();
        /** [kind, title, detail] */
        List<String[]> ops = new ArrayList<String[]>();
    }

    private Applied apply(Parsed parsed, Plan plan) {
        Applied applied = new Applied();
        Map<Integer, Block> byId = new LinkedHashMap<Integer, Block>();
        for (Block b : parsed.blocks) {
            byId.put(b.id, b);
        }

        Set<Integer> removed = new HashSet<Integer>();
        for (Merge merge : plan.merges) {
            Block keep = byId.get(merge.keep);
            if (keep == null) {
                continue;
            }
            List<Integer> drops = new ArrayList<Integer>(merge.drop);
            Collections.sort(drops, new Comparator<Integer>() {
                @Override
                public int compare(Integer a, Integer b) {
                    Block x = byId.get(a);
                    Block y = byId.get(b);
                    return Integer.compare(x == null ? 0 : x.originalIndex, y == null ? 0 : y.originalIndex);
                }
            });
            List<String> titles = new ArrayList<String>();
            for (Integer d : drops) {
                Block drop = byId.get(d);
                if (drop == null) {
                    continue;
                }
                keep.body.append(drop.body);
                removed.add(drop.id);
                titles.add("「" + drop.title + "」");
            }
            if (!merge.title.isEmpty()) {
                keep.title = merge.title;
            }
            String detail = "合并 " + join(titles) + " → 「" + keep.title + "」";
            applied.ops.add(new String[]{"merge", keep.title, detail});
            applied.notes.put(keep.id, "合并 " + titles.size() + " 节");
        }

        for (Integer id : plan.order) {
            Block b = byId.get(id);
            if (b == null || removed.contains(id)) {
                continue;
            }
            Integer level = plan.levels.get(id);
            if (level != null && level != b.level) {
                String detail = "「" + b.title + "」由 H" + b.level + " 调整为 H" + level;
                b.level = level;
                applied.ops.add(new String[]{"level", b.title, detail});
                String note = level > b.originalLevel ? "降为子节" : "升为上级";
                String prev = applied.notes.get(b.id);
                applied.notes.put(b.id, prev == null ? note : prev + " · " + note);
            }
            applied.kept.add(b);
        }

        renumberIfNeeded(applied.kept);

        /* 位置变化放在层级之后统计，文案用重排后的标题 */
        String afterTitle = null;
        for (int i = 0; i < applied.kept.size(); i++) {
            Block b = applied.kept.get(i);
            if (b.originalIndex != i) {
                String detail = afterTitle == null
                        ? "「" + b.title + "」整块移到最前"
                        : "「" + b.title + "」整块移到「" + afterTitle + "」之后";
                applied.ops.add(new String[]{"move", b.title, detail});
                String note = "自 " + (b.originalIndex + 1) + " 移入";
                String prev = applied.notes.get(b.id);
                applied.notes.put(b.id, prev == null ? note : prev + " · " + note);
            }
            afterTitle = b.title;
        }
        return applied;
    }

    private static String join(List<String> parts) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.size(); i++) {
            if (i > 0) {
                sb.append("、");
            }
            sb.append(parts.get(i));
        }
        return sb.toString();
    }

    /**
     * 原文标题本身带编号时，按新位置重排编号；标题里没有编号就一个字都不改。
     * 父级编号取自最近一个上级章节，避免只重排一半。
     */
    private static void renumberIfNeeded(List<Block> kept) {
        int minLevel = 9;
        for (Block b : kept) {
            minLevel = Math.min(minLevel, b.level);
        }
        int topCount = 0;
        int numbered = 0;
        for (Block b : kept) {
            if (b.level == minLevel) {
                topCount++;
                if (NUM_HEAD.matcher(b.title).find()) {
                    numbered++;
                }
            }
        }
        if (topCount < 2 || numbered != topCount) {
            return;
        }
        int[] counters = new int[7];
        for (Block b : kept) {
            if (b.level < minLevel) {
                continue;
            }
            counters[b.level]++;
            for (int l = b.level + 1; l <= 6; l++) {
                counters[l] = 0;
            }
            StringBuilder num = new StringBuilder();
            boolean valid = true;
            for (int l = minLevel; l <= b.level; l++) {
                if (counters[l] <= 0) {
                    valid = false;
                    break;
                }
                if (num.length() > 0) {
                    num.append('.');
                }
                num.append(counters[l]);
            }
            if (!valid) {
                continue;
            }
            if (NUM_HEAD.matcher(b.title).find()) {
                b.title = b.title.replaceFirst("^\\d+(?:\\.\\d+)*", num.toString());
            }
        }
    }

    // ==================== 重建正文 ====================

    private static String rebuild(Parsed parsed, List<Block> kept) {
        StringBuilder out = new StringBuilder(parsed.preamble == null ? "" : parsed.preamble);
        for (Block b : kept) {
            if ("markdown".equals(parsed.format)) {
                out.append(repeat('#', b.level)).append(' ').append(b.title).append('\n');
                out.append(b.body);
                if (b.body.length() > 0 && b.body.charAt(b.body.length() - 1) != '\n') {
                    out.append('\n');
                }
            } else {
                if (b.headingEl != null) {
                    if (b.level != b.originalLevel) {
                        b.headingEl.tagName("h" + b.level);
                    }
                    /* 标题没改就保留原节点（锚点、id、内联样式都不动） */
                    if (!b.title.equals(b.headingEl.text().trim())) {
                        b.headingEl.text(b.title);
                    }
                    out.append(b.headingEl.outerHtml());
                }
                out.append(b.body);
            }
        }
        return out.toString();
    }

    private static String repeat(char c, int n) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < n; i++) {
            sb.append(c);
        }
        return sb.toString();
    }

    private static AiTocResponse.Section section(Block b, String note) {
        AiTocResponse.Section s = new AiTocResponse.Section();
        s.setId(String.valueOf(b.id));
        s.setLevel(b.level);
        s.setTitle(b.title);
        s.setNote(note == null ? "" : note);
        return s;
    }
}

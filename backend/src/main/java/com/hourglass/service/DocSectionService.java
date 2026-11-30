package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.Ids;
import com.hourglass.entity.DocSection;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.mapper.DocSectionMapper;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 文档章节索引：保存 / 复制 / 恢复时按当前正文重建，AI 摘要分块与问答检索读这里。
 *
 * <p>抽取口径与阅读大纲（{@link DocHeadings}）保持一致：
 * <ul>
 *   <li>html：h1–h6 分节，标题之前的正文并入第一节；</li>
 *   <li>markdown：ATX 与 Setext 标题，跳过围栏代码块；</li>
 *   <li>univer：快照只有 dataStream、没有标题样式，整篇作为一节（标题用文档标题），摘要按字数分块；</li>
 *   <li>sheet：按工作表名分节，逐行拼接单元格显示值。</li>
 * </ul>
 *
 * <p>重建失败不能拖垮保存：调用方走 {@link #rebuildQuietly}，错误只记日志；
 * 索引缺失时摘要/问答会按需重建一次。
 */
@Service
public class DocSectionService {

    private static final Logger log = LoggerFactory.getLogger(DocSectionService.class);

    /** 单节文本上限：mediumtext 足够大，这里只防异常长文本把提示词与内存撑爆 */
    static final int MAX_SECTION_CHARS = 50000;
    /** 表格单元格最多读取量：与 20 万单元格上限相比，只取前若干行做索引 */
    private static final int MAX_SHEET_CELLS = 20000;

    private static final Pattern HTML_HEADING =
            Pattern.compile("<h([1-6])\\b[^>]*>(.*?)</h\\1>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern TAG = Pattern.compile("<[^>]+>");
    private static final Pattern ATX = Pattern.compile("^ {0,3}(#{1,6})[ \\t]+(.*?)[ \\t]*#*[ \\t]*$");
    private static final Pattern SETEXT = Pattern.compile("^ {0,3}(=+|-+)[ \\t]*$");
    private static final Pattern ENTITY = Pattern.compile("&(#x?[0-9a-fA-F]+|\\w+);");

    private final DocSectionMapper mapper;
    private final ObjectMapper om = new ObjectMapper();

    public DocSectionService(DocSectionMapper mapper) {
        this.mapper = mapper;
    }

    /** 保存类操作调用：失败只记日志，文档本身照常保存 */
    public void rebuildQuietly(RequirementDoc doc) {
        try {
            rebuild(doc);
        } catch (Exception e) {
            log.warn("文档章节索引重建失败：{}", doc == null ? "-" : doc.getId(), e);
        }
    }

    /** 事务内重建：先删后插；正文为空时只清空索引，不落空行 */
    @Transactional
    public void rebuild(RequirementDoc doc) {
        if (doc == null || doc.getId() == null || doc.getWorkspaceId() == null) {
            return;
        }
        List<DocSection> old = mapper.listByDoc(doc.getWorkspaceId(), doc.getId());
        /* 先抽取再删旧行：抽取异常时保留原索引，避免「删了没插回去」留下空索引 */
        List<DocSection> rows = build(doc, old);
        mapper.deleteByDoc(doc.getWorkspaceId(), doc.getId());
        for (DocSection row : rows) {
            mapper.insert(row);
        }
    }

    public List<DocSection> list(String workspaceId, String docId) {
        return mapper.listByDoc(workspaceId, docId);
    }

    /** 检索 top-k 章节；关键词 1 字时退化为 LIKE（与全局搜索同口径） */
    public List<DocSection> search(String workspaceId, String docId, String keyword, int limit) {
        String kw = keyword == null ? "" : keyword.trim();
        if (kw.isEmpty()) {
            return Collections.emptyList();
        }
        int safe = Math.max(1, Math.min(limit, 20));
        List<DocSection> rows = kw.length() < 2
                ? mapper.searchLike(workspaceId, docId, kw, safe)
                : mapper.search(workspaceId, docId, kw, safe);
        if (rows.isEmpty() && kw.length() >= 2) {
            /* ngram 对短词 / 生僻组合可能无命中，退一次 LIKE，避免明明写了却搜不到 */
            rows = mapper.searchLike(workspaceId, docId, kw, safe);
        }
        return rows;
    }

    /**
     * 按文档当前正文抽取章节（不做 IO，便于单测）。
     * old 用于沿用旧 slug：同一标题再次出现时保留原锚点，避免标题不变、保存后引用失效。
     */
    List<DocSection> build(RequirementDoc doc, List<DocSection> old) {
        List<Draft> drafts = extract(doc);
        Map<String, Deque<String>> reusable = new HashMap<String, Deque<String>>();
        if (old != null) {
            for (DocSection s : old) {
                String key = s.getHeading() + "\n" + s.getLevel();
                Deque<String> q = reusable.get(key);
                if (q == null) {
                    q = new ArrayDeque<String>();
                    reusable.put(key, q);
                }
                q.add(s.getSlug());
            }
        }
        List<DocSection> out = new ArrayList<DocSection>();
        Map<String, Boolean> used = new LinkedHashMap<String, Boolean>();
        int order = 1;
        for (Draft d : drafts) {
            String heading = d.heading == null || d.heading.trim().isEmpty() ? doc.getTitle() : d.heading.trim();
            Deque<String> q = reusable.get(heading + "\n" + d.level);
            String slug = q == null ? "" : q.poll();
            if (slug == null || slug.isEmpty() || used.containsKey(slug)) {
                slug = "s" + order;
                while (used.containsKey(slug)) {
                    slug = slug + "x";
                }
            }
            used.put(slug, Boolean.TRUE);
            String text = cut(d.text, MAX_SECTION_CHARS);
            DocSection row = new DocSection();
            row.setId(Ids.gen("DS"));
            row.setWorkspaceId(doc.getWorkspaceId());
            row.setDocId(doc.getId());
            row.setSlug(slug);
            row.setHeading(cut(heading, 200));
            row.setLevel(Math.max(1, Math.min(6, d.level)));
            row.setSortOrder(order++);
            row.setText(text);
            row.setContentHash(hash(heading + "\n" + text));
            out.add(row);
        }
        return out;
    }

    /** 抽取为草稿（heading / level / text），空正文返回空列表 */
    List<Draft> extract(RequirementDoc doc) {
        if (doc == null) {
            return Collections.emptyList();
        }
        String format = doc.getFormat() == null ? "html" : doc.getFormat();
        if ("markdown".equals(format)) {
            return markdown(doc.getContent(), doc.getTitle());
        }
        if ("univer".equals(format)) {
            List<Draft> out = new ArrayList<Draft>();
            String text = AiReqDocService.docText(doc);
            if (!text.trim().isEmpty()) {
                out.add(new Draft(firstNonEmpty(doc.getTitle(), "正文"), 1, text));
            }
            return out;
        }
        if ("sheet".equals(format)) {
            return sheet(doc.getSheetContent());
        }
        return html(doc.getContent(), doc.getTitle());
    }

    private List<Draft> html(String html, String docTitle) {
        if (html == null || html.trim().isEmpty()) {
            return Collections.emptyList();
        }
        List<Draft> out = new ArrayList<Draft>();
        Matcher m = HTML_HEADING.matcher(html);
        int cursor = 0;
        String preamble = "";
        boolean first = true;
        while (m.find()) {
            String body = html.substring(cursor, m.start());
            if (first) {
                preamble = AiReqDocService.htmlToText(body);
                first = false;
            } else {
                appendBody(out, body);
            }
            String heading = cleanHtml(m.group(2));
            if (heading.isEmpty()) {
                heading = "未命名小节";
            }
            out.add(new Draft(heading, Integer.parseInt(m.group(1)), ""));
            cursor = m.end();
        }
        if (out.isEmpty()) {
            String text = AiReqDocService.htmlToText(html);
            if (!text.trim().isEmpty()) {
                out.add(new Draft(firstNonEmpty(docTitle, "正文"), 1, text));
            }
            return out;
        }
        appendBody(out, html.substring(cursor));
        if (!preamble.isEmpty()) {
            out.get(0).text = preamble + (out.get(0).text.isEmpty() ? "" : "\n\n" + out.get(0).text);
        }
        return out;
    }

    private void appendBody(List<Draft> out, String html) {
        if (out.isEmpty()) {
            return;
        }
        String text = AiReqDocService.htmlToText(html);
        if (text.isEmpty()) {
            return;
        }
        Draft last = out.get(out.size() - 1);
        last.text = last.text.isEmpty() ? text : last.text + "\n\n" + text;
    }

    private List<Draft> markdown(String md, String docTitle) {
        if (md == null || md.trim().isEmpty()) {
            return Collections.emptyList();
        }
        String[] lines = md.split("\n", -1);
        List<Draft> out = new ArrayList<Draft>();
        List<Integer> headingLine = new ArrayList<Integer>();
        List<Integer> headingEnd = new ArrayList<Integer>();
        List<String> headingText = new ArrayList<String>();
        List<Integer> headingLevel = new ArrayList<Integer>();
        boolean inFence = false;
        String prev = null;
        int prevIndex = -1;
        for (int i = 0; i < lines.length; i++) {
            String line = stripCr(lines[i]);
            String fence = line.trim();
            if (fence.startsWith("```") || fence.startsWith("~~~")) {
                inFence = !inFence;
                prev = null;
                prevIndex = -1;
                continue;
            }
            if (inFence) {
                continue;
            }
            Matcher atx = ATX.matcher(line);
            if (atx.matches()) {
                String text = cleanText(atx.group(2));
                if (!text.isEmpty()) {
                    headingLine.add(i);
                    headingEnd.add(i);
                    headingText.add(text);
                    headingLevel.add(atx.group(1).length());
                }
                prev = null;
                prevIndex = -1;
                continue;
            }
            Matcher setext = SETEXT.matcher(line);
            if (setext.matches() && prev != null && prevIndex >= 0) {
                headingLine.add(prevIndex);
                headingEnd.add(i);
                headingText.add(cleanText(prev));
                headingLevel.add(setext.group(1).startsWith("=") ? 1 : 2);
                prev = null;
                prevIndex = -1;
                continue;
            }
            String trimmed = line.trim();
            prev = trimmed.isEmpty() ? null : trimmed;
            prevIndex = trimmed.isEmpty() ? -1 : i;
        }
        if (headingLine.isEmpty()) {
            String text = md.trim();
            if (!text.isEmpty()) {
                out.add(new Draft(firstNonEmpty(docTitle, "正文"), 1, text));
            }
            return out;
        }
        int firstHeading = headingLine.get(0);
        String preamble = firstHeading > 0 ? joinLines(lines, 0, firstHeading - 1).trim() : "";
        for (int i = 0; i < headingLine.size(); i++) {
            int bodyStart = headingEnd.get(i) + 1;
            int bodyEnd = i + 1 < headingLine.size() ? headingLine.get(i + 1) - 1 : lines.length - 1;
            String body = bodyEnd >= bodyStart ? joinLines(lines, bodyStart, bodyEnd).trim() : "";
            out.add(new Draft(headingText.get(i), headingLevel.get(i), body));
        }
        if (!preamble.isEmpty()) {
            Draft d = out.get(0);
            d.text = preamble + (d.text.isEmpty() ? "" : "\n\n" + d.text);
        }
        return out;
    }

    private List<Draft> sheet(String sheetContent) {
        if (sheetContent == null || sheetContent.trim().isEmpty()) {
            return Collections.emptyList();
        }
        List<Draft> out = new ArrayList<Draft>();
        try {
            JsonNode root = om.readTree(sheetContent);
            JsonNode sheets = root.path("sheets");
            if (!sheets.isArray()) {
                return Collections.emptyList();
            }
            int index = 1;
            for (JsonNode sheet : sheets) {
                String name = sheet.path("name").asText("");
                if (name.trim().isEmpty()) {
                    name = "工作表 " + index;
                }
                StringBuilder text = new StringBuilder();
                JsonNode cellData = sheet.path("cellData");
                if (cellData.isObject()) {
                    List<String> rowKeys = new ArrayList<String>();
                    java.util.Iterator<String> it = cellData.fieldNames();
                    while (it.hasNext()) {
                        rowKeys.add(it.next());
                    }
                    Collections.sort(rowKeys, new java.util.Comparator<String>() {
                        @Override
                        public int compare(String a, String b) {
                            try {
                                return Integer.compare(Integer.parseInt(a), Integer.parseInt(b));
                            } catch (NumberFormatException e) {
                                return a.compareTo(b);
                            }
                        }
                    });
                    int cells = 0;
                    for (String rowKey : rowKeys) {
                        JsonNode row = cellData.get(rowKey);
                        if (!row.isObject()) {
                            continue;
                        }
                        List<String> colKeys = new ArrayList<String>();
                        java.util.Iterator<String> cit = row.fieldNames();
                        while (cit.hasNext()) {
                            colKeys.add(cit.next());
                        }
                        Collections.sort(colKeys, new java.util.Comparator<String>() {
                            @Override
                            public int compare(String a, String b) {
                                try {
                                    return Integer.compare(Integer.parseInt(a), Integer.parseInt(b));
                                } catch (NumberFormatException e) {
                                    return a.compareTo(b);
                                }
                            }
                        });
                        StringBuilder line = new StringBuilder();
                        for (String colKey : colKeys) {
                            JsonNode cell = row.get(colKey);
                            String v = cell.isObject() ? cell.path("v").asText("") : cell.asText("");
                            if (!v.trim().isEmpty()) {
                                if (line.length() > 0) {
                                    line.append(" | ");
                                }
                                line.append(v.replaceAll("\\s+", " ").trim());
                            }
                            if (++cells >= MAX_SHEET_CELLS) {
                                break;
                            }
                        }
                        if (line.length() > 0) {
                            if (text.length() > 0) {
                                text.append('\n');
                            }
                            text.append(line);
                        }
                        if (cells >= MAX_SHEET_CELLS) {
                            break;
                        }
                    }
                }
                if (text.length() > 0) {
                    out.add(new Draft(name, 1, text.toString()));
                }
                index++;
            }
        } catch (Exception e) {
            log.warn("表格章节抽取失败", e);
            return Collections.emptyList();
        }
        return out;
    }

    private static String joinLines(String[] lines, int from, int to) {
        StringBuilder sb = new StringBuilder();
        for (int i = Math.max(0, from); i <= to && i < lines.length; i++) {
            if (sb.length() > 0) {
                sb.append('\n');
            }
            sb.append(stripCr(lines[i]));
        }
        return sb.toString();
    }

    private static String stripCr(String s) {
        return s != null && s.endsWith("\r") ? s.substring(0, s.length() - 1) : (s == null ? "" : s);
    }

    private static String cleanHtml(String html) {
        String text = TAG.matcher(html == null ? "" : html).replaceAll("");
        Matcher m = ENTITY.matcher(text);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            m.appendReplacement(sb, Matcher.quoteReplacement(decodeEntity(m.group(1))));
        }
        m.appendTail(sb);
        return sb.toString().replace('\u00A0', ' ').replaceAll("\\s+", " ").trim();
    }

    private static String cleanText(String text) {
        return text == null ? "" : text.replace('\u00A0', ' ').replaceAll("\\s+", " ").trim();
    }

    private static String decodeEntity(String entity) {
        try {
            if (entity.startsWith("#x") || entity.startsWith("#X")) {
                return String.valueOf((char) Integer.parseInt(entity.substring(2), 16));
            }
            if (entity.startsWith("#")) {
                return String.valueOf((char) Integer.parseInt(entity.substring(1)));
            }
        } catch (Exception ignored) {
            return "&" + entity + ";";
        }
        if ("amp".equals(entity)) return "&";
        if ("lt".equals(entity)) return "<";
        if ("gt".equals(entity)) return ">";
        if ("quot".equals(entity)) return "\"";
        if ("apos".equals(entity)) return "'";
        if ("nbsp".equals(entity)) return " ";
        return "&" + entity + ";";
    }

    private static String firstNonEmpty(String a, String b) {
        return a == null || a.trim().isEmpty() ? b : a.trim();
    }

    private static String cut(String s, int max) {
        if (s == null) {
            return "";
        }
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static String hash(String s) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] bytes = md.digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 16; i++) {
                sb.append(String.format("%02x", bytes[i]));
            }
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(s.hashCode());
        }
    }

    /** 抽取草稿：heading 为空时用文档标题 */
    static final class Draft {
        String heading;
        int level;
        String text;

        Draft(String heading, int level, String text) {
            this.heading = heading;
            this.level = level;
            this.text = text == null ? "" : text;
        }
    }
}

package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.hourglass.entity.RequirementDocHistory;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 历史快照的「相对上一版」变更摘要：快照落库时一次算好，JSON 存 requirement_doc_history.summary。
 * 口径与前端对比（text-diff.js）保持一致：
 *   同格式按 docLines 逐行对比（Markdown 原行 / 富文本块 / Univer 段落 / 表格行）；
 *   跨格式统一摊平成纯文本行，排版记号不同不算改动；
 *   连续删除与新增按顺序配对，相似度 >= 0.24 记为「修改」，否则分别记删除与新增。
 * 摘要只用于列表与阅读态摘要条展示，任何解析/计算失败都降级返回 null，绝不影响保存主链路。
 */
public final class DocHistorySummary {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final int MAX_LINES = 2000;
    private static final long DIFF_MAX_CELLS = 1000000L;
    private static final long TOKEN_MAX_CELLS = 360000L;
    private static final double SIMILARITY_THRESHOLD = 0.24d;
    private static final Pattern TOKEN_RE =
            Pattern.compile("[\\u3400-\\u9FFF\\uF900-\\uFAFF]|[A-Za-z0-9]+|\\s+|[^\\s]");
    private static final Set<String> DOM_BLOCK_TAGS = new HashSet<String>(Arrays.asList(
            "P", "DIV", "LI", "TR", "TABLE", "UL", "OL", "BLOCKQUOTE", "PRE",
            "H1", "H2", "H3", "H4", "H5", "H6", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER"));

    private DocHistorySummary() {
    }

    /**
     * 构造新快照相对上一版快照的摘要 JSON。
     * prev == null 表示没有上一版：{"initial":true}。
     * 其余字段只在有差异时出现：title{old,new} / body{add,mod,del} / visibility{old,new} /
     * published{old,new}；reason 为调用方给的附加标记（如恢复前留档 restore）。
     */
    public static String build(RequirementDocHistory prev, String title, String content,
                               String sheetContent, String format, String visibility,
                               Boolean published, String reason) {
        try {
            ObjectNode root = JSON.createObjectNode();
            if (prev == null) {
                root.put("initial", true);
                return JSON.writeValueAsString(root);
            }
            if (reason != null) {
                root.put("reason", reason);
            }
            String oldTitle = prev.getTitle() == null ? "" : prev.getTitle();
            String newTitle = title == null ? "" : title;
            if (!oldTitle.equals(newTitle)) {
                ObjectNode t = root.putObject("title");
                t.put("old", oldTitle);
                t.put("new", newTitle);
            }
            String oldFormat = normalizeFormat(prev.getFormat());
            String newFormat = normalizeFormat(format);
            boolean sameBody = oldFormat.equals(newFormat)
                    && Objects.equals(prev.getContent(), content)
                    && Objects.equals(prev.getSheetContent(), sheetContent);
            if (!sameBody) {
                try {
                    List<String> a;
                    List<String> b;
                    if (oldFormat.equals(newFormat)) {
                        a = docLines(oldFormat, prev.getContent(), prev.getSheetContent());
                        b = docLines(newFormat, content, sheetContent);
                    } else {
                        a = plainLines(oldFormat, prev.getContent(), prev.getSheetContent());
                        b = plainLines(newFormat, content, sheetContent);
                    }
                    int[] counts = diffCounts(a, b);
                    if (counts[0] + counts[1] + counts[2] > 0) {
                        ObjectNode body = root.putObject("body");
                        body.put("add", counts[0]);
                        body.put("mod", counts[1]);
                        body.put("del", counts[2]);
                    }
                } catch (Exception ignored) {
                    /* 脏正文只影响正文计数，标题/属性差异仍保留 */
                }
            }
            String oldVis = trim(prev.getVisibility());
            String newVis = trim(visibility);
            if (oldVis != null && newVis != null && !oldVis.equals(newVis)) {
                ObjectNode v = root.putObject("visibility");
                v.put("old", oldVis);
                v.put("new", newVis);
            }
            Boolean oldPub = prev.getPublished();
            if (oldPub != null && published != null && !oldPub.equals(published)) {
                ObjectNode p = root.putObject("published");
                p.put("old", oldPub);
                p.put("new", published);
            }
            return JSON.writeValueAsString(root);
        } catch (Exception e) {
            return null;
        }
    }

    private static String normalizeFormat(String format) {
        String f = trim(format);
        return f == null ? "html" : f;
    }

    private static String trim(String value) {
        if (value == null) {
            return null;
        }
        String v = value.trim();
        return v.isEmpty() ? null : v;
    }

    private static String[] splitLinesArr(String text) {
        String s = text == null ? "" : text;
        s = s.replace("\r\n", "\n").replace('\r', '\n');
        return s.split("\n", -1);
    }

    private static List<String> splitLinesList(String text) {
        return new ArrayList<String>(Arrays.asList(splitLinesArr(text)));
    }

    private static String normalizeLine(String line) {
        if (line == null) {
            return "";
        }
        return line.replaceAll("\\s+", " ").trim();
    }

    private static List<String> filterNonBlank(List<String> lines) {
        List<String> out = new ArrayList<String>();
        for (String line : lines) {
            if (!normalizeLine(line).isEmpty()) {
                out.add(line);
            }
        }
        return out;
    }

    private static String join(List<String> parts, String sep) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.size(); i++) {
            if (i > 0) {
                sb.append(sep);
            }
            sb.append(parts.get(i));
        }
        return sb.toString();
    }

    /* ---------------- 正文行抽取（与前端 docLines / plainLines 对齐） ---------------- */

    static List<String> docLines(String format, String content, String sheetContent) {
        if ("markdown".equals(format)) {
            return filterNonBlank(splitLinesList(content));
        }
        if ("univer".equals(format)) {
            return filterNonBlank(splitLinesList(univerText(content)));
        }
        if ("sheet".equals(format)) {
            String raw = sheetContent != null ? sheetContent : content;
            return filterNonBlank(splitLinesList(sheetText(raw)));
        }
        return htmlToLines(content == null ? "" : content, false);
    }

    static List<String> plainLines(String format, String content, String sheetContent) {
        if ("markdown".equals(format)) {
            return markdownToPlainLines(content);
        }
        if ("univer".equals(format)) {
            return plainTextLines(univerText(content));
        }
        if ("sheet".equals(format)) {
            String raw = sheetContent != null ? sheetContent : content;
            return plainTextLines(sheetText(raw).replace("\t", " | "));
        }
        return htmlToLines(content == null ? "" : content, true);
    }

    private static List<String> plainTextLines(String text) {
        List<String> out = new ArrayList<String>();
        for (String line : splitLinesArr(text)) {
            String v = normalizeLine(line);
            if (!v.isEmpty()) {
                out.add(v);
            }
        }
        return out;
    }

    /** Markdown → 纯文本行：去标题 / 列表 / 引用记号，展开行内强调与链接（frontend text-diff.js 同口径） */
    static List<String> markdownToPlainLines(String md) {
        List<String> out = new ArrayList<String>();
        String[] lines = splitLinesArr(md);
        boolean inFence = false;
        for (String line : lines) {
            String raw = line.replaceAll("\\s+$", "");
            if (raw.matches("^\\s*(```|~~~).*")) {
                inFence = !inFence;
                continue;
            }
            if (inFence) {
                String code = normalizeLine(raw);
                if (!code.isEmpty()) {
                    out.add(code);
                }
                continue;
            }
            String t = raw.trim();
            if (t.isEmpty()) {
                continue;
            }
            if (t.length() >= 2 && t.startsWith("|") && t.endsWith("|")) {
                String inner = t.substring(1, t.length() - 1);
                String[] parts = inner.split("\\|", -1);
                List<String> cells = new ArrayList<String>();
                boolean allSep = true;
                for (String part : parts) {
                    String cell = normalizeLine(part);
                    cells.add(cell);
                    if (!cell.matches("^:?-{1,}:?$")) {
                        allSep = false;
                    }
                }
                if (allSep) {
                    continue;
                }
                out.add(join(cells, " | "));
                continue;
            }
            t = t.replaceFirst("^#{1,6}\\s*", "")
                    .replaceFirst("^>\\s*", "")
                    .replaceFirst("^([-*+]|\\d+[.)])\\s+", "");
            t = t.replaceAll("!\\[([^\\]]*)\\]\\([^)]*\\)", "$1")
                    .replaceAll("\\[([^\\]]*)\\]\\([^)]*\\)", "$1")
                    .replaceAll("`([^`]*)`", "$1")
                    .replaceAll("\\*\\*([^*]+)\\*\\*", "$1")
                    .replaceAll("\\*([^*]+)\\*", "$1")
                    .replaceAll("__([^_]+)__", "$1")
                    .replaceAll("(^|[\\s(])_([^_]+)_([\\s).,;:!?，。；：！？]|$)", "$1$2$3")
                    .replaceAll("~~([^~]+)~~", "$1");
            String text = normalizeLine(t);
            if (!text.isEmpty()) {
                out.add(text);
            }
        }
        return out;
    }

    /** Univer 文档快照 → dataStream 文本（去控制符 / 零宽字符，换行归一） */
    static String univerText(String content) {
        if (content == null || content.trim().isEmpty()) {
            return "";
        }
        try {
            JsonNode root = JSON.readTree(content);
            if (root == null) {
                return "";
            }
            JsonNode stream = root.path("body").path("dataStream");
            if (!stream.isTextual()) {
                return "";
            }
            return stream.asText("")
                    .replaceAll("[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f]", "")
                    .replaceAll("[\\u200b-\\u200d\\ufeff]", "")
                    .replace("\r\n", "\n").replace('\r', '\n')
                    .replaceAll("\\n+$", "");
        } catch (Exception e) {
            return "";
        }
    }

    /** 表格工作簿快照 → 工作表名 + 每行非空单元格用 Tab 连接（frontend sheetSnapshotText 同口径） */
    static String sheetText(String content) {
        if (content == null || content.trim().isEmpty()) {
            return "";
        }
        try {
            JsonNode root = JSON.readTree(content);
            if (root == null || !root.isObject()) {
                return "";
            }
            List<String> out = new ArrayList<String>();
            JsonNode order = root.path("sheetOrder");
            JsonNode sheets = root.path("sheets");
            if (order.isArray()) {
                for (JsonNode idNode : order) {
                    String id = idNode.asText("");
                    JsonNode ss = sheets.get(id);
                    if (ss == null || !ss.isObject()) {
                        continue;
                    }
                    out.add(ss.path("name").asText(""));
                    JsonNode cellData = ss.path("cellData");
                    if (!cellData.isObject()) {
                        continue;
                    }
                    List<Integer> rowKeys = new ArrayList<Integer>();
                    Iterator<String> rf = cellData.fieldNames();
                    while (rf.hasNext()) {
                        try {
                            rowKeys.add(Integer.parseInt(rf.next()));
                        } catch (NumberFormatException ignored) {
                            /* 非数字行键忽略 */
                        }
                    }
                    Collections.sort(rowKeys);
                    for (Integer rk : rowKeys) {
                        JsonNode row = cellData.get(String.valueOf(rk));
                        if (row == null || !row.isObject()) {
                            continue;
                        }
                        List<Integer> colKeys = new ArrayList<Integer>();
                        Iterator<String> cf = row.fieldNames();
                        while (cf.hasNext()) {
                            try {
                                colKeys.add(Integer.parseInt(cf.next()));
                            } catch (NumberFormatException ignored) {
                                /* 非数字列键忽略 */
                            }
                        }
                        Collections.sort(colKeys);
                        List<String> cells = new ArrayList<String>();
                        for (Integer ck : colKeys) {
                            String text = cellTextOf(row.get(String.valueOf(ck)));
                            if (!text.isEmpty()) {
                                cells.add(text);
                            }
                        }
                        if (!cells.isEmpty()) {
                            out.add(join(cells, "\t"));
                        }
                    }
                }
            }
            return join(out, "\n");
        } catch (Exception e) {
            return "";
        }
    }

    private static String cellTextOf(JsonNode cell) {
        if (cell == null || cell.isNull() || !cell.isObject()) {
            return "";
        }
        JsonNode ds = cell.path("p").path("body").path("dataStream");
        if (ds.isTextual()) {
            return ds.asText();
        }
        JsonNode v = cell.get("v");
        if (v == null || v.isNull()) {
            return "";
        }
        if (v.isBoolean()) {
            return v.asBoolean() ? "TRUE" : "FALSE";
        }
        return v.asText();
    }

    /** HTML 正文按块序列化成可比较的行（frontend htmlToLines 同口径；plain=true 去排版记号） */
    static List<String> htmlToLines(String html, boolean plain) {
        List<String> out = new ArrayList<String>();
        if (html == null || html.trim().isEmpty()) {
            return out;
        }
        Element body = Jsoup.parse(html).body();
        walkHtml(body, plain, out);
        return out;
    }

    private static void pushHtmlLines(List<String> out, String text, String prefix) {
        if (text == null) {
            return;
        }
        for (String line : text.split("\n", -1)) {
            String v = normalizeLine(line);
            if (!v.isEmpty()) {
                out.add((prefix == null ? "" : prefix) + v);
            }
        }
    }

    private static String inlineText(Element node) {
        StringBuilder out = new StringBuilder();
        for (Node child : node.childNodes()) {
            if (child instanceof TextNode) {
                out.append(((TextNode) child).getWholeText());
            } else if (child instanceof Element) {
                Element el = (Element) child;
                String tag = el.tagName().toLowerCase(Locale.ROOT);
                if ("script".equals(tag) || "style".equals(tag)) {
                    continue;
                }
                if ("br".equals(tag)) {
                    out.append('\n');
                    continue;
                }
                out.append(inlineText(el));
                if (DOM_BLOCK_TAGS.contains(el.tagName().toUpperCase(Locale.ROOT))) {
                    out.append('\n');
                }
            }
        }
        return out.toString();
    }

    private static void walkHtml(Element el, boolean plain, List<String> out) {
        String tag = el.tagName() == null ? "" : el.tagName().toLowerCase(Locale.ROOT);
        if (tag.isEmpty() || "script".equals(tag) || "style".equals(tag)) {
            return;
        }
        if (tag.length() == 2 && tag.charAt(0) == 'h' && tag.charAt(1) >= '1' && tag.charAt(1) <= '6') {
            int level = tag.charAt(1) - '0';
            StringBuilder prefix = new StringBuilder();
            if (!plain) {
                for (int i = 0; i < level; i++) {
                    prefix.append('#');
                }
                prefix.append(' ');
            }
            pushHtmlLines(out, inlineText(el), prefix.toString());
            return;
        }
        if ("p".equals(tag) || "pre".equals(tag) || "address".equals(tag)) {
            pushHtmlLines(out, inlineText(el), "");
            return;
        }
        if ("blockquote".equals(tag)) {
            for (String line : inlineText(el).split("\n", -1)) {
                String v = normalizeLine(line);
                if (!v.isEmpty()) {
                    out.add(plain ? v : "> " + v);
                }
            }
            return;
        }
        if ("ul".equals(tag) || "ol".equals(tag)) {
            int idx = 1;
            for (Element child : el.children()) {
                String ctag = child.tagName() == null ? "" : child.tagName().toLowerCase(Locale.ROOT);
                if ("li".equals(ctag)) {
                    String prefix = plain ? "" : ("ol".equals(tag) ? (idx++) + ". " : "- ");
                    pushHtmlLines(out, inlineText(child), prefix);
                } else {
                    walkHtml(child, plain, out);
                }
            }
            return;
        }
        if ("table".equals(tag)) {
            for (Element tr : el.select("tr")) {
                List<String> cells = new ArrayList<String>();
                for (Element cell : tr.children()) {
                    String ctag = cell.tagName() == null ? "" : cell.tagName().toLowerCase(Locale.ROOT);
                    if ("td".equals(ctag) || "th".equals(ctag)) {
                        cells.add(normalizeLine(inlineText(cell)));
                    }
                }
                if (!cells.isEmpty()) {
                    out.add(join(cells, " | "));
                }
            }
            return;
        }
        if ("hr".equals(tag)) {
            out.add("---");
            return;
        }
        if ("img".equals(tag)) {
            String alt = el.attr("alt");
            String src = el.attr("src");
            if (plain) {
                String altText = normalizeLine(alt);
                if (!altText.isEmpty()) {
                    out.add(altText);
                }
            } else {
                out.add("[图片] " + (!alt.isEmpty() ? alt : src));
            }
            return;
        }
        for (Node child : el.childNodes()) {
            if (child instanceof Element) {
                walkHtml((Element) child, plain, out);
            } else if (child instanceof TextNode) {
                pushHtmlLines(out, ((TextNode) child).getWholeText(), "");
            }
        }
    }

    /* ---------------- 行级 diff 与计数 ---------------- */

    /** 返回 {add, mod, del}：相似配对记 mod，不相似配对分别记 del 与 add */
    static int[] diffCounts(List<String> a, List<String> b) {
        int n = a.size();
        int m = b.size();
        int start = 0;
        int endA = n;
        int endB = m;
        while (start < n && start < m && a.get(start).equals(b.get(start))) {
            start++;
        }
        while (endA > start && endB > start && a.get(endA - 1).equals(b.get(endB - 1))) {
            endA--;
            endB--;
        }
        int midA = endA - start;
        int midB = endB - start;
        int add = 0;
        int mod = 0;
        int del = 0;
        if (midA == 0 && midB == 0) {
            return new int[]{0, 0, 0};
        }
        if (midA > MAX_LINES || midB > MAX_LINES || (long) midA * midB > DIFF_MAX_CELLS) {
            return new int[]{midB, 0, midA};
        }
        List<Integer> runDels = new ArrayList<Integer>();
        List<Integer> runAdds = new ArrayList<Integer>();
        int[] acc = new int[]{0, 0, 0};
        if (midA == 0 || midB == 0) {
            for (int i = 0; i < midA; i++) {
                runDels.add(start + i);
            }
            for (int j = 0; j < midB; j++) {
                runAdds.add(start + j);
            }
            flushRun(a, b, runDels, runAdds, acc);
            return acc;
        }
        int cols = midB + 1;
        int[] dp = new int[(midA + 1) * cols];
        for (int i = midA - 1; i >= 0; i--) {
            for (int j = midB - 1; j >= 0; j--) {
                if (a.get(start + i).equals(b.get(start + j))) {
                    dp[i * cols + j] = dp[(i + 1) * cols + j + 1] + 1;
                } else {
                    dp[i * cols + j] = Math.max(dp[(i + 1) * cols + j], dp[i * cols + j + 1]);
                }
            }
        }
        int i = 0;
        int j = 0;
        while (i < midA && j < midB) {
            if (a.get(start + i).equals(b.get(start + j))) {
                flushRun(a, b, runDels, runAdds, acc);
                i++;
                j++;
            } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
                runDels.add(start + i);
                i++;
            } else {
                runAdds.add(start + j);
                j++;
            }
        }
        while (i < midA) {
            runDels.add(start + i);
            i++;
        }
        while (j < midB) {
            runAdds.add(start + j);
            j++;
        }
        flushRun(a, b, runDels, runAdds, acc);
        add = acc[0];
        mod = acc[1];
        del = acc[2];
        return new int[]{add, mod, del};
    }

    private static void flushRun(List<String> a, List<String> b, List<Integer> runDels,
                                 List<Integer> runAdds, int[] acc) {
        int count = Math.max(runDels.size(), runAdds.size());
        for (int k = 0; k < count; k++) {
            Integer di = k < runDels.size() ? runDels.get(k) : null;
            Integer ai = k < runAdds.size() ? runAdds.get(k) : null;
            if (di != null && ai != null) {
                if (similarity(a.get(di), b.get(ai)) >= SIMILARITY_THRESHOLD) {
                    acc[1]++;
                } else {
                    acc[0]++;
                    acc[2]++;
                }
            } else if (di != null) {
                acc[2]++;
            } else {
                acc[0]++;
            }
        }
        runDels.clear();
        runAdds.clear();
    }

    private static List<String> tokenize(String s) {
        List<String> out = new ArrayList<String>();
        if (s == null) {
            return out;
        }
        Matcher m = TOKEN_RE.matcher(s);
        while (m.find()) {
            out.add(m.group());
        }
        return out;
    }

    static double similarity(String a, String b) {
        List<String> A = tokenize(a);
        List<String> B = tokenize(b);
        if (A.isEmpty() && B.isEmpty()) {
            return 1d;
        }
        int l = tokenLcs(A, B);
        if (l < 0) {
            return 0d;
        }
        return (2d * l) / (A.size() + B.size());
    }

    private static int tokenLcs(List<String> A, List<String> B) {
        int n = A.size();
        int m = B.size();
        if ((long) n * m > TOKEN_MAX_CELLS) {
            return -1;
        }
        int cols = m + 1;
        int[] dp = new int[(n + 1) * cols];
        for (int i = n - 1; i >= 0; i--) {
            for (int j = m - 1; j >= 0; j--) {
                if (A.get(i).equals(B.get(j))) {
                    dp[i * cols + j] = dp[(i + 1) * cols + j + 1] + 1;
                } else {
                    dp[i * cols + j] = Math.max(dp[(i + 1) * cols + j], dp[i * cols + j + 1]);
                }
            }
        }
        return dp[0];
    }
}

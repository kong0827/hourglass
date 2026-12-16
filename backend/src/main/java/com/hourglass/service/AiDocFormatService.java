package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDocFormatResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.entity.RequirementDoc;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 文档全文格式化：统一标题层级、列表、表格、段落与空行等版式，不改写事实与措辞。
 *
 * <p>四条硬约束（改之前先读）：
 * <ol>
 *   <li><b>只回预览，不落库。</b>前端展示原文与规范后正文对比，人点「应用格式化」后才写回编辑器
 *       并走原有保存；保存自动留历史版本，可一步撤销。</li>
 *   <li><b>只动版式，不改内容。</b>提示词禁止改写、增删、润色；服务端按「字母 / 数字 / 汉字」
 *       保留率校验，与原文差异过大的整段丢弃并提示重试，不在被改写的内容上继续。</li>
 *   <li><b>分块处理。</b>按 Markdown 块边界（保护代码围栏）或 HTML 顶层节点切块，单块上限
 *       {@link #CHUNK_CHARS}，最多 {@link #MAX_CHUNKS} 块，逐块整理后拼接；超过上限直接 400 请用户分篇。</li>
 *   <li><b>表格 / 在线文档不支持。</b>与目录重排的既有边界一致，直接 400 说明。</li>
 * </ol>
 */
@Service
public class AiDocFormatService {

    /** 单块正文上限：与摘要分块口径一致，避免整篇灌进一次请求 */
    static final int CHUNK_CHARS = 8000;
    static final int MAX_CHUNKS = 4;
    static final int MAX_TOTAL_CHARS = CHUNK_CHARS * MAX_CHUNKS;
    /** 规范后与原文的字母 / 数字 / 汉字数量比允许范围：只允许版式差异，不允许删改内容 */
    static final double MIN_KEEP_RATIO = 0.97;
    static final double MAX_GROW_RATIO = 1.05;

    private static final Pattern FENCE_LINE = Pattern.compile("^\\s{0,3}(`{3,}|~{3,})(.*)$");

    private static final String SYSTEM = "你是中文需求文档的排版编辑。任务只统一格式与版式，不改写、不删减、不新增任何正文内容。\n"
            + "硬性要求：\n"
            + "1. 一字不改地保留所有事实、数字、名称、术语、链接与图片地址；不润色措辞、不合并或拆分语义、"
            + "不总结、不扩写、不删减。\n"
            + "2. Markdown 文档只做版式规范化：统一标题层级与井号后的空格、统一无序 / 有序列表符号与缩进、"
            + "保持有序列表编号连续、统一表格语法与对齐、规范强调与行内代码标记、段落之间留一个空行、"
            + "去掉行尾多余空白与连续多余空行。\n"
            + "3. 代码块内容必须逐字保留，包括缩进与空行；只允许规范代码围栏前后的空行。\n"
            + "4. HTML 文档只规范化标签的层级、缩进与空行；保留所有文字、属性、链接、图片与内联样式，"
            + "不改变标签语义，不改动 script / style 内容。\n"
            + "5. 没有明确收益的写法保持原样，不要为「看起来整齐」增删内容。\n"
            + "6. 只输出整理后的这一段正文本身，不要解释、不要总结、不要用代码围栏包裹整段输出。";

    private final RequirementDocService docService;
    private final AiConfigService configService;
    private final AiClient client;

    public AiDocFormatService(RequirementDocService docService, AiConfigService configService, AiClient client) {
        this.docService = docService;
        this.configService = configService;
        this.client = client;
    }

    public AiDocFormatResponse propose(String userId, String workspaceId, String docId) {
        AiConfig cfg = configService.resolve(userId, workspaceId);
        RequirementDoc doc = docService.getVisible(workspaceId, userId, docId);
        String format = doc.getFormat() == null ? "html" : doc.getFormat();
        boolean markdown = "markdown".equals(format);
        if (!markdown && !"html".equals(format)) {
            throw AppException.badRequest("在线文档与表格暂不支持全文格式化，请改用 Markdown 或富文本文档");
        }

        String raw = normalizeNewlines(doc.getContent() == null ? "" : doc.getContent());
        if (raw.trim().isEmpty()) {
            throw AppException.badRequest("文档正文还是空的，先写点内容再格式化");
        }
        if (raw.length() > MAX_TOTAL_CHARS) {
            throw AppException.badRequest("文档超过约 " + MAX_TOTAL_CHARS + " 字，先分篇后再做全文格式化");
        }
        List<String> chunks = markdown ? markdownChunks(raw, "文档") : htmlChunks(raw, "文档");
        if (chunks.isEmpty()) {
            throw AppException.badRequest("文档正文还是空的，先写点内容再格式化");
        }
        if (chunks.size() > MAX_CHUNKS) {
            throw AppException.badRequest("文档超过约 " + MAX_TOTAL_CHARS + " 字，先分篇后再做全文格式化");
        }

        FormatResult formatted = formatChunks(cfg, doc.getTitle(), markdown, raw, chunks, "全文");

        AiDocFormatResponse res = new AiDocFormatResponse();
        res.setDocId(docId);
        res.setTitle(doc.getTitle());
        res.setFormat(format);
        res.setContent(formatted.content);
        res.setChanged(formatted.changed);
        res.setBeforeChars(trimBlank(raw).length());
        res.setAfterChars(formatted.content.length());
        res.setUsage(formatted.usage);
        return res;
    }

    /**
     * 选区格式化：与全文格式化同一套提示词、分块与保留率校验，只整理传入的一段文字。
     * 选区字数上限由调用方校验，不受整篇 {@link #MAX_TOTAL_CHARS} 上限约束。
     */
    FormatResult formatSelection(AiConfig cfg, String title, boolean markdown, String raw) {
        String content = normalizeNewlines(raw == null ? "" : raw).trim();
        if (content.isEmpty()) {
            throw AppException.badRequest("选中的内容没有可整理的正文");
        }
        List<String> chunks = markdown ? markdownChunks(content, "选区") : htmlChunks(content, "选区");
        if (chunks.isEmpty()) {
            throw AppException.badRequest("选中的内容没有可整理的正文");
        }
        if (chunks.size() > MAX_CHUNKS) {
            throw AppException.badRequest("选中内容里的格式标记过多，请缩小选区后分段处理");
        }
        return formatChunks(cfg, title, markdown, content, chunks, "选区");
    }

    /** 选区字数口径：Markdown 按原文计，HTML 只计可见文字（标签与属性不算字） */
    static String selectionText(boolean markdown, String raw) {
        if (markdown) {
            return raw == null ? "" : raw;
        }
        return Jsoup.parseBodyFragment(raw == null ? "" : raw).text().trim();
    }

    private FormatResult formatChunks(AiConfig cfg, String title, boolean markdown, String raw,
                                      List<String> chunks, String scope) {
        List<AiClient.Reply> replies = new ArrayList<AiClient.Reply>();
        List<String> parts = new ArrayList<String>();
        for (int i = 0; i < chunks.size(); i++) {
            String input = chunks.get(i);
            AiClient.Reply reply = client.chat(cfg, SYSTEM,
                    buildPrompt(title, markdown, i, chunks.size(), input, scope), false);
            String out = sanitizeOutput(reply.content, markdown && startsWithFence(input));
            if (out.isEmpty()) {
                throw new AppException(502, "AI 没有返回可用的格式化结果，请重试一次");
            }
            verifyKept(markdown, input, out);
            replies.add(reply);
            parts.add(out);
        }
        String result = trimBlank(join(parts, markdown ? "\n\n" : "\n"));
        if (result.isEmpty()) {
            throw new AppException(502, "AI 没有返回可用的格式化结果，请重试一次");
        }
        verifyKept(markdown, raw, result);
        return new FormatResult(result, AiDocInsightService.mergeUsage(replies), !result.equals(trimBlank(raw)));
    }

    /** 格式化结果：规范化正文、累计用量与是否有实际差异 */
    static final class FormatResult {
        final String content;
        final AiUsage usage;
        final boolean changed;

        FormatResult(String content, AiUsage usage, boolean changed) {
            this.content = content;
            this.usage = usage;
            this.changed = changed;
        }
    }

    private String buildPrompt(String title, boolean markdown, int index, int total, String chunk, String scope) {
        StringBuilder sb = new StringBuilder();
        sb.append("文档：").append(title == null ? "未命名文档" : title).append('\n');
        sb.append("这是").append(scope).append("的第 ").append(index + 1).append('/').append(total)
                .append(" 段；只整理并输出这一段本身，不要补写")
                .append("全文".equals(scope) ? "其它段" : "选区之外的内容")
                .append("，也不要输出省略说明。\n");
        sb.append("请输出").append(markdown ? "规范化后的 Markdown 正文" : "规范化后的 HTML 片段")
                .append("：\n---\n");
        sb.append(chunk).append("\n---\n");
        return sb.toString();
    }

    // ==================== 切块 ====================

    static List<String> markdownChunks(String content, String scope) {
        List<String> units = new ArrayList<String>();
        for (String segment : markdownSegments(content)) {
            if (segment.length() <= CHUNK_CHARS) {
                units.add(segment);
                continue;
            }
            if (startsWithFence(segment)) {
                throw AppException.badRequest(scope + "里有超长代码块（超过 " + CHUNK_CHARS + " 字），先拆分后再格式化");
            }
            splitLongSegment(segment, units, scope);
        }
        List<String> chunks = new ArrayList<String>();
        StringBuilder cur = new StringBuilder();
        for (String unit : units) {
            int extra = cur.length() == 0 ? 0 : 2;
            if (cur.length() > 0 && cur.length() + extra + unit.length() > CHUNK_CHARS) {
                chunks.add(cur.toString());
                cur.setLength(0);
                extra = 0;
            }
            if (cur.length() > 0) {
                cur.append("\n\n");
            }
            cur.append(unit);
        }
        if (cur.length() > 0) {
            chunks.add(cur.toString());
        }
        return chunks;
    }

    /** Markdown 按空行切段，代码围栏内的空行不切段 */
    static List<String> markdownSegments(String content) {
        List<String> segments = new ArrayList<String>();
        StringBuilder seg = new StringBuilder();
        String fence = null;
        for (String line : content.split("\n", -1)) {
            if (fence == null) {
                if (line.trim().isEmpty()) {
                    flushSegment(segments, seg);
                    continue;
                }
                String marker = fenceMarker(line);
                if (marker != null) {
                    fence = marker;
                }
                seg.append(line).append('\n');
            } else {
                seg.append(line).append('\n');
                if (isFenceClose(line, fence)) {
                    fence = null;
                }
            }
        }
        flushSegment(segments, seg);
        return segments;
    }

    private static void flushSegment(List<String> segments, StringBuilder seg) {
        if (seg.length() == 0) {
            return;
        }
        String s = seg.toString();
        int end = s.length();
        while (end > 0 && s.charAt(end - 1) == '\n') {
            end--;
        }
        if (end > 0) {
            segments.add(s.substring(0, end));
        }
        seg.setLength(0);
    }

    private static void splitLongSegment(String segment, List<String> units, String scope) {
        StringBuilder cur = new StringBuilder();
        for (String line : segment.split("\n", -1)) {
            if (line.length() > CHUNK_CHARS) {
                throw AppException.badRequest(scope + "里有超长单行（超过 " + CHUNK_CHARS + " 字），先拆分后再格式化");
            }
            if (cur.length() > 0 && cur.length() + 1 + line.length() > CHUNK_CHARS) {
                units.add(cur.toString());
                cur.setLength(0);
            }
            if (cur.length() > 0) {
                cur.append('\n');
            }
            cur.append(line);
        }
        if (cur.length() > 0) {
            units.add(cur.toString());
        }
    }

    static List<String> htmlChunks(String content, String scope) {
        List<String> chunks = new ArrayList<String>();
        StringBuilder cur = new StringBuilder();
        for (Node n : Jsoup.parseBodyFragment(content).body().childNodes()) {
            String html = n.outerHtml();
            if (html.trim().isEmpty()) {
                continue;
            }
            if (html.length() > CHUNK_CHARS) {
                throw AppException.badRequest(scope + "里有超长内容块（超过 " + CHUNK_CHARS + " 字），先拆分后再格式化");
            }
            if (cur.length() > 0 && cur.length() + 1 + html.length() > CHUNK_CHARS) {
                chunks.add(cur.toString());
                cur.setLength(0);
            }
            if (cur.length() > 0) {
                cur.append('\n');
            }
            cur.append(html);
        }
        if (cur.length() > 0) {
            chunks.add(cur.toString());
        }
        return chunks;
    }

    private static String fenceMarker(String line) {
        Matcher m = FENCE_LINE.matcher(line);
        return m.matches() ? m.group(1) : null;
    }

    private static boolean startsWithFence(String text) {
        if (text == null) {
            return false;
        }
        int nl = text.indexOf('\n');
        return fenceMarker(nl < 0 ? text : text.substring(0, nl)) != null;
    }

    private static boolean isFenceClose(String line, String marker) {
        String t = line.trim();
        if (t.length() < marker.length()) {
            return false;
        }
        for (int i = 0; i < t.length(); i++) {
            if (t.charAt(i) != marker.charAt(0)) {
                return false;
            }
        }
        return true;
    }

    // ==================== 输出清洗与校验 ====================

    /** 模型偶尔会把结果包在代码围栏或引号里；只剥外壳，不改正文。输入本身是代码块时不动围栏。 */
    static String sanitizeOutput(String raw, boolean keepLeadingFence) {
        if (raw == null) {
            return "";
        }
        String s = raw.replace("\r\n", "\n").replace("\r", "\n").replace("\u200b", "").trim();
        if (!keepLeadingFence && s.startsWith("```")) {
            int firstLine = s.indexOf('\n');
            s = firstLine < 0 ? "" : s.substring(firstLine + 1);
            int fence = s.lastIndexOf("```");
            if (fence >= 0) {
                s = s.substring(0, fence);
            }
            s = s.trim();
        }
        return s;
    }

    /** 字母 / 数字 / 汉字数量比对：格式变化不计入，少了或多了都视为模型改写内容，整单拒绝 */
    static void verifyKept(boolean markdown, String before, String after) {
        int a = significantChars(markdown, before);
        if (a == 0) {
            return;
        }
        double ratio = (double) significantChars(markdown, after) / a;
        if (ratio < MIN_KEEP_RATIO || ratio > MAX_GROW_RATIO) {
            throw new AppException(502, "AI 格式化结果与原文差异过大，已丢弃，请重试一次");
        }
    }

    static int significantChars(boolean markdown, String content) {
        if (markdown) {
            return countAlnum(content);
        }
        org.jsoup.nodes.Document dom = Jsoup.parseBodyFragment(content);
        StringBuilder sb = new StringBuilder(dom.text());
        for (Element el : dom.select("[href],[src],[alt],[title]")) {
            sb.append(' ').append(el.attr("href")).append(' ').append(el.attr("src"))
                    .append(' ').append(el.attr("alt")).append(' ').append(el.attr("title"));
        }
        return countAlnum(sb.toString());
    }

    private static int countAlnum(String text) {
        int n = 0;
        for (int i = 0; i < text.length(); ) {
            int cp = text.codePointAt(i);
            if (Character.isLetterOrDigit(cp)) {
                n++;
            }
            i += Character.charCount(cp);
        }
        return n;
    }

    private static String normalizeNewlines(String s) {
        return s.replace("\r\n", "\n").replace("\r", "\n");
    }

    /** 去掉首尾空行；保留首行缩进（可能是代码块），不碰行内内容 */
    static String trimBlank(String s) {
        if (s == null) {
            return "";
        }
        String[] lines = normalizeNewlines(s).split("\n", -1);
        int start = 0;
        int end = lines.length;
        while (start < end && lines[start].trim().isEmpty()) {
            start++;
        }
        while (end > start && lines[end - 1].trim().isEmpty()) {
            end--;
        }
        StringBuilder sb = new StringBuilder();
        for (int i = start; i < end; i++) {
            if (i > start) {
                sb.append('\n');
            }
            sb.append(lines[i]);
        }
        return sb.toString();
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
}

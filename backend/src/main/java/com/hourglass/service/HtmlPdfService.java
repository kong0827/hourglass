package com.hourglass.service;

import com.hourglass.common.AppException;
import com.openhtmltopdf.outputdevice.helper.BaseRendererBuilder;
import com.openhtmltopdf.outputdevice.helper.ExternalResourceControlPriority;
import com.openhtmltopdf.pdfboxout.PdfRendererBuilder;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Entities;
import org.jsoup.nodes.TextNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 服务端 PDF 导出：把已清洗的文档 HTML 包成 A4 版式，用 openhtmltopdf 渲染。
 * 中文字体随包携带（Noto Sans SC，OFL），避免服务器没有中文字体时整篇变方框。
 * 图片仍沿用 Word 导出的 data URI 内联方式，正文里不留外链抓取。
 */
@Service
public class HtmlPdfService {

    private static final Logger log = LoggerFactory.getLogger(HtmlPdfService.class);

    private static final String FONT_RESOURCE = "/fonts/NotoSansSC-Regular.ttf";
    private static final String FONT_FAMILY = "NotoSansSC";

    /** 内联 font-family 声明（值到分号或行尾为止） */
    private static final Pattern INLINE_FONT_FAMILY = Pattern.compile("(?i)font-family\\s*:[^;]*");
    /** CSS url() 引用（内联样式与 background 属性里的外链都要拦） */
    private static final Pattern URL_REF = Pattern.compile("(?i)url\\s*\\(([^)]*)\\)");
    private static final String FONT_DECL = "font-family: '" + FONT_FAMILY + "'";

    private static final String PRINT_CSS =
            "@page { size: A4; margin: 18mm 16mm 20mm 16mm; }"
            + "body { margin: 0; color: #1f2329; font-family: '" + FONT_FAMILY + "';"
            + " font-size: 10.5pt; line-height: 1.7; word-wrap: break-word; }"
            + "h1, h2, h3, h4, h5, h6 { font-family: '" + FONT_FAMILY + "';"
            + " color: #1f2329; line-height: 1.35; page-break-after: avoid; }"
            + "h1 { font-size: 21pt; margin: 0 0 14pt; }"
            + "h2 { font-size: 16pt; margin: 18pt 0 8pt; }"
            + "h3 { font-size: 13pt; margin: 14pt 0 6pt; }"
            + "h4, h5, h6 { font-size: 11pt; margin: 12pt 0 5pt; }"
            + "p { margin: 0 0 8pt; }"
            + "ul, ol { margin: 0 0 8pt 18pt; padding: 0; }"
            + "li { margin: 0 0 3pt; }"
            + "blockquote { margin: 8pt 0; padding: 2pt 0 2pt 10pt;"
            + " border-left: 2.5pt solid #d0d5dd; color: #5c6370; }"
            + "pre { margin: 8pt 0; padding: 8pt 10pt; background: #f6f8fa;"
            + " border: 0.5pt solid #e4e7ec; font-family: '" + FONT_FAMILY + "';"
            + " font-size: 9.5pt; line-height: 1.55; white-space: pre-wrap; page-break-inside: avoid; }"
            + "code { font-family: '" + FONT_FAMILY + "'; font-size: 9.5pt; }"
            + "table { width: 100%; border-collapse: collapse; margin: 8pt 0 12pt;"
            + " page-break-inside: auto; }"
            + "tr { page-break-inside: avoid; }"
            + "th, td { border: 0.5pt solid #c9ced6; padding: 4pt 6pt;"
            + " vertical-align: top; text-align: left; }"
            + "th { background: #f2f4f7; font-weight: bold; }"
            + "img { max-width: 100%; }"
            + "hr { border: 0; border-top: 0.5pt solid #d0d5dd; margin: 12pt 0; }"
            + "a { color: #1f6feb; text-decoration: none; }"
            + "mark { background: #fff3bf; }";

    public byte[] toPdf(String html) {
        String xhtml = toXhtml(html);
        try (ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            PdfRendererBuilder builder = new PdfRendererBuilder();
            builder.useFastMode();
            builder.useDefaultPageSize(210, 297, BaseRendererBuilder.PageSizeUnits.MM);
            builder.useFont(this::fontStream, FONT_FAMILY);
            /* 外链资源的第二道闸：只放行内联 data:，样式表等走 core 路径的资源由它拦。
               注意它拦不住图片——图片路径见 stripExternalImages() 的说明。 */
            builder.useExternalResourceAccessControl(
                    (uri, type) -> uri != null && uri.startsWith("data:"),
                    ExternalResourceControlPriority.RUN_BEFORE_RESOLVING_URI);
            builder.withHtmlContent(xhtml, null);
            builder.toStream(out);
            builder.run();
            return out.toByteArray();
        } catch (Exception e) {
            log.warn("PDF 渲染失败", e);
            throw new AppException(500, "PDF 生成失败，请稍后重试");
        }
    }

    private InputStream fontStream() {
        InputStream in = HtmlPdfService.class.getResourceAsStream(FONT_RESOURCE);
        if (in == null) {
            throw new IllegalStateException("缺少 PDF 中文字体：" + FONT_RESOURCE);
        }
        return in;
    }

    /**
     * openhtmltopdf 只接受良构的 XHTML：先用 jsoup 把编辑器产生的 HTML 规范成 XML 语法，
     * 再拼上打印样式。正文已在调用方走白名单清洗，这里只负责结构，不再放行新标签。
     */
    private String toXhtml(String html) {
        Document body = Jsoup.parseBodyFragment(html == null ? "" : html);
        normalizeInlineFontFamily(body.body());
        restoreHeadings(body.body());
        stripExternalImages(body.body());
        stripExternalResourceUrls(body.body());
        body.outputSettings()
                .syntax(Document.OutputSettings.Syntax.xml)
                .escapeMode(Entities.EscapeMode.xhtml)
                .charset(StandardCharsets.UTF_8)
                .prettyPrint(false);
        return "<!DOCTYPE html><html><head>"
                + "<meta http-equiv=\"Content-Type\" content=\"text/html; charset=UTF-8\" />"
                + "<style>" + PRINT_CSS + "</style></head><body>"
                + body.body().html()
                + "</body></html>";
    }

    /**
     * 导出 HTML 给每一个文字片段都内联了 font-family（默认 Arial，代码块 Consolas，手工设置的中文字体等），
     * 而这里只注册了 NotoSansSC 一款字体。openhtmltopdf 解析不到这些字体族就回退到内置标准 14 字体，
     * 标准 14 字体没有 CJK 字形，中文会被编码成 #。渲染前统一改写成 NotoSansSC。
     */
    private void normalizeInlineFontFamily(Element root) {
        if (root == null) return;
        for (Element el : root.getAllElements()) {
            String style = el.attr("style");
            if (style.isEmpty() || !style.toLowerCase(Locale.ROOT).contains("font-family")) continue;
            el.attr("style", INLINE_FONT_FAMILY.matcher(style).replaceAll(FONT_DECL));
        }
    }

    /**
     * Univer 导出的标题是 {@code <p class="UniverHeading" role="heading" aria-level="N">}，不是 hN。
     * PRINT_CSS 只给 h1–h6 写了字号与「标题不与下段分离」，p[role=heading] 因此落回正文 10.5pt，
     * 章节层级在 PDF 里整体消失（Word 导出认 p.UniverHeading，Markdown 导出已在 D-15 还原）。
     * 这里按前端 doc-markdown.js restoreHeadings() 的同一口径还原成 hN：表格单元格与列表项内的不还原，
     * 行内 style 与子节点原样保留。
     */
    private void restoreHeadings(Element root) {
        if (root == null) return;
        int restored = 0;
        for (Element p : root.select("p")) {
            if (!"heading".equalsIgnoreCase(p.attr("role"))) continue;
            if (inCellOrList(p)) continue;
            int level = headingLevel(p);
            if (level < 1 || level > 6) continue;
            p.tagName("h" + level);
            restored++;
        }
        if (restored > 0) {
            log.debug("PDF 导出还原 {} 个标题层级", restored);
        }
    }

    private boolean inCellOrList(Element el) {
        for (Element parent : el.parents()) {
            String tag = parent.normalName();
            if ("td".equals(tag) || "th".equals(tag) || "li".equals(tag)) return true;
        }
        return false;
    }

    private int headingLevel(Element el) {
        String[] attrs = {"aria-level", "data-heading-level"};
        for (String attr : attrs) {
            String v = el.attr(attr).trim();
            if (v.isEmpty()) continue;
            try {
                return Integer.parseInt(v);
            } catch (NumberFormatException ignored) {
                /* 换一个属性再试 */
            }
        }
        return 0;
    }

    /**
     * 正文里的图片只认内联 data URI，外链与相对地址一律不渲染。
     *
     * <p>openhtmltopdf 1.0.10 的 PDF 渲染走 {@code PdfBoxUserAgent.getImageResource()}，它覆盖了
     * {@code NaiveUserAgent} 的同名方法且不调用 {@code checkAccessAllowed()}，所以
     * {@code useExternalResourceAccessControl} 回调在图片路径上完全不生效——服务端会照着正文里的
     * 地址发请求（SSRF）；相对地址在 baseUri 为空时还可能被解析到本机文件。渲染前直接摘掉 src，
     * 口径与 Word 导出（{@code HtmlDocxService.image()}）一致：按 alt 文本给可见提示。
     */
    private void stripExternalImages(Element root) {
        if (root == null) return;
        int stripped = 0;
        for (Element img : root.select("img")) {
            String src = img.attr("src");
            if (src != null && src.trim().toLowerCase(Locale.ROOT).startsWith("data:image/")) continue;
            String alt = img.attr("alt");
            if (alt != null && !alt.trim().isEmpty()) {
                img.replaceWith(new TextNode("[" + alt.trim() + "]"));
            } else {
                img.remove();
            }
            stripped++;
        }
        if (stripped > 0) {
            log.warn("PDF 导出摘掉 {} 张非内联图片（外链 / 相对地址不渲染）", stripped);
        }
    }

    /**
     * 内联样式与老式 {@code background} 属性里的外链地址同样不渲染。
     *
     * <p>实测 openhtmltopdf 1.0.10 下 {@code style="background-image:url(http://…)"}、
     * {@code style="background:url(http://…) …"} 简写、以及 {@code <td background="http://…">}
     * 都会走到同一个 {@code PdfBoxUserAgent} 图片路径，同样绕过
     * {@code useExternalResourceAccessControl}——服务端会照着正文里的地址发请求。
     * 渲染前把含非 {@code data:} 地址的整条声明摘掉，其余声明保持原样；
     * {@code data:} 地址不会产生网络访问，予以保留。
     */
    private void stripExternalResourceUrls(Element root) {
        if (root == null) return;
        int stripped = 0;
        for (Element el : root.getAllElements()) {
            if (el.hasAttr("background") && !isInlineData(el.attr("background"))) {
                el.removeAttr("background");
                stripped++;
            }
            String style = el.attr("style");
            if (style.isEmpty() || style.toLowerCase(Locale.ROOT).indexOf("url(") < 0) continue;
            String kept = dropExternalUrlDeclarations(style);
            if (!kept.equals(style)) {
                el.attr("style", kept);
                stripped++;
            }
        }
        if (stripped > 0) {
            log.warn("PDF 导出摘掉 {} 处外链背景地址（内联样式 url() / background 属性）", stripped);
        }
    }

    /** 逐条声明判断：只要含一个非 data: 的 url() 就整条丢掉，避免留下半截声明 */
    private String dropExternalUrlDeclarations(String style) {
        StringBuilder kept = new StringBuilder();
        boolean changed = false;
        for (String decl : style.split(";", -1)) {
            if (decl.trim().isEmpty()) continue;
            if (hasExternalUrl(decl)) {
                changed = true;
                continue;
            }
            if (kept.length() > 0) kept.append(';');
            kept.append(decl.trim());
        }
        return changed ? kept.toString() : style;
    }

    private boolean hasExternalUrl(String decl) {
        Matcher m = URL_REF.matcher(decl);
        while (m.find()) {
            if (!isInlineData(m.group(1))) return true;
        }
        return false;
    }

    private boolean isInlineData(String ref) {
        if (ref == null) return false;
        String v = ref.trim();
        if (v.length() >= 2 && (v.charAt(0) == '"' || v.charAt(0) == '\'') && v.charAt(v.length() - 1) == v.charAt(0)) {
            v = v.substring(1, v.length() - 1).trim();
        }
        return v.toLowerCase(Locale.ROOT).startsWith("data:");
    }
}

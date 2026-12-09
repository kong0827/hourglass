package com.hourglass.service;

import com.hourglass.common.AppException;
import com.openhtmltopdf.outputdevice.helper.BaseRendererBuilder;
import com.openhtmltopdf.outputdevice.helper.ExternalResourceControlPriority;
import com.openhtmltopdf.pdfboxout.PdfRendererBuilder;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Entities;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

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
            /* 只允许内联 data: 资源，正文里的外链图片 / 远程 CSS 不会被服务端抓取（防 SSRF） */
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
}

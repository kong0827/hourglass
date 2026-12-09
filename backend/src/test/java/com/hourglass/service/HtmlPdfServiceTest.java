package com.hourglass.service;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertTrue;

public class HtmlPdfServiceTest {

    @Test
    public void rendersChineseHeadingsAndTables() throws Exception {
        String html = "<h1>需求文档</h1>"
                + "<p>这是服务端 PDF 导出的中文测试。</p>"
                + "<h2>验收标准</h2>"
                + "<table><tr><th>场景</th><th>预期</th></tr>"
                + "<tr><td>打开文档</td><td>排版正常</td></tr></table>";

        byte[] pdf = new HtmlPdfService().toPdf(html);

        assertTrue(pdf.length > 1000, "PDF 应有实际内容");
        assertTrue(new String(pdf, 0, 4, "ISO-8859-1").equals("%PDF"), "应返回 PDF 文件头");
        try (PDDocument doc = PDDocument.load(pdf)) {
            String text = new PDFTextStripper().getText(doc);
            /* PDF 抽取会在中英文之间插入空格 / 换行，断言前先去掉所有空白 */
            String flat = text.replaceAll("[\\s\\u00A0]+", "");
            assertTrue(flat.contains("需求文档"), "应保留中文标题");
            assertTrue(flat.contains("服务端PDF导出"), "应保留中文正文");
            assertTrue(flat.contains("验收标准"), "应保留二级标题");
            assertTrue(flat.contains("打开文档"), "应保留表格内容");
        }
    }

    @Test
    public void keepsInlineImages() throws Exception {
        /* 1x1 透明 PNG，与服务端正文清洗允许的 data:image 格式一致 */
        String png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
        byte[] pdf = new HtmlPdfService().toPdf(
                "<p>图片：</p><p><img src=\"data:image/png;base64," + png + "\" /></p>");
        assertTrue(pdf.length > 1000, "含图片的 PDF 应能生成");
    }
}

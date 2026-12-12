package com.hourglass.service;

import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFRun;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Base64;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class HtmlDocxServiceTest {

    /* 1x1 透明 PNG，正文图片白名单认的格式 */
    private static final String PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

    /** 生成指定像素尺寸的 PNG：用来核对缩放后的宽高比 */
    private static String png(int w, int h) throws IOException {
        BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, "png", out);
        return Base64.getEncoder().encodeToString(out.toByteArray());
    }

    /** 取第一个图片的显示尺寸（EMU） */
    private static long[] imageExtent(byte[] docx) throws Exception {
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            Matcher m = Pattern.compile("<(?:\\w+:)?extent\\s+cx=\"(\\d+)\" cy=\"(\\d+)\"")
                    .matcher(doc.getDocument().getBody().xmlText());
            assertTrue(m.find(), "document.xml 应有图片 extent");
            return new long[]{Long.parseLong(m.group(1)), Long.parseLong(m.group(2))};
        }
    }

    private static long emu(float px) {
        /* 正文按 px→pt(×0.75)→EMU(×12700) 写入 */
        return Math.round(px * 0.75d * 12700d);
    }

    @Test
    public void exportKeepsTextTableAndEmbeddedImage() throws Exception {
        String html = "<h2>Overview</h2>"
                + "<p>before-image <strong>bold</strong> <em>italic</em></p>"
                + "<table><tr><th>Name</th><th>Value</th></tr>"
                + "<tr><td>alpha</td><td>1</td></tr></table>"
                + "<p><img src=\"data:image/png;base64," + PNG + "\" alt=\"pic\"></p>"
                + "<ul><li>first</li><li>second</li></ul>";

        byte[] docx = new HtmlDocxService().toDocx(html);
        assertTrue(docx.length > 0);

        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            assertEquals(1, doc.getAllPictures().size());
            String xml = doc.getDocument().getBody().xmlText();
            assertTrue(xml.contains("before-image"), "正文文本应保留");
            assertTrue(xml.contains("alpha"), "表格文本应保留");
            assertTrue(xml.contains("second"), "列表文本应保留");
        }
    }

    @Test
    public void exportHandlesRichEditorMarkup() throws Exception {
        String html = "<h1>Title</h1><div style=\"text-align:center\">centered</div>"
                + "<blockquote>quoted</blockquote><pre>line1\nline2</pre><hr>"
                + "<ol><li>one<ul><li>nested</li></ul></li><li>two</li></ol>"
                + "<table><tr><td colspan=\"2\">merged</td></tr>"
                + "<tr><td>a</td><td>b</td></tr></table>"
                + "<p><a href=\"https://example.com\">link</a> <code>inline-code</code>"
                + " <span style=\"color:#d93025\">red-text</span></p>";

        byte[] docx = new HtmlDocxService().toDocx(html);
        assertTrue(docx.length > 0);
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            String xml = doc.getDocument().getBody().xmlText();
            assertTrue(xml.contains("Title"));
            assertTrue(xml.contains("nested"));
            assertTrue(xml.contains("line2"));
            assertTrue(xml.contains("merged"));
            assertTrue(xml.contains("inline-code"));
            assertEquals(0, doc.getAllPictures().size());
        }
    }

    @Test
    public void exportWithoutContentStillProducesValidDocx() throws Exception {
        byte[] docx = new HtmlDocxService().toDocx("<p><br></p>");
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            assertTrue(doc.getBodyElements().size() >= 1);
        }
    }

    @Test
    public void externalImageIsSkippedInsteadOfFetched() throws Exception {
        byte[] docx = new HtmlDocxService().toDocx("<p><img src=\"https://example.com/a.png\" alt=\"remote\"></p>");
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            assertEquals(0, doc.getAllPictures().size());
            assertTrue(doc.getDocument().getBody().xmlText().contains("[remote]"));
        }
    }

    /** 合并单元格要写成 Word 的 gridSpan / vMerge，不能只把 colspan 当列数占位。 */
    @Test
    public void exportKeepsMergedCellsAsGridSpanAndVMerge() throws Exception {
        String html = "<table>"
                + "<tr><td colspan=\"2\">横向合并</td><td rowspan=\"2\">纵向合并</td></tr>"
                + "<tr><td>a</td><td>b</td></tr></table>";

        byte[] docx = new HtmlDocxService().toDocx(html);
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            XWPFTable table = doc.getTables().get(0);
            assertEquals(2, table.getRows().size());
            assertEquals(2, table.getRow(0).getTableCells().size(), "首行横合并后应只有两个单元格");
            assertEquals(3, table.getRow(1).getTableCells().size(), "次行应补出纵向合并的续格");
            String xml = doc.getDocument().getBody().xmlText();
            assertTrue(xml.contains("gridSpan"), "应写入 w:gridSpan");
            assertTrue(xml.contains("vMerge"), "应写入 w:vMerge");
            assertEquals(1, count(xml, "纵向合并"), "合并文字只写一次，续格不重复");
        }
    }

    /** 百分比宽度不是可比长度：视为未指定，不能按 pt 混算。 */
    @Test
    public void exportIgnoresPercentageCellWidth() throws Exception {
        String html = "<table><tr><td style=\"width: 50%\">a</td><td style=\"width: 200px\">b</td></tr></table>";

        byte[] docx = new HtmlDocxService().toDocx(html);
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            org.openxmlformats.schemas.wordprocessingml.x2006.main.CTTblGrid grid =
                    doc.getTables().get(0).getCTTbl().getTblGrid();
            int first = ((java.math.BigInteger) grid.getGridColArray(0).getW()).intValue();
            int second = ((java.math.BigInteger) grid.getGridColArray(1).getW()).intValue();
            assertEquals(first, second, "百分比宽度视为未指定，列宽应回退等分");
        }
    }

    /** 不规则表格：colspan 整段要避开上方纵向合并区，不能压在合并格上。 */
    @Test
    public void exportShiftsSpanningCellPastVerticalMerge() throws Exception {
        String html = "<table><tr><td rowspan=\"2\">A</td><td>B</td><td rowspan=\"2\">C</td></tr>"
                + "<tr><td colspan=\"2\">D</td></tr></table>";

        byte[] docx = new HtmlDocxService().toDocx(html);
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            XWPFTable table = doc.getTables().get(0);
            assertEquals(4, table.getRow(1).getTableCells().size(), "A 续格 / 空格 / C 续格 / D");
            assertEquals("D", table.getRow(1).getTableCells().get(3).getText());
            assertEquals(1, count(doc.getDocument().getBody().xmlText(), "gridSpan"));
        }
    }

    /** 正文里缩放过的图：width 属性优先，缺的 height 按原图比例补 */
    @Test
    public void exportHonorsResizedImageWidthAttribute() throws Exception {
        String src = "data:image/png;base64," + png(100, 50);
        byte[] docx = new HtmlDocxService().toDocx(
                "<p><img src=\"" + src + "\" width=\"40\"></p>");

        long[] ext = imageExtent(docx);
        assertEquals(emu(40), ext[0], 1);
        assertEquals(emu(20), ext[1], 1);
    }

    /** 行内 style 的宽高（SunEditor / Word 导入）同样要生效 */
    @Test
    public void exportHonorsInlineImageSizeStyle() throws Exception {
        String src = "data:image/png;base64," + png(100, 50);
        byte[] docx = new HtmlDocxService().toDocx(
                "<p><img src=\"" + src + "\" style=\"width:200px;height:100px;\"></p>");

        long[] ext = imageExtent(docx);
        assertEquals(emu(200), ext[0], 1);
        assertEquals(emu(100), ext[1], 1);
    }

    /** 放大到超过页宽仍收敛到上限，且保持比例 */
    @Test
    public void exportClampsOversizedImageWhileKeepingRatio() throws Exception {
        String src = "data:image/png;base64," + png(100, 100);
        byte[] docx = new HtmlDocxService().toDocx(
                "<p><img src=\"" + src + "\" width=\"900\" height=\"300\"></p>");

        long[] ext = imageExtent(docx);
        assertEquals(emu(600), ext[0], 1);
        assertEquals(emu(200), ext[1], 1);
    }

    private static int count(String text, String needle) {
        int n = 0, at = 0;
        while ((at = text.indexOf(needle, at)) >= 0) {
            n++;
            at += needle.length();
        }
        return n;
    }

    /** Univer 导出的标题是 p.UniverHeading + aria-level，不能退化成正文。 */
    @Test
    public void exportTreatsUniverHeadingAsHeading() throws Exception {
        String html = "<p class=\"UniverHeading\" role=\"heading\" aria-level=\"2\"><span>二级标题</span></p>"
                + "<p class=\"UniverNormal\"><span>正文</span></p>";

        byte[] docx = new HtmlDocxService().toDocx(html);
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            XWPFRun headingRun = doc.getParagraphs().get(0).getRuns().get(0);
            XWPFRun bodyRun = doc.getParagraphs().get(1).getRuns().get(0);
            assertTrue(headingRun.isBold(), "标题应加粗");
            assertEquals(14.0, headingRun.getFontSizeAsDouble(), 0.01, "二级标题应为 14 磅");
            assertTrue(!bodyRun.isBold(), "正文不应被连带加粗");
        }
    }

    /** 标题要带 HeadingN 样式和大纲级别，Word 导航窗格/自动目录才能识别层级。 */
    @Test
    public void exportHeadingsCarryOutlineLevels() throws Exception {
        String html = "<h1>一级标题</h1><h2>二级标题</h2><p>正文</p>";

        byte[] docx = new HtmlDocxService().toDocx(html);
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            assertEquals("Heading1", doc.getParagraphs().get(0).getStyle());
            assertEquals("Heading2", doc.getParagraphs().get(1).getStyle());
            assertNotNull(doc.getStyles().getStyle("Heading1"), "样式表应定义 Heading1");
            assertNotNull(doc.getStyles().getStyle("Heading2"), "样式表应定义 Heading2");
            assertTrue(doc.getDocument().getBody().xmlText().contains("outlineLvl"), "标题应写入大纲级别");
        }
    }

    /** Univer 列表项正文包在 <p> 里：符号和文字要在同一段，不能只有符号单独成段。 */
    @Test
    public void exportKeepsUniverListItemTextOnMarkerLine() throws Exception {
        String html = "<ul data-doc-type=\"bullet-list\"><li><p class=\"UniverNormal\"><span>项目一</span></p></li>"
                + "<li><p class=\"UniverNormal\"><span>项目二</span></p></li></ul>";

        byte[] docx = new HtmlDocxService().toDocx(html);
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            assertEquals(2, doc.getParagraphs().size());
            assertTrue(doc.getParagraphs().get(0).getText().startsWith("•"));
            assertTrue(doc.getParagraphs().get(0).getText().contains("项目一"));
            assertTrue(doc.getParagraphs().get(1).getText().contains("项目二"));
        }
    }

    /** 行内字号 / 字体要写进 run，不能只剩统一的正文样式。 */
    @Test
    public void exportKeepsInlineFontSizeAndFamily() throws Exception {
        String html = "<p><span style=\"font-size:20px;font-family:楷体\">大号楷体</span></p>";

        byte[] docx = new HtmlDocxService().toDocx(html);
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            XWPFRun run = doc.getParagraphs().get(0).getRuns().get(0);
            assertEquals(15.0, run.getFontSizeAsDouble(), 0.01, "20px 应为 15 磅");
            String xml = doc.getDocument().getBody().xmlText();
            assertTrue(xml.contains("w:sz w:val=\"30\""), xml);
            assertTrue(xml.contains("w:eastAsia=\"楷体\""), xml);
        }
    }

    /** 西文字体只作用于西文，中文字体不能被顶掉，否则中文回落到 Word 任意默认字体。 */
    @Test
    public void exportKeepsChineseFontForWesternFamily() throws Exception {
        byte[] docx = new HtmlDocxService().toDocx("<p><span style=\"font-family:Arial\">中文Arial</span></p>");
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            String xml = doc.getDocument().getBody().xmlText();
            assertTrue(xml.contains("w:ascii=\"Arial\""), xml);
            assertTrue(xml.contains("w:eastAsia=\"微软雅黑\""), xml);
        }
    }

    /** 代码块字号按 9.5 磅写，和行内代码一致，不能整块放大。 */
    @Test
    public void exportPreBlockUsesCodeSize() throws Exception {
        byte[] docx = new HtmlDocxService().toDocx("<pre>var a = 1;</pre>");
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            assertEquals(9.5, doc.getParagraphs().get(0).getRuns().get(0).getFontSizeAsDouble(), 0.01);
        }
    }

    /** 高亮块在 Word 里要有底色与左侧色条：div.callout 用行内样式，blockquote.callout 按类型补色。 */
    @Test
    public void exportKeepsCalloutTone() throws Exception {
        String html = "<div class=\"callout\" data-subtype=\"TIP\""
                + " style=\"border-left:4px solid #0969da;background-color:#ddf4ff;padding:8px 12px;\">"
                + "<div class=\"callout-info\" style=\"color:#0969da;font-weight:600;\">提示</div>"
                + "<div class=\"callout-content\"><p>高亮块正文一</p><p>高亮块正文二</p></div></div>"
                + "<blockquote class=\"callout\" data-subtype=\"WARNING\"><p>警告正文</p></blockquote>";

        byte[] docx = new HtmlDocxService().toDocx(html);
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            String xml = doc.getDocument().getBody().xmlText();
            assertTrue(xml.contains("高亮块正文一"), "callout 正文应保留");
            assertTrue(xml.contains("警告正文"), "blockquote callout 正文应保留");
            assertTrue(xml.contains("DDF4FF"), "TIP 行内底色应落到段落底纹");
            assertTrue(Pattern.compile("w:left[^>]*w:color=\"0969DA\"").matcher(xml).find(),
                    "TIP 行内色条应落到段落左边框");
            assertTrue(xml.contains("FFF8C5"), "无行内样式的 WARNING 按类型补底色");
            assertTrue(Pattern.compile("w:left[^>]*w:color=\"D4A72C\"").matcher(xml).find(),
                    "无行内样式的 WARNING 按类型补色条");
            long shaded = doc.getParagraphs().stream()
                    .filter(p -> p.getCTP().isSetPPr() && p.getCTP().getPPr().isSetShd())
                    .count();
            assertEquals(4, shaded, "两个 callout 的四个正文段落都应有底纹");
        }
    }

    @Test
    public void exportInlineOnlyCalloutKeepsOneParagraph() throws Exception {
        byte[] docx = new HtmlDocxService().toDocx("<blockquote class=\"callout\" data-subtype=\"TIP\">"
                + "前文<strong>重点</strong><span style=\"color:#D92D20\">结论</span></blockquote>");
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            assertEquals(1, doc.getParagraphs().size());
            assertEquals("前文重点结论", doc.getParagraphs().get(0).getText());
        }
    }

    /** 只有 Heading1-6 的 styles.xml 会让 xdocreport 反向转 HTML 失败，必须补 docDefaults 和 Normal。 */
    @Test
    public void exportProvidesDefaultStylesForReimport() throws Exception {
        byte[] docx = new HtmlDocxService().toDocx("<p>正文</p>");

        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(docx))) {
            assertTrue(doc.getStyles().getCtStyles().isSetDocDefaults(), "应有 docDefaults");
            assertNotNull(doc.getStyles().getStyle("Normal"), "应有 Normal 样式");
        }
    }
}

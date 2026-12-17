package com.hourglass.service;

import com.hourglass.common.AppException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** HTML 导入/保存的样式白名单：常用排版保留，可隐藏/遮挡/外链的样式丢弃。 */
class RequirementDocHtmlSanitizeTest {

    @Test
    void keepsCommonLayoutStyles() {
        String html = "<h2 style=\"font-size:22px;font-family:'Microsoft YaHei',sans-serif;"
                + "color:#1f2329;text-align:center;line-height:1.6;margin:12px 0 8px;\">标题</h2>"
                + "<table style=\"border-collapse:collapse;width:100%;\">"
                + "<tr><td colspan=\"2\" rowspan=\"2\" style=\"border:1px solid rgb(208, 211, 217);"
                + "padding:6px 10px;vertical-align:middle;background-color:#f5f7fa;\">单元格</td></tr></table>";

        String clean = RequirementDocService.sanitize(html);

        assertNotNull(clean);
        assertTrue(clean.contains("font-size"), clean);
        assertTrue(clean.contains("font-family"), clean);
        assertTrue(clean.contains("text-align"), clean);
        assertTrue(clean.contains("line-height"), clean);
        assertTrue(clean.contains("border"), clean);
        assertTrue(clean.contains("padding"), clean);
        assertTrue(clean.contains("background-color"), clean);
        assertTrue(clean.contains("colspan=\"2\""), clean);
        assertTrue(clean.contains("rowspan=\"2\""), clean);
    }

    @Test
    void keepsCodeLanguageClass() {
        /* 代码块语言只靠 class 传递：清洗必须保留，否则阅读页和分享页的标签会丢 */
        String clean = RequirementDocService.sanitize(
                "<pre class=\"language-sql\"><code class=\"language-sql\">select 1</code></pre>");

        assertNotNull(clean);
        assertTrue(clean.contains("language-sql"), clean);
        assertTrue(clean.contains("select 1"), clean);
    }

    @Test
    void dropsDangerousStylesAndAttributes() {
        String html = "<p style=\"position:fixed;display:none;background-image:url(https://evil/x.png);"
                + "color:red;\">可见文字</p>"
                + "<div style=\"width:expression(alert(1));\">x</div>"
                + "<script>alert(1)</script>";

        String clean = RequirementDocService.sanitize(html);

        assertNotNull(clean);
        assertTrue(clean.contains("可见文字"), clean);
        assertFalse(clean.contains("position"), clean);
        assertFalse(clean.contains("display"), clean);
        assertFalse(clean.contains("background-image"), clean);
        assertFalse(clean.contains("expression"), clean);
        assertFalse(clean.contains("<script"), clean);
        assertTrue(clean.contains("color: red"), clean);
    }

    @Test
    void keepsHgdocLinksAndRefMarker() {
        /* 站内文档引用链接：href 走 hgdoc:// 协议、data-hg-ref 标记目标，清洗不能剥掉 */
        String html = "<p>详见<a href=\"hgdoc://K100\" data-hg-ref=\"doc:K100\" title=\"t\">目标文档</a></p>"
                + "<p><a href=\"javascript:alert(1)\">恶意</a></p>";

        String clean = RequirementDocService.sanitize(html);

        assertNotNull(clean);
        assertTrue(clean.contains("href=\"hgdoc://K100\""), clean);
        assertTrue(clean.contains("data-hg-ref=\"doc:K100\""), clean);
        assertFalse(clean.contains("javascript:"), clean);
    }

    @Test
    void keepsUniverHeadingLevelMarkers() {
        /* Univer 标题靠 class + aria-level 表达层级：清洗剥掉后就退化成正文，Word 导出也跟着丢标题 */
        String html = "<p class=\"UniverHeading\" role=\"heading\" aria-level=\"2\" data-heading-level=\"2\">"
                + "<span>二级标题</span></p>";

        String clean = RequirementDocService.sanitize(html);

        assertNotNull(clean);
        assertTrue(clean.contains("UniverHeading"), clean);
        assertTrue(clean.contains("aria-level=\"2\""), clean);
        assertTrue(clean.contains("role=\"heading\""), clean);
    }

    @Test
    void keepsWordImageSizeAsInlineStyle() {
        /* Word 导入用 style 的 pt 宽高表达图片版面尺寸：清洗丢了这个，
           正文就只剩裸 <img>，编辑器导入会把图缩成 100×100 默认小图 */
        String html = "<p>截图</p><img src=\"data:image/png;base64,iVBORw0KGgo=\""
                + " style=\"width:240pt;height:180pt;\">";

        String clean = RequirementDocService.sanitize(html);

        assertNotNull(clean);
        assertTrue(clean.contains("width:320px"), clean);
        assertTrue(clean.contains("height:240px"), clean);
    }

    @Test
    void keepsDataSizeOverStyleFallback() {
        /* SunEditor 拖拽尺寸以 data-size 为准，仍转成行内 style */
        String html = "<img src=\"data:image/png;base64,iVBORw0KGgo=\""
                + " style=\"width:320px;height:240px;\" data-size=\"180px,90px\">";

        String clean = RequirementDocService.sanitize(html);

        assertNotNull(clean);
        assertTrue(clean.contains("style=\"width:180px;height:90px;\""), clean);
        assertFalse(clean.contains("data-size"), clean);
    }

    @Test
    void keepsImageWidthHeightAttributesAsInlineStyle() {
        /* Univer 拖拽 / Markdown 宽度工具条把缩放结果写成 width/height 属性：
           清洗后要转成行内 style，否则阅读页、分享页和 Word 导出都会退回原图尺寸 */
        String html = "<img src=\"data:image/png;base64,iVBORw0KGgo=\" width=\"300\" height=\"200\">";

        String clean = RequirementDocService.sanitize(html);

        assertNotNull(clean);
        assertTrue(clean.contains("width:300px;height:200px;"), clean);
        assertFalse(clean.contains("width=\"300\""), clean);
    }

    @Test
    void mergesImageAttributesWithPartialStyle() {
        /* 已有 style 只给了宽度时，属性里的高度仍要补进来 */
        String html = "<img src=\"data:image/png;base64,iVBORw0KGgo=\""
                + " style=\"width:320px;\" width=\"300\" height=\"200\">";

        String clean = RequirementDocService.sanitize(html);

        assertNotNull(clean);
        assertTrue(clean.contains("width:320px"), clean);
        assertTrue(clean.contains("height:200px"), clean);
    }

    @Test
    void keepsAttachmentImageWithQueryAndViewAction() {
        /* 正文图片带宽度参数（?w=1600）或走 view 路由时，清洗不能把图剥掉，查询参数原样保留 */
        String html = "<p>图</p><img src=\"/api/attachments/A1/download?w=1600\">"
                + "<img src='/api/attachments/A2/view?w=800'>";

        String clean = RequirementDocService.sanitize(html);

        assertNotNull(clean);
        assertTrue(clean.contains("src=\"/api/attachments/A1/download?w=1600\""), clean);
        assertTrue(clean.contains("src=\"/api/attachments/A2/view?w=800\""), clean);
    }

    @Test
    void rejectsOversizedHtmlInsteadOfTruncating() {
        String html = "<p>" + repeat('x', 12_000_001) + "</p>";

        AppException ex = assertThrows(AppException.class, () -> RequirementDocService.sanitize(html));

        assertTrue(ex.getMessage().contains("12MB"), ex.getMessage());
    }

    @Test
    void rejectsOversizedMarkdownInsteadOfTruncating() {
        String md = repeat('x', 12_000_001);

        AppException ex = assertThrows(AppException.class,
                () -> RequirementDocService.contentOf("markdown", md));

        assertTrue(ex.getMessage().contains("12MB"), ex.getMessage());
    }

    private static String repeat(char c, int n) {
        char[] arr = new char[n];
        java.util.Arrays.fill(arr, c);
        return new String(arr);
    }
}

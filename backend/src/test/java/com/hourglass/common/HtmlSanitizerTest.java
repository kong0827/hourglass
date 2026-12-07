package com.hourglass.common;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class HtmlSanitizerTest {

    @Test
    void keepsSunEditorResizeAsInlineStyle() {
        String out = HtmlSanitizer.taskDescription(
                "<p>看图</p><img src=\"/api/attachments/A1/download\" data-size=\"180px,90px\">");
        assertTrue(out.contains("style=\"width:180px;height:90px;\""), out);
        assertFalse(out.contains("data-size"), "data-size 已转成 style，不再原样保留：" + out);
    }

    @Test
    void keepsSunEditorV3ResizeAsInlineStyle() {
        String out = HtmlSanitizer.taskDescription(
                "<img src=\"/api/attachments/A1/download\" data-se-size=\"83.66%,auto\">");
        assertTrue(out.contains("style=\"width:83.66%;height:auto;\""), out);
        assertFalse(out.contains("data-se-size"), "v3 尺寸已转成 style：" + out);
    }

    @Test
    void keepsPercentResize() {
        String out = HtmlSanitizer.taskDescription(
                "<img src=\"/api/attachments/A1/download\" data-size=\"100%,auto\">");
        assertTrue(out.contains("style=\"width:100%;height:auto;\""), out);
    }

    @Test
    void keepsInlineStyleImageSize() {
        /* 粘贴/HTML 来源的图片尺寸写在行内 style 里：清属性时不能一起丢 */
        String out = HtmlSanitizer.taskDescription(
                "<img src=\"/api/attachments/A1/download\" style=\"width:240pt;height:180pt;\">");
        assertTrue(out.contains("width:320px"), out);
        assertTrue(out.contains("height:240px"), out);
    }

    @Test
    void ignoresMalformedDataSize() {
        String out = HtmlSanitizer.taskDescription(
                "<img src=\"/api/attachments/A1/download\" data-size=\"expression(alert(1)),auto\">");
        assertFalse(out != null && out.contains("style="), "非法尺寸不应写 style：" + out);
    }

    @Test
    void keepsLegacyPixelWidthHeight() {
        String out = HtmlSanitizer.taskDescription(
                "<img src=\"/api/attachments/A1/download\" width=\"640\" height=\"360\">");
        assertTrue(out.contains("width=\"640\"") && out.contains("height=\"360\""), out);
    }

    @Test
    void stripsDangerousImageAndStyle() {
        String out = HtmlSanitizer.taskDescription(
                "<p style=\"position:fixed;color:#333\">x</p>"
                        + "<img src=\"javascript:alert(1)\" onerror=\"alert(1)\">");
        assertFalse(out.contains("<img"), "非白名单图片来源应删除：" + out);
        assertFalse(out.contains("position"), "危险样式应剥掉：" + out);
        assertTrue(out.contains("color: #333"), "正常颜色保留：" + out);
    }

    @Test
    void emptyReturnsNull() {
        assertNull(HtmlSanitizer.taskDescription("   "));
        assertNull(HtmlSanitizer.taskDescription("<p><br></p>"));
    }

    /** 工具栏里有表格/分隔线/引用/代码块，服务端白名单不能剥掉，否则保存一次就丢内容 */
    @Test
    void keepsToolbarBlocks() {
        String out = HtmlSanitizer.taskDescription(
                "<blockquote><p>引用</p></blockquote><pre>code</pre><hr>"
                        + "<table><tbody><tr><td>格</td></tr></tbody></table>");
        assertTrue(out.contains("<blockquote>"), out);
        assertTrue(out.contains("<pre>"), out);
        assertTrue(out.contains("<hr>"), out);
        assertTrue(out.contains("<table>") && out.contains("<td>格</td>"), out);
    }

    @Test
    void stillStripsHeadings() {
        String out = HtmlSanitizer.taskDescription("<h2>标题</h2><p>正文</p>");
        assertFalse(out.contains("<h2"), out);
        assertTrue(out.contains("标题") && out.contains("<p>正文</p>"), out);
    }

    /** 伪装成附件路径的 javascript: src 必须删除（indexOf 匹配会放行） */
    @Test
    void stripsSpoofedAttachmentSrc() {
        String out = HtmlSanitizer.taskDescription(
                "<p>x</p><img src=\"javascript:alert(1)//api/attachments/A1/download\">");
        assertFalse(out != null && out.contains("<img"), "伪装附件前缀的危险 src 应删除：" + out);
    }
}

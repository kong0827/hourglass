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
    void keepsPercentResize() {
        String out = HtmlSanitizer.taskDescription(
                "<img src=\"/api/attachments/A1/download\" data-size=\"100%,auto\">");
        assertTrue(out.contains("style=\"width:100%;height:auto;\""), out);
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
}

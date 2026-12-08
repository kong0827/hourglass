package com.hourglass.service;

import com.hourglass.entity.Attachment;
import org.junit.jupiter.api.Test;

import java.util.Base64;
import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 保存时把内联 base64 图片抽成附件：格式覆盖、去重与失败回退。 */
class InlineImageServiceTest {

    private static final String PNG = Base64.getEncoder().encodeToString(
            new byte[]{(byte) 0x89, 'P', 'N', 'G', 1, 2, 3, 4});
    private static final String JPG = Base64.getEncoder().encodeToString(
            new byte[]{'J', 'P', 'G', 9, 8, 7});

    private final AttachmentService attachments = mock(AttachmentService.class);
    private final InlineImageService service = new InlineImageService(attachments);

    private void stubStore(String id) {
        when(attachments.storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any(byte[].class))).thenReturn(attachment(id));
    }

    private Attachment attachment(String id) {
        Attachment a = new Attachment();
        a.setId(id);
        return a;
    }

    private String extract(String format, String content) {
        return service.extract(format, content, "U1", "W1", "D1",
                AttachmentService.KIND_DOC, new HashMap<String, String>());
    }

    @Test
    void htmlInlineImageIsReplacedWithAttachmentUrl() {
        stubStore("A1");
        String html = "<p>图</p><img src=\"data:image/png;base64," + PNG + "\" alt=\"x\">";

        String out = extract("html", html);

        assertTrue(out.contains("src=\"/api/attachments/A1/download\""), out);
        assertTrue(out.indexOf("data:image/") < 0, "内联 base64 必须被替换");
        verify(attachments).storeInlineImage(eq("U1"), eq("W1"), eq("D1"),
                eq(AttachmentService.KIND_DOC), eq("inline.png"), eq("image/png"), any(byte[].class));
    }

    @Test
    void jpegMimeMapsToJpgExtensionAndContentType() {
        stubStore("A2");

        extract("html", "<img src='data:image/jpeg;base64," + JPG + "'>");

        verify(attachments).storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                eq("inline.jpg"), eq("image/jpeg"), any(byte[].class));
    }

    @Test
    void markdownImageSyntaxIsReplaced() {
        stubStore("A3");
        String md = "看图 ![截图](data:image/png;base64," + PNG + ") 结束";

        String out = extract("markdown", md);

        assertTrue(out.contains("![截图](/api/attachments/A3/download)"), out);
        assertTrue(out.indexOf("data:image/") < 0);
    }

    @Test
    void markdownWithMixedHtmlImageHandlesBothForms() {
        stubStore("A4");
        String md = "<img src=\"data:image/png;base64," + PNG + "\">\n"
                + "![b](data:image/png;base64," + PNG + ")";

        String out = extract("markdown", md);

        assertTrue(out.contains("src=\"/api/attachments/A4/download\""));
        assertTrue(out.contains("![b](/api/attachments/A4/download)"));
        /* 同一张图按内容去重：只落一份附件 */
        verify(attachments, times(1)).storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any(byte[].class));
    }

    @Test
    void univerSnapshotDataUrlIsReplaced() {
        stubStore("A5");
        String json = "{\"resources\":{\"r1\":\"data:image/png;base64," + PNG + "\"}}";

        String out = extract("univer", json);

        assertEquals("{\"resources\":{\"r1\":\"/api/attachments/A5/download\"}}", out);
    }

    @Test
    void sheetSnapshotUsesRawReplacementToo() {
        stubStore("A6");

        String out = extract("sheet", "{\"v\":\"data:image/jpeg;base64," + JPG + "\"}");

        assertTrue(out.contains("/api/attachments/A6/download"));
        assertTrue(out.indexOf("data:image/") < 0);
    }

    @Test
    void repeatedImageInSameSaveIsDedupedByContent() {
        stubStore("A7");
        Map<String, String> seen = new HashMap<String, String>();
        String html = "<img src=\"data:image/png;base64," + PNG + "\">"
                + "<img src=\"data:image/png;base64," + PNG + "\">";

        String out = service.extract("html", html, "U1", "W1", "D1",
                AttachmentService.KIND_DOC, seen);

        assertEquals("<img src=\"/api/attachments/A7/download\">"
                + "<img src=\"/api/attachments/A7/download\">", out);
        verify(attachments, times(1)).storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any(byte[].class));
    }

    @Test
    void seenMapSharedAcrossContentAndSheetKeepsSingleAttachment() {
        stubStore("A8");
        Map<String, String> seen = new HashMap<String, String>();

        String one = service.extract("html", "<img src=\"data:image/png;base64," + PNG + "\">",
                "U1", "W1", "D1", AttachmentService.KIND_DOC, seen);
        String two = service.extract("sheet", "{\"v\":\"data:image/png;base64," + PNG + "\"}",
                "U1", "W1", "D1", AttachmentService.KIND_DOC, seen);

        assertTrue(one.contains("/api/attachments/A8/download"));
        assertTrue(two.contains("/api/attachments/A8/download"));
        verify(attachments, times(1)).storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any(byte[].class));
    }

    @Test
    void contentWithoutInlineImageIsReturnedAsIs() {
        String html = "<p>没有图片</p>";

        String out = extract("html", html);

        assertSame(html, out);
        verify(attachments, never()).storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any(byte[].class));
    }

    @Test
    void invalidBase64KeepsOriginalDataUrl() {
        String bad = "<img src=\"data:image/png;base64,@@@\">";

        String out = extract("html", bad);

        assertEquals(bad, out);
        verify(attachments, never()).storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any(byte[].class));
    }

    @Test
    void oversizedImageKeepsOriginalDataUrl() {
        StringBuilder huge = new StringBuilder("data:image/png;base64,");
        for (int i = 0; i < 3_000_001; i++) {
            huge.append('A');
        }
        String html = "<img src=\"" + huge + "\">";

        String out = extract("html", html);

        assertEquals(html, out);
        verify(attachments, never()).storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any(byte[].class));
    }

    @Test
    void storeFailureFallsBackToInlineAndOtherImagesStillConvert() {
        when(attachments.storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any(byte[].class)))
                .thenThrow(new RuntimeException("磁盘不可写"))
                .thenReturn(attachment("A9"));
        String html = "<img src=\"data:image/png;base64," + PNG + "\">"
                + "<img src=\"data:image/jpeg;base64," + JPG + "\">";

        String out = extract("html", html);

        assertTrue(out.indexOf("data:image/png;base64," + PNG) >= 0, "失败的那张保留 base64");
        assertTrue(out.contains("/api/attachments/A9/download"), "其余图片正常抽取");
    }
}

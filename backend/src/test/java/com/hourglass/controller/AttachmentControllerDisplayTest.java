package com.hourglass.controller;

import com.hourglass.common.LoginUser;
import com.hourglass.entity.Attachment;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AttachmentService;
import com.hourglass.service.DocPreviewService;
import com.hourglass.service.WorkspaceService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** 正文图片展示档：缩小生效、不放大、非图片回退原图、变体落盘缓存。 */
class AttachmentControllerDisplayTest {

    @TempDir
    Path dir;

    private MockMvc mvc;
    private File original;

    @BeforeEach
    void setUp() throws Exception {
        AttachmentService attachmentService = mock(AttachmentService.class);
        WorkspaceService workspaceService = mock(WorkspaceService.class);
        Workspace ws = new Workspace();
        ws.setId("W1");
        when(workspaceService.resolve(eq("U1"), any())).thenReturn(ws);

        original = dir.resolve("a1.png").toFile();
        writeNoisePng(original, 2400, 600);

        Attachment a = new Attachment();
        a.setId("a1");
        a.setFilename("截图.png");
        a.setStoredName("a1.png");
        when(attachmentService.getVisible(eq("W1"), eq("U1"), eq("a1"))).thenReturn(a);
        when(attachmentService.fileOf(any())).thenReturn(original);

        mvc = MockMvcBuilders.standaloneSetup(new AttachmentController(attachmentService,
                mock(DocPreviewService.class), workspaceService)).build();

        LoginUser user = new LoginUser("U1", "u1", "x", "我", "user");
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities()));
    }

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void shrinksToRequestedWidthForDisplay() throws Exception {
        byte[] body = mvc.perform(get("/api/attachments/a1/download").param("w", "1600"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();

        BufferedImage img = ImageIO.read(new ByteArrayInputStream(body));
        assertEquals(1600, img.getWidth());
        assertEquals(400, img.getHeight());
        assertTrue(body.length < original.length(), "展示档应小于原图");
        File variant = new File(new File(dir.toFile(), "var"), "a1.png-w1600.png");
        assertTrue(variant.isFile(), "展示档应落盘缓存");
        assertArrayEquals(Files.readAllBytes(variant.toPath()), body, "第二次访问应命中缓存");
    }

    @Test
    void keepsOriginalWhenAlreadyNarrowerThanRequested() throws Exception {
        writeNoisePng(original, 800, 400);
        byte[] body = mvc.perform(get("/api/attachments/a1/download").param("w", "1600"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();
        assertArrayEquals(Files.readAllBytes(original.toPath()), body, "不放大，直接回原图");
    }

    @Test
    void returnsOriginalWithoutWidthParam() throws Exception {
        byte[] body = mvc.perform(get("/api/attachments/a1/download"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();
        assertArrayEquals(Files.readAllBytes(original.toPath()), body);
    }

    @Test
    void nonImageFallsBackToOriginal() throws Exception {
        original = dir.resolve("a1.txt").toFile();
        byte[] text = "历史附件".getBytes(StandardCharsets.UTF_8);
        Files.write(original.toPath(), text);
        Attachment a = new Attachment();
        a.setId("a1");
        a.setFilename("说明.txt");
        a.setStoredName("a1.txt");
        AttachmentService attachmentService = mock(AttachmentService.class);
        WorkspaceService workspaceService = mock(WorkspaceService.class);
        Workspace ws = new Workspace();
        ws.setId("W1");
        when(workspaceService.resolve(eq("U1"), any())).thenReturn(ws);
        when(attachmentService.getVisible(eq("W1"), eq("U1"), eq("a1"))).thenReturn(a);
        when(attachmentService.fileOf(any())).thenReturn(original);
        MvcResult res = MockMvcBuilders.standaloneSetup(new AttachmentController(attachmentService,
                        mock(DocPreviewService.class), workspaceService)).build()
                .perform(get("/api/attachments/a1/download").param("w", "1600"))
                .andExpect(status().isOk())
                .andReturn();
        assertArrayEquals(text, res.getResponse().getContentAsByteArray());
        assertFalse(new File(dir.toFile(), "var").exists(), "非图片不生成展示档");
    }

    private static void writeNoisePng(File file, int w, int h) throws Exception {
        BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        Random rnd = new Random(7);
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                img.setRGB(x, y, rnd.nextInt(0xffffff));
            }
        }
        ImageIO.write(img, "png", file);
    }
}
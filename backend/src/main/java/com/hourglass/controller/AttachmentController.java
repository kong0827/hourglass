package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.AppException;
import com.hourglass.common.CurrentUser;
import com.hourglass.common.CurrentWorkspace;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.entity.Attachment;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AttachmentService;
import com.hourglass.service.DocPreviewService;
import com.hourglass.service.WorkspaceService;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.net.URLEncoder;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;

@RestController
public class AttachmentController {

    /** 服务端按扩展名定 MIME，不信任上传方声明的 Content-Type */
    private static final Map<String, String> EXT_MIME = new HashMap<String, String>();

    static {
        EXT_MIME.put("jpg", "image/jpeg");
        EXT_MIME.put("jpeg", "image/jpeg");
        EXT_MIME.put("png", "image/png");
        EXT_MIME.put("gif", "image/gif");
        EXT_MIME.put("webp", "image/webp");
        EXT_MIME.put("pdf", "application/pdf");
        EXT_MIME.put("txt", "text/plain");
        EXT_MIME.put("md", "text/plain");
        EXT_MIME.put("html", "text/html");
        EXT_MIME.put("htm", "text/html");
        EXT_MIME.put("zip", "application/zip");
        EXT_MIME.put("7z", "application/x-7z-compressed");
        EXT_MIME.put("rar", "application/vnd.rar");
        EXT_MIME.put("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        EXT_MIME.put("doc", "application/msword");
        EXT_MIME.put("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
        EXT_MIME.put("xls", "application/vnd.ms-excel");
        EXT_MIME.put("ppt", "application/vnd.ms-powerpoint");
        EXT_MIME.put("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation");
    }

    private final AttachmentService attachmentService;
    private final DocPreviewService docPreviewService;
    private final WorkspaceService workspaceService;
    /* 展示档变体按文件分段加锁：同一附件并发首访时只生成一次，不同附件互不等待 */
    private final Object[] variantLocks = new Object[16];

    public AttachmentController(AttachmentService attachmentService, DocPreviewService docPreviewService,
                                WorkspaceService workspaceService) {
        this.attachmentService = attachmentService;
        this.docPreviewService = docPreviewService;
        this.workspaceService = workspaceService;
        for (int i = 0; i < variantLocks.length; i++) {
            variantLocks[i] = new Object();
        }
    }

    @GetMapping("/api/tasks/{taskId}/attachments")
    public ApiResult<com.hourglass.dto.PageResult<Attachment>> list(
            @PathVariable String taskId,
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(attachmentService.list(ws.getId(), userId, taskId, AttachmentService.KIND_TASK,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    @PostMapping("/api/tasks/{taskId}/attachments")
    public ApiResult<Attachment> upload(@PathVariable String taskId, @RequestParam("file") MultipartFile file,
                                        @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(attachmentService.upload(userId, ws.getId(), taskId, AttachmentService.KIND_TASK, file));
    }

    /**
     * 任务描述内图片上传：与任务附件共用 KIND_TASK 存储，但返回编辑器友好的 URL 对象。
     * 图片作为描述内容的一部分，删除/清理策略与任务附件一致。
     */
    @PostMapping("/api/tasks/{taskId}/description-images")
    public ApiResult<Map<String, Object>> uploadDescriptionImage(
            @PathVariable String taskId, @RequestParam("file") MultipartFile file,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String original = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
        String ext = original.lastIndexOf('.') >= 0
                ? original.substring(original.lastIndexOf('.') + 1).toLowerCase()
                : "";
        if (!"jpg".equals(ext) && !"jpeg".equals(ext) && !"png".equals(ext)
                && !"gif".equals(ext) && !"webp".equals(ext)) {
            throw AppException.badRequest("描述图片只支持 jpg/png/gif/webp");
        }
        Attachment a = attachmentService.upload(userId, ws.getId(), taskId, AttachmentService.KIND_TASK, file);
        Map<String, Object> map = new HashMap<String, Object>();
        map.put("id", a.getId());
        map.put("url", "/api/attachments/" + a.getId() + "/download");
        map.put("filename", a.getFilename());
        return ApiResult.ok(map);
    }

    /**
     * 新建前粘贴的图片：先按草稿保存到上传者名下（仅本人可见），
     * 任务创建/保存时按正文引用认领为正式附件，和主流工具"边填边传"一致。
     */
    @PostMapping("/api/draft-images")
    public ApiResult<Map<String, Object>> uploadDraftImage(@RequestParam("file") MultipartFile file,
                                                           @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        assertImageExt(file, "描述图片");
        Attachment a = attachmentService.uploadDraftImage(userId, ws.getId(), file);
        Map<String, Object> map = new HashMap<String, Object>();
        map.put("id", a.getId());
        map.put("url", "/api/attachments/" + a.getId() + "/download");
        map.put("filename", a.getFilename());
        return ApiResult.ok(map);
    }

    /** T2.1 / T2.3：需求池需求附件（attachment 泛化 target=demand） */
    @GetMapping("/api/demands/{demandId}/attachments")
    public ApiResult<com.hourglass.dto.PageResult<Attachment>> listDemand(
            @PathVariable String demandId,
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(attachmentService.list(ws.getId(), userId, demandId, AttachmentService.KIND_DEMAND,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    @PostMapping("/api/demands/{demandId}/attachments")
    public ApiResult<Attachment> uploadDemand(@PathVariable String demandId, @RequestParam("file") MultipartFile file,
                                              @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(attachmentService.upload(userId, ws.getId(), demandId, AttachmentService.KIND_DEMAND, file));
    }

    @PostMapping("/api/demands/{demandId}/description-images")
    public ApiResult<Map<String, Object>> uploadDemandDescriptionImage(
            @PathVariable String demandId, @RequestParam("file") MultipartFile file,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        assertImageExt(file, "描述图片");
        Attachment a = attachmentService.upload(userId, ws.getId(), demandId, AttachmentService.KIND_DEMAND, file);
        Map<String, Object> map = new HashMap<String, Object>();
        map.put("id", a.getId());
        map.put("url", "/api/attachments/" + a.getId() + "/download");
        map.put("filename", a.getFilename());
        return ApiResult.ok(map);
    }

    /** 需求池评论附件：评论先创建、附件随后上传（列表通过评论视图一并返回） */
    @PostMapping("/api/demand-comments/{commentId}/attachments")
    public ApiResult<Attachment> uploadDemandComment(@PathVariable String commentId,
                                                     @RequestParam("file") MultipartFile file,
                                                     @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(attachmentService.upload(userId, ws.getId(), commentId,
                AttachmentService.KIND_DEMAND_COMMENT, file));
    }

    /** 文档评论附件：评论先创建、附件随后上传（列表通过评论视图一并返回） */
    @PostMapping("/api/req-doc-comments/{commentId}/attachments")
    public ApiResult<Attachment> uploadDocComment(@PathVariable String commentId,
                                                  @RequestParam("file") MultipartFile file,
                                                  @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(attachmentService.upload(userId, ws.getId(), commentId,
                AttachmentService.KIND_DOC_COMMENT, file));
    }

    /** 版本评论附件：评论先创建、附件随后上传（列表通过评论视图一并返回） */
    @PostMapping("/api/version-comments/{commentId}/attachments")
    public ApiResult<Attachment> uploadVersionComment(@PathVariable String commentId,
                                                      @RequestParam("file") MultipartFile file,
                                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(attachmentService.upload(userId, ws.getId(), commentId,
                AttachmentService.KIND_VERSION_COMMENT, file));
    }

    /* ---------------- 定时提醒附件 ---------------- */

    /** 提醒先创建、附件随后上传；设置人与收件人都能看，只有设置人能传 */
    @GetMapping("/api/reminders/{reminderId}/attachments")
    public ApiResult<com.hourglass.dto.PageResult<Attachment>> listReminder(
            @PathVariable String reminderId,
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(attachmentService.list(ws.getId(), userId, reminderId, AttachmentService.KIND_REMINDER,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    @PostMapping("/api/reminders/{reminderId}/attachments")
    public ApiResult<Attachment> uploadReminder(@PathVariable String reminderId,
                                                @RequestParam("file") MultipartFile file,
                                                @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(attachmentService.uploadReminderAttachment(userId, ws.getId(), reminderId, file));
    }

    /* ---------------- 需求文档附件 ---------------- */

    @GetMapping("/api/req-docs/{docId}/attachments")
    public ApiResult<com.hourglass.dto.PageResult<Attachment>> listDoc(
            @PathVariable String docId,
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(attachmentService.list(ws.getId(), userId, docId, AttachmentService.KIND_DOC,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    @PostMapping("/api/req-docs/{docId}/attachments")
    public ApiResult<Attachment> uploadDoc(@PathVariable String docId, @RequestParam("file") MultipartFile file,
                                           @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(attachmentService.upload(userId, ws.getId(), docId, AttachmentService.KIND_DOC, file));
    }

    /** 文档正文内图片上传：与文档附件共用 KIND_DOC 存储，返回编辑器友好的 URL 对象 */
    @PostMapping("/api/req-docs/{docId}/content-images")
    public ApiResult<Map<String, Object>> uploadDocContentImage(
            @PathVariable String docId, @RequestParam("file") MultipartFile file,
            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        String original = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
        String ext = original.lastIndexOf('.') >= 0
                ? original.substring(original.lastIndexOf('.') + 1).toLowerCase()
                : "";
        if (!"jpg".equals(ext) && !"jpeg".equals(ext) && !"png".equals(ext)
                && !"gif".equals(ext) && !"webp".equals(ext)) {
            throw AppException.badRequest("正文图片只支持 jpg/png/gif/webp");
        }
        Attachment a = attachmentService.upload(userId, ws.getId(), docId, AttachmentService.KIND_DOC, file);
        Map<String, Object> map = new HashMap<String, Object>();
        map.put("id", a.getId());
        map.put("url", "/api/attachments/" + a.getId() + "/download");
        map.put("filename", a.getFilename());
        return ApiResult.ok(map);
    }

    /**
     * 附件下载；正文图片可带 w= 取展示档（只缩小不放大、落盘缓存）。
     * 非图片、gif、原图不宽于 w、解码失败一律回原图，历史文档里已存的地址因此不受影响。
     */
    @GetMapping("/api/attachments/{id}/download")
    public ResponseEntity<Resource> download(@PathVariable String id,
                                             @RequestParam(required = false) String workspace,
                                             @RequestParam(name = "w", required = false) Integer w) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        Attachment a = attachmentService.getVisible(ws.getId(), userId, id);
        File file = attachmentService.fileOf(a);
        if (!file.exists()) {
            throw AppException.notFound("附件文件不存在：" + a.getFilename());
        }
        String ext = extOfStored(a.getStoredName());
        if (w != null) {
            ResponseEntity<Resource> variant = displayVariant(a, file, ext, w);
            if (variant != null) {
                return variant;
            }
        }
        String encoded;
        try {
            encoded = URLEncoder.encode(a.getFilename(), "UTF-8").replace("+", "%20");
        } catch (Exception e) {
            encoded = "attachment";
        }
        boolean html = "html".equals(ext) || "htm".equals(ext);
        ResponseEntity.BodyBuilder builder = ResponseEntity.ok()
                /* HTML 是用户上传的可执行文档：直接打开时改为下载，避免与本应用同源渲染 */
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        (html ? "attachment" : "inline") + "; filename*=UTF-8''" + encoded)
                .header(HttpHeaders.CACHE_CONTROL, "private, max-age=86400")
                .header("X-Content-Type-Options", "nosniff")
                .contentType(mediaTypeOf(a.getStoredName()));
        if (html) {
            /* 兜底：即使被内嵌或强制 inline 打开，也禁止脚本、表单与同源访问 */
            builder.header("Content-Security-Policy", "sandbox");
        }
        return builder.body(new FileSystemResource(file));
    }

    /** 附件在线预览：doc/docx 服务端转 HTML（md/txt/xls/xlsx 由前端渲染） */
    @GetMapping("/api/attachments/{id}/preview")
    public ApiResult<Map<String, String>> preview(@PathVariable String id,
                                                  @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        Attachment a = attachmentService.getVisible(ws.getId(), userId, id);
        File file = attachmentService.fileOf(a);
        if (!file.exists()) {
            throw AppException.notFound("附件文件不存在：" + a.getFilename());
        }
        return ApiResult.ok(docPreviewService.preview(file, extOfStored(a.getStoredName())));
    }

    /** 缩略图：小尺寸预览用，避免移动端为 34px 缩略图全量下载原图 */
    @GetMapping("/api/attachments/{id}/thumb")
    public ResponseEntity<?> thumb(@PathVariable String id,
                                   @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        Attachment a = attachmentService.getVisible(ws.getId(), userId, id);
        File file = attachmentService.fileOf(a);
        if (!file.exists()) {
            throw AppException.notFound("附件文件不存在：" + a.getFilename());
        }
        String ext = extOfStored(a.getStoredName());
        boolean decodable = "jpg".equals(ext) || "jpeg".equals(ext) || "png".equals(ext) || "gif".equals(ext);
        if (decodable) {
            try {
                ResponseEntity<byte[]> res = buildThumb(file, ext);
                if (res != null) {
                    return res;
                }
            } catch (Exception e) {
                // 解码失败则回退原图
            }
        }
        return download(id, workspace, null);
    }

    private static final int THUMB_MAX = 200;
    private static final int DISPLAY_MIN_W = 200;
    private static final int DISPLAY_MAX_W = 2048;
    /* 正文展示档 JPEG 质量：截图文字多，低于 0.8 会出现色块 */
    private static final float DISPLAY_JPEG_QUALITY = 0.85f;

    /**
     * 读取时按整数倍采样再解码：解码像素量始终限制在 (2*上限)^2 内，
     * 大尺寸压缩图不会先整张解码，避免拖垮堆内存；输出宽高均不超过上限。
     * onlyIfDownscale 用于展示档：原图本来就不宽于上限时返回 null，调用方回原图。
     */
    private byte[] scaledBytes(File file, String ext, int maxW, int maxH, float jpegQuality,
                               boolean onlyIfDownscale) throws IOException {
        ImageInputStream iis = ImageIO.createImageInputStream(file);
        if (iis == null) {
            return null;
        }
        try {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(iis);
            if (!readers.hasNext()) {
                return null;
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(iis, true, true);
                int sw = reader.getWidth(0);
                int sh = reader.getHeight(0);
                if (sw <= 0 || sh <= 0) {
                    return null;
                }
                if (onlyIfDownscale && sw <= maxW) {
                    return null;
                }
                long stepW = (long) maxW * 2;
                long stepH = (long) maxH * 2;
                int step = (int) Math.max(1, Math.max(sw / stepW, sh / stepH));
                ImageReadParam param = reader.getDefaultReadParam();
                if (step > 1) {
                    param.setSourceSubsampling(step, step, 0, 0);
                }
                BufferedImage src = reader.read(0, param);
                int dw = src.getWidth();
                int dh = src.getHeight();
                double scale = Math.min(1.0, Math.min(maxW / (double) dw, maxH / (double) dh));
                int tw = Math.max(1, (int) Math.round(dw * scale));
                int th = Math.max(1, (int) Math.round(dh * scale));
                boolean alpha = "png".equals(ext) || "gif".equals(ext);
                BufferedImage dst = new BufferedImage(tw, th,
                        alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
                Graphics2D g = dst.createGraphics();
                if (!alpha) {
                    g.setColor(Color.WHITE);
                    g.fillRect(0, 0, tw, th);
                }
                g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
                g.drawImage(src, 0, 0, tw, th, null);
                g.dispose();
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                if (alpha) {
                    ImageIO.write(dst, "png", out);
                } else {
                    writeJpeg(dst, jpegQuality, out);
                }
                return out.toByteArray();
            } finally {
                reader.dispose();
            }
        } finally {
            iis.close();
        }
    }

    private static void writeJpeg(BufferedImage img, float quality, ByteArrayOutputStream out) throws IOException {
        Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpeg");
        if (!writers.hasNext()) {
            ImageIO.write(img, "jpg", out);
            return;
        }
        ImageWriter writer = writers.next();
        try {
            ImageOutputStream ios = ImageIO.createImageOutputStream(out);
            try {
                writer.setOutput(ios);
                ImageWriteParam param = writer.getDefaultWriteParam();
                param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
                param.setCompressionQuality(quality);
                writer.write(null, new IIOImage(img, null, null), param);
            } finally {
                ios.close();
            }
        } finally {
            writer.dispose();
        }
    }

    private ResponseEntity<byte[]> buildThumb(File file, String ext) throws IOException {
        byte[] bytes = scaledBytes(file, ext, THUMB_MAX, THUMB_MAX, 0.75f, false);
        if (bytes == null) {
            return null;
        }
        boolean alpha = "png".equals(ext) || "gif".equals(ext);
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "private, max-age=86400")
                .contentType(MediaType.parseMediaType(alpha ? "image/png" : "image/jpeg"))
                .body(bytes);
    }

    /** 正文展示档：只缩小静态图；gif 保动画、webp 等 JDK8 解不了的格式一律回退原图 */
    private ResponseEntity<Resource> displayVariant(Attachment a, File file, String ext, int requested) {
        if (!"jpg".equals(ext) && !"jpeg".equals(ext) && !"png".equals(ext)) {
            return null;
        }
        int width = Math.max(DISPLAY_MIN_W, Math.min(DISPLAY_MAX_W, requested));
        try {
            byte[] bytes = variantBytes(a, file, ext, width);
            if (bytes == null) {
                return null;
            }
            return ResponseEntity.ok()
                    .header(HttpHeaders.CACHE_CONTROL, "private, max-age=86400")
                    .header("X-Content-Type-Options", "nosniff")
                    .contentType(MediaType.parseMediaType("png".equals(ext) ? "image/png" : "image/jpeg"))
                    .body(new ByteArrayResource(bytes));
        } catch (Exception e) {
            return null;
        }
    }

    private byte[] variantBytes(Attachment a, File file, String ext, int width) throws IOException {
        String outExt = "png".equals(ext) ? "png" : "jpg";
        File vdir = new File(file.getAbsoluteFile().getParentFile(), "var");
        File cache = new File(vdir, a.getStoredName() + "-w" + width + "." + outExt);
        if (isFresh(cache, file)) {
            return Files.readAllBytes(cache.toPath());
        }
        synchronized (variantLocks[(cache.getName().hashCode() & 0x7fffffff) % variantLocks.length]) {
            if (isFresh(cache, file)) {
                return Files.readAllBytes(cache.toPath());
            }
            byte[] bytes = scaledBytes(file, ext, width, Integer.MAX_VALUE, DISPLAY_JPEG_QUALITY, true);
            if (bytes == null) {
                return null;
            }
            try {
                Files.createDirectories(vdir.toPath());
                File tmp = new File(vdir, cache.getName() + ".tmp-" + System.nanoTime());
                Files.write(tmp.toPath(), bytes);
                try {
                    Files.move(tmp.toPath(), cache.toPath(), StandardCopyOption.REPLACE_EXISTING,
                            StandardCopyOption.ATOMIC_MOVE);
                } catch (Exception atomicFailed) {
                    Files.move(tmp.toPath(), cache.toPath(), StandardCopyOption.REPLACE_EXISTING);
                }
            } catch (Exception ignore) {
                /* 缓存目录不可写时照常返回本次结果，下次访问重算 */
            }
            return bytes;
        }
    }

    private static boolean isFresh(File cache, File source) {
        return cache.isFile() && cache.length() > 0 && cache.lastModified() >= source.lastModified();
    }

    @DeleteMapping("/api/attachments/{id}")
    public ApiResult<Void> delete(@PathVariable String id, @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        attachmentService.delete(userId, ws.getId(), id);
        return ApiResult.ok();
    }

    /** 在线编辑整体覆盖保存（智能表格回写）：保留附件 id/文件名 */
    @PostMapping("/api/attachments/{id}/content")
    public ApiResult<Attachment> overwriteContent(@CurrentWorkspace WorkspaceCtx ctx,
                                                  @PathVariable String id,
                                                  @RequestParam("file") MultipartFile file) {
        return ApiResult.ok(attachmentService.overwriteContent(ctx.getUserId(), ctx.getWsId(), id, file));
    }

    private MediaType mediaTypeOf(String storedName) {
        int idx = storedName == null ? -1 : storedName.lastIndexOf('.');
        String ext = idx >= 0 ? storedName.substring(idx + 1).toLowerCase(Locale.ROOT) : "";
        String mime = EXT_MIME.get(ext);
        if (mime == null) {
            return MediaType.APPLICATION_OCTET_STREAM;
        }
        return MediaType.parseMediaType(mime);
    }

    private String extOfStored(String storedName) {
        int idx = storedName == null ? -1 : storedName.lastIndexOf('.');
        return idx >= 0 ? storedName.substring(idx + 1).toLowerCase(Locale.ROOT) : "";
    }

    private static void assertImageExt(MultipartFile file, String label) {
        String original = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
        int idx = original.lastIndexOf('.');
        String ext = idx >= 0 ? original.substring(idx + 1).toLowerCase(Locale.ROOT) : "";
        if (!"jpg".equals(ext) && !"jpeg".equals(ext) && !"png".equals(ext)
                && !"gif".equals(ext) && !"webp".equals(ext)) {
            throw AppException.badRequest(label + "只支持 jpg/png/gif/webp");
        }
    }
}

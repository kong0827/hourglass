package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.AppException;
import com.hourglass.common.AppLimits;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.AiDocStalenessResponse;
import com.hourglass.dto.ReqDocActivityView;
import com.hourglass.dto.ReqDocMovePreview;
import com.hourglass.dto.ReqDocMoveRequest;
import com.hourglass.dto.ReqDocNotifyRequest;
import com.hourglass.dto.ReqDocPublishRequest;
import com.hourglass.dto.ReqDocRenameRequest;
import com.hourglass.dto.ReqDocReorderRequest;
import com.hourglass.dto.ReqDocRestoreRequest;
import com.hourglass.dto.ReqDocSaveRequest;
import com.hourglass.dto.ReqDocShareRequest;
import com.hourglass.dto.ReqDocShareResponse;
import com.hourglass.dto.ReqDocStatusRequest;
import com.hourglass.dto.ReqDocView;
import com.hourglass.dto.ReqDocVisibilityRequest;
import com.hourglass.entity.Attachment;
import com.hourglass.entity.ReqDocShare;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.RequirementDocHistory;
import com.hourglass.entity.Task;
import com.hourglass.entity.WorkActivity;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AttachmentService;
import com.hourglass.service.DocEditLeaseService;
import com.hourglass.service.DocStalenessService;
import com.hourglass.service.HtmlDocxService;
import com.hourglass.service.HtmlPdfService;
import com.hourglass.service.RequirementDocService;
import com.hourglass.service.RequirementDocTrashService;
import com.hourglass.service.TaskCommandService;
import com.hourglass.service.WorkspaceService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 需求（项目下的需求文档）。
 * 层级：空间 → 项目(/api/reqs) → 需求(/api/req-docs) → 任务(task.reqDocId)
 */
@RestController
public class RequirementDocController {

    /**
     * 导出前把正文里的站内附件图 src 转成 data URI；HtmlDocxService 只认 data: 图片。
     * 快照导出的 HTML 可能带绝对地址（http://host/hourglass/api/attachments/...），
     * 这里允许任意前缀，只按附件 id 识别。
     */
    private static final Pattern ATT_IMG_SRC =
            Pattern.compile("src=\"(?:[^\"]*?/)?api/attachments/([A-Za-z0-9_-]+)/(?:download|thumb|preview|view)(?:\\?[^\"]*)?\"");
    /** 单图内联上限：超过则保持原 src，导出时按 [alt] 占位 */
    private static final long EXPORT_IMG_MAX_BYTES = 20L * 1024 * 1024;

    /** Word 导入与附件共用同一个单文件上限 */
    @Value("${app.upload.max-bytes:" + AppLimits.UPLOAD_MAX_BYTES + "}")
    private long maxUploadBytes = AppLimits.UPLOAD_MAX_BYTES;

    private final RequirementDocService docService;
    private final RequirementDocTrashService trashService;
    private final WorkspaceService workspaceService;
    private final HtmlDocxService htmlDocxService;
    private final HtmlPdfService htmlPdfService;
    private final AttachmentService attachmentService;
    private final DocStalenessService stalenessService;
    private final DocEditLeaseService editLeaseService;
    private final TaskCommandService taskCommandService;

    public RequirementDocController(RequirementDocService docService, RequirementDocTrashService trashService,
                                    WorkspaceService workspaceService,
                                    HtmlDocxService htmlDocxService, HtmlPdfService htmlPdfService,
                                    AttachmentService attachmentService,
                                    DocStalenessService stalenessService,
                                    DocEditLeaseService editLeaseService,
                                    TaskCommandService taskCommandService) {
        this.docService = docService;
        this.trashService = trashService;
        this.workspaceService = workspaceService;
        this.htmlDocxService = htmlDocxService;
        this.htmlPdfService = htmlPdfService;
        this.attachmentService = attachmentService;
        this.stalenessService = stalenessService;
        this.editLeaseService = editLeaseService;
        this.taskCommandService = taskCommandService;
    }

    /** 需求列表（含所属项目名、关联任务数、正文摘要），不含完整正文；keyword 按标题/正文模糊搜索 */
    @GetMapping("/api/req-docs")
    public ApiResult<PageResult<ReqDocView>> list(@RequestParam(required = false) String workspace,
                                                  @RequestParam(required = false) String reqId,
                                                  @RequestParam(required = false) String categoryId,
                                                  @RequestParam(required = false, defaultValue = "false") boolean spaceOnly,
                                                  @RequestParam(required = false) String keyword,
                                                  @RequestParam(required = false) Integer offset,
                                                  @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.page(ws.getId(), userId, reqId, categoryId, spaceOnly, keyword,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    /** 需求详情（含正文 HTML） */
    @GetMapping("/api/req-docs/{id}")
    public ApiResult<RequirementDoc> get(@PathVariable String id,
                                        @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.getVisible(ws.getId(), userId, id));
    }

    /** 文档陈旧检测：规则比较关联需求 / 工作项在文档更新后的变化，只读不写库 */
    @GetMapping("/api/req-docs/{id}/staleness")
    public ApiResult<AiDocStalenessResponse> staleness(@PathVariable String id,
                                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(stalenessService.check(userId, ws.getId(), id));
    }

    /** 文档关联的需求池需求（id / title / status / priority） */
    @GetMapping("/api/req-docs/{id}/demands")
    public ApiResult<PageResult<java.util.Map<String, Object>>> demands(
            @PathVariable String id,
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        docService.getVisible(ws.getId(), CurrentUser.id(), id);
        return ApiResult.ok(docService.demandsOfDoc(ws.getId(), id,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    @GetMapping("/api/req-docs/{id}/tasks")
    public ApiResult<PageResult<Task>> tasks(@PathVariable String id,
                                             @RequestParam(required = false) String workspace,
                                             @RequestParam(required = false) Integer offset,
                                             @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        docService.getVisible(ws.getId(), userId, id);
        return ApiResult.ok(docService.taskPage(ws.getId(), userId, id,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    /** 阅读页「推荐关联」：把工作项关联到当前文档（只改 task.req_doc_id，不覆盖其它字段） */
    @PostMapping("/api/req-docs/{id}/tasks")
    public ApiResult<Void> linkTask(@PathVariable String id,
                                    @RequestParam(required = false) String workspace,
                                    @RequestBody Map<String, String> body) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        docService.getVisible(ws.getId(), userId, id);
        taskCommandService.bindReqDoc(userId, ws.getId(), id, body == null ? null : body.get("taskId"));
        return ApiResult.ok(null);
    }

    /** 本文引用的文档列表（阅读页「引用」）：不可见目标只返回计数 */
    @GetMapping("/api/req-docs/{id}/links")
    public ApiResult<com.hourglass.dto.DocLinksResponse> links(@PathVariable String id,
                                                               @RequestParam(required = false) String workspace,
                                                               @RequestParam(required = false) Integer offset,
                                                               @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.linksOfPage(ws.getId(), userId, id, offset, limit));
    }

    /** 引用本文的文档列表（阅读页「被引用」）：不可见来源只返回计数，不泄露标题 */
    @GetMapping("/api/req-docs/{id}/backlinks")
    public ApiResult<com.hourglass.dto.DocLinksResponse> backlinks(@PathVariable String id,
                                                                   @RequestParam(required = false) String workspace,
                                                                   @RequestParam(required = false) Integer offset,
                                                                   @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.backlinksToPage(ws.getId(), userId, id, offset, limit));
    }

    /** 需求文档活动轨迹：沿用空间成员权限，并校验文档属于该空间。 */
    @GetMapping("/api/req-docs/{id}/activities")
    public ApiResult<PageResult<WorkActivity>> activities(@PathVariable String id,
                                                          @RequestParam(required = false) String workspace,
                                                          @RequestParam(required = false) Integer offset,
                                                          @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.activities(ws.getId(), userId, id,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    /** 文档最近动态（空间级）：全部文档的创建/更新/状态流转/发布等活动，按查看人过滤可见性 */
    @GetMapping("/api/req-docs/activities")
    public ApiResult<PageResult<ReqDocActivityView>> docActivities(
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        return ApiResult.ok(docService.feedActivities(ws.getId(), CurrentUser.id(),
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    @PostMapping("/api/req-docs")
    public ApiResult<RequirementDoc> create(@Valid @RequestBody ReqDocSaveRequest req,
                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.create(userId, ws.getId(), req));
    }

    /** 我的收藏：按收藏时间倒序，可见口径与文档列表一致 */
    @GetMapping("/api/req-docs/favorites")
    public ApiResult<PageResult<ReqDocView>> favorites(@RequestParam(required = false) String workspace,
                                                       @RequestParam(required = false) Integer offset,
                                                       @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.favorites(ws.getId(), userId,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    /** 收藏 / 取消收藏：对当前查看人幂等 */
    @PutMapping("/api/req-docs/{id}/favorite")
    public ApiResult<Map<String, Object>> favorite(@PathVariable String id,
                                                   @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("favored", docService.setFavorite(ws.getId(), userId, id, true));
        return ApiResult.ok(data);
    }

    @DeleteMapping("/api/req-docs/{id}/favorite")
    public ApiResult<Map<String, Object>> unfavorite(@PathVariable String id,
                                                     @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("favored", docService.setFavorite(ws.getId(), userId, id, false));
        return ApiResult.ok(data);
    }

    /** 关注状态：关注后文档新评论 / 回复与更新会通知本人；promptAllowed 仅供展示判断，不消耗提示次数 */
    @GetMapping("/api/req-docs/{id}/watch")
    public ApiResult<Map<String, Object>> watchStatus(@PathVariable String id,
                                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        RequirementDoc doc = docService.getVisible(ws.getId(), userId, id);
        boolean following = Boolean.TRUE.equals(doc.getFollowing());
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("following", following);
        data.put("promptAllowed", !following && docService.canPromptWatch(doc, ws.getId(), userId));
        return ApiResult.ok(data);
    }

    @PutMapping("/api/req-docs/{id}/watch")
    public ApiResult<Map<String, Object>> watch(@PathVariable String id,
                                                @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("following", docService.setWatch(ws.getId(), userId, id, true));
        return ApiResult.ok(data);
    }

    @DeleteMapping("/api/req-docs/{id}/watch")
    public ApiResult<Map<String, Object>> unwatch(@PathVariable String id,
                                                  @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("following", docService.setWatch(ws.getId(), userId, id, false));
        return ApiResult.ok(data);
    }

    /**
     * 参与成功（评论 / 回复 / 手动编辑保存）后领取一次关注提示：
     * 仅当已发布、未关注、非负责人、未关闭/暂停、未满 3 次且个人未关 doc_watch 偏好时返回 prompt=true，并消耗一次展示。
     */
    @PostMapping("/api/req-docs/{id}/watch-prompt")
    public ApiResult<Map<String, Object>> claimWatchPrompt(@PathVariable String id,
                                                           @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("prompt", docService.claimWatchPrompt(ws.getId(), userId, id));
        return ApiResult.ok(data);
    }

    /** 处理关注提示：action=snooze 2 天后再提示；action=never 不再主动提示 */
    @PutMapping("/api/req-docs/{id}/watch-prompt")
    public ApiResult<Map<String, Object>> ackWatchPrompt(@PathVariable String id,
                                                         @RequestParam(required = false) String workspace,
                                                         @RequestBody Map<String, String> body) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        docService.ackWatchPrompt(ws.getId(), userId, id, body == null ? null : body.get("action"));
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("prompt", false);
        return ApiResult.ok(data);
    }

    /** 复制文档：副本为草稿，负责人为操作者，不复制需求与工作项关联 */
    @PostMapping("/api/req-docs/{id}/duplicate")
    public ApiResult<RequirementDoc> duplicate(@PathVariable String id,
                                               @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.duplicate(userId, ws.getId(), id));
    }

    /**
     * 显式优化图片存储：把正文里残留的内联 base64 图片转成附件，不改变文档内容语义。
     * 用于长期只读、不会点「编辑 → 完成」的热门文档；无可转内容时幂等返回 0。
     */
    @PostMapping("/api/req-docs/{id}/optimize-images")
    public ApiResult<Map<String, Object>> optimizeImages(@PathVariable String id,
                                                         @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.optimizeInlineImages(userId, ws.getId(), id));
    }

    /** 导入 Word 文件（docx 保留排版，doc 提取纯文本），返回清洗后的 HTML 正文 */
    @PostMapping("/api/req-docs/import-word")
    public ApiResult<Map<String, String>> importWord(@RequestParam("file") MultipartFile file,
                                                     @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        if (file == null || file.isEmpty()) {
            return ApiResult.error(400, "请选择文件");
        }
        if (file.getSize() > maxUploadBytes) {
            return ApiResult.error(400, "文件不能超过 " + AppLimits.sizeLabel(maxUploadBytes));
        }
        String original = file.getOriginalFilename();
        String ext = null;
        if (original != null) {
            int idx = original.lastIndexOf('.');
            ext = idx > 0 ? original.substring(idx + 1).toLowerCase() : null;
        }
        if (!"docx".equals(ext) && !"doc".equals(ext)) {
            return ApiResult.error(400, "仅支持 .docx / .doc 格式");
        }
        File temp = null;
        try {
            temp = File.createTempFile("hourglass-word-import-", "." + ext);
            file.transferTo(temp);
            Map<String, String> imported = docService.importWordResult(temp, ext);
            Map<String, String> data = new LinkedHashMap<String, String>();
            data.put("format", "html");
            data.putAll(imported);
            return ApiResult.ok(data);
        } catch (IOException e) {
            throw new AppException(500, "文件处理失败");
        } finally {
            if (temp != null && temp.exists()) {
                temp.delete();
            }
        }
    }

    /**
     * 导出 Word（.docx）：正文由前端按当前编辑内容传入，Markdown 已先转成 HTML。
     * 这里再走一次白名单清洗，避免把未经清洗的 HTML 直接写进文件。
     */
    @PostMapping("/api/req-docs/export-docx")
    public ResponseEntity<byte[]> exportDocx(@RequestBody Map<String, String> body,
                                             @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        String html = body == null ? null : body.get("html");
        if (html != null && html.length() > 12_000_000) {
            throw AppException.badRequest("文档正文过大，暂不支持导出 Word");
        }
        String clean = RequirementDocService.sanitize(html);
        clean = inlineDocImages(clean, ws.getId(), CurrentUser.id());
        String title = body == null ? null : body.get("title");
        /* 文档标题不在正文里，导出 Word 时补成首行标题；转义后插入，避免把用户输入当标签。
           Word 导入的正文常自带同名首级标题，重复补会出现两行标题。 */
        String safeTitle = title == null ? "" : title.trim();
        if (!safeTitle.isEmpty() && !startsWithHeading(clean, safeTitle)) {
            clean = "<h1>" + org.jsoup.nodes.Entities.escape(safeTitle) + "</h1>" + (clean == null ? "" : clean);
        }
        byte[] bytes = htmlDocxService.toDocx(clean == null ? "" : clean);
        String name = docxFileName(title);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType(
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document"));
        headers.setContentDisposition(ContentDisposition.attachment()
                .filename(name, StandardCharsets.UTF_8).build());
        headers.setContentLength(bytes.length);
        return new ResponseEntity<byte[]>(bytes, headers, HttpStatus.OK);
    }

    /**
     * 导出 PDF（服务端排版）：与 Word 导出共用同一份清洗后的正文，
     * Markdown / 在线文档由前端先转成 HTML，表格由前端转成 HTML 表格。
     */
    @PostMapping("/api/req-docs/export-pdf")
    public ResponseEntity<byte[]> exportPdf(@RequestBody Map<String, String> body,
                                            @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        String html = body == null ? null : body.get("html");
        if (html != null && html.length() > 12_000_000) {
            throw AppException.badRequest("文档正文过大，暂不支持导出 PDF");
        }
        String clean = RequirementDocService.sanitize(html);
        clean = inlineDocImages(clean, ws.getId(), CurrentUser.id());
        String title = body == null ? null : body.get("title");
        String safeTitle = title == null ? "" : title.trim();
        if (!safeTitle.isEmpty() && !startsWithHeading(clean, safeTitle)) {
            clean = "<h1>" + org.jsoup.nodes.Entities.escape(safeTitle) + "</h1>" + (clean == null ? "" : clean);
        }
        byte[] bytes = htmlPdfService.toPdf(clean == null ? "" : clean);
        String name = pdfFileName(title);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_PDF);
        headers.setContentDisposition(ContentDisposition.attachment()
                .filename(name, StandardCharsets.UTF_8).build());
        headers.setContentLength(bytes.length);
        return new ResponseEntity<byte[]>(bytes, headers, HttpStatus.OK);
    }

    private static boolean startsWithHeading(String html, String title) {
        if (html == null || html.isEmpty()) {
            return false;
        }
        try {
            org.jsoup.nodes.Element first = org.jsoup.Jsoup.parseBodyFragment(html).body()
                    .selectFirst("h1,h2,h3,h4,h5,h6");
            return first != null
                    && title.equals(first.text().replace('\u00a0', ' ').trim());
        } catch (Exception e) {
            return false;
        }
    }

    private String docxFileName(String title) {
        return exportFileName(title, "docx");
    }

    private String pdfFileName(String title) {
        return exportFileName(title, "pdf");
    }

    private String exportFileName(String title, String ext) {
        String base = title == null ? "" : title.trim();
        base = base.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        if (base.length() > 80) {
            base = base.substring(0, 80);
        }
        return (base.isEmpty() ? "文档" : base) + "." + ext;
    }

    /**
     * 站内附件图内联：src 转 data URI（按当前用户/空间校验可见性，只认站内附件 id，无外链抓取）。
     * 单图超限或读取失败时保持原 src，导出按 [alt] 占位，不阻断整篇。
     */
    private String inlineDocImages(String html, String workspaceId, String userId) {
        if (html == null || html.indexOf("/api/attachments/") < 0) {
            return html;
        }
        Matcher m = ATT_IMG_SRC.matcher(html);
        StringBuffer out = new StringBuffer();
        while (m.find()) {
            String replacement = m.group(0);
            try {
                Attachment a = attachmentService.getVisible(workspaceId, userId, m.group(1));
                File f = attachmentService.fileOf(a);
                if (f != null && f.isFile() && f.length() > 0 && f.length() <= EXPORT_IMG_MAX_BYTES) {
                    byte[] bytes = Files.readAllBytes(f.toPath());
                    String mime = a.getContentType() == null || a.getContentType().isEmpty()
                            ? mimeOfFilename(a.getFilename()) : a.getContentType();
                    if (mime != null && mime.startsWith("image/")) {
                        replacement = "src=\"data:" + mime + ";base64,"
                                + Base64.getEncoder().encodeToString(bytes) + "\"";
                    }
                }
            } catch (Exception ignored) {
                /* 单张失败保持原 src，不阻断导出 */
            }
            m.appendReplacement(out, Matcher.quoteReplacement(replacement));
        }
        m.appendTail(out);
        return out.toString();
    }

    private String mimeOfFilename(String filename) {
        if (filename == null) {
            return null;
        }
        String s = filename.toLowerCase();
        if (s.endsWith(".jpg") || s.endsWith(".jpeg")) {
            return "image/jpeg";
        }
        if (s.endsWith(".png")) {
            return "image/png";
        }
        if (s.endsWith(".gif")) {
            return "image/gif";
        }
        if (s.endsWith(".webp")) {
            return "image/webp";
        }
        if (s.endsWith(".bmp")) {
            return "image/bmp";
        }
        return null;
    }

    /* ---------------- 文档编辑占用租约（P1-4） ---------------- */

    @GetMapping("/api/req-docs/{id}/edit-lease")
    public ApiResult<Map<String, Object>> editLeaseState(@PathVariable String id,
                                                         @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        RequirementDoc doc = docService.getVisible(ws.getId(), userId, id);
        Map<String, Object> out = editLeaseService.state(ws.getId(), id, userId);
        String role = docService.resolveDocRole(ws.getId(), userId, doc);
        out.put("canEdit", RequirementDocService.DOC_ROLE_EDIT.equals(role));
        out.put("myRole", role);
        return ApiResult.ok(out);
    }

    /** 申请或续约：空闲/自己持有成功，他人持有时 acquired=false（不抛错），前端可展示接管入口 */
    @PostMapping("/api/req-docs/{id}/edit-lease")
    public ApiResult<Map<String, Object>> acquireEditLease(
            @PathVariable String id,
            @RequestBody(required = false) Map<String, String> body,
            @RequestParam(required = false) String workspace,
            @RequestHeader(value = "X-Client-Id", required = false) String headerClientId) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        docService.requireEditDoc(ws.getId(), userId, id);
        String clientId = body != null && body.get("clientId") != null ? body.get("clientId") : headerClientId;
        return ApiResult.ok(editLeaseService.acquire(ws.getId(), id, userId,
                CurrentUser.get().getDisplayName(), clientId, false));
    }

    /** 接管他人编辑占用：仍要求当前用户具备编辑角色 */
    @PostMapping("/api/req-docs/{id}/edit-lease/takeover")
    public ApiResult<Map<String, Object>> takeoverEditLease(
            @PathVariable String id,
            @RequestBody(required = false) Map<String, String> body,
            @RequestParam(required = false) String workspace,
            @RequestHeader(value = "X-Client-Id", required = false) String headerClientId) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        docService.requireEditDoc(ws.getId(), userId, id);
        String clientId = body != null && body.get("clientId") != null ? body.get("clientId") : headerClientId;
        return ApiResult.ok(editLeaseService.acquire(ws.getId(), id, userId,
                CurrentUser.get().getDisplayName(), clientId, true));
    }

    @DeleteMapping("/api/req-docs/{id}/edit-lease")
    public ApiResult<Map<String, Object>> releaseEditLease(
            @PathVariable String id,
            @RequestParam(required = false) String workspace,
            @RequestHeader(value = "X-Client-Id", required = false) String headerClientId) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(editLeaseService.release(ws.getId(), id, userId,
                CurrentUser.get().getDisplayName(), headerClientId));
    }

    @PutMapping("/api/req-docs/{id}")
    public ApiResult<RequirementDoc> update(@PathVariable String id,
                                            @Valid @RequestBody ReqDocSaveRequest req,
                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.update(userId, ws.getId(), id, req));
    }

    /** 文档历史版本列表（不含正文） */
    @GetMapping("/api/req-docs/{id}/history")
    public ApiResult<PageResult<RequirementDocHistory>> history(
            @PathVariable String id,
            @RequestParam(required = false) String workspace,
            @RequestParam(required = false) Integer offset,
            @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.history(ws.getId(), userId, id,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    /** 单个历史版本（含正文） */
    @GetMapping("/api/req-docs/{id}/history/{historyId}")
    public ApiResult<RequirementDocHistory> historyVersion(@PathVariable String id,
                                                           @PathVariable String historyId,
                                                           @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.historyVersion(ws.getId(), userId, id, historyId));
    }

    /** 恢复到指定历史版本（恢复前会把当前正文留一版快照） */
    @PostMapping("/api/req-docs/{id}/restore")
    public ApiResult<RequirementDoc> restore(@PathVariable String id,
                                             @Valid @RequestBody ReqDocRestoreRequest req,
                                             @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.restore(userId, ws.getId(), id, req.getHistoryId()));
    }

    /** 发布 / 收回发布：草稿仅作者与空间管理员可见，发布后按项目可见范围对成员开放 */
    @PutMapping("/api/req-docs/{id}/publish")
    public ApiResult<RequirementDoc> publish(@PathVariable String id,
                                             @Valid @RequestBody ReqDocPublishRequest req,
                                             @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        boolean published = req != null && Boolean.TRUE.equals(req.getPublished());
        return ApiResult.ok(docService.publish(userId, ws.getId(), id, published));
    }

    /** 通知成员：发布后或更新后按范围提醒，只写通知，不改正文 */
    @PostMapping("/api/req-docs/{id}/notify")
    public ApiResult<Map<String, Object>> notify(@PathVariable String id,
                                                 @Valid @RequestBody ReqDocNotifyRequest req,
                                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.notifyMembers(userId, ws.getId(), id, req));
    }

    /** 看板拖拽状态流转：轻量接口，只改状态，不携带正文也不走整篇乐观锁 */
    @PutMapping("/api/req-docs/{id}/status")
    public ApiResult<RequirementDoc> changeStatus(@PathVariable String id,
                                                  @Valid @RequestBody ReqDocStatusRequest req,
                                                  @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.changeStatus(userId, ws.getId(), id, req.getStatus()));
    }

    /** 调整可见范围：轻量接口，只改范围与名单，不携带正文也不走整篇乐观锁 */
    @PutMapping("/api/req-docs/{id}/visibility")
    public ApiResult<RequirementDoc> changeVisibility(@PathVariable String id,
                                                      @Valid @RequestBody ReqDocVisibilityRequest req,
                                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.changeVisibility(userId, ws.getId(), id,
                req.getVisibility(), req.getMemberIds(), req.getMemberRoles(), req.getEditMode(),
                req.getEditMemberIds()));
    }

    /** 行内重命名：轻量接口，只改标题，不携带正文也不走整篇乐观锁 */
    @PutMapping("/api/req-docs/{id}/title")
    public ApiResult<RequirementDoc> rename(@PathVariable String id,
                                            @Valid @RequestBody ReqDocRenameRequest req,
                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.rename(userId, ws.getId(), id, req.getTitle()));
    }

    /** 阅读/树拖拽排序：批量调整 sort_order 与 parent_id，不携带正文也不走整篇乐观锁 */
    @PostMapping("/api/req-docs/reorder")
    public ApiResult<Void> reorder(@Valid @RequestBody ReqDocReorderRequest req,
                                   @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        docService.reorder(userId, ws.getId(), req);
        return ApiResult.ok(null);
    }

    /** 更换所属项目前的迁移预览：子文档与工作项引用的留存/解绑影响（前端二次确认用） */
    @GetMapping("/api/req-docs/{id}/move-preview")
    public ApiResult<ReqDocMovePreview> movePreview(@PathVariable String id,
                                                    @RequestParam(required = false) String reqId,
                                                    @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.previewMoveToProject(userId, ws.getId(), id, reqId));
    }

    /** 更换所属项目（负责人或空间管理员）：子文档留在原项目，工作项引用按项目集口径保留或解绑 */
    @PostMapping("/api/req-docs/{id}/move")
    public ApiResult<RequirementDoc> move(@PathVariable String id,
                                          @Valid @RequestBody ReqDocMoveRequest req,
                                          @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.moveToProject(userId, ws.getId(), id, req));
    }

    @DeleteMapping("/api/req-docs/{id}")
    public ApiResult<Void> delete(@PathVariable String id,
                                  @RequestParam(required = false) String workspace) {
        Workspace ws = workspaceService.resolve(CurrentUser.id(), workspace);
        docService.delete(CurrentUser.id(), ws.getId(), id);
        return ApiResult.ok(null);
    }

    /* ---------------- 回收站 ---------------- */

    /** 回收站：空间管理员看全部，普通成员只看自己删除或自己负责的文档 */
    @GetMapping("/api/req-docs/trash")
    public ApiResult<PageResult<RequirementDoc>> trash(@RequestParam(required = false) String workspace,
                                                       @RequestParam(required = false) Integer offset,
                                                       @RequestParam(required = false) Integer limit) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(trashService.trash(ws.getId(), userId,
                offset == null ? 0 : offset, limit == null ? 100 : limit));
    }

    @PostMapping("/api/req-docs/{id}/trash/restore")
    public ApiResult<RequirementDoc> restoreFromTrash(@PathVariable String id,
                                                      @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(trashService.restore(userId, ws.getId(), id));
    }

    /** 彻底删除：不可恢复 */
    @DeleteMapping("/api/req-docs/{id}/trash")
    public ApiResult<Void> purge(@PathVariable String id,
                                 @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        trashService.purge(userId, ws.getId(), id);
        return ApiResult.ok(null);
    }

    /* ---------------- 只读分享 ---------------- */

    /** 查看文档的分享链接（当前项目可写者；已过期按无链接处理） */
    @GetMapping("/api/req-docs/{id}/share")
    public ApiResult<ReqDocShare> shareInfo(@PathVariable String id,
                                            @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.shareInfo(userId, ws.getId(), id));
    }

    /** 生成/重置分享链接（当前项目可写者；文档须已发布）。body 可选：days 有效期、allowCopy 复制打印、password 密码、watermark 水印、maxVisits 次数上限 */
    @PostMapping("/api/req-docs/{id}/share")
    public ApiResult<ReqDocShare> createShare(@PathVariable String id,
                                              @RequestParam(required = false) String workspace,
                                              @RequestBody(required = false) ReqDocShareRequest req) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        return ApiResult.ok(docService.createShare(userId, ws.getId(), id,
                req == null ? null : req.getDays(), req == null ? null : req.getAllowCopy(),
                req == null ? null : req.getPassword(), req == null ? null : req.getWatermark(),
                req == null ? null : req.getMaxVisits()));
    }

    @DeleteMapping("/api/req-docs/{id}/share")
    public ApiResult<Void> revokeShare(@PathVariable String id,
                                       @RequestParam(required = false) String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        docService.revokeShare(userId, ws.getId(), id);
        return ApiResult.ok(null);
    }

    /** 公开只读：不需要登录，按 token 取数（SecurityConfig 已放行 GET /api/share/**） */
    @GetMapping("/api/share/docs")
    public ApiResult<ReqDocShareResponse> publicShare(@RequestParam(required = false) String token,
                                                      @RequestParam(required = false) String from,
                                                      HttpServletRequest request) {
        return ApiResult.ok(docService.publicShare(token, clientIp(request),
                request.getHeader("User-Agent"), sourceOf(request, from)));
    }

    /**
     * 分享页取图：地址由正文响应按 token + 附件 id + 有效期签名下发，不需要登录。
     * 只读、按文档归属校验，不增加访问次数；密码分享的签名只在解锁后随正文下发。
     */
    @GetMapping("/api/share/docs/image")
    public ResponseEntity<Resource> shareDocImage(@RequestParam(required = false) String token,
                                                  @RequestParam(required = false) String id,
                                                  @RequestParam(required = false) String exp,
                                                  @RequestParam(required = false) String sig) {
        Attachment a = docService.publicShareImage(token, id, exp, sig);
        File file = attachmentService.fileOf(a);
        if (file == null || !file.isFile()) {
            throw AppException.notFound("图片不存在");
        }
        MediaType type = MediaType.APPLICATION_OCTET_STREAM;
        String mime = a.getContentType();
        if (mime == null || mime.isEmpty()) {
            mime = mimeOfFilename(a.getFilename());
        }
        if (mime != null) {
            try {
                type = MediaType.parseMediaType(mime);
            } catch (Exception ignored) {
                /* 历史脏数据里的非法 Content-Type 不影响下载 */
            }
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline")
                .header(HttpHeaders.CACHE_CONTROL, "private, max-age=3600")
                .header("X-Content-Type-Options", "nosniff")
                .contentType(type)
                .contentLength(file.length())
                .body(new FileSystemResource(file));
    }

    /** 有访问密码时，查看者先校验密码再取正文（不需要登录） */
    @PostMapping("/api/share/docs/unlock")
    public ApiResult<ReqDocShareResponse> unlockDocShare(@RequestBody(required = false) Map<String, String> body,
                                                         HttpServletRequest request) {
        return ApiResult.ok(docService.unlockDocShare(body == null ? null : body.get("token"),
                body == null ? null : body.get("password"), clientIp(request),
                request.getHeader("User-Agent"), sourceOf(request, body == null ? null : body.get("from"))));
    }

    /* 分享页自身请求的 Referer 是本服务域名；记录来源优先用前端上报的 document.referrer */
    private static String sourceOf(HttpServletRequest request, String explicit) {
        if (explicit != null && !explicit.trim().isEmpty()) {
            return explicit.trim();
        }
        return request.getHeader("Referer");
    }

    private static String clientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.trim().isEmpty()) {
            int comma = forwarded.indexOf(',');
            return comma >= 0 ? forwarded.substring(0, comma).trim() : forwarded.trim();
        }
        return request.getRemoteAddr();
    }
}

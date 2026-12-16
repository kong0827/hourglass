package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.AppLimits;
import com.hourglass.common.Ids;
import com.hourglass.common.Texts;
import com.hourglass.entity.Attachment;
import com.hourglass.entity.AttachmentText;
import com.hourglass.entity.Demand;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Reminder;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Task;
import com.hourglass.entity.TaskLog;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.TestCaseRun;
import com.hourglass.entity.VersionComment;
import com.hourglass.mapper.AttachmentMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.ReminderMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.TaskLogMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.TestCaseRunMapper;
import com.hourglass.mapper.VersionCommentMapper;
import com.hourglass.mapper.VersionProjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;

import java.io.File;
import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class AttachmentService {

    private static final Logger log = LoggerFactory.getLogger(AttachmentService.class);

    /** 上传口径：默认值与 application.yml 的 app.upload.* 保持一致；字段初始值保证单测直接 new 时可用 */
    @Value("${app.upload.max-bytes:" + AppLimits.UPLOAD_MAX_BYTES + "}")
    private long maxUploadBytes = AppLimits.UPLOAD_MAX_BYTES;
    @Value("${app.upload.allowed-ext:" + AppLimits.UPLOAD_ALLOWED_EXT + "}")
    private String allowedExtCsv = AppLimits.UPLOAD_ALLOWED_EXT;

    /** 附件目标类型（sql/24 泛化）：任务 / 需求池需求 / 用例执行记录（失败证据）/ 任务评论 / 需求评论 / 需求文档 / 文档评论 / 定时提醒 */
    public static final String KIND_TASK = "task";
    public static final String KIND_DEMAND = "demand";
    public static final String KIND_CASE_RUN = "case_run";
    public static final String KIND_COMMENT = "comment";
    public static final String KIND_DEMAND_COMMENT = "demand_comment";
    public static final String KIND_DOC = "doc";
    public static final String KIND_DOC_COMMENT = "doc_comment";
    /** 版本评论附件：随版本评论一起展示与清理 */
    public static final String KIND_VERSION_COMMENT = "version_comment";
    /** 定时提醒附件：设置人上传，设置人与收件人可查看 */
    public static final String KIND_REMINDER = "reminder";
    /** 草稿图：新建实体前先粘贴上传，target_id 存上传者 id，仅上传者可见；创建/保存时按正文认领 */
    public static final String KIND_DRAFT = "draft";

    /** 正文里站内附件地址：/api/attachments/{id}/download | /thumb | /preview */
    private static final Pattern ATTACHMENT_URL = Pattern.compile("/api/attachments/([A-Za-z0-9_-]{1,32})");

    private final AttachmentMapper attachmentMapper;
    private final TaskMapper taskMapper;
    private final TaskLogMapper logMapper;
    private final DemandMapper demandMapper;
    private final TestCaseMapper caseMapper;
    private final TestCaseRunMapper caseRunMapper;
    private final com.hourglass.mapper.TaskCommentMapper commentMapper;
    private final com.hourglass.mapper.DemandCommentMapper demandCommentMapper;
    private final com.hourglass.mapper.RequirementDocCommentMapper docCommentMapper;
    private final RequirementDocMapper docMapper;
    private final ProjectAccessService projectAccess;
    private final ReminderMapper reminderMapper;
    private final AttachmentIndexService indexService;
    /** 版本评论附件：评论 → 版本；字段注入保持既有单测构造方式不变 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private VersionCommentMapper versionCommentMapper;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ProjectVersionMapper projectVersionMapper;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private VersionProjectMapper versionProjectMapper;

    @Value("${app.attach.dir:./data/attachments}")
    private String attachDir;

    public AttachmentService(AttachmentMapper attachmentMapper, TaskMapper taskMapper,
                             TaskLogMapper logMapper, DemandMapper demandMapper,
                             TestCaseMapper caseMapper, TestCaseRunMapper caseRunMapper,
                             com.hourglass.mapper.TaskCommentMapper commentMapper,
                             com.hourglass.mapper.DemandCommentMapper demandCommentMapper,
                             com.hourglass.mapper.RequirementDocCommentMapper docCommentMapper,
                             RequirementDocMapper docMapper,
                             ProjectAccessService projectAccess,
                             ReminderMapper reminderMapper,
                             AttachmentIndexService indexService) {
        this.attachmentMapper = attachmentMapper;
        this.taskMapper = taskMapper;
        this.logMapper = logMapper;
        this.demandMapper = demandMapper;
        this.caseMapper = caseMapper;
        this.caseRunMapper = caseRunMapper;
        this.commentMapper = commentMapper;
        this.demandCommentMapper = demandCommentMapper;
        this.docCommentMapper = docCommentMapper;
        this.docMapper = docMapper;
        this.projectAccess = projectAccess;
        this.reminderMapper = reminderMapper;
        this.indexService = indexService;
    }

    /** 评论列表一次取全部附件，避免逐条评论 N+1 查询 */
    public List<Attachment> commentsAttachments(String workspaceId, List<String> commentIds) {
        if (commentIds == null || commentIds.isEmpty()) {
            return Collections.emptyList();
        }
        return attachmentMapper.selectByTargets(workspaceId, KIND_COMMENT, commentIds);
    }

    /** 需求池评论附件：与任务评论同口径，列表一次批量取齐 */
    public List<Attachment> demandCommentsAttachments(String workspaceId, List<String> commentIds) {
        if (commentIds == null || commentIds.isEmpty()) {
            return Collections.emptyList();
        }
        return attachmentMapper.selectByTargets(workspaceId, KIND_DEMAND_COMMENT, commentIds);
    }

    /** 文档评论附件：评论列表一次批量取齐 */
    public List<Attachment> docCommentsAttachments(String workspaceId, List<String> commentIds) {
        if (commentIds == null || commentIds.isEmpty()) {
            return Collections.emptyList();
        }
        return attachmentMapper.selectByTargets(workspaceId, KIND_DOC_COMMENT, commentIds);
    }

    /** 版本评论附件：评论列表（含回复）一次批量取齐 */
    public List<Attachment> versionCommentsAttachments(String workspaceId, List<String> commentIds) {
        if (commentIds == null || commentIds.isEmpty()) {
            return Collections.emptyList();
        }
        return attachmentMapper.selectByTargets(workspaceId, KIND_VERSION_COMMENT, commentIds);
    }

    /** 提醒附件：提醒列表一次批量取齐，避免逐条查询 */
    public List<Attachment> reminderAttachments(String workspaceId, List<String> reminderIds) {
        if (reminderIds == null || reminderIds.isEmpty()) {
            return Collections.emptyList();
        }
        return attachmentMapper.selectByTargets(workspaceId, KIND_REMINDER, reminderIds);
    }

    /** 已挂到某个对象下的附件（提醒弹窗/详情展示） */
    public List<Attachment> attachmentsOf(String workspaceId, String targetId, String kind) {
        return attachmentMapper.selectByTarget(workspaceId, targetId, kind);
    }

    /** 提醒附件上传：只有设置人能加；不加项目写权限门槛，自己的提醒自己补材料 */
    @Transactional
    public Attachment uploadReminderAttachment(String userId, String workspaceId,
                                               String reminderId, MultipartFile file) {
        requireReminderCreator(workspaceId, userId, reminderId);
        return store(userId, workspaceId, reminderId, KIND_REMINDER, file);
    }

    public com.hourglass.dto.PageResult<Attachment> list(
            String workspaceId, String userId, String targetId, String kind, int offset, int limit) {
        if (KIND_REMINDER.equals(kind)) {
            Reminder reminder = requireReminderAccess(workspaceId, userId, targetId);
            projectAccess.assertView(workspaceId, userId, reminder.getReqId());
        } else {
            projectAccess.assertView(workspaceId, userId, ensureTarget(workspaceId, userId, targetId, kind));
        }
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        int total = attachmentMapper.countByTarget(workspaceId, targetId, kind);
        List<Attachment> items = total <= safeOffset ? new java.util.ArrayList<Attachment>()
                : attachmentMapper.selectPageByTarget(workspaceId, targetId, kind, safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    public Attachment get(String workspaceId, String id) {
        Attachment a = attachmentMapper.selectById(id);
        if (a == null || !workspaceId.equals(a.getWorkspaceId())) {
            throw AppException.notFound("附件不存在：" + id);
        }
        return a;
    }

    /** 下载/缩略图入口：按附件所属任务或需求校验项目可见性；目标已删除时直接拒绝 */
    public Attachment getVisible(String workspaceId, String userId, String id) {
        Attachment a = get(workspaceId, id);
        visibleTargetOrThrow(workspaceId, userId, a);
        return a;
    }

    /** 搜索结果里附件所属对象的统一视图（kind 只取 task/demand/doc/case，跳转用） */
    public static final class TargetRef {
        public final String kind;
        public final String id;
        public final String title;
        public final String reqId;
        /** 任务在回收站：可见性仍成立，但搜索不再推给用户 */
        public final boolean recycled;

        TargetRef(String kind, String id, String title, String reqId, boolean recycled) {
            this.kind = kind;
            this.id = id;
            this.title = title;
            this.reqId = reqId;
            this.recycled = recycled;
        }
    }

    /**
     * 搜索用：附件是否有权看、看的是哪个对象。口径与 getVisible 完全一致，
     * 不可见返回 null（不区分「不存在」与「无权限」，避免侧漏）。
     */
    public TargetRef visibleTarget(String workspaceId, String userId, Attachment a) {
        try {
            return visibleTargetOrThrow(workspaceId, userId, a);
        } catch (AppException e) {
            return null;
        }
    }

    /** 全局搜索候选：文件名命中 + 正文命中，同一附件只留一条；可见性仍由调用方判定 */
    public static final class SearchCandidate {
        public final Attachment attachment;
        /** 命中的正文（文件名命中为 null），用于截取摘要片段 */
        public final String matchedText;

        SearchCandidate(Attachment attachment, String matchedText) {
            this.attachment = attachment;
            this.matchedText = matchedText;
        }
    }

    public List<SearchCandidate> searchCandidates(String workspaceId, String keyword, int limit) {
        java.util.Map<String, SearchCandidate> merged = new java.util.LinkedHashMap<String, SearchCandidate>();
        for (Attachment a : attachmentMapper.searchByFilename(workspaceId, keyword, limit)) {
            merged.put(a.getId(), new SearchCandidate(a, null));
        }
        for (AttachmentText t : indexService.searchContent(workspaceId, keyword, limit)) {
            if (merged.containsKey(t.getAttachmentId())) {
                continue;
            }
            Attachment a = attachmentMapper.selectById(t.getAttachmentId());
            if (a != null && workspaceId.equals(a.getWorkspaceId())) {
                merged.put(a.getId(), new SearchCandidate(a, t.getContentText()));
            }
        }
        return new ArrayList<SearchCandidate>(merged.values());
    }

    private TargetRef visibleTargetOrThrow(String workspaceId, String userId, Attachment a) {
        if (KIND_DRAFT.equals(a.getTargetKind())) {
            /* 草稿尚未认领，只有上传者本人能预览；其他人一律按不存在处理 */
            if (userId == null || !userId.equals(a.getTargetId())) {
                throw AppException.notFound("附件不存在：" + a.getId());
            }
            /* 草稿没有所属对象，getVisible 放行即可；搜索不会返回草稿 */
            return new TargetRef("draft", a.getTargetId(), a.getFilename(), null, false);
        }
        TargetRef ref;
        if (KIND_DEMAND.equals(a.getTargetKind())) {
            Demand d = demandMapper.selectById(a.getTargetId());
            if (d == null || !workspaceId.equals(d.getWorkspaceId())) {
                throw AppException.notFound("附件所属需求不存在或已删除");
            }
            ref = new TargetRef("demand", d.getId(), d.getTitle(), d.getReqId(), false);
        } else if (KIND_CASE_RUN.equals(a.getTargetKind())) {
            TestCase c = caseOfRun(workspaceId, a.getTargetId());
            if (c == null) {
                throw AppException.notFound("附件所属执行记录不存在或已删除");
            }
            ref = new TargetRef("case", c.getId(), c.getTitle(), c.getReqId(), false);
        } else if (KIND_COMMENT.equals(a.getTargetKind())) {
            Task t = taskOfComment(workspaceId, a.getTargetId());
            if (t == null) {
                throw AppException.notFound("附件所属评论或任务不存在");
            }
            ref = new TargetRef("task", t.getId(), t.getTitle(), t.getReqId(), t.getDeletedAt() != null);
        } else if (KIND_DEMAND_COMMENT.equals(a.getTargetKind())) {
            Demand demand = demandOfComment(workspaceId, a.getTargetId());
            if (demand == null) {
                throw AppException.notFound("附件所属评论或需求不存在");
            }
            ref = new TargetRef("demand", demand.getId(), demand.getTitle(), demand.getReqId(), false);
        } else if (KIND_VERSION_COMMENT.equals(a.getTargetKind())) {
            ProjectVersion version = versionOfComment(workspaceId, a.getTargetId());
            if (version == null) {
                throw AppException.notFound("附件所属评论或版本不存在");
            }
            /* 版本可见性按覆盖项目判定，与版本评论列表同口径；命中后直接返回，不再按宿主项目复核 */
            projectAccess.assertViewAny(workspaceId, userId, versionCoverage(version),
                    "版本不存在或你没有访问权限");
            return new TargetRef("version", version.getId(), version.getName(), version.getReqId(), false);
        } else if (KIND_DOC.equals(a.getTargetKind())) {
            RequirementDoc doc = docMapper.selectById(a.getTargetId());
            if (doc == null || !workspaceId.equals(doc.getWorkspaceId())) {
                throw AppException.notFound("附件所属文档不存在或已删除");
            }
            assertDocDraftVisible(workspaceId, userId, doc);
            ref = new TargetRef("doc", doc.getId(), doc.getTitle(), doc.getReqId(), false);
        } else if (KIND_DOC_COMMENT.equals(a.getTargetKind())) {
            RequirementDoc doc = docOfComment(workspaceId, a.getTargetId());
            if (doc == null) {
                throw AppException.notFound("附件所属评论或文档不存在");
            }
            assertDocDraftVisible(workspaceId, userId, doc);
            ref = new TargetRef("doc", doc.getId(), doc.getTitle(), doc.getReqId(), false);
        } else if (KIND_REMINDER.equals(a.getTargetKind())) {
            Reminder reminder = requireReminderAccess(workspaceId, userId, a.getTargetId());
            ref = new TargetRef("reminder", reminder.getId(), reminder.getObjectTitle(), reminder.getReqId(), false);
        } else {
            Task t = taskMapper.selectById(a.getTargetId());
            if (t == null || !workspaceId.equals(t.getWorkspaceId())) {
                throw AppException.notFound("附件所属任务不存在或已删除");
            }
            ref = new TargetRef("task", t.getId(), t.getTitle(), t.getReqId(), t.getDeletedAt() != null);
        }
        projectAccess.assertView(workspaceId, userId, ref.reqId);
        return ref;
    }

    /** 目标删除时级联：记录随业务事务删，磁盘文件提交后再删 */
    @Transactional
    public void deleteByTarget(String workspaceId, String targetId, String kind) {
        List<Attachment> list = attachmentMapper.selectByTarget(workspaceId, targetId, kind);
        if (list.isEmpty()) {
            return;
        }
        attachmentMapper.deleteByTarget(workspaceId, targetId, kind);
        deleteFilesAfterCommit(list);
    }

    public File fileOf(Attachment attachment) {
        return new File(dir(), attachment.getStoredName());
    }

    @Transactional
    public Attachment upload(String userId, String workspaceId, String targetId, String kind, MultipartFile file) {
        projectAccess.assertInteract(workspaceId, userId, ensureTarget(workspaceId, userId, targetId, kind));
        return store(userId, workspaceId, targetId, kind, file);
    }

    /**
     * 新建前粘贴的图片：先以草稿身份落到上传者名下，创建/保存时按正文引用认领为正式附件。
     * 草稿不挂业务对象，因此只校验空间成员资格（由调用方保证），不校验项目交互权限。
     */
    @Transactional
    public Attachment uploadDraftImage(String userId, String workspaceId, MultipartFile file) {
        return store(userId, workspaceId, userId, KIND_DRAFT, file);
    }

    private Attachment store(String userId, String workspaceId, String targetId, String kind, MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw AppException.badRequest("请选择文件");
        }
        if (file.getSize() > maxUploadBytes) {
            throw AppException.badRequest("文件不能超过 " + AppLimits.sizeLabel(maxUploadBytes));
        }
        String original = Texts.trimToNull(file.getOriginalFilename());
        if (original == null) {
            original = "未命名文件";
        }
        original = cutFilename(original, 120);
        String ext = extOf(original);
        if (ext == null || !AppLimits.parseExt(allowedExtCsv).contains(ext)) {
            throw AppException.badRequest("不支持的文件类型：" + (ext == null ? "未知" : ext));
        }

        String id = Ids.gen("A");
        String storedName = id + "." + ext;
        File finalFile = new File(dir(), storedName).getAbsoluteFile();
        File temp = new File(dir(), storedName + ".tmp-" + System.nanoTime());
        try {
            /* transferTo 传相对路径会被解析到 tomcat 上传临时目录，必须给绝对路径 */
            file.transferTo(temp);
        } catch (IOException e) {
            temp.delete();
            log.warn("附件保存失败", e);
            throw new AppException(500, "文件保存失败");
        }

        Attachment a = new Attachment();
        a.setId(id);
        a.setTargetId(targetId);
        a.setTargetKind(kind);
        a.setWorkspaceId(workspaceId);
        a.setFilename(original);
        a.setContentType(Texts.cut(file.getContentType(), 64));
        a.setSize(file.getSize());
        a.setStoredName(storedName);
        try {
            attachmentMapper.insert(a);
            replaceFileAfterCommit(temp, finalFile);
            indexService.indexAfterCommit(a, finalFile);
            logAction(userId, workspaceId, targetId, kind, "上传附件「" + original + "」");
        } catch (RuntimeException e) {
            temp.delete();
            throw e;
        }
        return attachmentMapper.selectById(id);
    }

    /**
     * 把正文抽取出的图片字节写成正式附件：与上传共用目录、索引与"事务提交后落盘"策略。
     * 名称按 inline.{ext} 生成，扩展名仍走上传白名单；失败由调用方回退为保留 base64。
     */
    @Transactional
    public Attachment storeInlineImage(String userId, String workspaceId, String targetId, String kind,
                                       String filename, String contentType, byte[] bytes) {
        if (bytes == null || bytes.length == 0) {
            throw AppException.badRequest("图片内容为空");
        }
        if (bytes.length > maxUploadBytes) {
            throw AppException.badRequest("图片不能超过 " + AppLimits.sizeLabel(maxUploadBytes));
        }
        String original = Texts.trimToNull(filename);
        if (original == null) {
            original = "inline.png";
        }
        original = cutFilename(original, 120);
        String ext = extOf(original);
        if (ext == null || !AppLimits.parseExt(allowedExtCsv).contains(ext)) {
            throw AppException.badRequest("不支持的文件类型：" + (ext == null ? "未知" : ext));
        }
        String id = Ids.gen("A");
        String storedName = id + "." + ext;
        File finalFile = new File(dir(), storedName).getAbsoluteFile();
        File temp = new File(dir(), storedName + ".tmp-" + System.nanoTime());
        try {
            Files.write(temp.toPath(), bytes);
        } catch (IOException e) {
            temp.delete();
            log.warn("内联图片保存失败", e);
            throw new AppException(500, "图片保存失败");
        }
        Attachment a = new Attachment();
        a.setId(id);
        a.setTargetId(targetId);
        a.setTargetKind(kind);
        a.setWorkspaceId(workspaceId);
        a.setFilename(original);
        a.setContentType(Texts.cut(contentType, 64));
        a.setSize((long) bytes.length);
        a.setStoredName(storedName);
        try {
            attachmentMapper.insert(a);
            replaceFileAfterCommit(temp, finalFile);
            indexService.indexAfterCommit(a, finalFile);
        } catch (RuntimeException e) {
            temp.delete();
            throw e;
        }
        return attachmentMapper.selectById(id);
    }

    /** 分享取图 / Word 导出：只认挂在本文档下、属于本空间的文档图片；文档可见性由调用方先校验 */
    public Attachment getDocImage(String workspaceId, String docId, String attachmentId) {
        if (Texts.trimToNull(attachmentId) == null) {
            return null;
        }
        Attachment a = attachmentMapper.selectById(attachmentId);
        if (a == null || !workspaceId.equals(a.getWorkspaceId())
                || !KIND_DOC.equals(a.getTargetKind()) || !docId.equals(a.getTargetId())) {
            return null;
        }
        return a;
    }

    /**
     * 复制文档时把正文引用的附件物理复制给新文档：副本与源解耦，删除源文档不会让副本裂图。
     * 源文件缺失或附件不属于该文档时返回 null，由调用方保留原地址。
     */
    @Transactional
    public Attachment copyDocAttachment(String userId, String workspaceId, String srcDocId,
                                        String attachmentId, String newDocId) {
        Attachment src = attachmentMapper.selectById(attachmentId);
        if (src == null || !workspaceId.equals(src.getWorkspaceId())
                || !KIND_DOC.equals(src.getTargetKind()) || !srcDocId.equals(src.getTargetId())) {
            return null;
        }
        File from = fileOf(src);
        if (!from.exists()) {
            log.warn("文档图片缺失，复制时跳过：{}", src.getStoredName());
            return null;
        }
        String ext = extOf(src.getStoredName());
        if (ext == null) {
            ext = extOf(src.getFilename());
        }
        if (ext == null) {
            return null;
        }
        String id = Ids.gen("A");
        String storedName = id + "." + ext;
        File finalFile = new File(dir(), storedName).getAbsoluteFile();
        File temp = new File(dir(), storedName + ".tmp-" + System.nanoTime());
        try {
            Files.copy(from.toPath(), temp.toPath(), StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            temp.delete();
            log.warn("文档图片复制失败：{}", src.getStoredName(), e);
            return null;
        }
        Attachment a = new Attachment();
        a.setId(id);
        a.setTargetId(newDocId);
        a.setTargetKind(KIND_DOC);
        a.setWorkspaceId(workspaceId);
        a.setFilename(src.getFilename());
        a.setContentType(src.getContentType());
        a.setSize(src.getSize());
        a.setStoredName(storedName);
        try {
            attachmentMapper.insert(a);
            replaceFileAfterCommit(temp, finalFile);
            indexService.indexAfterCommit(a, finalFile);
        } catch (RuntimeException e) {
            temp.delete();
            throw e;
        }
        return attachmentMapper.selectById(id);
    }

    /**
     * 用例转缺陷时把失败证据复制给缺陷任务：物理复制磁盘文件而不是共享 storedName，
     * 删除任一侧附件都不会影响另一侧。源文件缺失时跳过、不伪造；返回实际复制份数。
     */
    @Transactional
    public int copyRunEvidenceToTask(String userId, String workspaceId, String runId, String taskId) {
        List<Attachment> sources = attachmentMapper.selectByTarget(workspaceId, runId, KIND_CASE_RUN);
        if (sources.isEmpty()) {
            return 0;
        }
        int copied = 0;
        for (Attachment src : sources) {
            File from = fileOf(src);
            if (!from.exists()) {
                log.warn("证据文件缺失，跳过复制：{}", src.getStoredName());
                continue;
            }
            String ext = extOf(src.getStoredName());
            if (ext == null) {
                ext = extOf(src.getFilename());
            }
            if (ext == null) {
                continue;
            }
            String id = Ids.gen("A");
            String storedName = id + "." + ext;
            File finalFile = new File(dir(), storedName).getAbsoluteFile();
            File temp = new File(dir(), storedName + ".tmp-" + System.nanoTime());
            try {
                Files.copy(from.toPath(), temp.toPath(), StandardCopyOption.REPLACE_EXISTING);
            } catch (IOException e) {
                temp.delete();
                log.warn("证据文件复制失败：{}", src.getStoredName(), e);
                throw new AppException(500, "证据文件复制失败");
            }
            Attachment a = new Attachment();
            a.setId(id);
            a.setTargetId(taskId);
            a.setTargetKind(KIND_TASK);
            a.setWorkspaceId(workspaceId);
            a.setFilename(src.getFilename());
            a.setContentType(src.getContentType());
            a.setSize(src.getSize());
            a.setStoredName(storedName);
            try {
                attachmentMapper.insert(a);
                replaceFileAfterCommit(temp, finalFile);
                indexService.indexAfterCommit(a, finalFile);
                copied++;
            } catch (RuntimeException e) {
                temp.delete();
                throw e;
            }
        }
        if (copied > 0) {
            logAction(userId, workspaceId, taskId, KIND_TASK, "从用例执行携带 " + copied + " 份失败证据");
        }
        return copied;
    }

    @Transactional
    public void delete(String userId, String workspaceId, String id) {
        Attachment a = get(workspaceId, id);
        if (KIND_DOC.equals(a.getTargetKind())) {
            RequirementDoc doc = docMapper.selectById(a.getTargetId());
            if (doc != null && workspaceId.equals(doc.getWorkspaceId())) {
                assertDocDraftVisible(workspaceId, userId, doc);
            }
        }
        if (KIND_DOC_COMMENT.equals(a.getTargetKind())) {
            RequirementDoc doc = docOfComment(workspaceId, a.getTargetId());
            if (doc != null) {
                assertDocDraftVisible(workspaceId, userId, doc);
            }
        }
        if (KIND_DRAFT.equals(a.getTargetKind())) {
            /* 草稿只属于上传者；正文里移除图片时走这里即时清理，不写业务日志 */
            if (userId == null || !userId.equals(a.getTargetId())) {
                throw AppException.notFound("附件不存在：" + id);
            }
            attachmentMapper.deleteById(id);
            deleteFilesAfterCommit(Collections.singletonList(a));
            return;
        }
        if (KIND_REMINDER.equals(a.getTargetKind())) {
            /* 提醒附件由设置人维护，收件人只能看 */
            requireReminderCreator(workspaceId, userId, a.getTargetId());
            attachmentMapper.deleteById(id);
            deleteFilesAfterCommit(Collections.singletonList(a));
            return;
        }
        if (targetExists(workspaceId, a.getTargetId(), a.getTargetKind())) {
            projectAccess.assertWrite(workspaceId, userId, targetReqId(workspaceId, a.getTargetId(), a.getTargetKind()));
        } else if (userId != null && !ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId))) {
            /* 目标已不存在的孤儿附件无法再判定所属项目：只允许空间 owner/admin 清理，普通成员按不存在处理 */
            throw AppException.notFound("附件不存在：" + id);
        }
        attachmentMapper.deleteById(id);
        /* 记录先删、文件等事务提交后再删；回滚时记录和文件都还在 */
        deleteFilesAfterCommit(Collections.singletonList(a));
        logAction(userId, workspaceId, a.getTargetId(), a.getTargetKind(), "删除附件「" + a.getFilename() + "」");
    }

    /**
     * 保存时按正文里引用的站内附件地址认领草稿图：只把上传者本人、本空间的 draft 改挂到任务，
     * 已经是正式附件（或别人名下的草稿）保持不动。返回实际认领数量。
     */
    @Transactional
    public int claimDraftImages(String userId, String workspaceId, String taskId, String html) {
        return claimDraftImages(userId, workspaceId, KIND_TASK, taskId, html);
    }

    /** 保存时按正文里引用的站内附件地址认领草稿图 */
    @Transactional
    public int claimDraftImages(String userId, String workspaceId, String targetKind, String targetId, String html) {
        if (html == null || html.isEmpty() || targetId == null || userId == null) {
            return 0;
        }
        Set<String> ids = new LinkedHashSet<>();
        Matcher m = ATTACHMENT_URL.matcher(html);
        while (m.find()) {
            ids.add(m.group(1));
        }
        int claimed = 0;
        for (String id : ids) {
            claimed += attachmentMapper.updateTarget(id, workspaceId, userId, targetKind, targetId);
        }
        return claimed;
    }

    /** 每天清理 24 小时仍未认领的草稿图（新建表单填到一半就关掉的情况） */
    @Scheduled(cron = "0 30 3 * * *")
    public void purgeStaleDrafts() {
        LocalDateTime before = LocalDateTime.now().minusDays(1);
        List<Attachment> stale = attachmentMapper.selectStaleDrafts(before);
        if (stale.isEmpty()) {
            return;
        }
        List<Attachment> removed = new ArrayList<>();
        for (Attachment a : stale) {
            /* 条件删除：刚被认领成正式附件时不受影响，避免与保存并发误删 */
            if (attachmentMapper.deleteStaleDraft(a.getId(), before) > 0) {
                removed.add(a);
            }
        }
        deleteFilesAfterCommit(removed);
        if (!removed.isEmpty()) {
            log.info("清理过期草稿图 {} 张", removed.size());
        }
    }

    /**
     * 在线编辑后整体覆盖保存（智能表格回写）：保留附件 id/文件名/记录，
     * 只换磁盘内容与 size；格式必须与原件一致（storedName = id.ext，扩展名不能变）。
     */
    @Transactional
    public Attachment overwriteContent(String userId, String workspaceId, String id, MultipartFile file) {
        Attachment a = get(workspaceId, id);
        if (KIND_REMINDER.equals(a.getTargetKind())) {
            requireReminderCreator(workspaceId, userId, a.getTargetId());
        } else {
            if (!targetExists(workspaceId, a.getTargetId(), a.getTargetKind())) {
                throw AppException.notFound("附件所属对象不存在或已删除");
            }
            projectAccess.assertWrite(workspaceId, userId,
                    targetReqId(workspaceId, a.getTargetId(), a.getTargetKind()));
        }
        if (file == null || file.isEmpty()) {
            throw AppException.badRequest("文件内容为空");
        }
        if (file.getSize() > maxUploadBytes) {
            throw AppException.badRequest("文件不能超过 " + AppLimits.sizeLabel(maxUploadBytes));
        }
        String oldExt = extOf(a.getFilename());
        String newExt = file.getOriginalFilename() == null ? null : extOf(file.getOriginalFilename());
        if (oldExt == null || newExt == null || !oldExt.equals(newExt)) {
            throw AppException.badRequest("保存格式需为 " + (oldExt == null ? "与原件一致" : ("." + oldExt)));
        }
        File target = fileOf(a).getAbsoluteFile();
        File temp = new File(dir(), a.getStoredName() + ".tmp-" + System.nanoTime());
        try {
            file.transferTo(temp);
        } catch (IOException e) {
            log.warn("附件覆盖保存失败", e);
            throw new AppException(500, "文件保存失败");
        }
        a.setSize(file.getSize());
        a.setContentType(Texts.cut(file.getContentType(), 64));
        /* 数据库提交成功后再替换原文件；失败则只丢弃临时文件，原内容不受影响 */
        replaceFileAfterCommit(temp, target);
        indexService.indexAfterCommit(a, target);
        attachmentMapper.updateContent(a);
        logAction(userId, workspaceId, a.getTargetId(), a.getTargetKind(), "在线编辑附件「" + a.getFilename() + "」");
        return attachmentMapper.selectById(id);
    }

    /**
     * 任务被彻底删除（清空回收站/自动清理）时调用：记录随事务删，磁盘文件等事务提交后再删。
     * 提交前失败/回滚时文件仍在，避免"记录回滚了、文件已经没了"。
     */
    public void deleteByTasks(String workspaceId, List<String> taskIds) {
        if (taskIds == null || taskIds.isEmpty()) {
            return;
        }
        List<Attachment> list = attachmentMapper.selectByTaskIds(workspaceId, taskIds);
        attachmentMapper.deleteByTaskIds(workspaceId, taskIds);
        deleteFilesAfterCommit(list);
    }

    /** 评论随任务彻底删除时，其附件一并清理（记录随事务，文件提交后删） */
    public void deleteByCommentTasks(String workspaceId, List<String> taskIds) {
        if (taskIds == null || taskIds.isEmpty()) {
            return;
        }
        List<Attachment> list = attachmentMapper.selectByCommentTaskIds(workspaceId, taskIds);
        attachmentMapper.deleteByCommentTaskIds(workspaceId, taskIds);
        deleteFilesAfterCommit(list);
    }

    /** 需求评论（含其回复）删除时，评论上的附件一并清理 */
    @Transactional
    public void deleteByDemandComments(String workspaceId, List<String> commentIds) {
        if (commentIds == null || commentIds.isEmpty()) {
            return;
        }
        List<Attachment> list = attachmentMapper.selectByTargets(workspaceId, KIND_DEMAND_COMMENT, commentIds);
        attachmentMapper.deleteByTargets(workspaceId, KIND_DEMAND_COMMENT, commentIds);
        deleteFilesAfterCommit(list);
    }

    /** 文档评论（含其回复）删除时，评论上的附件一并清理 */
    @Transactional
    public void deleteByDocComments(String workspaceId, List<String> commentIds) {
        if (commentIds == null || commentIds.isEmpty()) {
            return;
        }
        List<Attachment> list = attachmentMapper.selectByTargets(workspaceId, KIND_DOC_COMMENT, commentIds);
        attachmentMapper.deleteByTargets(workspaceId, KIND_DOC_COMMENT, commentIds);
        deleteFilesAfterCommit(list);
    }

    /** 版本评论（含其回复）删除时，评论上的附件一并清理 */
    @Transactional
    public void deleteByVersionComments(String workspaceId, List<String> commentIds) {
        if (commentIds == null || commentIds.isEmpty()) {
            return;
        }
        List<Attachment> list = attachmentMapper.selectByTargets(workspaceId, KIND_VERSION_COMMENT, commentIds);
        attachmentMapper.deleteByTargets(workspaceId, KIND_VERSION_COMMENT, commentIds);
        deleteFilesAfterCommit(list);
    }

    /** 导入覆盖/清空空间数据时调用 */
    public void deleteAllWithFiles(String workspaceId) {
        List<Attachment> list = attachmentMapper.selectAllByWorkspace(workspaceId);
        attachmentMapper.deleteAllByWorkspace(workspaceId);
        deleteFilesAfterCommit(list);
    }

    private void replaceFileAfterCommit(final File temp, final File target) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    moveTempIntoPlace(temp, target);
                }

                @Override
                public void afterCompletion(int status) {
                    if (status != STATUS_COMMITTED) {
                        temp.delete();
                    }
                }
            });
            return;
        }
        moveTempIntoPlace(temp, target);
    }

    private void moveTempIntoPlace(File temp, File target) {
        try {
            try {
                Files.move(temp.toPath(), target.toPath(),
                        StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(temp.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException e) {
            log.warn("附件替换失败，临时文件保留：{}", temp.getAbsolutePath(), e);
        }
    }

    private void deleteFilesAfterCommit(final List<Attachment> list) {
        if (list == null || list.isEmpty()) {
            return;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    for (Attachment a : list) {
                        deleteFile(a);
                    }
                }
            });
            return;
        }
        for (Attachment a : list) {
            deleteFile(a);
        }
    }

    private void deleteFile(Attachment a) {
        try {
            File f = fileOf(a);
            if (f.exists() && !f.delete()) {
                log.warn("附件文件删除失败：{}", f.getAbsolutePath());
            }
            /* 正文展示档缓存在 var/ 下，与原文件同生命周期 */
            File[] variants = new File(f.getParentFile(), "var")
                    .listFiles((dir, name) -> name.startsWith(a.getStoredName() + "-w"));
            if (variants != null) {
                for (File v : variants) {
                    if (!v.delete()) {
                        log.warn("附件展示档删除失败：{}", v.getAbsolutePath());
                    }
                }
            }
        } catch (Exception e) {
            log.warn("附件文件删除异常：{}", a.getStoredName(), e);
        }
    }

    /** 附件目标存在性校验，返回其所属项目 id 供可见性判断 */
    private String ensureTarget(String workspaceId, String userId, String targetId, String kind) {
        if (KIND_REMINDER.equals(kind)) {
            return reminderInWorkspace(workspaceId, targetId).getReqId();
        }
        if (KIND_DEMAND.equals(kind)) {
            Demand d = demandMapper.selectById(targetId);
            if (d == null || !workspaceId.equals(d.getWorkspaceId())) {
                throw AppException.notFound("需求不存在：" + targetId);
            }
            return d.getReqId();
        }
        if (KIND_CASE_RUN.equals(kind)) {
            TestCase c = caseOfRun(workspaceId, targetId);
            if (c == null) {
                throw AppException.notFound("执行记录不存在：" + targetId);
            }
            return c.getReqId();
        }
        if (KIND_COMMENT.equals(kind)) {
            Task t = taskOfComment(workspaceId, targetId);
            if (t == null) {
                throw AppException.notFound("评论不存在：" + targetId);
            }
            if (t.getDeletedAt() != null) {
                throw AppException.badRequest("任务在回收站中，不能给评论添加附件");
            }
            return t.getReqId();
        }
        if (KIND_DEMAND_COMMENT.equals(kind)) {
            Demand demand = demandOfComment(workspaceId, targetId);
            if (demand == null) {
                throw AppException.notFound("评论不存在：" + targetId);
            }
            return demand.getReqId();
        }
        if (KIND_VERSION_COMMENT.equals(kind)) {
            ProjectVersion version = versionOfComment(workspaceId, targetId);
            if (version == null) {
                throw AppException.notFound("评论不存在：" + targetId);
            }
            return version.getReqId();
        }
        if (KIND_DOC.equals(kind)) {
            RequirementDoc doc = docMapper.selectById(targetId);
            if (doc == null || !workspaceId.equals(doc.getWorkspaceId())) {
                throw AppException.notFound("文档不存在：" + targetId);
            }
            assertDocDraftVisible(workspaceId, userId, doc);
            return doc.getReqId();
        }
        if (KIND_DOC_COMMENT.equals(kind)) {
            RequirementDoc doc = docOfComment(workspaceId, targetId);
            if (doc == null) {
                throw AppException.notFound("评论不存在：" + targetId);
            }
            assertDocDraftVisible(workspaceId, userId, doc);
            return doc.getReqId();
        }
        Task t = taskMapper.selectById(targetId);
        if (t == null || !workspaceId.equals(t.getWorkspaceId()) || t.getDeletedAt() != null) {
            throw AppException.notFound("任务不存在：" + targetId);
        }
        return t.getReqId();
    }

    /** 文档的附件与正文同口径：草稿仅作者与空间 owner/admin；已发布再叠加文档可见范围，避免绕过文档列表直取附件 */
    private void assertDocDraftVisible(String workspaceId, String userId, RequirementDoc doc) {
        boolean member = userId != null
                && RequirementDocService.VIS_MEMBERS.equals(doc.getVisibility())
                && docMapper.countVisibilityMember(doc.getId(), userId) > 0;
        if (!RequirementDocService.canSeeDoc(doc.getVisibility(), doc.getOwnerUserId(), doc.getPublishedAt(),
                userId, projectAccess.roleOf(workspaceId, userId), member)) {
            throw AppException.notFound("文档不存在：" + doc.getId());
        }
    }

    /** 评论 → 所属任务；评论或任务不存在/不同空间返回 null */
    private Task taskOfComment(String workspaceId, String commentId) {
        long id;
        try {
            id = Long.parseLong(commentId);
        } catch (NumberFormatException e) {
            return null;
        }
        com.hourglass.entity.TaskComment c = commentMapper.selectById(id);
        if (c == null || !workspaceId.equals(c.getWorkspaceId())) {
            return null;
        }
        Task t = taskMapper.selectById(c.getTaskId());
        if (t == null || !workspaceId.equals(t.getWorkspaceId())) {
            return null;
        }
        return t;
    }

    /** 需求评论 → 所属需求；评论或需求不存在/不同空间返回 null */
    private Demand demandOfComment(String workspaceId, String commentId) {
        com.hourglass.entity.DemandComment c = demandCommentMapper.selectById(commentId);
        if (c == null || !workspaceId.equals(c.getWorkspaceId())) {
            return null;
        }
        Demand d = demandMapper.selectById(c.getDemandId());
        if (d == null || !workspaceId.equals(d.getWorkspaceId())) {
            return null;
        }
        return d;
    }

    /** 文档评论 → 所属文档；评论或文档不存在/不同空间返回 null */
    private RequirementDoc docOfComment(String workspaceId, String commentId) {
        com.hourglass.entity.RequirementDocComment c = docCommentMapper.selectById(commentId);
        if (c == null || !workspaceId.equals(c.getWorkspaceId())) {
            return null;
        }
        RequirementDoc doc = docMapper.selectById(c.getDocId());
        if (doc == null || !workspaceId.equals(doc.getWorkspaceId())) {
            return null;
        }
        return doc;
    }

    /** 版本评论 → 所属版本；评论或版本不存在/不同空间返回 null */
    private ProjectVersion versionOfComment(String workspaceId, String commentId) {
        if (versionCommentMapper == null || projectVersionMapper == null) {
            return null;
        }
        VersionComment c = versionCommentMapper.selectById(commentId);
        if (c == null || !workspaceId.equals(c.getWorkspaceId())) {
            return null;
        }
        ProjectVersion version = projectVersionMapper.selectById(c.getVersionId());
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            return null;
        }
        return version;
    }

    /** 集级版本按覆盖项目可见；未声明覆盖时回落到宿主项目，与 ProjectVersionService 一致 */
    private List<String> versionCoverage(ProjectVersion version) {
        if (versionProjectMapper != null) {
            List<String> ids = versionProjectMapper.selectProjectIds(version.getWorkspaceId(), version.getId());
            if (ids != null && !ids.isEmpty()) {
                return ids;
            }
        }
        return Collections.singletonList(version.getReqId());
    }

    /** 附件目标是否仍存在（任务在回收站中仍算存在）；未归类任务 reqId 为空但目标存在，需与孤儿区分 */
    private boolean targetExists(String workspaceId, String targetId, String kind) {
        if (KIND_REMINDER.equals(kind)) {
            return reminderInWorkspaceOrNull(workspaceId, targetId) != null;
        }
        if (KIND_DEMAND.equals(kind)) {
            Demand d = demandMapper.selectById(targetId);
            return d != null && workspaceId.equals(d.getWorkspaceId());
        }
        if (KIND_CASE_RUN.equals(kind)) {
            return caseOfRun(workspaceId, targetId) != null;
        }
        if (KIND_COMMENT.equals(kind)) {
            return taskOfComment(workspaceId, targetId) != null;
        }
        if (KIND_DEMAND_COMMENT.equals(kind)) {
            return demandOfComment(workspaceId, targetId) != null;
        }
        if (KIND_VERSION_COMMENT.equals(kind)) {
            return versionOfComment(workspaceId, targetId) != null;
        }
        if (KIND_DOC.equals(kind)) {
            RequirementDoc doc = docMapper.selectById(targetId);
            return doc != null && workspaceId.equals(doc.getWorkspaceId());
        }
        if (KIND_DOC_COMMENT.equals(kind)) {
            RequirementDoc doc = docOfComment(workspaceId, targetId);
            return doc != null;
        }
        Task t = taskMapper.selectById(targetId);
        return t != null && workspaceId.equals(t.getWorkspaceId());
    }

    /** 已存在的附件反查所属项目；任务在回收站中也允许追溯 */
    private String targetReqId(String workspaceId, String targetId, String kind) {
        if (KIND_REMINDER.equals(kind)) {
            Reminder reminder = reminderInWorkspaceOrNull(workspaceId, targetId);
            return reminder == null ? null : reminder.getReqId();
        }
        if (KIND_DEMAND.equals(kind)) {
            Demand d = demandMapper.selectById(targetId);
            return d == null || !workspaceId.equals(d.getWorkspaceId()) ? null : d.getReqId();
        }
        if (KIND_CASE_RUN.equals(kind)) {
            TestCase c = caseOfRun(workspaceId, targetId);
            return c == null ? null : c.getReqId();
        }
        if (KIND_COMMENT.equals(kind)) {
            Task ct = taskOfComment(workspaceId, targetId);
            return ct == null ? null : ct.getReqId();
        }
        if (KIND_DEMAND_COMMENT.equals(kind)) {
            Demand cd = demandOfComment(workspaceId, targetId);
            return cd == null ? null : cd.getReqId();
        }
        if (KIND_VERSION_COMMENT.equals(kind)) {
            ProjectVersion cv = versionOfComment(workspaceId, targetId);
            return cv == null ? null : cv.getReqId();
        }
        if (KIND_DOC.equals(kind)) {
            RequirementDoc doc = docMapper.selectById(targetId);
            return doc == null || !workspaceId.equals(doc.getWorkspaceId()) ? null : doc.getReqId();
        }
        if (KIND_DOC_COMMENT.equals(kind)) {
            RequirementDoc doc = docOfComment(workspaceId, targetId);
            return doc == null ? null : doc.getReqId();
        }
        Task t = taskMapper.selectById(targetId);
        return t == null || !workspaceId.equals(t.getWorkspaceId()) ? null : t.getReqId();
    }

    /** 执行记录 → 用例（同空间）；任一不存在返回 null */
    private TestCase caseOfRun(String workspaceId, String runId) {
        TestCaseRun run = caseRunMapper.selectById(runId);
        if (run == null || !workspaceId.equals(run.getWorkspaceId())) {
            return null;
        }
        TestCase c = caseMapper.selectById(run.getCaseId());
        return c == null || !workspaceId.equals(c.getWorkspaceId()) ? null : c;
    }

    /** 用例/项目删除后清理遗留的执行证据（记录已删、文件等提交后删） */
    @Transactional
    public void deleteOrphanCaseRunAttachments(String workspaceId) {
        List<Attachment> list = attachmentMapper.selectOrphanCaseRuns(workspaceId);
        if (list.isEmpty()) {
            return;
        }
        attachmentMapper.deleteOrphanCaseRuns(workspaceId);
        deleteFilesAfterCommit(list);
    }

    /** 需求或项目删除后，评论行已清空：清理失主的需求评论附件 */
    @Transactional
    public void deleteOrphanDemandCommentAttachments(String workspaceId) {
        List<Attachment> list = attachmentMapper.selectOrphanDemandComments(workspaceId);
        if (list.isEmpty()) {
            return;
        }
        attachmentMapper.deleteOrphanDemandComments(workspaceId);
        deleteFilesAfterCommit(list);
    }

    /** 文档或项目删除后，评论行已清空：清理失主的文档评论附件 */
    @Transactional
    public void deleteOrphanDocCommentAttachments(String workspaceId) {
        List<Attachment> list = attachmentMapper.selectOrphanDocComments(workspaceId);
        if (list.isEmpty()) {
            return;
        }
        attachmentMapper.deleteOrphanDocComments(workspaceId);
        deleteFilesAfterCommit(list);
    }

    private Reminder reminderInWorkspaceOrNull(String workspaceId, String reminderId) {
        Reminder reminder = reminderMapper.selectById(reminderId);
        if (reminder == null || !workspaceId.equals(reminder.getWorkspaceId())) {
            return null;
        }
        return reminder;
    }

    private Reminder reminderInWorkspace(String workspaceId, String reminderId) {
        Reminder reminder = reminderInWorkspaceOrNull(workspaceId, reminderId);
        if (reminder == null) {
            throw AppException.notFound("提醒不存在：" + reminderId);
        }
        return reminder;
    }

    /** 提醒附件可见：设置人或收件人；对象提醒仍由调用方叠加项目可见性 */
    private Reminder requireReminderAccess(String workspaceId, String userId, String reminderId) {
        Reminder reminder = reminderInWorkspaceOrNull(workspaceId, reminderId);
        if (reminder == null || userId == null) {
            throw AppException.notFound("附件不存在");
        }
        boolean creator = userId.equals(reminder.getCreatorId());
        if (!creator && reminderMapper.countRecipient(reminderId, userId) == 0) {
            throw AppException.notFound("附件不存在");
        }
        return reminder;
    }

    private Reminder requireReminderCreator(String workspaceId, String userId, String reminderId) {
        Reminder reminder = reminderInWorkspaceOrNull(workspaceId, reminderId);
        if (reminder == null || userId == null || !userId.equals(reminder.getCreatorId())) {
            throw AppException.notFound("提醒不存在：" + reminderId);
        }
        return reminder;
    }

    private String extOf(String filename) {
        int idx = filename.lastIndexOf('.');
        if (idx < 0 || idx == filename.length() - 1) {
            return null;
        }
        return filename.substring(idx + 1).toLowerCase();
    }

    /** 超长文件名截断时保留扩展名，否则后续类型校验认不出类型 */
    private String cutFilename(String raw, int max) {
        String name = raw == null ? "" : raw.replaceAll("[\\\\/]+", "_");
        if (name.length() <= max) {
            return name;
        }
        int dot = name.lastIndexOf('.');
        String ext = (dot > 0 && name.length() - dot <= 20) ? name.substring(dot) : "";
        if (ext.length() >= max) {
            return name.substring(0, max);
        }
        return name.substring(0, max - ext.length()) + ext;
    }

    private File dir() {
        /* 必须是绝对路径：MultipartFile.transferTo 会把相对路径解析到 Tomcat 上传临时目录 */
        File d = new File(attachDir).getAbsoluteFile();
        if (!d.exists() && !d.mkdirs()) {
            log.warn("附件目录创建失败：{}", d.getAbsolutePath());
        }
        return d;
    }

    /** 任务附件写 task_log，需求附件写 demand_log；执行证据/文档附件由各自流水承载，不再重复记日志 */
    private void logAction(String userId, String workspaceId, String targetId, String kind, String detail) {
        if (KIND_DEMAND.equals(kind)) {
            demandMapper.insertLog(workspaceId, targetId, "update", detail, userId);
            return;
        }
        if (KIND_DEMAND_COMMENT.equals(kind)) {
            /* 需求评论附件记到需求流转日志：评论本身不承载操作流水 */
            Demand d = demandOfComment(workspaceId, targetId);
            if (d != null) {
                demandMapper.insertLog(workspaceId, d.getId(), "update", detail, userId);
            }
            return;
        }
        if (KIND_CASE_RUN.equals(kind) || KIND_DOC.equals(kind)
                || KIND_DOC_COMMENT.equals(kind) || KIND_DRAFT.equals(kind)
                || KIND_REMINDER.equals(kind)) {
            return;
        }
        String taskId = targetId;
        if (KIND_COMMENT.equals(kind)) {
            Task t = taskOfComment(workspaceId, targetId);
            if (t == null) {
                return;
            }
            taskId = t.getId();
        }
        TaskLog taskLog = new TaskLog();
        taskLog.setTaskId(taskId);
        taskLog.setWorkspaceId(workspaceId);
        taskLog.setActorId(userId);
        taskLog.setActorType(com.hourglass.common.AuditSourceContext.current());
        taskLog.setAction("update");
        taskLog.setDetail(detail);
        logMapper.insert(taskLog);
    }
}

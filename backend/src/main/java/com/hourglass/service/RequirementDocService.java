package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.AppLimits;
import com.hourglass.common.Ids;
import com.hourglass.common.Mentions;
import com.hourglass.common.Texts;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.dto.ReqDocMovePreview;
import com.hourglass.dto.ReqDocMoveRequest;
import com.hourglass.dto.ReqDocReorderRequest;
import com.hourglass.dto.ReqDocNotifyRequest;
import com.hourglass.dto.ReqDocSaveRequest;
import com.hourglass.dto.ReqDocShareResponse;
import com.hourglass.dto.ReqDocActivityView;
import com.hourglass.dto.ReqDocView;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Attachment;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DocumentType;
import com.hourglass.entity.ReqDocShare;
import com.hourglass.entity.ReqDocShareVisit;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.RequirementDocHistory;
import com.hourglass.entity.RequirementDocWatchPrompt;
import com.hourglass.entity.Task;
import com.hourglass.entity.WorkActivity;
import com.hourglass.entity.Workspace;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.AppNotificationMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.DocCategoryMapper;
import com.hourglass.mapper.ReqDocShareMapper;
import com.hourglass.mapper.RequirementDocCommentMapper;
import com.hourglass.mapper.RequirementDocHistoryMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;
import org.jsoup.safety.Safelist;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 需求（项目下的需求文档）。
 *
 * <p><b>正文安全</b>：前端是所见即所得编辑器，提交的是 HTML。任何客户端都可能是恶意的，
 * 所以**入库前在服务端做白名单清洗**（jsoup）—— 只留排版标签，去掉脚本、事件属性与危险样式。
 * 表格（SunEditor 原生表格）、图片（粘贴截图的内联 data URL）会保留，但属性逐个白名单。
 * 渲染时前端仍会再清洗一次（双保险，见 app.js 的 sanitizeHTML）。
 */
@Service
public class RequirementDocService {

    private static final Logger log = LoggerFactory.getLogger(RequirementDocService.class);

    /** 正文上限：粘贴截图会以 base64 内联，200KB 会把图片截断，放宽到 12MB（列是 MEDIUMTEXT，上限 16MB） */
    private static final int CONTENT_MAX = 12_000_000;
    private static final String CONTENT_TOO_LARGE =
            "文档内容超过 12MB 上限，请压缩图片或拆分成多篇后再保存";

    /** 表格正文（Univer 工作簿快照）上限：按 UTF-8 字节计，与前端约定的 20MB 一致（列为 LONGTEXT） */
    private static final int SHEET_MAX_BYTES = 20 * 1024 * 1024;
    /** 单文档表格规模上限：与新建入口的 5–10 万单元格口径一致 */
    private static final int SHEET_MAX_CELLS = 100_000;
    private static final int SHEET_MAX_SHEETS = 20;
    private static final int SHEET_MAX_ROWS = 20_000;
    private static final int SHEET_MAX_COLS = 300;

    /** 每篇文档保留的历史快照版数上限 */
    private static final int HISTORY_KEEP = 20;

    /** 同一作者的连续保存合并窗口（分钟）：窗口内最新快照仍是本人留的，再存不再新增版本 */
    private static final int HISTORY_MERGE_MINUTES = 10;

    /** 正文里对文档图片的引用：/api/attachments/{id}/(download|thumb|preview|view)[?query] */
    private static final Pattern DOC_IMAGE_REF = Pattern.compile(
            "/api/attachments/([A-Za-z0-9_-]{1,32})/(download|thumb|preview|view)(\\?[^\"'\\s<>)]*)?");
    /** 分享页取图签名有效期：页面停留超过后刷新正文会重新签发，不落库 */
    private static final long SHARE_IMAGE_TTL_SECONDS = 12L * 3600L;

    /** 回收站保留天数；与工作项回收站共用 app.trash.retain-days */
    @Value("${app.trash.retain-days:" + AppLimits.TRASH_RETAIN_DAYS + "}")
    private int trashKeepDaysDefault = AppLimits.TRASH_RETAIN_DAYS;
    /** 平台设置里的参数优先；脱离 Spring 的单测未注入时退回字段默认值 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlatformSettings platformSettings;

    /** 文档可见范围（照用例分组三档），仅对已发布文档生效 */
    public static final String VIS_TEAM = "team";
    public static final String VIS_MEMBERS = "members";
    public static final String VIS_PERSONAL = "personal";
    /** 文档编辑权限（仅对已发布文档生效）：editable 其他可见成员可编辑；readonly 其他可见成员仅可读 */
    public static final String EDIT_MODE_EDITABLE = "editable";
    public static final String EDIT_MODE_READONLY = "readonly";
    public static final String EDIT_MODE_PARTIAL = "partial";
    /** 文档级角色（仅 visibility=members 的成员可单独指定；view < comment < edit） */
    public static final String DOC_ROLE_VIEW = "view";
    public static final String DOC_ROLE_COMMENT = "comment";
    public static final String DOC_ROLE_EDIT = "edit";
    /** 指定成员上限：超出说明该用团队共享 */
    private static final int MAX_VIS_MEMBERS = 50;

    /** 摘要长度 */
    private static final int EXCERPT_MAX = 80;

    /** 表格 @ 解析文本上限：20MB 快照里绝大多数是样式与结构，文本不会接近这个量级 */
    private static final int MENTION_TEXT_MAX = 2_000_000;

    /**
     * 允许的标签与属性：
     * 段落/标题/列表/引用/代码/链接/分割线 + 表格 + 少量行内格式。
     * 刻意**不允许** script / iframe / 事件属性 / 危险样式 —— 这些带来 XSS 风险。
     * 表格结构放行（SunEditor 原生表格），单元格合并用 colspan / rowspan。
     */
    private static final Safelist SAFELIST = Safelist.relaxed()
            .addTags("h1", "h2", "h3", "h4", "hr", "s", "del", "ins")
            /* 表格：放行结构 + 单元格合并；style 已由 :all 放行，具体属性由 filterStyles 逐个过滤 */
            .addAttributes("td", "colspan", "rowspan")
            .addAttributes("th", "colspan", "rowspan", "scope")
            /* 图片：允许 http(s) 外链与 data URL（粘贴的截图就是 data URL），具体白名单见 filterImages；
               data-size 是 SunEditor 拖拽缩放写入的尺寸记录，需放行才能在 filterImages 里转成 style */
            .addAttributes("img", "src", "alt", "data-size")
            .addProtocols("img", "src", "http", "https", "data")
            /* class 表达对齐/缩进，style 表达颜色，两者都无害、由下面逐个属性过滤；
               aria-level / role / data-heading-level 是 Univer 标题（p.UniverHeading）的层级标记，导出 Word 需要 */
            .addAttributes(":all", "class", "style", "aria-level", "role", "data-heading-level")
            /* Quill 时代的列表用 <li data-list="bullet|ordered">，SunEditor 用标准 ul/ol；
               保留此放行以兼容旧数据 */
            .addAttributes("li", "data-list")
            /* data-hg-ref 标记站内文档引用（值 doc:<id>），与 hgdoc:// 协议配套，阅读页据此渲染反链 */
            .addAttributes("a", "href", "title", "target", "rel", "data-hg-ref")
            .addProtocols("a", "href", "http", "https", "mailto", "hgdoc");

    /**
     * 允许保留的视觉样式：只收排版类“纯展示”属性，刻意排除 position / display / float /
     * background-image / content 等可遮挡、隐藏或引用外部资源的属性。
     * HTML 文件导入会把计算样式内联成这些属性，Word 导入也依赖这份白名单。
     */
    private static final java.util.Set<String> STYLE_ALLOW = new java.util.HashSet<String>(
            java.util.Arrays.asList(
                    "color", "background-color", "text-align",
                    "font-size", "font-weight", "font-style", "font-family", "line-height",
                    "text-decoration", "text-decoration-line", "text-indent", "text-transform",
                    "white-space", "word-break", "overflow-wrap", "letter-spacing", "direction",
                    "vertical-align", "list-style-type",
                    "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
                    "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
                    "border", "border-top", "border-right", "border-bottom", "border-left",
                    "border-width", "border-style", "border-color", "border-collapse", "border-spacing",
                    "border-radius",
                    "width", "height", "max-width", "max-height", "min-width",
                    "box-sizing", "table-layout"));

    /** 样式值里一旦出现这些片段就可能引用外部资源或执行表达式，整条丢弃 */
    private static final String[] STYLE_VALUE_BLOCK = {
            "url(", "expression", "javascript:", "@import", "behavior", "binding", "attr(", "\\"};

    /** xdocreport 用样式 id 作 class：英文 Word 是 Heading1，中文 Word 内置标题 id 是 1~6 */
    private static final java.util.regex.Pattern WORD_HEADING_TOKEN =
            java.util.regex.Pattern.compile("^(?:heading|标题)[\\s_-]?([1-6])$");
    /** Word 列表符号是正文文字（“• ”“1. ”），转成 ul/ol 时要去掉 */
    private static final java.util.regex.Pattern WORD_LIST_MARKER =
            java.util.regex.Pattern.compile("^\\s*(?:[•·▪◦]|\\d{1,3}[.、)])\\s*");

    private final RequirementDocMapper docMapper;
    private final RequirementDocHistoryMapper historyMapper;
    private final RequirementDocCommentMapper commentMapper;
    private final RequirementMapper reqMapper;
    private final UserMapper userMapper;
    private final TaskMapper taskMapper;
    private final WorkActivityService workActivityService;
    private final DemandMapper demandMapper;
    private final ProjectAccessService projectAccess;
    private final NotificationEventService notificationEvents;
    private final ReqDocShareMapper shareMapper;
    private final WorkspaceMapper workspaceMapper;
    private final DocPreviewService docPreviewService;
    /** 删除不可逆：文档活动、评论与历史会一起清掉，必须在删除前写独立墓碑 */
    private final DeletionTraceService deletionTrace;
    @org.springframework.beans.factory.annotation.Autowired
    private TaskQueryService taskQueries;
    @org.springframework.beans.factory.annotation.Autowired
    private AttachmentService attachmentService;
    /** 内联图抽取：单测手动构造时为 null，保存路径跳过转换（读取仍双读，不影响显示） */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private InlineImageService inlineImages;
    /** 分类校验：仅在文档显式带 categoryId 时 consulted，单测手动构造时为 null 不影响无分类路径 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private DocCategoryService docCategories;
    /** 迁移预览列出目标项目分类；单测手动构造时为 null，此时预览省略分类清单 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private DocCategoryMapper categoryMapper;
    /** 章节索引：单测手动构造时为 null，跳过重建，不影响保存主流程 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private DocSectionService docSections;
    /** 表格 @提及：单测手动构造时为 null，此时跳过通知，不影响正文保存 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private WorkspaceMemberMapper memberMapper;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private AppNotificationMapper notificationMapper;
    /** 「我发出的提及」记录：单测手动构造时为 null，跳过记录，不影响保存主流程 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private MentionRecordService mentionRecordService;
    /** 访问密码校验：生产由 SecurityConfig 提供；单测手动构造时为 null，仅无密码分享会跳过 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private org.springframework.security.crypto.password.PasswordEncoder passwordEncoder;
    /** 关注提示频率判断：个人关掉「我关注的文档」偏好后不再主动弹；单测为 null 时按默认开启 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    UserNotificationPreferenceService notificationPreferences;

    /** 关注提示最多主动展示次数；每次展示或「下次再说」后 2 天内不再提示 */
    public static final int WATCH_PROMPT_MAX = 3;

    public RequirementDocService(RequirementDocMapper docMapper, RequirementDocHistoryMapper historyMapper,
                                 RequirementDocCommentMapper commentMapper,
                                 RequirementMapper reqMapper, UserMapper userMapper,
                                 TaskMapper taskMapper, WorkActivityService workActivityService,
                                 DemandMapper demandMapper, ProjectAccessService projectAccess,
                                 NotificationEventService notificationEvents,
                                 ReqDocShareMapper shareMapper, WorkspaceMapper workspaceMapper,
                                 DocPreviewService docPreviewService, DeletionTraceService deletionTrace) {
        this.docMapper = docMapper;
        this.historyMapper = historyMapper;
        this.commentMapper = commentMapper;
        this.reqMapper = reqMapper;
        this.userMapper = userMapper;
        this.taskMapper = taskMapper;
        this.workActivityService = workActivityService;
        this.demandMapper = demandMapper;
        this.projectAccess = projectAccess;
        this.notificationEvents = notificationEvents;
        this.shareMapper = shareMapper;
        this.workspaceMapper = workspaceMapper;
        this.docPreviewService = docPreviewService;
        this.deletionTrace = deletionTrace;
    }

    public List<ReqDocView> list(String workspaceId, String userId) {
        return list(workspaceId, userId, null);
    }

    /** 助手等外部调用：按文档归属范围取可见分类树节点（空间级 reqId=null） */
    public List<com.hourglass.dto.DocCategoryNode> categoryOptions(String workspaceId, String userId, String reqId) {
        String scope = reqId == null ? "" : reqId;
        List<com.hourglass.dto.DocCategoryNode> out = new java.util.ArrayList<com.hourglass.dto.DocCategoryNode>();
        for (com.hourglass.dto.DocCategoryNode node : docCategories.listAll(workspaceId, userId)) {
            String nodeScope = node.getReqId() == null ? "" : node.getReqId();
            if (scope.equals(nodeScope)) {
                out.add(node);
            }
        }
        return out;
    }

    public List<ReqDocView> list(String workspaceId, String userId, String keyword) {
        List<ReqDocView> out = new java.util.ArrayList<ReqDocView>();
        int offset = 0;
        while (true) {
            com.hourglass.dto.PageResult<ReqDocView> page = page(workspaceId, userId, keyword, offset, 100);
            out.addAll(page.getItems());
            if (!page.isHasMore() || page.getItems().isEmpty()) {
                return out;
            }
            offset += page.getItems().size();
        }
    }

    public com.hourglass.dto.PageResult<ReqDocView> page(String workspaceId, String userId, String keyword,
                                                          int offset, int limit) {
        return page(workspaceId, userId, null, null, false, keyword, offset, limit);
    }

    public com.hourglass.dto.PageResult<ReqDocView> page(String workspaceId, String userId, String reqId,
                                                          String keyword, int offset, int limit) {
        return page(workspaceId, userId, reqId, null, false, keyword, offset, limit);
    }

    /** categoryId 非空按分类过滤；spaceOnly=true 只取空间级文档（req_id IS NULL）。两者与 reqId 互斥使用。 */
    public com.hourglass.dto.PageResult<ReqDocView> page(String workspaceId, String userId, String reqId,
                                                          String categoryId, boolean spaceOnly,
                                                          String keyword, int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        String pattern = likePattern(Texts.trimToNull(keyword));
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        String role = projectAccess.roleOf(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(role);
        int total = docMapper.countVisible(workspaceId, reqId, categoryId, spaceOnly, pattern, viewerId, userId, seeAllDrafts);
        List<ReqDocView> rows = total <= safeOffset ? new java.util.ArrayList<ReqDocView>()
                : docMapper.selectViewByWorkspace(workspaceId, reqId, categoryId, spaceOnly, pattern, viewerId, userId,
                        seeAllDrafts, safeOffset, safeLimit);
        for (ReqDocView v : rows) {
            v.setExcerpt(excerptOf(v.getContentBrief()));
            v.setContentBrief(null);
        }
        return com.hourglass.dto.PageResult.of(rows, total, safeOffset, safeLimit);
    }

    /** 我的收藏：按收藏时间倒序；可见口径与文档列表一致，收回/收窄后不可见的文档不出现 */
    public com.hourglass.dto.PageResult<ReqDocView> favorites(String workspaceId, String userId,
                                                               int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        int total = docMapper.countFavoriteVisible(workspaceId, null, null, false, null, viewerId, userId, seeAllDrafts);
        List<ReqDocView> rows = total <= safeOffset ? new java.util.ArrayList<ReqDocView>()
                : docMapper.selectFavoriteViews(workspaceId, null, null, false, null, viewerId, userId,
                        seeAllDrafts, safeOffset, safeLimit);
        for (ReqDocView v : rows) {
            v.setExcerpt(excerptOf(v.getContentBrief()));
            v.setContentBrief(null);
        }
        return com.hourglass.dto.PageResult.of(rows, total, safeOffset, safeLimit);
    }

    /** 收藏 / 取消收藏：先按可见性校验，再幂等写入或删除 */
    public boolean setFavorite(String workspaceId, String userId, String docId, boolean on) {
        getVisible(workspaceId, userId, docId);
        if (on) {
            docMapper.insertFavorite(workspaceId, userId, docId);
        } else {
            docMapper.deleteFavorite(workspaceId, userId, docId);
        }
        return on;
    }

    /** 关注 / 取消关注：关注后新评论（含回复）会通知本人；先按可见性校验，再幂等写入或删除。
     *  关注同时清掉提示状态；取消关注等价于「不再提示」，后续不再主动弹关注提示。 */
    @Transactional
    public boolean setWatch(String workspaceId, String userId, String docId, boolean on) {
        getVisible(workspaceId, userId, docId);
        if (on) {
            docMapper.insertWatch(workspaceId, userId, docId);
            docMapper.deleteWatchPrompt(workspaceId, userId, docId);
        } else {
            docMapper.deleteWatch(workspaceId, userId, docId);
            docMapper.neverPromptWatch(workspaceId, userId, docId);
        }
        return on;
    }

    /**
     * 此刻是否该给这个人弹「关注这篇文档？」（只读判断，不消耗次数）。
     * 排除：已关注、文档负责人、未发布草稿、永久关闭、暂停期内、已提示满 3 次、个人关掉 doc_watch 通知。
     */
    public boolean canPromptWatch(RequirementDoc d, String workspaceId, String userId) {
        if (d == null || userId == null) {
            return false;
        }
        if (d.getPublishedAt() == null) {
            return false;
        }
        if (userId.equals(d.getOwnerUserId())) {
            return false;
        }
        if (docMapper.countWatch(workspaceId, userId, d.getId()) > 0) {
            return false;
        }
        if (notificationPreferences != null && !notificationPreferences.inAppEnabled(
                userId, UserNotificationPreferenceService.DOC_WATCH)) {
            return false;
        }
        RequirementDocWatchPrompt p = docMapper.selectWatchPrompt(workspaceId, userId, d.getId());
        if (p == null) {
            return true;
        }
        if (Boolean.TRUE.equals(p.getNeverPrompt())) {
            return false;
        }
        if (p.getPromptCount() != null && p.getPromptCount() >= WATCH_PROMPT_MAX) {
            return false;
        }
        return !Boolean.TRUE.equals(p.getSnoozeActive());
    }

    /**
     * 参与成功后领取一次提示展示：可弹时计数 +1 并把下次可提示时间推到 2 天后。
     * 返回 true 前端才渲染提示条；并发或重复提交由条件更新兜底，最多展示 3 次。
     */
    @Transactional
    public boolean claimWatchPrompt(String workspaceId, String userId, String docId) {
        RequirementDoc d = getVisible(workspaceId, userId, docId);
        if (!canPromptWatch(d, workspaceId, userId)) {
            return false;
        }
        RequirementDocWatchPrompt p = docMapper.selectWatchPrompt(workspaceId, userId, docId);
        if (p == null) {
            return docMapper.insertWatchPromptClaim(workspaceId, userId, docId) > 0;
        }
        return docMapper.bumpWatchPromptClaim(workspaceId, userId, docId, WATCH_PROMPT_MAX) > 0;
    }

    /** 提示条上的「下次再说」(snooze：2 天后再提示) 与「不再提示」(never：永久关闭) */
    @Transactional
    public void ackWatchPrompt(String workspaceId, String userId, String docId, String action) {
        getVisible(workspaceId, userId, docId);
        if ("snooze".equals(action)) {
            docMapper.snoozeWatchPrompt(workspaceId, userId, docId);
        } else if ("never".equals(action)) {
            docMapper.neverPromptWatch(workspaceId, userId, docId);
        } else {
            throw AppException.badRequest("action 仅支持 snooze / never");
        }
    }

    /**
     * 复制文档：正文 / 格式 / 类型 / 分类 / 父级 / 可见范围一并复制，不复制需求与工作项关联。
     * 副本恒为草稿（走正常发布流程），负责人为操作者；members 档连同名单复制，避免副本谁都打不开。
     */
    @Transactional
    public RequirementDoc duplicate(String userId, String workspaceId, String id) {
        RequirementDoc src = getVisible(workspaceId, userId, id);
        projectAccess.assertWrite(workspaceId, userId, src.getReqId());
        RequirementDoc d = new RequirementDoc();
        d.setId(Ids.gen("D"));
        d.setWorkspaceId(workspaceId);
        d.setReqId(src.getReqId());
        d.setParentId(src.getParentId());
        d.setCategoryId(src.getCategoryId());
        d.setTitle(duplicateTitle(src.getTitle()));
        d.setDocType(src.getDocType());
        d.setContent(src.getContent());
        d.setSheetContent(src.getSheetContent());
        d.setFormat(src.getFormat());
        d.setContentBrief(src.getContentBrief());
        /* 副本与源解耦：正文引用的图片物理复制一份，删除源文档不会让副本裂图 */
        String[] cloned = cloneDocImages(userId, workspaceId, src.getId(), d.getId(),
                d.getContent(), d.getSheetContent());
        d.setContent(cloned[0]);
        d.setSheetContent(cloned[1]);
        d.setSortOrder(0);
        d.setStatus("draft");
        d.setVisibility(src.getVisibility());
        d.setEditMode(editModeNorm(src));
        d.setEditMemberIdsRaw(EDIT_MODE_PARTIAL.equals(editModeNorm(src))
                ? String.join(",", editMembersOf(src)) : "");
        AppUser me = userMapper.selectById(userId);
        d.setOwner(me == null ? null : Texts.cut(me.getDisplayName(), 32));
        d.setOwnerUserId(userId);
        docMapper.insert(d);
        rebuildSections(d);
        if (VIS_MEMBERS.equals(d.getVisibility())) {
            List<String> members = docMapper.selectVisibilityMemberIds(id);
            if (members != null && !members.isEmpty()) {
                saveVisibilityMembers(workspaceId, d.getId(), members,
                        VIS_MEMBERS.equals(src.getVisibility()) ? memberRolesMap(id) : null);
            }
        }
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, d.getId(), userId,
                "create", "复制文档「" + src.getTitle() + "」创建了「" + d.getTitle() + "」");
        return withMembers(docMapper.selectById(d.getId()), workspaceId, userId);
    }

    private static String duplicateTitle(String title) {
        String base = Texts.trimToNull(title);
        return Texts.cut((base == null ? "未命名文档" : base) + " 副本", 100);
    }

    /**
     * 保存 / 复制时把正文里的内联 base64 图片抽成附件。
     * 单测未注入抽取器时跳过；抽取失败由抽取器回退原文，保存照常完成。
     */
    private void extractInlineImages(String userId, String workspaceId, RequirementDoc d) {
        if (inlineImages == null || d == null) {
            return;
        }
        String format = d.getFormat() == null ? "markdown" : d.getFormat();
        boolean sheet = "sheet".equals(format);
        String content = sheet ? d.getSheetContent() : d.getContent();
        if (content == null || content.indexOf("data:image/") < 0) {
            return;
        }
        java.util.Map<String, String> seen = new java.util.HashMap<String, String>();
        String converted;
        try {
            converted = inlineImages.extract(format, content, userId, workspaceId, d.getId(),
                    AttachmentService.KIND_DOC, seen);
        } catch (RuntimeException e) {
            log.warn("内联图片转换失败，按原样保存：doc={}", d.getId(), e);
            return;
        }
        if (converted == null || converted.equals(content)) {
            return;
        }
        if (sheet) {
            d.setSheetContent(converted);
        } else {
            d.setContent(converted);
        }
    }

    /**
     * 只读热文档的显式优化：不改标题 / 可见范围，只把正文内联图片转成附件并保存。
     * 与「编辑后完成」同一转换口径和乐观锁；没有内联图或转换失败时不动库。
     */
    @Transactional
    public java.util.Map<String, Object> optimizeInlineImages(String userId, String workspaceId, String id) {
        RequirementDoc d = getVisible(workspaceId, userId, id);
        assertDocEdit(workspaceId, userId, d);
        String format = d.getFormat() == null ? "markdown" : d.getFormat();
        boolean sheet = "sheet".equals(format);
        String before = sheet ? d.getSheetContent() : d.getContent();
        int images = countInlineImages(before);
        java.util.Map<String, Object> out = new java.util.LinkedHashMap<String, Object>();
        out.put("format", format);
        out.put("images", images);
        out.put("converted", 0);
        out.put("beforeBytes", before == null ? 0 : before.length());
        out.put("afterBytes", before == null ? 0 : before.length());
        out.put("savedBytes", 0);
        if (images == 0 || inlineImages == null) {
            return out;
        }
        extractInlineImages(userId, workspaceId, d);
        String after = sheet ? d.getSheetContent() : d.getContent();
        if (after == null || after.equals(before)) {
            return out;
        }
        if (docMapper.update(d, d.getUpdatedAt()) == 0) {
            throw AppException.conflict("文档已被他人修改，请刷新后重试");
        }
        int converted = Math.max(0, images - countInlineImages(after));
        out.put("converted", converted);
        out.put("afterBytes", after.length());
        out.put("savedBytes", Math.max(0, before.length() - after.length()));
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, id, userId, "update",
                "把 " + converted + " 张内联图片转为附件存储");
        return out;
    }

    private static int countInlineImages(String text) {
        if (text == null) {
            return 0;
        }
        int n = 0;
        for (int i = text.indexOf("data:image/"); i >= 0; i = text.indexOf("data:image/", i + 11)) {
            n++;
        }
        return n;
    }

    /** 复制文档：把正文与表格快照里引用的图片各复制一份，并改写副本中的地址 */
    private String[] cloneDocImages(String userId, String workspaceId, String srcDocId, String newDocId,
                                    String content, String sheetContent) {
        boolean noContent = content == null || content.indexOf("/api/attachments/") < 0;
        boolean noSheet = sheetContent == null || sheetContent.indexOf("/api/attachments/") < 0;
        if (attachmentService == null || (noContent && noSheet)) {
            return new String[]{content, sheetContent};
        }
        java.util.Map<String, String> copied = new LinkedHashMap<String, String>();
        collectDocImageCopies(userId, workspaceId, srcDocId, newDocId, content, copied);
        collectDocImageCopies(userId, workspaceId, srcDocId, newDocId, sheetContent, copied);
        return new String[]{
                replaceDocImageIds(content, copied),
                replaceDocImageIds(sheetContent, copied)};
    }

    private void collectDocImageCopies(String userId, String workspaceId, String srcDocId, String newDocId,
                                       String text, java.util.Map<String, String> copied) {
        if (text == null || text.indexOf("/api/attachments/") < 0) {
            return;
        }
        Matcher m = DOC_IMAGE_REF.matcher(text);
        while (m.find()) {
            String oldId = m.group(1);
            if (copied.containsKey(oldId)) {
                continue;
            }
            try {
                Attachment a = attachmentService.copyDocAttachment(userId, workspaceId, srcDocId, oldId, newDocId);
                if (a != null && a.getId() != null) {
                    copied.put(oldId, a.getId());
                }
            } catch (RuntimeException e) {
                log.warn("复制文档图片失败，保留原地址：{}", oldId, e);
            }
        }
    }

    private static String replaceDocImageIds(String text, java.util.Map<String, String> copied) {
        if (text == null || copied.isEmpty() || text.indexOf("/api/attachments/") < 0) {
            return text;
        }
        Matcher m = DOC_IMAGE_REF.matcher(text);
        StringBuffer out = new StringBuffer();
        while (m.find()) {
            String nextId = copied.get(m.group(1));
            String query = m.group(3) == null ? "" : m.group(3);
            String replacement = nextId == null
                    ? m.group()
                    : "/api/attachments/" + nextId + "/" + m.group(2) + query;
            m.appendReplacement(out, Matcher.quoteReplacement(replacement));
        }
        m.appendTail(out);
        return out.toString();
    }

    /**
     * 分享页正文改写出带签名与有效期的取图地址：图片仍按文档归属校验，
     * 匿名访问不再依赖登录，密码保护的分享也不会因为图片地址泄露而绕过。
     */
    private String rewriteShareImages(ReqDocShare share, String content) {
        if (content == null || content.indexOf("/api/attachments/") < 0) {
            return content;
        }
        long exp = System.currentTimeMillis() / 1000L + SHARE_IMAGE_TTL_SECONDS;
        Matcher m = DOC_IMAGE_REF.matcher(content);
        StringBuffer out = new StringBuffer();
        while (m.find()) {
            String id = m.group(1);
            String url = "/api/share/docs/image?token=" + share.getToken()
                    + "&id=" + id + "&exp=" + exp + "&sig=" + shareImageSig(share, id, exp);
            m.appendReplacement(out, Matcher.quoteReplacement(url));
        }
        m.appendTail(out);
        return out.toString();
    }

    /** 有访问密码时用密码哈希做密钥（客户端拿不到）；无密码时即分享令牌本身 */
    private static String shareImageSig(ReqDocShare share, String attachmentId, long exp) {
        String key = share.getPasswordHash() != null ? share.getPasswordHash() : share.getToken();
        String payload = share.getToken() + "|" + share.getDocId() + "|" + attachmentId + "|" + exp;
        return hmacHex(key, payload);
    }

    private static String hmacHex(String key, String payload) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getBytes(java.nio.charset.StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] bytes = mac.doFinal(payload.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (Exception e) {
            throw new IllegalStateException("分享取图签名不可用", e);
        }
    }

    /**
     * 分享页取图：校验令牌、签名有效期与附件归属，不要求登录。
     * 签名只在通过访问密码后随正文下发，因此密码保护仍然成立。
     */
    public Attachment publicShareImage(String token, String attachmentId, String exp, String sig) {
        ReqDocShare share = requirePublicShare(token);
        long expire;
        try {
            expire = Long.parseLong(exp == null ? "" : exp.trim());
        } catch (NumberFormatException e) {
            throw AppException.notFound("图片链接无效或已过期");
        }
        long now = System.currentTimeMillis() / 1000L;
        if (expire < now || expire > now + SHARE_IMAGE_TTL_SECONDS + 60) {
            throw AppException.notFound("图片链接无效或已过期");
        }
        String expected = shareImageSig(share, attachmentId, expire);
        if (sig == null || !MessageDigest.isEqual(
                expected.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                sig.getBytes(java.nio.charset.StandardCharsets.UTF_8))) {
            throw AppException.notFound("图片链接无效或已过期");
        }
        Attachment a = attachmentService == null ? null
                : attachmentService.getDocImage(share.getWorkspaceId(), share.getDocId(), attachmentId);
        if (a == null) {
            throw AppException.notFound("图片不存在");
        }
        return a;
    }

    /**
     * 草稿可见性：已发布（publishedAt 非空）按项目可见范围走；草稿仅作者与空间 owner/admin 可见。
     * 静态工具供评论服务复用，保持同一口径。
     */
    public static boolean canSeeDraft(String ownerUserId, java.time.LocalDateTime publishedAt,
                                      String userId, String role) {
        if (publishedAt != null) {
            return true;
        }
        if (userId != null && userId.equals(ownerUserId)) {
            return true;
        }
        return ProjectAccessService.isPrivileged(role);
    }

    /**
     * 已发布文档的可见范围：负责人始终可见；团队共享对项目内成员开放；
     * 指定成员/仅自己按名单与负责人判定。空间管理员不在名单时同样不可见（与用例分组口径一致）。
     */
    public static boolean canSeePublished(String visibility, String ownerUserId, String userId, boolean member) {
        if (userId != null && userId.equals(ownerUserId)) {
            return true;
        }
        if (visibility == null || VIS_TEAM.equals(visibility)) {
            return true;
        }
        /* 名单只对 members 档生效；personal 即使残留成员行也不放宽 */
        return VIS_MEMBERS.equals(visibility) && member;
    }

    /**
     * 文档统一可见判定：草稿仍按作者 + 空间 owner/admin；已发布再叠加文档级可见范围。
     * member 由调用方按需查询（仅 members 档需要）。
     */
    public static boolean canSeeDoc(String visibility, String ownerUserId, java.time.LocalDateTime publishedAt,
                                    String userId, String role, boolean member) {
        if (publishedAt == null) {
            return canSeeDraft(ownerUserId, null, userId, role);
        }
        return canSeePublished(visibility, ownerUserId, userId, member);
    }

    public RequirementDoc get(String workspaceId, String id) {
        RequirementDoc d = docMapper.selectById(id);
        if (d == null || !workspaceId.equals(d.getWorkspaceId())) {
            throw AppException.notFound("文档不存在：" + id);
        }
        return d;
    }

    /** 读取前校验项目可见范围与文档可见范围（不可见一律按不存在处理）。
     *  公共区（容器项目）文档对同集项目的可见成员开放阅读：项目判定走 canViewDocProject。 */
    public RequirementDoc getVisible(String workspaceId, String userId, String id) {
        RequirementDoc d = get(workspaceId, id);
        Requirement docProject = d.getReqId() == null ? null : reqMapper.selectById(d.getReqId());
        projectAccess.assertViewDocProject(workspaceId, userId, docProject);
        if (!canSeeDoc(d.getVisibility(), d.getOwnerUserId(), d.getPublishedAt(), userId,
                projectAccess.roleOf(workspaceId, userId), isVisibilityMember(d, userId))) {
            throw AppException.notFound("文档不存在：" + id);
        }
        d.setFavored(docMapper.countFavorite(workspaceId, userId, d.getId()) > 0);
        d.setFollowing(docMapper.countWatch(workspaceId, userId, d.getId()) > 0);
        return withMembers(d, workspaceId, userId);
    }

    /** 指定成员名单只在 members 档查询；其他档位不做多余查询 */
    private boolean isVisibilityMember(RequirementDoc d, String userId) {
        return userId != null && VIS_MEMBERS.equals(d.getVisibility())
                && docMapper.countVisibilityMember(d.getId(), userId) > 0;
    }

    /** 详情返回前带上名单与角色，并装配当前查看人的文档级角色；列表只给 memberCount，不带逐人名单 */
    private RequirementDoc withMembers(RequirementDoc d, String workspaceId, String userId) {
        if (d == null) {
            return null;
        }
        if (VIS_MEMBERS.equals(d.getVisibility())) {
            List<String> ids = new java.util.ArrayList<String>();
            Map<String, String> roles = new java.util.LinkedHashMap<String, String>();
            List<Map<String, Object>> rows = docMapper.selectVisibilityMemberRoles(d.getId());
            for (Map<String, Object> row : rows == null ? java.util.Collections.<Map<String, Object>>emptyList() : rows) {
                String uid = row == null || row.get("userId") == null ? null : String.valueOf(row.get("userId"));
                if (uid == null || ids.contains(uid)) {
                    continue;
                }
                ids.add(uid);
                Object rawRole = row.get("role");
                roles.put(uid, roleOrEdit(rawRole == null ? null : String.valueOf(rawRole)));
            }
            if (ids.isEmpty()) {
                List<String> legacyIds = docMapper.selectVisibilityMemberIds(d.getId());
                for (String uid : legacyIds == null ? java.util.Collections.<String>emptyList() : legacyIds) {
                    String clean = Texts.trimToNull(uid);
                    if (clean != null && !ids.contains(clean)) {
                        ids.add(clean);
                        roles.put(clean, DOC_ROLE_EDIT);
                    }
                }
            }
            d.setMemberIds(ids);
            d.setMemberRoles(roles);
        } else {
            d.setMemberRoles(null);
        }
        d.setEditMemberIds(editMembersOf(d));
        d.setMyRole(resolveDocRole(workspaceId, userId, d));
        return d;
    }

    /** 当前查看人对本文档的有效角色（view / comment / edit）：项目能力为上限，指定成员角色可进一步收窄 */
    public String resolveDocRole(String workspaceId, String userId, RequirementDoc d) {
        if (d == null) {
            return DOC_ROLE_VIEW;
        }
        if (userId == null) {
            return DOC_ROLE_EDIT;
        }
        boolean canWrite = projectAccess.canWrite(workspaceId, userId, d.getReqId());
        boolean canInteract = canWrite || projectAccess.canInteract(workspaceId, userId, d.getReqId());
        String projectRole = canWrite ? DOC_ROLE_EDIT : (canInteract ? DOC_ROLE_COMMENT : DOC_ROLE_VIEW);
        String role;
        if (DOC_ROLE_VIEW.equals(projectRole)) {
            role = DOC_ROLE_VIEW;
        } else if (!VIS_MEMBERS.equals(d.getVisibility())) {
            role = projectRole;
        } else {
            String owner = Texts.trimToNull(d.getOwnerUserId());
            if (userId.equals(owner) || projectAccess.canManage(workspaceId, userId)) {
                role = projectRole;
            } else {
                String raw = docMapper.selectVisibilityMemberRole(d.getId(), userId);
                if (raw == null) {
                    role = DOC_ROLE_VIEW;
                } else {
                    role = lessRole(projectRole, roleOrEdit(raw));
                }
            }
        }
        /* 仅可读 / 部分可编辑文档：非负责人 / 非空间管理员且不在可编辑名单内时最多到 comment，
           评论与互动不受影响 */
        if (isEditRestricted(workspaceId, userId, d)) {
            return lessRole(role, DOC_ROLE_COMMENT);
        }
        return role;
    }

    /** 文档是否对当前人按「仅可读 / 部分可编辑」限制编辑；负责人、空间 owner/admin 与草稿豁免 */
    private boolean isEditRestricted(String workspaceId, String userId, RequirementDoc d) {
        if (userId == null || d == null || d.getPublishedAt() == null) {
            return false;
        }
        String mode = editModeNorm(d);
        if (EDIT_MODE_EDITABLE.equals(mode)) {
            return false;
        }
        String owner = Texts.trimToNull(d.getOwnerUserId());
        if (userId.equals(owner) || projectAccess.canManage(workspaceId, userId)) {
            return false;
        }
        if (EDIT_MODE_READONLY.equals(mode)) {
            return true;
        }
        return !editMembersOf(d).contains(userId);
    }

    /** 仅可读与部分可编辑的拒绝文案；调用前先用 isEditRestricted 判断 */
    private static String editDeniedMessage(RequirementDoc d) {
        return EDIT_MODE_PARTIAL.equals(editModeNorm(d))
                ? "本文档仅指定成员可编辑，你当前只能查看或评论"
                : "本文档已设为仅可读，不能编辑正文";
    }

    /** 部分可编辑成员名单（userId 列表；解析逗号分隔的库内字段，去重保序） */
    private static List<String> editMembersOf(RequirementDoc d) {
        List<String> ids = new java.util.ArrayList<String>();
        String raw = d == null ? null : d.getEditMemberIdsRaw();
        for (String part : raw == null ? new String[0] : raw.split(",")) {
            String uid = Texts.trimToNull(part);
            if (uid != null && !ids.contains(uid)) {
                ids.add(uid);
            }
        }
        return ids;
    }

    private static String editModeNorm(RequirementDoc d) {
        String v = Texts.trimToNull(d == null ? null : d.getEditMode());
        if (EDIT_MODE_READONLY.equals(v)) {
            return EDIT_MODE_READONLY;
        }
        return EDIT_MODE_PARTIAL.equals(v) ? EDIT_MODE_PARTIAL : EDIT_MODE_EDITABLE;
    }

    private static String editModeOf(String raw) {
        String v = Texts.trimToNull(raw);
        if (v == null) {
            return EDIT_MODE_EDITABLE;
        }
        if (EDIT_MODE_EDITABLE.equals(v) || EDIT_MODE_READONLY.equals(v)
                || EDIT_MODE_PARTIAL.equals(v)) {
            return v;
        }
        throw AppException.badRequest("文档编辑权限不合法");
    }

    private static String editModeLabel(String mode) {
        if (EDIT_MODE_READONLY.equals(mode)) {
            return "仅可读";
        }
        return EDIT_MODE_PARTIAL.equals(mode) ? "部分可编辑" : "可编辑";
    }

    private static String roleOrEdit(String raw) {
        String v = Texts.trimToNull(raw);
        if (DOC_ROLE_VIEW.equals(v) || DOC_ROLE_COMMENT.equals(v) || DOC_ROLE_EDIT.equals(v)) {
            return v;
        }
        return DOC_ROLE_EDIT;
    }

    private static String roleInput(String raw) {
        String v = Texts.trimToNull(raw);
        if (v == null) {
            return DOC_ROLE_EDIT;
        }
        if (DOC_ROLE_VIEW.equals(v) || DOC_ROLE_COMMENT.equals(v) || DOC_ROLE_EDIT.equals(v)) {
            return v;
        }
        throw AppException.badRequest("文档成员角色不合法");
    }

    private static int roleRank(String role) {
        if (DOC_ROLE_EDIT.equals(role)) {
            return 2;
        }
        if (DOC_ROLE_COMMENT.equals(role)) {
            return 1;
        }
        return 0;
    }

    private static String lessRole(String a, String b) {
        return roleRank(a) <= roleRank(b) ? a : b;
    }

    /** 文档级角色门控：至少达到 minRole（view / comment / edit）；项目门控沿用原校验，成员角色只做收窄 */
    public void assertDocRole(String workspaceId, String userId, RequirementDoc d, String minRole) {
        if (DOC_ROLE_VIEW.equals(minRole) || DOC_ROLE_COMMENT.equals(minRole)) {
            projectAccess.assertInteract(workspaceId, userId, d == null ? null : d.getReqId());
        } else if (DOC_ROLE_EDIT.equals(minRole)) {
            projectAccess.assertWrite(workspaceId, userId, d == null ? null : d.getReqId());
        } else {
            return;
        }
        if (!memberRoleAtLeast(workspaceId, userId, d, minRole)) {
            if (DOC_ROLE_COMMENT.equals(minRole)) {
                throw new AppException(403, "你对此文档只有查看权限，不能评论或回复");
            }
            throw new AppException(403, "你对此文档只有查看或评论权限，不能编辑正文");
        }
        if (DOC_ROLE_EDIT.equals(minRole) && isEditRestricted(workspaceId, userId, d)) {
            throw new AppException(403, editDeniedMessage(d));
        }
    }

    /** 指定成员可见文档的成员角色校验；负责人、空间管理员与非 members 档不受成员行收窄 */
    private boolean memberRoleAtLeast(String workspaceId, String userId, RequirementDoc d, String minRole) {
        if (userId == null || d == null || !VIS_MEMBERS.equals(d.getVisibility())) {
            return true;
        }
        String owner = Texts.trimToNull(d.getOwnerUserId());
        if (owner == null || owner.equals(userId) || projectAccess.canManage(workspaceId, userId)) {
            return true;
        }
        String raw = docMapper.selectVisibilityMemberRole(d.getId(), userId);
        if (raw == null) {
            return false;
        }
        return roleRank(roleOrEdit(raw)) >= roleRank(minRole);
    }

    /** 供租约等写入口使用：可见且具备编辑角色，否则分别 404/403 */
    public RequirementDoc requireEditDoc(String workspaceId, String userId, String id) {
        RequirementDoc d = getVisible(workspaceId, userId, id);
        assertDocEdit(workspaceId, userId, d);
        return d;
    }

    /**
     * 正文编辑门控：项目/空间可写 + 文档可见（getVisible 已校验）。
     * 可见范围内的项目成员都能改正文、标题、分类、状态与恢复历史，与在线文档的协作习惯一致；
     * 删除 / 可见范围 / 发布 / 迁移项目仍走 assertDocMutate（负责人或管理员）。
     */
    private void assertDocEdit(String workspaceId, String userId, RequirementDoc d) {
        projectAccess.assertWrite(workspaceId, userId, d.getReqId());
        if (!memberRoleAtLeast(workspaceId, userId, d, DOC_ROLE_EDIT)) {
            throw new AppException(403, "你对此文档只有查看或评论权限，不能编辑正文");
        }
        if (isEditRestricted(workspaceId, userId, d)) {
            throw new AppException(403, editDeniedMessage(d));
        }
    }

    /** 负责人本人或空间 owner/admin（或文档无负责人时回退项目可写；userId=null 为系统级联） */
    private boolean canDocMutate(String workspaceId, String userId, RequirementDoc d) {
        if (userId == null) {
            return true;
        }
        String owner = Texts.trimToNull(d.getOwnerUserId());
        return owner == null || owner.equals(userId) || projectAccess.canManage(workspaceId, userId);
    }

    /**
     * 结构操作门控（删除 / 可见范围 / 发布撤回 / 项目迁移）：创建人保护。
     * 先走项目/空间可写门控；再要求负责人本人或空间 owner/admin。
     * 空负责人（历史自由文本）回退项目可写，不锁死；userId=null 为系统级联（项目删除等），跳过。
     */
    private void assertDocMutate(String workspaceId, String userId, RequirementDoc d) {
        projectAccess.assertWrite(workspaceId, userId, d.getReqId());
        if (canDocMutate(workspaceId, userId, d)) {
            return;
        }
        throw new AppException(403, "仅文档负责人或空间管理员可删除 / 调整可见范围 / 发布");
    }

    public List<Task> tasks(String workspaceId, String id) {
        get(workspaceId, id);
        List<Task> tasks = taskMapper.selectByReqDoc(workspaceId, id);
        taskQueries.mergeTaskExtras(workspaceId, tasks);
        return tasks;
    }

    public com.hourglass.dto.PageResult<Task> taskPage(String workspaceId, String userId, String id,
                                                       int offset, int limit) {
        get(workspaceId, id);
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        /* 跨项目引用后，同一文档下可能出现其他项目的任务：按查看者的项目可见范围过滤，避免泄露标题 */
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        int total = taskMapper.countActiveByReqDoc(workspaceId, id, viewerId);
        List<Task> items = total <= safeOffset ? new java.util.ArrayList<Task>()
                : taskMapper.selectByReqDocPage(workspaceId, id, viewerId, safeOffset, safeLimit);
        taskQueries.mergeTaskExtras(workspaceId, items);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    @Transactional
    public RequirementDoc create(String userId, String workspaceId, ReqDocSaveRequest req) {
        String reqId = ensureProject(workspaceId, req.getReqId());
        projectAccess.assertWrite(workspaceId, userId, reqId);
        seedFromCategory(workspaceId, reqId, req);
        RequirementDoc d = new RequirementDoc();
        d.setId(Ids.gen("D"));
        d.setWorkspaceId(workspaceId);
        VisMembers members = apply(d, reqId, req, userId);
        /* 新文档默认走附件存储：导入 / 粘贴带进来的内联图在落库前抽出来 */
        extractInlineImages(userId, workspaceId, d);
        docMapper.insert(d);
        saveVisibilityMembers(workspaceId, d.getId(), members.ids, members.roles);
        refreshDocLinks(userId, workspaceId, d.getId(), d.getContent());
        rebuildSections(d);
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, d.getId(), userId,
                "create", "创建了文档「" + d.getTitle() + "」");
        log.info("创建需求文档：id={} 项目={} 标题={}（操作人 {}）",
                d.getId(), reqId, Texts.cut(d.getTitle(), 80), userId);
        return withMembers(docMapper.selectById(d.getId()), workspaceId, userId);
    }

    /**
     * 新建文档套用分类默认可见范围：只在请求没显式给 visibility 时生效（显式值含 team 一律以请求为准）。
     * 默认名单里已看不到该范围的人静默剔除；剔除后 members 档为空则回退团队共享，避免建出谁都打不开的文档。
     * 只用于新建：编辑器保存不重套默认，换分类也不自动改已有文档的可见范围。
     */
    private void seedFromCategory(String workspaceId, String reqId, ReqDocSaveRequest req) {
        if (Texts.trimToNull(req.getVisibility()) != null) {
            return;
        }
        String categoryId = Texts.trimToNull(req.getCategoryId());
        if (categoryId == null || docCategories == null) {
            return;
        }
        com.hourglass.entity.DocCategory cat = docCategories.findForDoc(workspaceId, categoryId);
        String visibility = cat == null ? null : Texts.trimToNull(cat.getVisibility());
        if (visibility == null || VIS_TEAM.equals(visibility)) {
            return;
        }
        java.util.List<String> members = new java.util.ArrayList<String>();
        if (VIS_MEMBERS.equals(visibility)) {
            String raw = cat.getMemberIds();
            for (String part : raw == null ? new String[0] : raw.split(",")) {
                String uid = Texts.trimToNull(part);
                if (uid != null && !members.contains(uid)
                        && projectAccess.canView(workspaceId, uid, reqId)) {
                    members.add(uid);
                }
            }
            if (members.isEmpty()) {
                return;
            }
            req.setMemberIds(members);
        }
        req.setVisibility(visibility);
    }

    @Transactional
    public RequirementDoc update(String userId, String workspaceId, String id, ReqDocSaveRequest req) {
        RequirementDoc d = getVisible(workspaceId, userId, id);
        assertDocEdit(workspaceId, userId, d);
        String oldVisibility = Texts.trimToNull(d.getVisibility());
        List<String> oldMemberIds = VIS_MEMBERS.equals(oldVisibility)
                ? docMapper.selectVisibilityMemberIds(id) : java.util.Collections.<String>emptyList();
        Map<String, String> oldMemberRoles = VIS_MEMBERS.equals(oldVisibility)
                ? memberRolesMap(id) : java.util.Collections.<String, String>emptyMap();
        String requestedVisibility = Texts.trimToNull(req.getVisibility());
        /* 项目成员可改正文/标题/分类/状态；可见范围、负责人、所属项目属于治理项，仍限负责人或管理员 */
        if (!canDocMutate(workspaceId, userId, d)) {
            String oldVisNorm = oldVisibility == null ? VIS_TEAM : oldVisibility;
            String requestedNorm = requestedVisibility == null ? null : visOf(requestedVisibility);
            if (requestedNorm != null && !requestedNorm.equals(oldVisNorm)) {
                throw new AppException(403, "仅文档负责人或空间管理员可调整可见范围");
            }
            if (req.getMemberIds() != null || req.getMemberRoles() != null) {
                throw new AppException(403, "仅文档负责人或空间管理员可调整可见成员");
            }
            String requestedOwner = Texts.trimToNull(req.getOwner());
            if (requestedOwner != null && !requestedOwner.equals(Texts.trimToNull(d.getOwner()))) {
                throw new AppException(403, "仅文档负责人或空间管理员可改派负责人");
            }
            String requestedReqId = Texts.trimToNull(req.getReqId());
            if (requestedReqId != null && !requestedReqId.equals(Texts.trimToNull(d.getReqId()))) {
                throw new AppException(403, "仅文档负责人或空间管理员可调整所属项目");
            }
        }
        if (requestedVisibility != null && VIS_TEAM.equals(oldVisibility)
                && !VIS_TEAM.equals(requestedVisibility)) {
            /* 团队共享收窄会让其他成员突然看不到：只允许文档负责人操作，避免管理员误锁他人 */
            String owner = Texts.trimToNull(d.getOwnerUserId());
            if (owner != null && !owner.equals(userId)) {
                throw AppException.badRequest("团队共享文档收窄可见范围需由文档负责人操作，避免其他成员突然看不到");
            }
        }
        /* 乐观锁：打开文档时的 updatedAt 原样带回，与库内当前版本不一致说明他人先保存过 */
        java.time.LocalDateTime oldUpdatedAt = parseUpdatedAt(req.getUpdatedAt());
        String oldReqId = d.getReqId();
        String oldParentId = d.getParentId();
        String oldTitle = d.getTitle();
        String oldDocType = d.getDocType();
        String oldContent = d.getContent();
        String oldSheetContent = d.getSheetContent();
        String oldFormat = d.getFormat();
        String oldStatus = d.getStatus();
        boolean oldPublished = d.getPublishedAt() != null;
        String oldOwner = d.getOwner();
        String oldOwnerUserId = d.getOwnerUserId();
        String reqId = ensureProject(workspaceId, req.getReqId());
        projectAccess.assertWrite(workspaceId, userId, reqId);
        VisMembers members = apply(d, reqId, req, userId, oldVisibility, oldMemberIds, oldMemberRoles);
        /* 用户这次实际提交的正文（抽图前）：只有它变化才算“改了正文”，避免仅因抽图就刷历史与动态 */
        boolean bodyChanged = !java.util.Objects.equals(oldContent, d.getContent())
                || !java.util.Objects.equals(oldSheetContent, d.getSheetContent());
        /* 老文档保持原样，点「完成」确认保存时才把内联 base64 抽成附件 */
        if (Boolean.TRUE.equals(req.getFinalSave())) {
            extractInlineImages(userId, workspaceId, d);
        }
        if (docMapper.update(d, oldUpdatedAt) == 0) {
            throw AppException.conflict("文档已被他人修改，请刷新查看最新内容后再保存");
        }
        saveVisibilityMembers(workspaceId, id, members.ids, members.roles);
        String newVisibility = Texts.trimToNull(d.getVisibility());
        /* 存量文档 visibility 为空等同团队共享（与 SQL 默认值口径一致），不产生「team → team」噪音动态 */
        String oldVisNorm = oldVisibility == null ? VIS_TEAM : oldVisibility;
        if (!Objects.equals(oldVisNorm, newVisibility)) {
            if (!VIS_TEAM.equals(newVisibility)) {
                /* 可见范围收窄后旧公开链接必须立即失效，否则绕过名单继续对外暴露正文 */
                shareMapper.deleteByDoc(workspaceId, id);
            }
            workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, id, userId, "update",
                    "可见范围：" + visLabel(oldVisNorm) + " → " + visLabel(newVisibility));
        }
        recordChange(userId, workspaceId, id, "标题", oldTitle, d.getTitle());
        recordChange(userId, workspaceId, id, "分类", DocumentType.label(oldDocType),
                DocumentType.label(d.getDocType()));
        /* 就地编辑的自动保存已在服务端落库，但不再逐条刷历史版本与动态 */
        boolean quietAutosave = Boolean.TRUE.equals(req.getAutosave());
        if (bodyChanged) {
            /* 静默自动保存也必须保住「改前正文」：快照存的是修改前的内容，
               文档一份历史都没有时若直接跳过，这份正文就再也找不回来了。
               前端本就会把一次编辑会话的首存按普通保存提交，这里只兜住直接调接口的情况。 */
            boolean noHistoryYet = historyMapper.countByDoc(workspaceId, id) == 0;
            /* 同一作者 10 分钟内的连续保存合并成一版：反复「打开→小改→离开」时每次会话首存都会
               非静默提交，若逐次留版，历史会被碎片工作刷满。窗口内最新快照仍是本人留的，
               这次就按静默处理——不再留版、不重复记「更新了正文」动态。手动保存与首存都算。
               时间窗口在库内比较（created_at 由数据库写入），不受应用与数据库时区/时钟差异影响。 */
            boolean mergeIntoRecent = !Boolean.TRUE.equals(req.getForceVersion()) && !quietAutosave && !noHistoryYet
                    && historyMapper.countRecentByAuthor(workspaceId, id, userId, HISTORY_MERGE_MINUTES) > 0;
            if ((!quietAutosave && !mergeIntoRecent) || noHistoryYet) {
                /* 快照的是修改前正文：历史版本用来恢复旧内容，不能存成修改后的新版本 */
                if (Texts.trimToNull(oldContent) != null || Texts.trimToNull(oldSheetContent) != null) {
                    snapshot(userId, d, oldTitle, oldContent, oldSheetContent, oldFormat,
                            oldVisNorm, oldPublished, null);
                }
                if (!quietAutosave && !mergeIntoRecent) {
                    workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, id, userId,
                            "update", "更新了正文");
                }
            }
            notifyBodyMentions(userId, d, oldContent, oldSheetContent, false);
        }
        recordChange(userId, workspaceId, id, "状态", oldStatus, d.getStatus());
        if (!java.util.Objects.equals(oldOwner, d.getOwner())
                || !java.util.Objects.equals(oldOwnerUserId, d.getOwnerUserId())) {
            workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, id, userId, "update",
                    "负责人：" + display(oldOwner) + " → " + display(d.getOwner()));
        }
        if (!java.util.Objects.equals(oldReqId, reqId)) {
            workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, id, userId, "update",
                    "所属项目：" + projectDisplay(oldReqId) + " → " + projectDisplay(reqId));
        }
        /* 文档换归属范围（项目↔项目、项目↔空间级）后，仍挂在旧范围下的任务会指向别处的文档：解掉这些关联。
           同一项目集内换项目保留引用——集内引用本来就合法，不必让维护人重连一遍。
           移出项目集 / 转为空间级时解绑，避免留下跨集或无所属的悬空引用。 */
        if (!java.util.Objects.equals(oldReqId, reqId)) {
            String oldSetId = projectSetId(workspaceId, oldReqId);
            String newSetId = projectSetId(workspaceId, reqId);
            boolean keepTaskRefs = oldSetId != null && oldSetId.equals(newSetId);
            if (!keepTaskRefs) {
                java.util.List<String> affectedTaskIds;
                if (reqId == null) {
                    /* 转为空间级：不再属于任何项目，全部任务引用都解绑（clearTaskRefExceptReq 对 null 项目会漏掉项目内任务） */
                    affectedTaskIds = taskMapper.selectIdsByReqDocForCascade(workspaceId, d.getId());
                    docMapper.clearTaskRef(workspaceId, d.getId());
                } else {
                    affectedTaskIds = taskMapper.selectIdsByReqDocExceptReqForCascade(workspaceId, d.getId(), reqId);
                    docMapper.clearTaskRefExceptReq(workspaceId, d.getId(), reqId);
                }
                deletionTrace.logTaskCascade(workspaceId, userId, affectedTaskIds,
                        "需求文档「" + d.getTitle() + "」已更换归属范围，自动解除关联");
            }
            /* 旧范围的需求关联同样失效（关联要求同项目），避免需求详情里看到别处的文档 */
            docMapper.deleteDemandLinksByDoc(workspaceId, d.getId());
            /* 子文档留在旧范围，提升到本文档原来的父级，避免跨范围形成断掉的子树 */
            docMapper.reparentChildren(workspaceId, d.getId(), oldParentId);
        }
        boolean changed = !Objects.equals(oldTitle, d.getTitle())
                || bodyChanged
                || !Objects.equals(oldStatus, d.getStatus())
                || !Objects.equals(oldDocType, d.getDocType())
                || !Objects.equals(oldReqId, d.getReqId())
                || !Objects.equals(oldVisNorm, newVisibility);
        if (quietAutosave) {
            log.debug("需求文档自动保存：id={} 项目={}（操作人 {}）", id, reqId, userId);
        } else {
            java.util.List<String> parts = new java.util.ArrayList<String>();
            if (!Objects.equals(oldTitle, d.getTitle())) {
                parts.add("标题");
            }
            if (bodyChanged) {
                parts.add("正文");
            }
            if (!Objects.equals(oldStatus, d.getStatus())) {
                parts.add("状态");
            }
            if (!Objects.equals(oldDocType, d.getDocType())) {
                parts.add("分类");
            }
            if (!Objects.equals(oldReqId, d.getReqId())) {
                parts.add("所属项目");
            }
            if (!Objects.equals(oldVisNorm, newVisibility)) {
                parts.add("可见范围");
            }
            if (!Objects.equals(oldOwner, d.getOwner())
                    || !Objects.equals(oldOwnerUserId, d.getOwnerUserId())) {
                parts.add("负责人");
            }
            if (!parts.isEmpty()) {
                log.info("编辑需求文档：id={} 项目={} 标题={} 变更=[{}]（操作人 {}）",
                        id, d.getReqId(), Texts.cut(d.getTitle(), 80),
                        String.join("、", parts), userId);
            }
        }
        if (changed && !quietAutosave) {
            notifyDocOwner(d, userId, "文档「" + d.getTitle() + "」已更新",
                    "文档内容或属性有更新");
            notifyWatchersOfUpdate(d, userId);
        }
        refreshDocLinks(userId, workspaceId, id, d.getContent());
        if (bodyChanged || !java.util.Objects.equals(oldFormat, d.getFormat())) {
            rebuildSections(d);
        }
        return withMembers(docMapper.selectById(id), workspaceId, userId);
    }

    /**
     * 单独调整可见范围（不改正文）：与编辑路径共用负责人门控、收窄保护与名单校验。
     * 团队共享收窄为指定成员/仅负责人只允许文档负责人操作，收窄后旧公开链接立即失效。
     */
    @Transactional
    public RequirementDoc changeVisibility(String userId, String workspaceId, String id, String visibility,
                                           java.util.List<String> memberIds) {
        return changeVisibility(userId, workspaceId, id, visibility, memberIds, null, null);
    }

    @Transactional
    public RequirementDoc changeVisibility(String userId, String workspaceId, String id, String visibility,
                                           java.util.List<String> memberIds,
                                           java.util.Map<String, String> memberRoles) {
        return changeVisibility(userId, workspaceId, id, visibility, memberIds, memberRoles, null);
    }

    @Transactional
    public RequirementDoc changeVisibility(String userId, String workspaceId, String id, String visibility,
                                           java.util.List<String> memberIds,
                                           java.util.Map<String, String> memberRoles,
                                           String editMode) {
        return changeVisibility(userId, workspaceId, id, visibility, memberIds, memberRoles, editMode, null);
    }

    @Transactional
    public RequirementDoc changeVisibility(String userId, String workspaceId, String id, String visibility,
                                           java.util.List<String> memberIds,
                                           java.util.Map<String, String> memberRoles,
                                           String editMode,
                                           List<String> editMemberIds) {
        RequirementDoc d = getVisible(workspaceId, userId, id);
        assertDocMutate(workspaceId, userId, d);
        String oldVisibility = Texts.trimToNull(d.getVisibility());
        String oldVisNorm = oldVisibility == null ? VIS_TEAM : oldVisibility;
        String newVisibility = visibility == null ? VIS_TEAM : visOf(visibility);
        String oldEditMode = editModeNorm(d);
        String newEditMode = editMode == null ? oldEditMode : editModeOf(editMode);
        if (VIS_TEAM.equals(oldVisNorm) && !VIS_TEAM.equals(newVisibility)) {
            String owner = Texts.trimToNull(d.getOwnerUserId());
            if (owner != null && !owner.equals(userId)) {
                throw AppException.badRequest("团队共享文档收窄可见范围需由文档负责人操作，避免其他成员突然看不到");
            }
        }
        List<String> oldMemberIds = VIS_MEMBERS.equals(oldVisibility)
                ? docMapper.selectVisibilityMemberIds(id) : java.util.Collections.<String>emptyList();
        Map<String, String> existingRoles = VIS_MEMBERS.equals(oldVisibility)
                ? memberRolesMap(id) : java.util.Collections.<String, String>emptyMap();
        VisMembers members = visMembersOf(workspaceId, d.getReqId(), newVisibility,
                memberIds == null && VIS_MEMBERS.equals(oldVisibility) ? oldMemberIds : memberIds,
                memberRoles != null ? memberRoles : existingRoles);
        List<String> oldEditors = editMembersOf(d);
        List<String> newEditors = EDIT_MODE_PARTIAL.equals(newEditMode)
                ? partialEditorsOf(workspaceId, d.getReqId(), newVisibility, members.ids,
                        editMemberIds != null ? editMemberIds
                                : (EDIT_MODE_PARTIAL.equals(oldEditMode) ? oldEditors : null))
                : java.util.Collections.<String>emptyList();
        String ownerName = d.getOwner();
        String ownerUserId = d.getOwnerUserId();
        /* 非团队共享必须有真实负责人账号，否则文档会变成谁都打不开；历史自由文本负责人归到操作者 */
        if (!VIS_TEAM.equals(newVisibility) && Texts.trimToNull(ownerUserId) == null) {
            AppUser me = userMapper.selectById(userId);
            ownerName = me == null ? ownerName : Texts.cut(me.getDisplayName(), 32);
            ownerUserId = userId;
        }
        docMapper.updateVisibility(workspaceId, id, newVisibility, newEditMode,
                String.join(",", newEditors), ownerName, ownerUserId);
        saveVisibilityMembers(workspaceId, id, members.ids, members.roles);
        if (!VIS_TEAM.equals(newVisibility)) {
            shareMapper.deleteByDoc(workspaceId, id);
        }
        if (!Objects.equals(oldVisNorm, newVisibility)) {
            workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, id, userId, "update",
                    "可见范围：" + visLabel(oldVisNorm) + " → " + visLabel(newVisibility));
        }
        boolean modeChanged = !Objects.equals(oldEditMode, newEditMode);
        if (modeChanged || !oldEditors.equals(newEditors)) {
            String text = modeChanged
                    ? "编辑权限：" + editModeLabel(oldEditMode) + " → " + editModeLabel(newEditMode)
                    : "可编辑成员调整：" + oldEditors.size() + " 人 → " + newEditors.size() + " 人";
            workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, id, userId, "update", text);
        }
        log.info("需求文档可见范围调整：id={} 可见范围 {}→{} 编辑权限 {}→{}（可编辑成员 {} 人，操作人 {}）",
                id, oldVisNorm, newVisibility, oldEditMode, newEditMode, newEditors.size(), userId);
        return withMembers(docMapper.selectById(id), workspaceId, userId);
    }

    /** 部分可编辑名单校验：1–50 人、去重，必须看得到本项目；指定成员可见时还必须在可见名单内 */
    private List<String> partialEditorsOf(String workspaceId, String reqId, String visibility,
                                          List<String> visibleMemberIds, List<String> raw) {
        List<String> ids = new java.util.ArrayList<String>();
        for (String id : raw == null ? java.util.Collections.<String>emptyList() : raw) {
            String uid = Texts.trimToNull(id);
            if (uid != null && !ids.contains(uid)) {
                ids.add(uid);
            }
        }
        if (ids.isEmpty()) {
            throw AppException.badRequest("「部分成员可编辑」至少要选一位可编辑成员");
        }
        if (ids.size() > MAX_VIS_MEMBERS) {
            throw AppException.badRequest("可编辑成员最多 " + MAX_VIS_MEMBERS + " 位");
        }
        for (String uid : ids) {
            if (!projectAccess.canView(workspaceId, uid, reqId)) {
                throw AppException.badRequest("所选可编辑成员里有人看不到本项目，请先在成员管理里授权");
            }
            if (VIS_MEMBERS.equals(visibility) && !visibleMemberIds.contains(uid)) {
                throw AppException.badRequest("可编辑成员必须同时在「指定成员」可见名单内");
            }
        }
        return ids;
    }

    /** 需求文档活动查询前复用详情可见性校验。 */
    public com.hourglass.dto.PageResult<WorkActivity> activities(String workspaceId, String userId, String id,
                                                                  int offset, int limit) {
        getVisible(workspaceId, userId, id);
        return workActivityService.listByEntity(workspaceId, WorkActivityService.REQUIREMENT_DOC, id,
                offset, limit);
    }

    /** 空间级文档动态流：项目与草稿可见性已在 SQL 中过滤，列表与总数同口径。 */
    public com.hourglass.dto.PageResult<ReqDocActivityView> feedActivities(String workspaceId, String userId,
                                                                            int offset, int limit) {
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        com.hourglass.dto.PageResult<ReqDocActivityView> page = workActivityService.docActivities(
                workspaceId, viewerId, userId, seeAllDrafts, offset, limit);
        for (ReqDocActivityView row : page.getItems()) {
            row.setOwnerUserId(null);
            row.setPublishedAt(null);
        }
        return page;
    }

    /**
     * 阅读/树拖拽排序：批量调整同一空间内若干文档的 sort_order 与 parent_id。
     * 校验每篇文档的写权限，并阻止跨项目拖拽（reqId 必须相同）。
     */
    @Transactional
    public void reorder(String userId, String workspaceId, ReqDocReorderRequest req) {
        if (req == null || req.getItems() == null || req.getItems().isEmpty()) {
            return;
        }
        // 先按 id 查出文档，校验可见性（他人草稿按不存在处理）、写权限与项目一致性
        java.util.Map<String, RequirementDoc> docs = new java.util.HashMap<String, RequirementDoc>();
        String commonReqId = null;
        boolean firstDoc = true;
        for (ReqDocReorderRequest.Item item : req.getItems()) {
            RequirementDoc d = getVisible(workspaceId, userId, item.getId());
            projectAccess.assertWrite(workspaceId, userId, d.getReqId());
            /* 空间级文档 reqId 为空：用 firstDoc 判首条，不能用 commonReqId == null 做哨兵 */
            if (firstDoc) {
                commonReqId = d.getReqId();
                firstDoc = false;
            } else if (!java.util.Objects.equals(commonReqId, d.getReqId())) {
                throw AppException.badRequest("只能对同一项目下的文档排序");
            }
            docs.put(d.getId(), d);
        }
        // 先按「本批调整后的最终父子关系」整体校验，再落库：逐条校验会用到尚未生效的旧父级，
        // 同一批里 A→B、B→A 这类互挂会被漏掉
        java.util.Map<String, String> finalParent = new java.util.HashMap<String, String>();
        for (ReqDocReorderRequest.Item item : req.getItems()) {
            String newParentId = item.getParentId();
            finalParent.put(item.getId(), newParentId == null || newParentId.isEmpty() ? null : newParentId);
        }
        for (ReqDocReorderRequest.Item item : req.getItems()) {
            String newParentId = finalParent.get(item.getId());
            // 父文档必须同项目；空表示根级
            if (newParentId != null) {
                RequirementDoc parent = docs.containsKey(newParentId) ? docs.get(newParentId) : docMapper.selectById(newParentId);
                if (parent == null || !workspaceId.equals(parent.getWorkspaceId())
                        || !canSeeDraft(parent.getOwnerUserId(), parent.getPublishedAt(), userId,
                                projectAccess.roleOf(workspaceId, userId))) {
                    throw AppException.badRequest("父文档不存在：" + newParentId);
                }
                if (!java.util.Objects.equals(commonReqId, parent.getReqId())) {
                    throw AppException.badRequest("父文档必须属于同一项目");
                }
                if (formsCycle(item.getId(), finalParent, docs)) {
                    throw AppException.badRequest("不能将文档放到自己的子文档下");
                }
            }
        }
        // 分类改动：给了才校验（空串=移出分类），必须与文档归属范围一致；先整体校验再落库
        java.util.Map<String, String> finalCategory = new java.util.HashMap<String, String>();
        for (ReqDocReorderRequest.Item item : req.getItems()) {
            if (item.getCategoryId() == null) {
                continue;
            }
            RequirementDoc d = docs.get(item.getId());
            finalCategory.put(item.getId(), resolveCategory(d, d.getReqId(), item.getCategoryId()));
        }
        // 落库
        for (ReqDocReorderRequest.Item item : req.getItems()) {
            boolean catSet = finalCategory.containsKey(item.getId());
            docMapper.updateSortOrder(workspaceId, item.getId(),
                    item.getSortOrder() == null ? 0 : item.getSortOrder(), finalParent.get(item.getId()),
                    catSet ? finalCategory.get(item.getId()) : null, catSet);
        }
        // 记录一条活动：优先取这次真正改变了层级/分类的文档，纯排序时退回第一条
        RequirementDoc first = docs.get(req.getItems().get(0).getId());
        RequirementDoc moved = null;
        for (ReqDocReorderRequest.Item item : req.getItems()) {
            RequirementDoc d = docs.get(item.getId());
            boolean parentChanged = !java.util.Objects.equals(
                    finalParent.get(item.getId()), Texts.trimToNull(d.getParentId()));
            boolean categoryChanged = finalCategory.containsKey(item.getId())
                    && !java.util.Objects.equals(finalCategory.get(item.getId()), d.getCategoryId());
            if (parentChanged || categoryChanged) {
                moved = d;
                break;
            }
        }
        RequirementDoc target = moved != null ? moved : first;
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, target.getId(), userId,
                "update", "调整了文档「" + target.getTitle() + "」的顺序/层级/分类");
    }

    /** 沿最终父级链（本批调整优先，其余取库内现值）向上走，回到自身即成环；链过深也按成环拒绝 */
    private boolean formsCycle(String id, java.util.Map<String, String> finalParent,
                               java.util.Map<String, RequirementDoc> cache) {
        String cursor = finalParent.get(id);
        int guard = 0;
        while (cursor != null) {
            if (cursor.equals(id) || ++guard > 200) {
                return true;
            }
            if (finalParent.containsKey(cursor)) {
                cursor = finalParent.get(cursor);
                continue;
            }
            RequirementDoc d = cache.get(cursor);
            if (d == null) {
                d = docMapper.selectById(cursor);
                if (d != null) cache.put(cursor, d);
            }
            cursor = d == null ? null : d.getParentId();
        }
        return false;
    }

    /**
     * 更换所属项目前的只读预览：目标项目须存在、未归档且当前用户可写。
     * 统计留在原项目的子文档与引用影响，供前端二次确认；不加锁，真正迁移时按当前数据重新校验。
     */
    public ReqDocMovePreview previewMoveToProject(String userId, String workspaceId, String id,
                                                  String targetReqIdRaw) {
        RequirementDoc d = getVisible(workspaceId, userId, id);
        assertDocMutate(workspaceId, userId, d);
        Requirement target = requireMoveTarget(workspaceId, userId, targetReqIdRaw);
        String oldReqId = Texts.trimToNull(d.getReqId());
        if (target.getId().equals(oldReqId)) {
            throw AppException.badRequest("文档已在目标项目中");
        }
        ReqDocMovePreview p = new ReqDocMovePreview();
        p.setId(d.getId());
        p.setTitle(d.getTitle());
        p.setFromReqId(oldReqId);
        p.setFromName(oldReqId == null ? "空间文档" : projectDisplay(oldReqId));
        p.setTargetReqId(target.getId());
        p.setTargetName(projectDisplay(target.getId()));
        p.setChildCount(docMapper.countChildren(workspaceId, d.getId()));
        RequirementDoc parent = Texts.trimToNull(d.getParentId()) == null ? null
                : docMapper.selectById(d.getParentId());
        p.setParentTitle(parent == null ? null : parent.getTitle());
        String catId = Texts.trimToNull(d.getCategoryId());
        com.hourglass.entity.DocCategory cat =
                catId == null || docCategories == null ? null : docCategories.findForDoc(workspaceId, catId);
        p.setCategoryName(cat == null ? null : cat.getName());
        /* 工作项引用：同项目集内保留，跨集或空间级→项目时解绑；预览与实际迁移同一口径 */
        String oldSetId = projectSetId(workspaceId, oldReqId);
        String newSetId = projectSetId(workspaceId, target.getId());
        boolean keepTaskRefs = oldSetId != null && oldSetId.equals(newSetId);
        int refs = taskMapper.selectIdsByReqDocForCascade(workspaceId, d.getId()).size();
        int unbound = keepTaskRefs ? 0
                : taskMapper.selectIdsByReqDocExceptReqForCascade(workspaceId, d.getId(), target.getId()).size();
        p.setTaskRefs(refs);
        p.setTaskRefsUnbound(unbound);
        p.setTaskRefsKept(refs - unbound);
        p.setDemandLinks(docMapper.countDemandsByDoc(workspaceId, d.getId()));
        if (categoryMapper != null) {
            for (com.hourglass.entity.DocCategory c
                    : categoryMapper.selectByScope(workspaceId, target.getId())) {
                p.getCategories().add(new ReqDocMovePreview.Category(c.getId(), c.getName(), c.getParentId()));
            }
        }
        return p;
    }

    /**
     * 更换所属项目（负责人 / 空间管理员）：文档回到目标项目根级，旧分类失效；
     * 子文档留在原项目、提升到原来的父级；工作项引用按项目集口径保留或解绑并留痕；
     * 需求关联要求同项目，迁移时一并解除。正文、可见范围与历史不变。
     */
    @Transactional
    public RequirementDoc moveToProject(String userId, String workspaceId, String id, ReqDocMoveRequest req) {
        RequirementDoc d = getVisible(workspaceId, userId, id);
        assertDocMutate(workspaceId, userId, d);
        Requirement target = requireMoveTarget(workspaceId, userId, req == null ? null : req.getReqId());
        String oldReqId = Texts.trimToNull(d.getReqId());
        if (target.getId().equals(oldReqId)) {
            throw AppException.badRequest("文档已在目标项目中");
        }
        String categoryId = Texts.trimToNull(req.getCategoryId());
        String categoryName = null;
        if (categoryId != null) {
            if (docCategories == null) {
                throw AppException.badRequest("分类服务不可用");
            }
            com.hourglass.entity.DocCategory cat = docCategories.findForDoc(workspaceId, categoryId);
            if (!target.getId().equals(Texts.trimToNull(cat.getReqId()))) {
                throw AppException.badRequest("所选分类不属于目标项目");
            }
            categoryName = cat.getName();
        }
        String oldParentId = d.getParentId();
        docMapper.updateMove(workspaceId, id, target.getId(), categoryId);
        /* 子文档留在原范围，提升到本文档原来的父级，避免跨范围形成断掉的子树 */
        docMapper.reparentChildren(workspaceId, id, oldParentId);
        /* 同一项目集内换项目保留工作项引用——集内引用本来就合法；跨集/空间级转项目时解绑并留痕 */
        String oldSetId = projectSetId(workspaceId, oldReqId);
        String newSetId = projectSetId(workspaceId, target.getId());
        boolean keepTaskRefs = oldSetId != null && oldSetId.equals(newSetId);
        if (!keepTaskRefs) {
            java.util.List<String> affectedTaskIds =
                    taskMapper.selectIdsByReqDocExceptReqForCascade(workspaceId, id, target.getId());
            docMapper.clearTaskRefExceptReq(workspaceId, id, target.getId());
            deletionTrace.logTaskCascade(workspaceId, userId, affectedTaskIds,
                    "需求文档「" + d.getTitle() + "」已更换归属项目，自动解除关联");
        }
        /* 需求关联要求同项目，换项目后失效，避免需求详情里看到别处的文档 */
        docMapper.deleteDemandLinksByDoc(workspaceId, id);
        StringBuilder note = new StringBuilder("所属项目：")
                .append(oldReqId == null ? "空间文档" : projectDisplay(oldReqId))
                .append(" → ").append(projectDisplay(target.getId()));
        if (categoryName != null) {
            note.append("；归类到「").append(categoryName).append("」");
        }
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, id, userId, "update",
                note.toString());
        log.info("需求文档更换项目：id={} {}→{}（操作人 {}）",
                id, oldReqId == null ? "空间文档" : oldReqId, target.getId(), userId);
        return withMembers(docMapper.selectById(id), workspaceId, userId);
    }

    /** 目标项目必须存在、未归档且当前用户可写；预览与迁移前后都要做，避免越权把文档搬进只读/归档项目 */
    private Requirement requireMoveTarget(String workspaceId, String userId, String targetReqIdRaw) {
        String targetReqId = Texts.trimToNull(targetReqIdRaw);
        if (targetReqId == null) {
            throw AppException.badRequest("请选择目标项目");
        }
        Requirement target = reqMapper.selectById(targetReqId);
        if (target == null || !workspaceId.equals(target.getWorkspaceId())) {
            throw AppException.badRequest("目标项目不存在：" + targetReqId);
        }
        if (target.getArchivedAt() != null) {
            throw AppException.badRequest("不能移入已归档项目");
        }
        projectAccess.assertView(workspaceId, userId, targetReqId);
        projectAccess.assertWrite(workspaceId, userId, targetReqId);
        return target;
    }

    /**
     * 看板拖拽等轻量状态流转：只改状态，不碰正文、不建历史快照、不走整篇乐观锁。
     */
    @Transactional
    public RequirementDoc changeStatus(String userId, String workspaceId, String id, String status) {
        RequirementDoc d = getVisible(workspaceId, userId, id);
        assertDocEdit(workspaceId, userId, d);
        if (!"draft".equals(status) && !"active".equals(status) && !"done".equals(status)) {
            throw AppException.badRequest("文档状态不合法");
        }
        if (!status.equals(d.getStatus())) {
            docMapper.updateStatus(workspaceId, id, status);
            recordChange(userId, workspaceId, id, "状态", d.getStatus(), status);
            log.info("需求文档状态变更：id={} {}→{}（操作人 {}）", id, d.getStatus(), status, userId);
        }
        return withMembers(docMapper.selectById(id), workspaceId, userId);
    }

    /**
     * 行内重命名等轻量改名：只改 title，不碰正文、不建历史快照、不走整篇乐观锁。
     */
    @Transactional
    public RequirementDoc rename(String userId, String workspaceId, String id, String title) {
        RequirementDoc d = getVisible(workspaceId, userId, id);
        assertDocEdit(workspaceId, userId, d);
        String newTitle = Texts.cut(Texts.trimToNull(title), 100);
        if (newTitle == null) {
            throw AppException.badRequest("文档标题不能为空");
        }
        String oldTitle = d.getTitle();
        if (!newTitle.equals(oldTitle)) {
            docMapper.updateTitle(workspaceId, id, newTitle);
            recordChange(userId, workspaceId, id, "标题", oldTitle, newTitle);
            log.info("需求文档重命名：id={} 「{}」→「{}」（操作人 {}）",
                    id, Texts.cut(oldTitle, 60), Texts.cut(newTitle, 60), userId);
            notifyDocOwner(docMapper.selectById(id), userId,
                    "文档「" + newTitle + "」已更新", "文档标题：由「" + oldTitle + "」改为「" + newTitle + "」");
        }
        return withMembers(docMapper.selectById(id), workspaceId, userId);
    }

    /**
     * 删除文档：移入回收站（保留期由 app.trash.retain-days 决定），任务上的关联、评论、历史与附件都保留，恢复后原样可用。
     * 子文档立即提升到被删文档的父级；分享链接立即失效，避免对外继续暴露正文。
     */
    public void delete(String workspaceId, String id) {
        delete(null, workspaceId, id);
    }

    @Transactional
    public void delete(String userId, String workspaceId, String id) {
        RequirementDoc d = getVisible(workspaceId, userId, id);
        assertDocMutate(workspaceId, userId, d);
        deletionTrace.recordDelete(workspaceId, userId, "requirement_doc_delete", "requirement_doc", id,
                d.getTitle(), "删除需求文档「" + d.getTitle() + "」（"
                        + (d.getReqId() == null ? "未归属项目" : "项目 " + d.getReqId())
                        + "；移入回收站，" + trashKeepDays() + " 天内可恢复）");
        /* 子文档提升到被删文档的父级，避免整棵子树变成孤儿 */
        docMapper.reparentChildren(workspaceId, id, d.getParentId());
        /* 回收站里的文档必须立刻对外不可见：旧公开链接直接吊销 */
        shareMapper.deleteByDoc(workspaceId, id);
        if (docMapper.softDelete(workspaceId, id, userId) == 0) {
            throw AppException.conflict("文档已被删除，请刷新后重试");
        }
        docMapper.deleteDocLinksByFromDoc(workspaceId, id);
        docMapper.deleteDocLinksByToDoc(workspaceId, id);
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, id, userId,
                "delete", "将文档「" + d.getTitle() + "」移入回收站");
        log.info("删除需求文档：id={} 项目={} 标题={}（操作人 {}）",
                id, d.getReqId(), Texts.cut(d.getTitle(), 80), userId);
        notifyDocOwner(d, userId, "文档「" + d.getTitle() + "」已移入回收站",
                trashKeepDays() + " 天内可在文档列表的回收站中恢复，过期后自动清理");
    }

    /** 项目被删除时连带清理（由 RequirementService 调用） */
    @Transactional
    public int deleteByReq(String workspaceId, String reqId) {
        /* 需求没了，任务上的 req_doc_id 必须一起解绑；
           只删 requirement_doc 会留下悬空引用，任务详情里看不到但数据已经不一致。 */
        docMapper.deleteDemandLinksByReq(workspaceId, reqId);
        commentMapper.deleteByReq(workspaceId, reqId);
        /* 评论行已清空：连同其上的附件记录与磁盘文件一起清理 */
        attachmentService.deleteOrphanDocCommentAttachments(workspaceId);
        historyMapper.deleteByReq(workspaceId, reqId);
        for (String docId : docMapper.selectIdsByReq(workspaceId, reqId)) {
            docMapper.clearTaskRef(workspaceId, docId);
            docMapper.deleteDemandLinksByDoc(workspaceId, docId);
            docMapper.deleteDocLinksByFromDoc(workspaceId, docId);
            shareMapper.deleteByDoc(workspaceId, docId);
            attachmentService.deleteByTarget(workspaceId, docId, AttachmentService.KIND_DOC);
            workActivityService.deleteByEntity(workspaceId, WorkActivityService.REQUIREMENT_DOC, docId);
        }
        docMapper.deleteVisibilityMembersByReq(workspaceId, reqId);
        docMapper.deleteFavoritesByReq(workspaceId, reqId);
        docMapper.deleteWatchesByReq(workspaceId, reqId);
        docMapper.deleteWatchPromptsByReq(workspaceId, reqId);
        return docMapper.deleteByReq(workspaceId, reqId);
    }

    /* ---------------- 文档间引用与反链 ---------------- */

    /** 保存正文后按 hgdoc:// 重建出链：整删整插，解析失败按普通文本处理不阻塞保存 */
    private void refreshDocLinks(String userId, String workspaceId, String docId, String content) {
        docMapper.deleteDocLinksByFromDoc(workspaceId, docId);
        for (String toId : DocLinkParser.extract(content, docId)) {
            docMapper.insertDocLink(workspaceId, docId, toId, userId);
        }
    }

    /** 出链（本文引用了谁）：读取前校验文档可见；不可见或已删除的目标只给计数，不泄露标题 */
    public com.hourglass.dto.DocLinksResponse linksOf(String workspaceId, String userId, String docId) {
        getVisible(workspaceId, userId, docId);
        com.hourglass.dto.DocLinksResponse r = new com.hourglass.dto.DocLinksResponse();
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        r.setVisible(docMapper.selectDocLinksOut(workspaceId, docId, userId, viewerId));
        r.setHiddenCount(Math.max(0, docMapper.countDocLinksOut(workspaceId, docId) - r.getVisible().size()));
        int size = r.getVisible() == null ? 0 : r.getVisible().size();
        r.setTotal(size);
        r.setOffset(0);
        r.setLimit(size);
        r.setHasMore(false);
        return r;
    }

    /** 反链（谁引用了本文）：口径与出链一致 */
    public com.hourglass.dto.DocLinksResponse backlinksTo(String workspaceId, String userId, String docId) {
        getVisible(workspaceId, userId, docId);
        com.hourglass.dto.DocLinksResponse r = new com.hourglass.dto.DocLinksResponse();
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        r.setVisible(docMapper.selectDocLinksBack(workspaceId, docId, userId, viewerId));
        r.setHiddenCount(Math.max(0, docMapper.countDocLinksBack(workspaceId, docId) - r.getVisible().size()));
        int size = r.getVisible() == null ? 0 : r.getVisible().size();
        r.setTotal(size);
        r.setOffset(0);
        r.setLimit(size);
        r.setHasMore(false);
        return r;
    }

    /** 出链（分页）：total 为可见总数，hiddenCount 为全部引用中不可见的数量。 */
    public com.hourglass.dto.DocLinksResponse linksOfPage(String workspaceId, String userId, String docId,
                                                          Integer offset, Integer limit) {
        getVisible(workspaceId, userId, docId);
        com.hourglass.dto.DocLinksResponse r = new com.hourglass.dto.DocLinksResponse();
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        int off = com.hourglass.common.Paging.offset(offset);
        int lim = com.hourglass.common.Paging.limit(limit);
        int hiddenPool = docMapper.countDocLinksOut(workspaceId, docId);
        int visibleTotal = docMapper.countDocLinksOutVisible(workspaceId, docId, userId, viewerId);
        java.util.List<com.hourglass.dto.DocLinkView> items = visibleTotal == 0 || off >= visibleTotal
                ? new java.util.ArrayList<com.hourglass.dto.DocLinkView>()
                : docMapper.selectDocLinksOutPage(workspaceId, docId, userId, viewerId, off, lim);
        r.setVisible(items);
        r.setTotal(visibleTotal);
        r.setOffset(off);
        r.setLimit(lim);
        r.setHasMore(off + items.size() < visibleTotal);
        r.setHiddenCount(Math.max(0, hiddenPool - visibleTotal));
        return r;
    }

    /** 反链（分页）：口径与出链一致 */
    public com.hourglass.dto.DocLinksResponse backlinksToPage(String workspaceId, String userId, String docId,
                                                               Integer offset, Integer limit) {
        getVisible(workspaceId, userId, docId);
        com.hourglass.dto.DocLinksResponse r = new com.hourglass.dto.DocLinksResponse();
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        int off = com.hourglass.common.Paging.offset(offset);
        int lim = com.hourglass.common.Paging.limit(limit);
        int hiddenPool = docMapper.countDocLinksBack(workspaceId, docId);
        int visibleTotal = docMapper.countDocLinksBackVisible(workspaceId, docId, userId, viewerId);
        java.util.List<com.hourglass.dto.DocLinkView> items = visibleTotal == 0 || off >= visibleTotal
                ? new java.util.ArrayList<com.hourglass.dto.DocLinkView>()
                : docMapper.selectDocLinksBackPage(workspaceId, docId, userId, viewerId, off, lim);
        r.setVisible(items);
        r.setTotal(visibleTotal);
        r.setOffset(off);
        r.setLimit(lim);
        r.setHasMore(off + items.size() < visibleTotal);
        r.setHiddenCount(Math.max(0, hiddenPool - visibleTotal));
        return r;
    }

    /* ---------------- 历史版本 ---------------- */

    /** 版本列表（不含正文）：读取前校验项目可见范围 */
    public com.hourglass.dto.PageResult<RequirementDocHistory> history(String workspaceId, String userId, String docId,
                                                                       int offset, int limit) {
        getVisible(workspaceId, userId, docId);
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        int total = historyMapper.countByDoc(workspaceId, docId);
        List<RequirementDocHistory> items = total <= safeOffset
                ? new java.util.ArrayList<RequirementDocHistory>()
                : historyMapper.selectByDoc(workspaceId, docId, safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    /** 单个版本（含正文）：读取前校验项目可见范围 */
    public RequirementDocHistory historyVersion(String workspaceId, String userId, String docId, String historyId) {
        getVisible(workspaceId, userId, docId);
        RequirementDocHistory h = historyMapper.selectById(historyId);
        if (h == null || !docId.equals(h.getDocId()) || !workspaceId.equals(h.getWorkspaceId())) {
            throw AppException.notFound("历史版本不存在：" + historyId);
        }
        return h;
    }

    /** 恢复到指定历史版本：恢复前先把当前正文留一版快照（恢复本身可再撤销） */
    @Transactional
    public RequirementDoc restore(String userId, String workspaceId, String docId, String historyId) {
        RequirementDoc d = getVisible(workspaceId, userId, docId);
        /* 恢复历史版本会覆盖正文（等价 update），项目可见成员即可操作；删除仍限负责人/管理员 */
        assertDocEdit(workspaceId, userId, d);
        RequirementDocHistory h = historyMapper.selectById(historyId);
        if (h == null || !docId.equals(h.getDocId()) || !workspaceId.equals(h.getWorkspaceId())) {
            throw AppException.notFound("历史版本不存在：" + historyId);
        }
        snapshot(userId, d, "restore");
        d.setTitle(h.getTitle());
        d.setContent(h.getContent());
        d.setSheetContent(h.getSheetContent());
        d.setFormat(h.getFormat());
        d.setContentBrief(briefOf(d.getFormat(),
                "sheet".equals(d.getFormat()) ? d.getSheetContent() : d.getContent()));
        docMapper.update(d, null);
        rebuildSections(d);
        if (d.getPublishedAt() != null) {
            /* 恢复会覆盖已发布正文：按发布口径补投恢复后出现的 @ 提及（同一文档已通知过的按 ref 去重） */
            notifyBodyMentions(userId, d, null, null, true);
        }
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, docId, userId,
                "restore", "恢复到第 " + h.getVersionNo() + " 版（" + h.getTitle() + "）");
        log.info("恢复需求文档历史版本：id={} 版本号={}（操作人 {}）", docId, h.getVersionNo(), userId);
        notifyDocOwner(d, userId, "文档「" + d.getTitle() + "」已恢复到历史版本",
                "文档已恢复到第 " + h.getVersionNo() + " 版，请确认内容");
        return withMembers(docMapper.selectById(docId), workspaceId, userId);
    }

    /**
     * 发布（published=true）或收回发布（false）。
     * 权限：创建人保护（A 轻量档）——负责人本人或空间 owner/admin；空负责人回退项目可写。
     * 与前端对非负责人隐藏发布入口、原型「发布撤回」口径一致。
     * 发布不触碰正文与历史，只改 published_at；收回发布同时吊销分享链接。
     */
    @Transactional
    public RequirementDoc publish(String userId, String workspaceId, String id, boolean published) {
        RequirementDoc d = getVisible(workspaceId, userId, id);
        assertDocMutate(workspaceId, userId, d);
        if (published == (d.getPublishedAt() != null)) {
            return d;
        }
        docMapper.updatePublished(id, published ? java.time.LocalDateTime.now() : null);
        if (!published) {
            /* 收回发布即吊销分享：旧链接不能在再次发布后自动复活，需重新生成 */
            shareMapper.deleteByDoc(workspaceId, id);
        }
        String vis = Texts.trimToNull(d.getVisibility());
        String visible = VIS_MEMBERS.equals(vis) ? "，仅指定成员可见"
                : VIS_PERSONAL.equals(vis) ? "，仅负责人可见" : "，成员可见";
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, id, userId, "update",
                published ? "发布了文档「" + d.getTitle() + "」" + visible
                        : "收回了文档「" + d.getTitle() + "」的发布，转为草稿");
        log.info("{}需求文档：id={} 标题={}（操作人 {}）",
                published ? "发布" : "收回", id, Texts.cut(d.getTitle(), 80), userId);
        RequirementDoc fresh = docMapper.selectById(id);
        if (published && fresh != null) {
            /* 草稿期间 @ 的人看不到文档，发布时补投一次；已被通知过的人按 ref 去重 */
            notifyBodyMentions(userId, fresh, null, null, true);
        }
        return withMembers(fresh, workspaceId, userId);
    }

    /**
     * 通知成员：发布后或更新后按范围提醒，只写通知，不动正文与可见范围。
     * 收件人先按文档可见范围收口，再交给通知服务按空间成员、项目可见性与个人偏好二次过滤。
     */
    @Transactional
    public Map<String, Object> notifyMembers(String userId, String workspaceId, String id,
                                             ReqDocNotifyRequest req) {
        /* 先锁文档再做权限、名单和去重查询：并发通知按文档串行，锁等待后也不会复用旧事务快照。 */
        RequirementDoc d = docMapper.selectByIdForUpdate(workspaceId, id);
        if (d == null) {
            throw AppException.notFound("文档不存在：" + id);
        }
        Requirement docProject = d.getReqId() == null ? null : reqMapper.selectById(d.getReqId());
        projectAccess.assertViewDocProject(workspaceId, userId, docProject);
        String vis = Texts.trimToNull(d.getVisibility());
        List<String> visibleMemberIds = VIS_MEMBERS.equals(vis)
                ? docMapper.selectVisibilityMemberIdsForUpdate(id) : Collections.<String>emptyList();
        Set<String> allowed = new HashSet<String>(visibleMemberIds);
        String owner = Texts.trimToNull(d.getOwnerUserId());
        if (owner != null) {
            allowed.add(owner);
        }
        if (!canSeeDoc(vis, d.getOwnerUserId(), d.getPublishedAt(), userId,
                projectAccess.roleOf(workspaceId, userId), allowed.contains(userId))) {
            throw AppException.notFound("文档不存在：" + id);
        }
        assertDocMutate(workspaceId, userId, d);
        if (d.getPublishedAt() == null) {
            throw AppException.badRequest("草稿还没发布，收到通知的人也打不开；先发布再通知");
        }
        if (VIS_PERSONAL.equals(vis)) {
            throw AppException.badRequest("仅负责人可见的文档不需要通知其他成员");
        }
        String scope = req.getScope() == null ? "" : req.getScope().trim().toLowerCase();
        Set<String> targets = new LinkedHashSet<String>();
        if ("users".equals(scope)) {
            List<String> ids = req.getUserIds();
            if (ids == null || ids.isEmpty()) {
                throw AppException.badRequest("请选择要通知的成员");
            }
            if (ids.size() > 50) {
                throw AppException.badRequest("一次最多通知 50 人");
            }
            for (String uid : ids) {
                if (Texts.trimToNull(uid) != null) {
                    targets.add(uid);
                }
            }
        } else if ("members".equals(scope)) {
            if (!VIS_MEMBERS.equals(vis)) {
                throw AppException.badRequest("当前文档不是「指定成员可见」，请选择项目成员或指定人");
            }
            targets.addAll(visibleMemberIds);
        } else if ("project".equals(scope) || "workspace".equals(scope)) {
            if (memberMapper == null) {
                throw AppException.badRequest("成员名单暂不可用，请稍后再试");
            }
            List<WorkspaceMember> members = memberMapper.selectByWorkspace(workspaceId);
            if ("project".equals(scope)) {
                if (Texts.trimToNull(d.getReqId()) == null) {
                    throw AppException.badRequest("空间级文档没有项目成员，请选择空间成员或指定人");
                }
                members = projectAccess.filterVisibleMembers(workspaceId, members, d.getReqId());
            }
            for (WorkspaceMember m : members) {
                if (m.getUserId() != null) {
                    targets.add(m.getUserId());
                }
            }
        } else {
            throw AppException.badRequest("通知范围不合法");
        }
        /* 指定成员可见：名单外的人点开也看不到，统一按锁后当前名单收口（负责人始终可见） */
        if (VIS_MEMBERS.equals(vis)) {
            targets.retainAll(allowed);
        }
        targets.remove(userId);
        boolean publish = "publish".equalsIgnoreCase(Texts.trimToNull(req.getEvent()));
        String note = Texts.cut(Texts.trimToNull(req.getNote()), 100);
        String title = "文档「" + d.getTitle() + "」" + (publish ? "已发布" : "有更新");
        String body = publish ? "文档已发布，点开查看最新内容" : "文档刚有更新，点开查看最新内容";
        if (note != null) {
            body = body + "；附言：" + note;
        }
        java.time.LocalDateTime since = java.time.LocalDateTime.now().minusMinutes(30);
        int sent = 0, skipped = 0, failed = 0;
        for (String uid : targets) {
            if (notificationMapper != null
                    && notificationMapper.countRecentDocNotify(uid, "doc", id, "doc_changed",
                    UserNotificationPreferenceService.DEMAND_STATUS, since) > 0) {
                skipped++;
                continue;
            }
            boolean ok = notificationEvents.notifyLinkedAsActor(userId, uid, workspaceId,
                    UserNotificationPreferenceService.DEMAND_STATUS,
                    "doc_changed", title, body, "doc", id, d.getReqId());
            if (ok) {
                sent++;
            } else {
                failed++;
            }
        }
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("sent", sent);
        result.put("skipped", skipped);
        result.put("failed", failed);
        result.put("total", targets.size());
        return result;
    }

    /* ---------------- 只读分享 ---------------- */

    private static final int SHARE_DAYS_MIN = 1;
    private static final int SHARE_DAYS_MAX = 365;
    private static final int SHARE_PASSWORD_MIN = 6;
    private static final int SHARE_PASSWORD_MAX = 32;
    /** 密码错误锁定：窗口内失败达到次数即暂时拒绝，防止短密码被枚举 */
    private static final int UNLOCK_MAX_FAILURES = 5;
    private static final int UNLOCK_LOCK_MINUTES = 15;
    /** 分享链接默认有效期（天）；创建时未传 days 使用 */
    @Value("${app.share.default-days:" + AppLimits.SHARE_DEFAULT_DAYS + "}")
    private int shareDefaultDaysDefault = AppLimits.SHARE_DEFAULT_DAYS;

    private int trashKeepDays() {
        return platformSettings == null
                ? trashKeepDaysDefault
                : platformSettings.getInt(PlatformSettingKey.TRASH_RETAIN_DAYS);
    }

    private int shareDefaultDays() {
        return platformSettings == null
                ? shareDefaultDaysDefault
                : platformSettings.getInt(PlatformSettingKey.SHARE_DEFAULT_DAYS);
    }

    /** 生成/重置分享链接：仅已发布文档可分享；权限=项目/空间可写者（分发已发布内容，不走创建人门控，与发布/改删区分） */
    public ReqDocShare createShare(String userId, String workspaceId, String docId) {
        return createShare(userId, workspaceId, docId, null, null, null, null, null);
    }

    public ReqDocShare createShare(String userId, String workspaceId, String docId,
                                   Integer days, Boolean allowCopy) {
        return createShare(userId, workspaceId, docId, days, allowCopy, null, null, null);
    }

    /**
     * 生成/重置分享链接。days 省略时用 app.share.default-days（默认 30 天，限 1~365）；
     * allowCopy 省略默认允许复制与打印；password 非空存 BCrypt；watermark 截断 100 字；maxVisits ≤0 视为不限。
     */
    @Transactional
    public ReqDocShare createShare(String userId, String workspaceId, String docId,
                                   Integer days, Boolean allowCopy,
                                   String password, String watermark, Integer maxVisits) {
        RequirementDoc d = getVisible(workspaceId, userId, docId);
        projectAccess.assertWrite(workspaceId, userId, d.getReqId());
        if (d.getPublishedAt() == null) {
            throw AppException.badRequest("文档尚未发布，发布后才能生成分享链接");
        }
        String vis = Texts.trimToNull(d.getVisibility());
        if (vis != null && !VIS_TEAM.equals(vis)) {
            throw AppException.badRequest("仅团队共享文档可生成公开分享链接，请先调整可见范围");
        }
        int expireDays = days == null
                ? Math.max(SHARE_DAYS_MIN, Math.min(SHARE_DAYS_MAX, shareDefaultDays()))
                : Math.max(SHARE_DAYS_MIN, Math.min(SHARE_DAYS_MAX, days));
        ReqDocShare share = new ReqDocShare();
        share.setWorkspaceId(workspaceId);
        share.setDocId(docId);
        share.setToken(Ids.genToken());
        share.setCreatedAt(java.time.LocalDateTime.now());
        share.setExpiresAt(java.time.LocalDateTime.now().plusDays(expireDays));
        share.setAllowCopy(allowCopy == null || allowCopy);
        String pwd = Texts.trimToNull(password);
        if (pwd != null) {
            if (pwd.length() < SHARE_PASSWORD_MIN || pwd.length() > SHARE_PASSWORD_MAX) {
                throw AppException.badRequest("访问密码需为 " + SHARE_PASSWORD_MIN + " ~ " + SHARE_PASSWORD_MAX + " 位");
            }
            if (passwordEncoder == null) {
                throw new AppException(500, "服务未配置密码校验，暂时无法设置访问密码");
            }
            share.setPasswordHash(passwordEncoder.encode(pwd));
        }
        share.setWatermarkText(shareCut(watermark, 100));
        share.setMaxVisits(maxVisits != null && maxVisits > 0 ? maxVisits : null);
        shareMapper.upsert(share);
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, docId, userId, "share",
                "生成了文档「" + d.getTitle() + "」的只读分享链接（" + expireDays + " 天"
                        + (share.getPasswordHash() != null ? "，需密码" : "")
                        + (share.getWatermarkText() != null ? "，带水印" : "") + "）");
        log.info("生成需求文档分享链接：doc={} 有效期={}天 需密码={} 带水印={}（操作人 {}）",
                docId, expireDays, share.getPasswordHash() != null, share.getWatermarkText() != null, userId);
        ReqDocShare saved = shareMapper.selectByDoc(workspaceId, docId);
        markPasswordSet(saved);
        return saved;
    }

    /** 查看现有分享链接：分享凭证仅当前项目可写者可见；已过期按无链接处理 */
    public ReqDocShare shareInfo(String userId, String workspaceId, String docId) {
        RequirementDoc d = getVisible(workspaceId, userId, docId);
        projectAccess.assertWrite(workspaceId, userId, d.getReqId());
        ReqDocShare share = shareMapper.selectByDoc(workspaceId, docId);
        if (share != null && share.getExpiresAt() != null
                && share.getExpiresAt().isBefore(java.time.LocalDateTime.now())) {
            return null;
        }
        markPasswordSet(share);
        return share;
    }

    @Transactional
    public void revokeShare(String userId, String workspaceId, String docId) {
        RequirementDoc d = getVisible(workspaceId, userId, docId);
        projectAccess.assertWrite(workspaceId, userId, d.getReqId());
        shareMapper.deleteByDoc(workspaceId, docId);
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, docId, userId, "share",
                "撤销了文档「" + d.getTitle() + "」的只读分享链接");
        log.info("撤销需求文档分享链接：doc={}（操作人 {}）", docId, userId);
    }

    /** 公开只读：按 token 返回文档；token 无效、过期、次数用尽或文档已收回发布一律 404 */
    public ReqDocShareResponse publicShare(String token) {
        return publicShare(token, null, null, null);
    }

    public ReqDocShareResponse publicShare(String token, String ip, String userAgent, String referer) {
        ReqDocShare share = requirePublicShare(token);
        RequirementDoc d = docMapper.selectById(share.getDocId());
        Workspace ws = workspaceMapper.selectById(share.getWorkspaceId());
        /* 次数用尽按失效处理，避免先给密码框、输对密码才发现打不开 */
        if (overVisitLimit(share)) {
            throw AppException.notFound("分享链接访问次数已达上限");
        }
        /* 有访问密码：只回壳，校验通过后再取正文，此时不计访问次数 */
        if (share.getPasswordHash() != null) {
            return buildPublicResponse(share, d, ws, false);
        }
        shareMapper.increaseVisitCount(share.getWorkspaceId(), share.getDocId());
        recordShareVisit(share, "view", ip, userAgent, referer);
        return buildPublicResponse(share, d, ws, true);
    }

    /**
     * 输入访问密码后返回正文；密码错误不透露正文是否存在。
     * 不包事务：输错密码要先把失败记录落库再抛错，否则回滚会抹掉计数、限流失效。
     */
    public ReqDocShareResponse unlockDocShare(String token, String password,
                                              String ip, String userAgent, String referer) {
        ReqDocShare share = requirePublicShare(token);
        RequirementDoc d = docMapper.selectById(share.getDocId());
        Workspace ws = workspaceMapper.selectById(share.getWorkspaceId());
        String hash = share.getPasswordHash();
        if (hash != null) {
            /* 窗口内失败次数达到上限即暂时锁定，防止 4 位短密码被暴力枚举 */
            int failures = shareMapper.countAttempts(share.getToken(), "unlock_fail",
                    java.time.LocalDateTime.now().minusMinutes(UNLOCK_LOCK_MINUTES));
            if (failures >= UNLOCK_MAX_FAILURES) {
                throw new AppException(429, "密码错误次数过多，请 " + UNLOCK_LOCK_MINUTES + " 分钟后再试");
            }
            if (Texts.trimToNull(password) == null || passwordEncoder == null
                    || !passwordEncoder.matches(password, hash)) {
                recordShareVisit(share, "unlock_fail", ip, userAgent, referer);
                throw new AppException(403, "访问密码不正确");
            }
        }
        if (overVisitLimit(share)) {
            throw AppException.notFound("分享链接访问次数已达上限");
        }
        shareMapper.increaseVisitCount(share.getWorkspaceId(), share.getDocId());
        recordShareVisit(share, "unlock", ip, userAgent, referer);
        return buildPublicResponse(share, d, ws, true);
    }

    /** 校验 token / 过期 / 文档仍发布且团队共享 / 空间存在；任一不满足一律 404，不泄露存在性 */
    private ReqDocShare requirePublicShare(String token) {
        if (token == null || token.trim().isEmpty()) {
            throw AppException.notFound("分享链接无效或已过期");
        }
        ReqDocShare share = shareMapper.selectByToken(token.trim());
        if (share == null || (share.getExpiresAt() != null
                && share.getExpiresAt().isBefore(java.time.LocalDateTime.now()))) {
            throw AppException.notFound("分享链接无效或已过期");
        }
        RequirementDoc d = docMapper.selectById(share.getDocId());
        String vis = d == null ? null : Texts.trimToNull(d.getVisibility());
        if (d == null || !share.getWorkspaceId().equals(d.getWorkspaceId()) || d.getPublishedAt() == null
                || (vis != null && !VIS_TEAM.equals(vis))) {
            /* 文档收回发布或收窄为指定成员/仅自己后，旧链接一律失效，不能绕过名单继续对外暴露 */
            throw AppException.notFound("分享链接无效或已过期");
        }
        if (workspaceMapper.selectById(share.getWorkspaceId()) == null) {
            throw AppException.notFound("分享链接无效或已过期");
        }
        return share;
    }

    private ReqDocShareResponse buildPublicResponse(ReqDocShare share, RequirementDoc d, Workspace ws,
                                                    boolean includeContent) {
        ReqDocShareResponse resp = new ReqDocShareResponse();
        resp.setWorkspaceName(ws.getName());
        resp.setDocId(d.getId());
        resp.setTitle(d.getTitle());
        resp.setDocType(d.getDocType());
        resp.setFormat(d.getFormat());
        if (includeContent) {
            String body = "sheet".equals(d.getFormat()) ? d.getSheetContent() : d.getContent();
            /* 匿名访问取图不依赖登录：正文里的附件地址改写为带签名与有效期的分享取图地址 */
            resp.setContent(rewriteShareImages(share, body));
            resp.setStatus(d.getStatus());
            resp.setOwner(d.getOwner());
            resp.setUpdatedAt(d.getUpdatedAt());
        }
        resp.setAllowCopy(share.getAllowCopy() == null || share.getAllowCopy());
        resp.setPasswordRequired(share.getPasswordHash() != null && !includeContent);
        resp.setWatermarkText(share.getWatermarkText());
        resp.setGeneratedAt(java.time.LocalDateTime.now());
        return resp;
    }

    private static boolean overVisitLimit(ReqDocShare share) {
        return share.getMaxVisits() != null && share.getVisitCount() != null
                && share.getVisitCount() >= share.getMaxVisits();
    }

    private void recordShareVisit(ReqDocShare share, String action, String ip, String userAgent, String referer) {
        ReqDocShareVisit visit = new ReqDocShareVisit();
        visit.setId(Ids.gen("DV"));
        visit.setWorkspaceId(share.getWorkspaceId());
        visit.setDocId(share.getDocId());
        visit.setShareToken(share.getToken());
        visit.setAction(action);
        visit.setIp(shareCut(ip, 64));
        visit.setUserAgent(shareCut(userAgent, 255));
        visit.setReferer(shareCut(referer, 255));
        visit.setDomain(shareHostOf(referer));
        shareMapper.insertVisit(visit);
    }

    private static void markPasswordSet(ReqDocShare share) {
        if (share != null) {
            share.setPasswordSet(share.getPasswordHash() != null);
        }
    }

    private static String shareHostOf(String referer) {
        String value = Texts.trimToNull(referer);
        if (value == null) {
            return null;
        }
        try {
            java.net.URI uri = new java.net.URI(value);
            String host = uri.getHost();
            return host == null ? null : host.toLowerCase(java.util.Locale.ROOT);
        } catch (Exception e) {
            return null;
        }
    }

    private static String shareCut(String value, int max) {
        String v = Texts.trimToNull(value);
        if (v == null) {
            return null;
        }
        return v.length() <= max ? v : v.substring(0, max);
    }

    /** 把当前状态留一版快照（恢复历史版本前调用） */
    private void snapshot(String userId, RequirementDoc d, String reason) {
        String vis = Texts.trimToNull(d.getVisibility());
        snapshot(userId, d, d.getTitle(), d.getContent(), d.getSheetContent(), d.getFormat(),
                vis == null ? VIS_TEAM : vis, d.getPublishedAt() != null, reason);
    }

    /**
     * 保存指定状态快照，并把每文档保留版数截断到 HISTORY_KEEP。
     * 快照记录「保存前」的正文与属性（visibility / published），并顺带算好相对上一版的
     * 变更摘要（summary JSON），供历史列表与阅读态摘要条直接展示。
     */
    private void snapshot(String userId, RequirementDoc d, String title, String content,
                          String sheetContent, String format, String visibility, boolean published,
                          String reason) {
        RequirementDocHistory h = new RequirementDocHistory();
        h.setId(Ids.gen("DH"));
        h.setDocId(d.getId());
        h.setWorkspaceId(d.getWorkspaceId());
        int nextNo = historyMapper.maxVersionNo(d.getId()) + 1;
        h.setVersionNo(nextNo);
        h.setTitle(title);
        h.setContent(content);
        h.setSheetContent(sheetContent);
        h.setFormat(format);
        h.setVisibility(visibility);
        h.setPublished(published);
        RequirementDocHistory prev = nextNo > 1
                ? historyMapper.selectLatest(d.getWorkspaceId(), d.getId()) : null;
        h.setSummary(DocHistorySummary.build(prev, title, content, sheetContent, format,
                visibility, published, reason));
        AppUser me = userMapper.selectById(userId);
        h.setSavedBy(me == null ? null : Texts.cut(me.getDisplayName(), 32));
        h.setSavedByUserId(userId);
        historyMapper.insert(h);
        historyMapper.deleteOld(d.getId(), HISTORY_KEEP);
    }

    /* ---------------- 需求池 ↔ 文档 ---------------- */

    public com.hourglass.dto.PageResult<ReqDocView> docsOfDemand(String workspaceId, String demandId, String userId,
                                                                  int offset, int limit) {
        Demand demand = demandMapper.selectById(demandId);
        if (demand == null || !workspaceId.equals(demand.getWorkspaceId())) {
            throw AppException.notFound("需求不存在：" + demandId);
        }
        projectAccess.assertView(workspaceId, userId, demand.getReqId());
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        String role = projectAccess.roleOf(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(role);
        int total = docMapper.countByDemand(workspaceId, demandId, viewerId, userId, seeAllDrafts);
        List<ReqDocView> rows = total <= safeOffset ? new java.util.ArrayList<ReqDocView>()
                : docMapper.selectByDemand(workspaceId, demandId, viewerId, userId, seeAllDrafts,
                        safeOffset, safeLimit);
        for (ReqDocView row : rows) {
            row.setExcerpt(excerptOf(row.getContentBrief()));
            row.setContentBrief(null);
        }
        return com.hourglass.dto.PageResult.of(rows, total, safeOffset, safeLimit);
    }

    public com.hourglass.dto.PageResult<Map<String, Object>> demandsOfDoc(String workspaceId, String id,
                                                                           int offset, int limit) {
        get(workspaceId, id);
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        int total = docMapper.countDemandsByDoc(workspaceId, id);
        List<Map<String, Object>> items = total <= safeOffset ? new java.util.ArrayList<Map<String, Object>>()
                : docMapper.selectDemandsByDoc(workspaceId, id, safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    /** 只允许关联同一项目下的文档，避免需求详情里出现别的项目的规格 */
    @Transactional
    public void linkDemand(String workspaceId, String demandId, String docId, String userId) {
        Demand demand = demandMapper.selectById(demandId);
        if (demand == null || !workspaceId.equals(demand.getWorkspaceId())) {
            throw AppException.notFound("需求不存在：" + demandId);
        }
        projectAccess.assertWrite(workspaceId, userId, demand.getReqId());
        RequirementDoc doc = getVisible(workspaceId, userId, docId);
        if (!Objects.equals(demand.getReqId(), doc.getReqId())) {
            throw AppException.badRequest("只能关联同一项目下的文档");
        }
        docMapper.linkDemand(workspaceId, demandId, docId, userId);
    }

    @Transactional
    public void unlinkDemand(String workspaceId, String demandId, String docId, String userId) {
        Demand demand = demandMapper.selectById(demandId);
        if (demand == null || !workspaceId.equals(demand.getWorkspaceId())) {
            throw AppException.notFound("需求不存在：" + demandId);
        }
        projectAccess.assertWrite(workspaceId, userId, demand.getReqId());
        docMapper.unlinkDemand(workspaceId, demandId, docId);
    }

    /** 需求池条目被删除时清理关联（由 DemandService 调用） */
    @Transactional
    public void unlinkAllForDemand(String workspaceId, String demandId) {
        docMapper.deleteDemandLinksByDemand(workspaceId, demandId);
    }

    /** 某项目下的需求文档数（项目列表展示 / 删除前提示用） */
    public int countByReq(String workspaceId, String reqId) {
        return docMapper.countByReq(workspaceId, reqId);
    }

    /** 项目列表用：一次 GROUP BY 取全部项目的需求数 */
    public java.util.Map<String, Integer> countByReqMap(String workspaceId, String userId, boolean seeAllDrafts) {
        java.util.Map<String, Integer> out = new java.util.HashMap<String, Integer>();
        for (java.util.Map<String, Object> row : docMapper.countGroupByReq(workspaceId, userId, seeAllDrafts)) {
            Object k = row.get("reqId");
            Object v = row.get("cnt");
            if (k != null && v instanceof Number) {
                out.put(String.valueOf(k), ((Number) v).intValue());
            }
        }
        return out;
    }

    /** 站内附件图 src（相对路径）：Cleaner 的 src 协议白名单只放行 http/https/data，会把它剥掉，须先摘出 */
    private static final Pattern ATT_IMG_SRC =
            Pattern.compile("src=(\"|')(/api/attachments/[A-Za-z0-9_-]+/(?:download|thumb|preview|view)(?:\\?[^\"'\\s>]*)?)\\1");

    /**
     * HTML 白名单清洗。返回 null 表示"清洗后没有实质内容"（空段落之类）。
     */
    public static String sanitize(String html) {
        if (html == null || html.trim().isEmpty()) {
            return null;
        }
        /* 截断会毁掉标签和图片数据，超限统一拒绝，提示用户压缩或拆分 */
        if (html.length() > CONTENT_MAX) {
            throw AppException.badRequest(CONTENT_TOO_LARGE);
        }
        String src = html;
        /* 站内附件图先摘出来换成可通过白名单的占位 data URI，清洗完再还原成原相对路径 */
        List<String> attSrcs = new ArrayList<String>();
        Matcher am = ATT_IMG_SRC.matcher(src);
        StringBuffer held = new StringBuffer();
        while (am.find()) {
            attSrcs.add(am.group(2));
            am.appendReplacement(held, Matcher.quoteReplacement(
                    "src=\"data:image/png;base64,holdatt" + attSrcs.size() + "x\""));
        }
        am.appendTail(held);
        src = held.toString();
        Document dirty = Jsoup.parseBodyFragment(src);
        dirty.outputSettings().prettyPrint(false);
        Document clean = new org.jsoup.safety.Cleaner(SAFELIST).clean(dirty);
        clean.outputSettings().prettyPrint(false);
        filterStyles(clean.body());
        filterImages(clean.body());
        String out = clean.body().html();
        for (int i = 0; i < attSrcs.size(); i++) {
            out = out.replace("data:image/png;base64,holdatt" + (i + 1) + "x", attSrcs.get(i));
        }
        if (out == null || out.trim().isEmpty()) {
            return null;
        }
        /* 只有空标签（<p><br></p> 之类）也视为空；纯图片文档（无文字）不算空 */
        String text = clean.body().text();
        return (text == null || text.trim().isEmpty()) && out.indexOf("<hr") < 0 && out.indexOf("<img") < 0
                ? null : out;
    }

    /**
     * Word 导入的语义还原：xdocreport 把标题、列表和行内格式压成 class 与 span style，
     * 而白名单只放行颜色与对齐；不先还原成 hN / ul / strong 等标签，样式会在清洗时整段丢失。
     */
    static String promoteWordStyles(String html) {
        if (html == null || html.trim().isEmpty()) {
            return html;
        }
        Document doc = Jsoup.parseBodyFragment(html);
        doc.outputSettings().prettyPrint(false);
        Element body = doc.body();
        promoteWordHeadings(body);
        promoteWordLists(body);
        promoteWordInlineStyles(body);
        return body.html();
    }

    private static void promoteWordHeadings(Element body) {
        for (Element p : body.select("p")) {
            int level = wordHeadingLevel(p);
            if (level > 0) {
                p.tagName("h" + level);
            }
        }
    }

    /** 只看段落样式：Heading1 / Heading 1 / 标题1 / 中文 Word 的内置 id 1~6 */
    private static int wordHeadingLevel(Element p) {
        for (String cls : p.classNames()) {
            String token = cls.toLowerCase(java.util.Locale.ROOT);
            if (token.matches("[1-6]")) {
                return Integer.parseInt(token);
            }
            java.util.regex.Matcher m = WORD_HEADING_TOKEN.matcher(token);
            if (m.matches()) {
                return Integer.parseInt(m.group(1));
            }
        }
        return 0;
    }

    /** 连续的 ListBullet / ListNumber 段落合并成真正的 ul / ol */
    private static void promoteWordLists(Element body) {
        List<Element> candidates = new ArrayList<Element>(body.select("p"));
        for (Element p : candidates) {
            if (p.parent() == null) {
                continue;
            }
            boolean ordered = p.hasClass("ListNumber");
            if (!ordered && !p.hasClass("ListBullet")) {
                continue;
            }
            String cls = ordered ? "ListNumber" : "ListBullet";
            Element list = new Element(ordered ? "ol" : "ul");
            p.before(list);
            Element cursor = p;
            while (cursor != null && "p".equals(cursor.tagName()) && cursor.hasClass(cls)) {
                Element next = cursor.nextElementSibling();
                Element li = new Element("li");
                for (Node child : new ArrayList<Node>(cursor.childNodes())) {
                    li.appendChild(child);
                }
                stripWordListMarker(li);
                list.appendChild(li);
                cursor.remove();
                cursor = next;
            }
        }
    }

    private static void stripWordListMarker(Element li) {
        Node node = firstTextNode(li);
        if (node == null) {
            return;
        }
        TextNode textNode = (TextNode) node;
        String text = textNode.getWholeText();
        String stripped = WORD_LIST_MARKER.matcher(text).replaceFirst("");
        if (stripped.equals(text)) {
            return;
        }
        if (!stripped.isEmpty()) {
            textNode.text(stripped);
            return;
        }
        Node cursor = node;
        while (cursor != null && cursor != li) {
            Node parent = cursor.parent();
            cursor.remove();
            if (parent == null || parent == li || ((Element) parent).childNodeSize() > 0) {
                break;
            }
            cursor = parent;
        }
    }

    private static Node firstTextNode(Node root) {
        for (Node child : root.childNodes()) {
            if (child instanceof TextNode && !((TextNode) child).isBlank()) {
                return child;
            }
            if (child instanceof Element) {
                Node found = firstTextNode(child);
                if (found != null) {
                    return found;
                }
            }
        }
        return null;
    }

    /** font-weight / font-style / text-decoration 在白名单里会被剥掉，先转成行内语义标签 */
    private static void promoteWordInlineStyles(Element body) {
        List<Element> spans = new ArrayList<Element>(body.select("span[style]"));
        Collections.reverse(spans);
        for (Element span : spans) {
            Map<String, String> style = parseStyle(span.attr("style"));
            String fontStyle = style.get("font-style");
            String decoration = style.get("text-decoration");
            String deco = decoration == null ? "" : decoration.toLowerCase(java.util.Locale.ROOT);
            boolean bold = isBoldWeight(style.get("font-weight"));
            boolean italic = "italic".equalsIgnoreCase(fontStyle) || "oblique".equalsIgnoreCase(fontStyle);
            boolean underline = deco.contains("underline");
            boolean strike = deco.contains("line-through");
            if (!bold && !italic && !underline && !strike) {
                continue;
            }
            List<Node> children = new ArrayList<Node>(span.childNodes());
            for (Node child : children) {
                child.remove();
            }
            Element host = span;
            host = wrap(host, bold, "strong");
            host = wrap(host, italic, "em");
            host = wrap(host, underline, "u");
            host = wrap(host, strike, "s");
            for (Node child : children) {
                host.appendChild(child);
            }
            /* 只拆掉转成语义标签的那几项样式，颜色 / 字号等仍留在 span 上，否则会和 span 一起丢掉 */
            String residual = residualInlineStyle(style);
            if (residual.isEmpty()) {
                span.unwrap();
            } else {
                span.attr("style", residual);
            }
        }
    }

    private static String residualInlineStyle(Map<String, String> style) {
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> entry : style.entrySet()) {
            String key = entry.getKey();
            if ("font-weight".equals(key) || "font-style".equals(key)
                    || "text-decoration".equals(key) || "text-decoration-line".equals(key)) {
                continue;
            }
            if (sb.length() > 0) {
                sb.append("; ");
            }
            sb.append(key).append(": ").append(entry.getValue());
        }
        return sb.toString();
    }

    private static Element wrap(Element host, boolean on, String tag) {
        if (!on) {
            return host;
        }
        Element wrapper = new Element(tag);
        host.appendChild(wrapper);
        return wrapper;
    }

    private static Map<String, String> parseStyle(String style) {
        Map<String, String> out = new LinkedHashMap<String, String>();
        for (String part : style.split(";")) {
            int i = part.indexOf(':');
            if (i <= 0) {
                continue;
            }
            out.put(part.substring(0, i).trim().toLowerCase(java.util.Locale.ROOT), part.substring(i + 1).trim());
        }
        return out;
    }

    private static boolean isBoldWeight(String weight) {
        if (weight == null) {
            return false;
        }
        String v = weight.trim().toLowerCase(java.util.Locale.ROOT);
        if ("bold".equals(v) || "bolder".equals(v)) {
            return true;
        }
        try {
            return Integer.parseInt(v) >= 600;
        } catch (NumberFormatException e) {
            return false;
        }
    }

    /**
     * 将 Word 文档导入为清洗后的 HTML 正文（docx 保留排版，doc 提取文本）。
     * 复用 DocPreviewService 的转换能力，再经白名单清洗。
     * 图片以 base64 data URL 内联在 HTML 中；不提取为独立附件。
     */
    public String importWord(java.io.File file) {
        return importWord(file, "docx");
    }

    /** 导入 Word：docx 走 XHTML 转换，doc 走 POI 文本提取，最后统一白名单清洗 */
    public String importWord(java.io.File file, String ext) {
        return importWordResult(file, ext).get("content");
    }

    /** 导入结果除正文外还带回转换告警（如 emf/wmf 矢量图无法内联） */
    public Map<String, String> importWordResult(java.io.File file, String ext) {
        Map<String, String> preview = docPreviewService.preview(file, ext);
        String html = preview == null ? null : preview.get("content");
        if (html == null || html.trim().isEmpty()) {
            throw AppException.badRequest("文档内容为空或无法识别");
        }
        String clean = sanitize(promoteWordStyles(html));
        if (clean == null) {
            throw AppException.badRequest("文档内容为空或无法识别");
        }
        Map<String, String> result = new LinkedHashMap<String, String>();
        String warnings = preview.get("warnings");
        if (warnings != null && !warnings.trim().isEmpty()) {
            result.put("warnings", warnings);
        }
        result.put("content", clean);
        return result;
    }

    /**
     * 只保留色值/对齐相关的 style 属性：编辑器的调色板会写成 inline style，
     * 直接放行整个 style 串风险太大（可塞 position:fixed、background-image:url(...) 之类）。
     */
    private static void filterStyles(org.jsoup.nodes.Element body) {
        for (org.jsoup.nodes.Element el : body.select("[style]")) {
            StringBuilder sb = new StringBuilder();
            for (String part : el.attr("style").split(";")) {
                int i = part.indexOf(':');
                if (i <= 0) {
                    continue;
                }
                String k = part.substring(0, i).trim().toLowerCase();
                String v = part.substring(i + 1).trim();
                if (!STYLE_ALLOW.contains(k) || !safeStyleValue(v)) {
                    continue;
                }
                if (sb.length() > 0) {
                    sb.append("; ");
                }
                sb.append(k).append(": ").append(v);
            }
            if (sb.length() == 0) {
                el.removeAttr("style");
            } else {
                el.attr("style", sb.toString());
            }
        }
    }

    /**
     * 样式值校验：属性名已白名单，这里只挡“引用外部资源 / 执行表达式 / 转义注入”。
     * 字体名与中文颜色名会带引号、逗号与 CJK 字符，不能再用字符白名单硬卡。
     */
    private static boolean safeStyleValue(String v) {
        if (v == null) {
            return false;
        }
        String s = v.trim();
        if (s.isEmpty() || s.length() > 200) {
            return false;
        }
        String lower = s.toLowerCase(java.util.Locale.ROOT);
        for (String bad : STYLE_VALUE_BLOCK) {
            if (lower.contains(bad)) {
                return false;
            }
        }
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < 0x20 || c == 0x7f || c == '<' || c == '>' || c == '{' || c == '}') {
                return false;
            }
        }
        return true;
    }

    /**
     * 图片白名单：只允许 png/jpeg/gif/webp/bmp 的 data URL 或 http(s) 外链，单图 3MB 以内。
     * 刻意排除 svg（可内嵌脚本）与其它 data 类型。
     */
    private static void filterImages(org.jsoup.nodes.Element body) {
        for (org.jsoup.nodes.Element img : body.select("img")) {
            String src = img.attr("src");
            boolean ok = src.startsWith("data:image/png;base64,")
                    || src.startsWith("data:image/jpeg;base64,")
                    || src.startsWith("data:image/jpg;base64,")
                    || src.startsWith("data:image/gif;base64,")
                    || src.startsWith("data:image/webp;base64,")
                    || src.startsWith("data:image/bmp;base64,")
                    || src.startsWith("http://")
                    || src.startsWith("https://");
            if (!ok || src.length() > 3_000_000) {
                img.remove();
                continue;
            }
            String alt = img.attr("alt");
            String dataSize = img.attr("data-size");
            /* Word 导入把图片尺寸写成行内 width/height（pt），filterStyles 已放行；
               filterImages 清属性会把它们一起清掉，导致正文只剩裸 <img>，编辑态缩成默认小图 */
            String styleSize = imgSizeStyle(img.attr("style"));
            /* 阅读/编辑/导出生成的正文明细图用 width/height 属性表达缩放后的显示尺寸
               （Univer 拖拽、Markdown 宽度工具条），同样不能在清洗时丢掉 */
            String attrSize = imgSizeAttrs(img);
            img.clearAttributes();
            img.attr("src", src);
            if (!alt.isEmpty()) {
                img.attr("alt", alt);
            }
            applyImgSize(img, dataSize);
            if (!img.hasAttr("style")) {
                String merged = mergeImgSize(styleSize, attrSize);
                if (!merged.isEmpty()) {
                    img.attr("style", merged);
                }
            }
        }
    }

    /** 从行内 style 抽出图片宽高并归一成 px（pt 按 96dpi ×4/3），其它声明丢弃 */
    private static String imgSizeStyle(String style) {
        if (style == null || style.isEmpty()) {
            return "";
        }
        String w = null;
        String h = null;
        for (String part : style.split(";")) {
            int i = part.indexOf(':');
            if (i <= 0) {
                continue;
            }
            String k = part.substring(0, i).trim().toLowerCase(java.util.Locale.ROOT);
            String v = part.substring(i + 1).trim();
            if ("width".equals(k)) {
                w = imgCssLength(v, false);
            } else if ("height".equals(k)) {
                h = imgCssLength(v, true);
            }
        }
        StringBuilder sb = new StringBuilder();
        if (w != null) {
            sb.append("width:").append(w).append(";");
        }
        if (h != null) {
            sb.append("height:").append(h).append(";");
        }
        return sb.toString();
    }

    /** img 的 width/height 属性折算成行内样式（px），百分比与非法值忽略 */
    private static String imgSizeAttrs(org.jsoup.nodes.Element img) {
        StringBuilder sb = new StringBuilder();
        String w = imgCssLength(img.attr("width"), false);
        if (w != null && w.indexOf('%') < 0) {
            sb.append("width:").append(w).append(";");
        }
        String h = imgCssLength(img.attr("height"), true);
        if (h != null && h.indexOf('%') < 0) {
            sb.append("height:").append(h).append(";");
        }
        return sb.toString();
    }

    /** 合并两段只含宽高的行内样式：first 优先，second 只补缺的那一项 */
    private static String mergeImgSize(String first, String second) {
        String w = styleProp(first, "width");
        String h = styleProp(first, "height");
        if (w == null) {
            w = styleProp(second, "width");
        }
        if (h == null) {
            h = styleProp(second, "height");
        }
        StringBuilder sb = new StringBuilder();
        if (w != null) {
            sb.append("width:").append(w).append(";");
        }
        if (h != null) {
            sb.append("height:").append(h).append(";");
        }
        return sb.toString();
    }

    private static String styleProp(String style, String name) {
        if (style == null || style.isEmpty()) {
            return null;
        }
        for (String part : style.split(";")) {
            int i = part.indexOf(':');
            if (i <= 0) {
                continue;
            }
            if (name.equalsIgnoreCase(part.substring(0, i).trim())) {
                String v = part.substring(i + 1).trim();
                return v.isEmpty() ? null : v;
            }
        }
        return null;
    }

    private static final java.util.regex.Pattern IMG_LENGTH =
            java.util.regex.Pattern.compile("^(\\d{1,5}(?:\\.\\d+)?)(px|pt|%)?$");

    private static String imgCssLength(String v, boolean allowAuto) {
        String s = v == null ? "" : v.trim().toLowerCase(java.util.Locale.ROOT);
        if (allowAuto && "auto".equals(s)) {
            return "auto";
        }
        java.util.regex.Matcher m = IMG_LENGTH.matcher(s);
        if (!m.matches()) {
            return null;
        }
        double n = Double.parseDouble(m.group(1));
        String unit = m.group(2) == null ? "px" : m.group(2);
        if ("pt".equals(unit)) {
            n = n * 4 / 3;
            unit = "px";
        }
        if (n <= 0 || n > 5000) {
            return null;
        }
        return Math.round(n) + unit;
    }

    /**
     * SunEditor 拖拽缩放把尺寸写进 data-size（如 "758px,426px" 或 "100%,auto"），
     * 这里转成行内 style 让缩放结果在保存重开后仍然生效；格式不合法就不写。
     */
    private static void applyImgSize(org.jsoup.nodes.Element img, String dataSize) {
        if (dataSize == null || dataSize.isEmpty()) {
            return;
        }
        String[] parts = dataSize.split(",");
        if (parts.length < 2) {
            return;
        }
        String w = parts[0].trim();
        String h = parts[1].trim();
        if (!w.matches("\\d+(\\.\\d+)?(px|%)") || !h.matches("auto|\\d+(\\.\\d+)?px")) {
            return;
        }
        img.attr("style", "width:" + w + ";height:" + h + ";");
    }

    /** 文档负责人不是操作者时才通知，避免自己改自己的文档还收到站内信 */
    private void notifyDocOwner(RequirementDoc d, String actorId, String title, String body) {
        String owner = Texts.trimToNull(d.getOwnerUserId());
        if (owner == null || owner.equals(actorId)) {
            return;
        }
        /* 文档 ID 不是任务 ID：写 refKind/refId，通知中心按文档打开 */
        notificationEvents.notifyLinkedActor(actorId, owner, d.getWorkspaceId(),
                UserNotificationPreferenceService.DEMAND_STATUS, title, body, "doc", d.getId(), d.getReqId());
    }

    /**
     * 关注人更新提醒：除新评论外，正文/标题等变化也通知。
     * 同一文档 30 分钟内合并（与「通知成员」共用 doc_changed 去重），且不打扰操作者与负责人
     * （负责人另有「文档已更新」通知）。草稿收件人打不开，只对已发布文档投递。
     */
    private void notifyWatchersOfUpdate(RequirementDoc d, String actorId) {
        if (d.getPublishedAt() == null) {
            return;
        }
        List<String> watchers;
        try {
            watchers = docMapper.selectWatcherIds(d.getWorkspaceId(), d.getId());
        } catch (Exception e) {
            log.warn("读取文档关注人失败（不影响保存）：workspace={} doc={}", d.getWorkspaceId(), d.getId(), e);
            return;
        }
        if (watchers == null || watchers.isEmpty()) {
            return;
        }
        String owner = Texts.trimToNull(d.getOwnerUserId());
        String title = "文档「" + d.getTitle() + "」有更新";
        String body = "文档刚有更新，点开查看最新内容";
        java.time.LocalDateTime since = java.time.LocalDateTime.now().minusMinutes(30);
        Set<String> visibleMembers = Collections.emptySet();
        if (VIS_MEMBERS.equals(d.getVisibility())) {
            try {
                visibleMembers = new HashSet<String>(docMapper.selectVisibilityMemberIds(d.getId()));
            } catch (Exception e) {
                log.warn("读取文档可见成员失败，本轮不投递更新通知：doc={}", d.getId(), e);
                return;
            }
        }
        for (String watcher : watchers) {
            if (watcher == null || watcher.equals(actorId) || watcher.equals(owner)
                    || !canSeePublished(d.getVisibility(), owner, watcher, visibleMembers.contains(watcher))) {
                continue;
            }
            try {
                if (notificationMapper != null
                        && notificationMapper.countRecentDocNotify(watcher, "doc", d.getId(), "doc_changed",
                        UserNotificationPreferenceService.DOC_WATCH, since) > 0) {
                    continue;
                }
            } catch (Exception e) {
                log.warn("读取文档更新通知去重记录失败，按未通知处理：user={} doc={}", watcher, d.getId(), e);
            }
            notificationEvents.notifyLinkedAsActor(actorId, watcher, d.getWorkspaceId(),
                    UserNotificationPreferenceService.DOC_WATCH, "doc_changed",
                    title, body, "doc", d.getId(), d.getReqId());
        }
    }

    /**
     * 文档正文 @ 提及通知（Markdown 正文与表格单元格都支持）：
     * 只在文档已发布时投递（草稿期收件人打不开文档）。
     * 保存时只通知相对旧快照新增的人，发布时全量补投按 ref 去重，避免重复打扰。
     */
    private void notifyBodyMentions(String actorId, RequirementDoc doc, String oldContent,
                                    String oldSheet, boolean publishing) {
        if (doc == null || memberMapper == null) {
            return;
        }
        String fmt = doc.getFormat() == null ? "markdown" : doc.getFormat();
        boolean sheet = "sheet".equals(fmt);
        if (!sheet && !"markdown".equals(fmt)) {
            return;
        }
        if (!publishing && doc.getPublishedAt() == null) {
            return;
        }
        String newText = sheet ? sheetMentionText(doc.getSheetContent()) : markdownMentionText(doc.getContent());
        if (!hasMentionMark(newText)) {
            syncBodyMentionClear(doc);
            return;
        }
        List<WorkspaceMember> members;
        try {
            members = memberMapper.selectByWorkspace(doc.getWorkspaceId());
        } catch (Exception e) {
            log.warn("正文 @提及解析失败（不影响保存）：workspace={}", doc.getWorkspaceId(), e);
            return;
        }
        List<String> mentioned = Mentions.mentionedUserIds(normalizeMentions(newText), members);
        if (mentioned.isEmpty()) {
            syncBodyMentionClear(doc);
            return;
        }
        Set<String> oldIds = Collections.emptySet();
        if (!publishing) {
            String oldText = sheet ? sheetMentionText(oldSheet) : markdownMentionText(oldContent);
            if (hasMentionMark(oldText)) {
                oldIds = new HashSet<String>(
                        Mentions.mentionedUserIds(normalizeMentions(oldText), members));
            }
        }
        Set<String> visibleMembers = VIS_MEMBERS.equals(Texts.trimToNull(doc.getVisibility()))
                ? new HashSet<String>(docMapper.selectVisibilityMemberIds(doc.getId()))
                : Collections.<String>emptySet();
        String where = sheet ? "表格中" : "正文中";
        /* 「我发出的提及」记录：本次正文/表格里所有可见的被 @ 人（不含作者本人），与是否新通知无关 */
        List<String> recordRecipients = new ArrayList<String>();
        for (String uid : mentioned) {
            if (uid == null || uid.equals(actorId)) {
                continue;
            }
            if (!canSeePublished(doc.getVisibility(), doc.getOwnerUserId(), uid, visibleMembers.contains(uid))) {
                continue;
            }
            recordRecipients.add(uid);
        }
        if (mentionRecordService != null) {
            try {
                String location = "正文";
                String snippet = markdownMentionSnippet(newText);
                if (sheet) {
                    List<SheetMentionCell> cells = sheetMentionCells(doc.getSheetContent());
                    location = sheetMentionLocation(cells);
                    snippet = sheetMentionSnippet(cells);
                }
                mentionRecordService.recordComment(doc.getWorkspaceId(), actorId,
                        sheet ? MentionRecordService.KIND_SHEET : MentionRecordService.KIND_DOC,
                        MentionRecordService.KIND_DOC, doc.getId(), "", doc.getReqId(), doc.getTitle(),
                        location, snippet, recordRecipients);
            } catch (Exception e) {
                log.warn("正文 @提及记录写入失败（不影响保存）：doc={}", doc.getId(), e);
            }
        }
        try {
            for (String uid : mentioned) {
                if (uid == null || uid.equals(actorId) || oldIds.contains(uid)) {
                    continue;
                }
                if (!canSeePublished(doc.getVisibility(), doc.getOwnerUserId(), uid,
                        visibleMembers.contains(uid))) {
                    continue;
                }
                if (publishing && notificationMapper != null
                        && notificationMapper.countDocMentionByRef(uid, "doc", doc.getId()) > 0) {
                    continue;
                }
                notificationEvents.notifyLinkedAsActor(actorId, uid, doc.getWorkspaceId(),
                        UserNotificationPreferenceService.DOC_MENTION,
                        UserNotificationPreferenceService.TASK_COMMENT,
                        "文档「" + doc.getTitle() + "」提到了你",
                        "文档「" + doc.getTitle() + "」的" + where + " @ 了你，请打开查看",
                        "doc", doc.getId(), doc.getReqId());
            }
        } catch (Exception e) {
            log.warn("正文 @提及通知投递失败（不影响保存）：doc={}", doc.getId(), e);
        }
    }

    /** 文档已发布但正文/表格里已没有 @ 提及：清掉我发出的提及记录（从未记录过时为无害空操作） */
    private void syncBodyMentionClear(RequirementDoc doc) {
        if (mentionRecordService == null || doc == null || doc.getId() == null) {
            return;
        }
        try {
            mentionRecordService.deleteByRef(doc.getWorkspaceId(), MentionRecordService.KIND_DOC,
                    doc.getId(), "");
        } catch (Exception e) {
            log.warn("清除正文 @提及记录失败（不影响保存）：doc={}", doc.getId(), e);
        }
    }

    /** 表格 @ 提及单元格：单元格引用（如 B14）与含 @ 的单元格文本 */
    public static class SheetMentionCell {
        public final String ref;
        public final String text;

        public SheetMentionCell(String ref, String text) {
            this.ref = ref;
            this.text = text;
        }
    }

    private static final int MENTION_SNIPPET_MAX = 1200;

    /** 正文提及片段：以首个 @ 为中心截取前后文，避免把整篇长文档塞进记录 */
    static String markdownMentionSnippet(String text) {
        if (text == null || text.isEmpty()) {
            return "";
        }
        String normalized = normalizeMentions(text);
        int pos = normalized.indexOf('@');
        if (pos < 0) {
            pos = 0;
        }
        int start = Math.max(0, pos - 200);
        int end = Math.min(normalized.length(), start + MENTION_SNIPPET_MAX);
        if (end - start < MENTION_SNIPPET_MAX && pos > end) {
            start = Math.max(0, normalized.length() - MENTION_SNIPPET_MAX);
            end = normalized.length();
        }
        String snippet = normalized.substring(start, end).trim();
        if (start > 0) {
            snippet = "…" + snippet;
        }
        if (end < normalized.length()) {
            snippet = snippet + "…";
        }
        return snippet;
    }

    /** 表格中含 @ 的单元格位置文案：单格「表格 单元格 B14」，多格列举前几个 */
    static String sheetMentionLocation(List<SheetMentionCell> cells) {
        if (cells == null || cells.isEmpty()) {
            return "表格";
        }
        StringBuilder sb = new StringBuilder("表格 单元格 ");
        int shown = Math.min(cells.size(), 4);
        for (int i = 0; i < shown; i++) {
            if (i > 0) {
                sb.append('、');
            }
            sb.append(cells.get(i).ref);
        }
        if (cells.size() > shown) {
            sb.append(" 等 ").append(cells.size()).append(" 处");
        }
        return sb.toString();
    }

    /** 表格含 @ 单元格文本拼接片段（最多 MENTION_SNIPPET_MAX 字） */
    static String sheetMentionSnippet(List<SheetMentionCell> cells) {
        if (cells == null || cells.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (SheetMentionCell cell : cells) {
            if (cell.text == null || cell.text.trim().isEmpty()) {
                continue;
            }
            if (sb.length() > 0) {
                sb.append("  ");
            }
            int remain = MENTION_SNIPPET_MAX - sb.length();
            if (remain <= 0) {
                sb.append('…');
                break;
            }
            String part = cell.text.trim();
            sb.append(part.length() <= remain ? part : part.substring(0, remain) + "…");
        }
        return sb.toString();
    }

    /**
     * 从表格快照流式找出含 @（或全角 ＠）的单元格及其单元格引用（A1 形式）。
     * 结构同 {@link #sheetMentionText}：只取单元格 v / 富文本 dataStream；结构异常时返回已解析部分。
     */
    public static List<SheetMentionCell> sheetMentionCells(String content) {
        List<SheetMentionCell> out = new ArrayList<SheetMentionCell>();
        if (content == null || content.isEmpty()) {
            return out;
        }
        int depth = 0;
        int sheetsDepth = 0, sheetDepth = 0, cellDataDepth = 0, rowDepth = 0, cellDepth = 0;
        String rowKey = null, colKey = null;
        StringBuilder cellText = new StringBuilder();
        boolean hasPart = false;
        try (JsonParser p = JSON.getFactory().createParser(content)) {
            JsonToken token;
            while ((token = p.nextToken()) != null) {
                if (token == JsonToken.START_OBJECT || token == JsonToken.START_ARRAY) {
                    depth++;
                    if (sheetsDepth == 0 && depth == 2 && token == JsonToken.START_OBJECT
                            && "sheets".equals(p.getCurrentName())) {
                        sheetsDepth = depth;
                    } else if (sheetsDepth > 0 && depth == sheetsDepth + 1 && token == JsonToken.START_OBJECT) {
                        sheetDepth = depth;
                        cellDataDepth = 0;
                        rowDepth = 0;
                        cellDepth = 0;
                    } else if (sheetDepth > 0 && depth == sheetDepth + 1
                            && token == JsonToken.START_OBJECT && "cellData".equals(p.getCurrentName())) {
                        cellDataDepth = depth;
                    } else if (cellDataDepth > 0 && depth == cellDataDepth + 1 && token == JsonToken.START_OBJECT) {
                        rowDepth = depth;
                        rowKey = p.getCurrentName();
                    } else if (rowDepth > 0 && depth == rowDepth + 1 && token == JsonToken.START_OBJECT) {
                        cellDepth = depth;
                        colKey = p.getCurrentName();
                        cellText.setLength(0);
                        hasPart = false;
                    }
                } else if (token == JsonToken.END_OBJECT || token == JsonToken.END_ARRAY) {
                    if (depth == cellDepth && cellDepth > 0 && token == JsonToken.END_OBJECT) {
                        String text = cellText.toString();
                        if (hasMentionMark(text)) {
                            out.add(new SheetMentionCell(excelCellRef(rowKey, colKey), text));
                            if (out.size() >= 50) {
                                break;
                            }
                        }
                        cellDepth = 0;
                        colKey = null;
                    }
                    if (depth == rowDepth) {
                        rowDepth = 0;
                        rowKey = null;
                    }
                    if (depth == cellDataDepth) {
                        cellDataDepth = 0;
                    }
                    if (depth == sheetDepth) {
                        sheetDepth = 0;
                    }
                    if (depth == sheetsDepth) {
                        sheetsDepth = 0;
                    }
                    depth--;
                } else if (token == JsonToken.VALUE_STRING && rowDepth > 0 && depth > rowDepth) {
                    String name = p.getCurrentName();
                    if ("v".equals(name) || "dataStream".equals(name)) {
                        String value = p.getText();
                        if (value != null && !value.isEmpty()) {
                            if (hasPart) {
                                cellText.append(' ');
                            }
                            cellText.append(value);
                            hasPart = true;
                        }
                    }
                }
            }
        } catch (Exception e) {
            /* 结构异常时已解析部分仍可用，保持宽容 */
            return out;
        }
        return out;
    }

    /** 0 起始的行列索引转 Excel 单元格引用（row=13,col=1 → B14）；非数字保留原键 */
    private static String excelCellRef(String rowKey, String colKey) {
        try {
            int row = Integer.parseInt(rowKey);
            int col = Integer.parseInt(colKey);
            if (row < 0 || col < 0) {
                return rowKey + "," + colKey;
            }
            StringBuilder letters = new StringBuilder();
            int c = col;
            do {
                letters.insert(0, (char) ('A' + (c % 26)));
                c = c / 26 - 1;
            } while (c >= 0);
            return letters.toString() + (row + 1);
        } catch (Exception e) {
            return (colKey == null ? "?" : colKey) + (rowKey == null ? "?" : rowKey);
        }
    }

    /** 中文输入法常打出全角 ＠：与前端插入口径一致，解析前统一成半角 */
    private static String normalizeMentions(String text) {
        return text == null || text.indexOf('＠') < 0 ? text : text.replace('＠', '@');
    }

    private static boolean hasMentionMark(String text) {
        return text != null && (text.indexOf('@') >= 0 || text.indexOf('＠') >= 0);
    }

    /**
     * 从 Markdown 抽取 @ 解析用正文文本：围栏代码块、行内代码、图片、链接地址与内联 HTML 标签
     * 都不算正文；还原反斜杠转义，避免名字里的特殊字符保存后被转义而漏匹配。
     */
    public static String markdownMentionText(String content) {
        if (content == null || content.isEmpty()) {
            return "";
        }
        StringBuilder visible = new StringBuilder(content.length());
        String fence = null;
        for (String line : content.split("\\r?\\n", -1)) {
            String trimmed = line.trim();
            if (fence != null) {
                if (trimmed.startsWith(fence)) {
                    fence = null;
                }
                visible.append('\n');
                continue;
            }
            if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
                fence = trimmed.substring(0, 3);
                visible.append('\n');
                continue;
            }
            visible.append(line).append('\n');
        }
        String text = visible.toString();
        text = text.replaceAll("`[^`\\n]*`", " ");
        text = text.replaceAll("!\\[[^\\]]*\\]\\([^)]*\\)", " ");
        text = text.replaceAll("\\[([^\\]]*)\\]\\([^)]*\\)", "$1");
        text = text.replaceAll("<[^>]*>", " ");
        return text.replaceAll("\\\\([\\\\`*_{}\\[\\]()#+\\-.!~>|])", "$1");
    }

    /**
     * 从表格快照抽取 @ 解析用文本（流式，不为 20MB JSON 建整棵树）。
     * 只取单元格文本 v 与富文本 dataStream，单元格之间补空格，避免跨格拼出并不存在的名字。
     */
    public static String sheetMentionText(String content) {
        if (content == null || content.isEmpty()) {
            return "";
        }
        int depth = 0;
        int sheetsDepth = 0, sheetDepth = 0, cellDataDepth = 0, rowDepth = 0;
        boolean pendingCellText = false;
        StringBuilder text = new StringBuilder();
        try (JsonParser p = JSON.getFactory().createParser(content)) {
            JsonToken token;
            while ((token = p.nextToken()) != null) {
                if (token == JsonToken.START_OBJECT || token == JsonToken.START_ARRAY) {
                    depth++;
                    if (sheetsDepth == 0 && depth == 2 && token == JsonToken.START_OBJECT
                            && "sheets".equals(p.getCurrentName())) {
                        sheetsDepth = depth;
                    } else if (sheetsDepth > 0 && depth == sheetsDepth + 1 && token == JsonToken.START_OBJECT) {
                        sheetDepth = depth;
                        cellDataDepth = 0;
                        rowDepth = 0;
                    } else if (sheetDepth > 0 && depth == sheetDepth + 1
                            && token == JsonToken.START_OBJECT && "cellData".equals(p.getCurrentName())) {
                        cellDataDepth = depth;
                    } else if (cellDataDepth > 0 && depth == cellDataDepth + 1 && token == JsonToken.START_OBJECT) {
                        rowDepth = depth;
                    }
                } else if (token == JsonToken.END_OBJECT || token == JsonToken.END_ARRAY) {
                    if (depth == rowDepth) {
                        rowDepth = 0;
                        pendingCellText = false;
                    }
                    if (depth == cellDataDepth) {
                        cellDataDepth = 0;
                    }
                    if (depth == sheetDepth) {
                        sheetDepth = 0;
                    }
                    if (depth == sheetsDepth) {
                        sheetsDepth = 0;
                    }
                    depth--;
                } else if (token == JsonToken.VALUE_STRING && rowDepth > 0 && depth > rowDepth) {
                    String name = p.getCurrentName();
                    if ("v".equals(name) || "dataStream".equals(name)) {
                        String value = p.getText();
                        if (value != null && !value.isEmpty()) {
                            if (text.length() >= MENTION_TEXT_MAX) {
                                break;
                            }
                            if (pendingCellText) {
                                text.append(' ');
                            }
                            text.append(value);
                            pendingCellText = true;
                        }
                    }
                }
            }
        } catch (Exception e) {
            /* 结构异常时已解析部分仍可命中个别 @，保持宽容 */
            return text.toString();
        }
        return text.toString();
    }

    private static class VisMembers {
        final List<String> ids;
        final Map<String, String> roles;

        VisMembers(List<String> ids, Map<String, String> roles) {
            this.ids = ids;
            this.roles = roles;
        }
    }

    private VisMembers apply(RequirementDoc d, String reqId, ReqDocSaveRequest req, String userId) {
        return apply(d, reqId, req, userId, null, java.util.Collections.<String>emptyList(),
                java.util.Collections.<String, String>emptyMap());
    }

    /**
     * 写入文档字段，并返回需要落库的指定可见成员名单与角色。
     * 可见范围省略时：编辑沿用原值、新建默认团队共享；收窄/放宽后成员名单与角色由这里统一归一。
     */
    private VisMembers apply(RequirementDoc d, String reqId, ReqDocSaveRequest req, String userId,
                             String oldVisibility, List<String> oldMemberIds,
                             Map<String, String> oldMemberRoles) {
        String code = Texts.trimToNull(req.getDocType());
        /* 省略分类时编辑沿用原值；内置分类归一为 code，空间自定义分类原样保留。 */
        d.setDocType(DocumentType.normalize(code == null ? d.getDocType() : code, DocumentType.OTHER.getCode()));
        d.setReqId(reqId);
        d.setCategoryId(resolveCategory(d, reqId, req.getCategoryId()));
        d.setParentId(validateParent(d, reqId, req.getParentId()));
        d.setTitle(Texts.cut(Texts.trimToNull(req.getTitle()), 100));
        String format = Texts.trimToNull(req.getFormat());
        if (format == null) {
            /* 新建默认 Markdown；编辑未显式传格式时沿用原格式，避免把旧 HTML 文档误判 */
            format = d.getFormat() == null ? "markdown" : d.getFormat();
        }
        d.setFormat(format);
        if ("sheet".equals(format)) {
            /* 表格正文是工作簿快照 JSON，单独落 sheet_content；content 留空避免污染 ngram 全文索引 */
            SheetStats stats = inspectSheetSnapshot(req.getContent());
            d.setSheetContent(stats.content);
            d.setContent(null);
            d.setContentBrief(stats.excerpt);
        } else {
            d.setSheetContent(null);
            d.setContent(contentOf(format, req.getContent()));
            /* 列表摘要随正文同步维护：列表接口不再读 MEDIUMTEXT */
            d.setContentBrief(briefOf(format, d.getContent()));
        }
        if (d.getSortOrder() == null) {
            d.setSortOrder(0);
        }
        String status = Texts.trimToNull(req.getStatus());
        if (status == null) {
            status = "draft";
        }
        /* 状态与发布可见性是两个维度：status 只允许 draft/active/done，
           未知值（如历史误写的 published）会让前端全部落到「草稿」 */
        if (!"draft".equals(status) && !"active".equals(status) && !"done".equals(status)) {
            throw AppException.badRequest("文档状态不合法");
        }
        d.setStatus(status);
        String owner = Texts.trimToNull(req.getOwner());
        if (owner != null) {
            d.setOwner(Texts.cut(owner, 32));
            d.setOwnerUserId(null);
        } else if (Texts.trimToNull(d.getOwner()) == null && Texts.trimToNull(d.getOwnerUserId()) == null) {
            /* 未指定负责人且文档还没有负责人（新建/历史数据）才落到当前用户；
               编辑时保留原负责人，避免「谁最后保存谁就变成负责人」 */
            AppUser me = userMapper.selectById(userId);
            d.setOwner(me == null ? null : Texts.cut(me.getDisplayName(), 32));
            d.setOwnerUserId(userId);
        }
        /* 来源留痕只在显式传入时写入；普通编辑不传则沿用原值，避免把人工文档的来源冲掉 */
        String sourceKind = Texts.trimToNull(req.getSourceKind());
        if (sourceKind != null) {
            d.setSourceKind(Texts.cut(sourceKind, 24));
            d.setSourceFiles(Texts.cut(Texts.trimToNull(req.getSourceFiles()), 2000));
        }
        String currentVisibility = Texts.trimToNull(d.getVisibility());
        String visibility = visOf(Texts.trimToNull(req.getVisibility()) != null
                ? req.getVisibility() : (oldVisibility != null ? oldVisibility : currentVisibility));
        d.setVisibility(visibility);
        /* 非团队共享必须有真实负责人账号，否则文档会变成谁都打不开；
           历史自由文本负责人没有账号 ID 时，收窄动作落到操作者身上 */
        if (!VIS_TEAM.equals(visibility) && Texts.trimToNull(d.getOwnerUserId()) == null) {
            AppUser me = userMapper.selectById(userId);
            d.setOwner(me == null ? d.getOwner() : Texts.cut(me.getDisplayName(), 32));
            d.setOwnerUserId(userId);
        }
        /* 名单省略时沿用原名单与角色（编辑器保存不带名单，不能静默清空）。
           沿用不再复核项目可见性：名单成员后来被移出项目不该阻断正文保存；主动改名单时才校验。 */
        if (req.getMemberIds() == null && req.getMemberRoles() == null && VIS_MEMBERS.equals(visibility)
                && VIS_MEMBERS.equals(Texts.trimToNull(oldVisibility))) {
            List<String> keptIds = oldMemberIds == null ? java.util.Collections.<String>emptyList() : oldMemberIds;
            Map<String, String> keptRoles = new java.util.LinkedHashMap<String, String>();
            if (oldMemberRoles != null) {
                keptRoles.putAll(oldMemberRoles);
            }
            return new VisMembers(keptIds, keptRoles);
        }
        List<String> rawIds = req.getMemberIds() == null ? oldMemberIds : req.getMemberIds();
        Map<String, String> rawRoles = req.getMemberRoles() != null ? req.getMemberRoles() : oldMemberRoles;
        return visMembersOf(d.getWorkspaceId(), reqId, visibility, rawIds, rawRoles);
    }

    /** 可见范围归一：非法值拒绝，避免把拼错的值静默落成 team */
    private static String visOf(String raw) {
        String v = Texts.trimToNull(raw);
        if (v == null) {
            return VIS_TEAM;
        }
        if (VIS_TEAM.equals(v) || VIS_MEMBERS.equals(v) || VIS_PERSONAL.equals(v)) {
            return v;
        }
        throw AppException.badRequest("文档可见范围不合法");
    }

    private static String visLabel(String visibility) {
        if (VIS_MEMBERS.equals(visibility)) {
            return "指定成员可见";
        }
        if (VIS_PERSONAL.equals(visibility)) {
            return "仅负责人可见";
        }
        return "团队共享";
    }

    /** 指定成员名单与角色：去重、上限，且必须真的看得到本项目，否则授权没有意义；角色省略按 edit */
    private VisMembers visMembersOf(String workspaceId, String reqId, String visibility, List<String> raw,
                                    Map<String, String> rawRoles) {
        if (!VIS_MEMBERS.equals(visibility)) {
            return new VisMembers(java.util.Collections.<String>emptyList(),
                    java.util.Collections.<String, String>emptyMap());
        }
        List<String> ids = new java.util.ArrayList<String>();
        for (String id : raw == null ? java.util.Collections.<String>emptyList() : raw) {
            String uid = Texts.trimToNull(id);
            if (uid != null && !ids.contains(uid)) {
                ids.add(uid);
            }
        }
        if (ids.isEmpty()) {
            throw AppException.badRequest("「指定成员可见」至少要选一位成员");
        }
        if (ids.size() > MAX_VIS_MEMBERS) {
            throw AppException.badRequest("指定成员最多 " + MAX_VIS_MEMBERS + " 位，请改用团队共享");
        }
        Map<String, String> roles = new java.util.LinkedHashMap<String, String>();
        for (String uid : ids) {
            if (!projectAccess.canView(workspaceId, uid, reqId)) {
                throw AppException.badRequest("所选成员里有人看不到本项目，请先在成员管理里授权");
            }
            String role = rawRoles == null ? null : rawRoles.get(uid);
            roles.put(uid, roleInput(role));
        }
        return new VisMembers(ids, roles);
    }

    /** 文档当前指定成员角色（userId -> role）；仅 members 档有值 */
    private Map<String, String> memberRolesMap(String docId) {
        Map<String, String> roles = new java.util.LinkedHashMap<String, String>();
        List<Map<String, Object>> rows = docMapper.selectVisibilityMemberRoles(docId);
        for (Map<String, Object> row : rows == null ? java.util.Collections.<Map<String, Object>>emptyList() : rows) {
            String uid = row == null || row.get("userId") == null ? null : String.valueOf(row.get("userId"));
            if (uid == null) {
                continue;
            }
            Object rawRole = row.get("role");
            roles.put(uid, roleOrEdit(rawRole == null ? null : String.valueOf(rawRole)));
        }
        return roles;
    }

    private void saveVisibilityMembers(String workspaceId, String docId, List<String> memberIds) {
        saveVisibilityMembers(workspaceId, docId, memberIds, null);
    }

    private void saveVisibilityMembers(String workspaceId, String docId, List<String> memberIds,
                                       Map<String, String> memberRoles) {
        docMapper.deleteVisibilityMembersByDoc(workspaceId, docId);
        if (memberIds == null || memberIds.isEmpty()) {
            return;
        }
        Map<String, String> normalized = new java.util.LinkedHashMap<String, String>();
        boolean onlyEdit = true;
        for (String uid : memberIds) {
            String role = roleInput(memberRoles == null ? null : memberRoles.get(uid));
            normalized.put(uid, role);
            if (!DOC_ROLE_EDIT.equals(role)) {
                onlyEdit = false;
            }
        }
        if (onlyEdit) {
            docMapper.insertVisibilityMembers(workspaceId, docId, memberIds);
            return;
        }
        for (String uid : memberIds) {
            docMapper.insertVisibilityMemberWithRole(workspaceId, docId, uid, normalized.get(uid));
        }
    }

    /**
     * 分类解析：省略（null）时编辑沿用原分类、新建为未分类；显式空串清空；
     * 给了分类则校验存在、同空间，且归属范围与文档 reqId 一致（空间级分类→reqId 须为 null）。
     * 写权限由调用方按最终 reqId 走 assertWrite，前端过滤只是 UX，服务端在此兜底归属一致性。
     */
    private String resolveCategory(RequirementDoc d, String reqId, String rawCategoryId) {
        if (rawCategoryId == null) {
            String existing = d.getCategoryId();
            if (existing == null || docCategories == null) {
                return existing;
            }
            /* 沿用原分类，但归属范围已变（换项目 / 转空间级）时原分类失效，自动清空避免悬空归类 */
            com.hourglass.entity.DocCategory cat = docCategories.findForDoc(d.getWorkspaceId(), existing);
            String catScope = Texts.trimToNull(cat.getReqId());
            return java.util.Objects.equals(catScope, reqId) ? existing : null;
        }
        String cid = Texts.trimToNull(rawCategoryId);
        if (cid == null) {
            return null;
        }
        if (docCategories == null) {
            throw AppException.badRequest("分类服务不可用");
        }
        com.hourglass.entity.DocCategory cat = docCategories.findForDoc(d.getWorkspaceId(), cid);
        String catScope = Texts.trimToNull(cat.getReqId());
        if (!java.util.Objects.equals(catScope, reqId)) {
            throw AppException.badRequest("文档归属项目须与所选分类一致（空间级分类不能挂到项目下，反之亦然）");
        }
        return cat.getId();
    }

    /** 父文档必须存在、同范围（同项目或同为空间级），且不能形成环 */
    private String validateParent(RequirementDoc d, String reqId, String rawParentId) {
        String parentId = Texts.trimToNull(rawParentId);
        if (parentId == null) {
            return null;
        }
        if (parentId.equals(d.getId())) {
            throw AppException.badRequest("上级文档不能是当前文档");
        }
        RequirementDoc parent = docMapper.selectById(parentId);
        if (parent == null || !d.getWorkspaceId().equals(parent.getWorkspaceId())) {
            throw AppException.badRequest("上级文档不存在：" + parentId);
        }
        if (!java.util.Objects.equals(reqId, parent.getReqId())) {
            throw AppException.badRequest("上级文档必须属于同一项目或同为空间级");
        }
        String cursor = parent.getParentId();
        int guard = 0;
        while (cursor != null && guard++ < 100) {
            if (cursor.equals(d.getId())) {
                throw AppException.badRequest("上级文档不能是当前文档的子文档");
            }
            RequirementDoc p = docMapper.selectById(cursor);
            cursor = p == null ? null : p.getParentId();
        }
        return parentId;
    }

    /**
     * 解析前端带回的文档版本时间。为空表示旧客户端跳过乐观锁；
     * 格式非法直接拒绝，避免静默放过拼错的版本号。
     */
    private static java.time.LocalDateTime parseUpdatedAt(String raw) {
        String s = Texts.trimToNull(raw);
        if (s == null) {
            return null;
        }
        try {
            return java.time.LocalDateTime.parse(s, java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME);
        } catch (java.time.format.DateTimeParseException e) {
            throw AppException.badRequest("文档版本不合法");
        }
    }

    /** 按格式落库正文：Markdown 原样保存，Univer / 表格快照校验结构后原样保存，HTML 走白名单清洗 */
    public static String contentOf(String format, String content) {
        if ("sheet".equals(format)) {
            /* 表格正文由 inspectSheetSnapshot 校验后写入 sheet_content，不允许塞进 content */
            return null;
        }
        if ("markdown".equals(format)) {
            if (content == null || content.trim().isEmpty()) {
                return null;
            }
            if (content.length() > CONTENT_MAX) {
                throw AppException.badRequest(CONTENT_TOO_LARGE);
            }
            return content;
        }
        if ("univer".equals(format)) {
            /* 快照是 JSON，不能按 HTML 清洗（会把结构打散）；截断同样会毁掉 JSON，超限直接拒绝 */
            if (content == null || content.trim().isEmpty()) {
                return null;
            }
            parseUniverSnapshot(content);
            return content;
        }
        return sanitize(content);
    }

    private static final ObjectMapper JSON = new ObjectMapper();

    /** 校验 Univer 文档快照：必须是带 body.dataStream 的 JSON 对象 */
    public static JsonNode parseUniverSnapshot(String content) {
        if (content == null || content.trim().isEmpty()) {
            return null;
        }
        if (content.length() > CONTENT_MAX) {
            throw AppException.badRequest(CONTENT_TOO_LARGE);
        }
        try {
            JsonNode root = JSON.readTree(content);
            JsonNode stream = root == null ? null : root.path("body").path("dataStream");
            if (stream == null || !stream.isTextual()) {
                throw AppException.badRequest("正文格式不合法");
            }
            return root;
        } catch (AppException e) {
            throw e;
        } catch (Exception e) {
            throw AppException.badRequest("正文格式不合法");
        }
    }

    /** 列表摘要按格式分派：Markdown 去标记、Univer 取快照文本、表格取工作表名与首批文字、HTML 抽文本 */
    public static String briefOf(String format, String content) {
        if ("markdown".equals(format)) {
            return excerptOfMarkdown(content);
        }
        if ("univer".equals(format)) {
            return excerptOfUniver(content);
        }
        if ("sheet".equals(format)) {
            return excerptOfSheet(content);
        }
        return excerptOf(content);
    }

    /** 从 Univer 快照的 dataStream 抽纯文本摘要（列表与备份导入共用） */
    public static String excerptOfUniver(String content) {
        try {
            JsonNode root = parseUniverSnapshot(content);
            if (root == null) {
                return null;
            }
            String text = root.path("body").path("dataStream").asText("")
                    .replaceAll("[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f]", " ")
                    .replaceAll("\\s+", " ")
                    .trim();
            if (text.isEmpty()) {
                return null;
            }
            return text.length() <= EXCERPT_MAX ? text : text.substring(0, EXCERPT_MAX) + "…";
        } catch (AppException e) {
            /* 列表/摘要不能因为一份脏数据整体失败 */
            return null;
        }
    }

    /** 表格正文的摘要（恢复历史/备份导入等容错路径用；脏数据返回 null 不阻断操作） */
    public static String excerptOfSheet(String content) {
        try {
            return inspectSheetSnapshot(content).excerpt;
        } catch (AppException e) {
            return null;
        }
    }

    /** 表格快照校验结果：content 为归一后的正文（空白→null），excerpt 为列表摘要 */
    public static final class SheetStats {
        public final String content;
        public final String excerpt;
        SheetStats(String content, String excerpt) {
            this.content = content;
            this.excerpt = excerpt;
        }
    }

    /**
     * 校验 Univer 工作簿快照并统计规模（流式解析，避免 20MB JSON 建整棵树把 320MB 堆打爆）。
     * 上限：20MB（UTF-8 字节）、10 万单元格、20 个工作表、单表 2 万行 × 300 列。
     * 返回归一后的正文与摘要；结构不合法或超限直接拒绝。
     */
    public static SheetStats inspectSheetSnapshot(String content) {
        if (content == null || content.trim().isEmpty()) {
            return new SheetStats(null, null);
        }
        if (content.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > SHEET_MAX_BYTES) {
            throw AppException.badRequest("表格超过 20MB 上限，请精简内容或拆分后再保存");
        }
        int depth = 0;
        int sheetsDepth = 0, sheetDepth = 0, cellDataDepth = 0, rowDepth = 0;
        int sheetCount = 0;
        long cellCount = 0;
        boolean rootObject = false;
        StringBuilder text = new StringBuilder();
        try (JsonParser p = JSON.getFactory().createParser(content)) {
            JsonToken token;
            while ((token = p.nextToken()) != null) {
                if (token == JsonToken.START_OBJECT || token == JsonToken.START_ARRAY) {
                    depth++;
                    if (depth == 1 && token == JsonToken.START_OBJECT) {
                        rootObject = true;
                    } else if (sheetsDepth == 0 && depth == 2 && token == JsonToken.START_OBJECT
                            && "sheets".equals(p.getCurrentName())) {
                        sheetsDepth = depth;
                    } else if (sheetsDepth > 0 && depth == sheetsDepth + 1 && token == JsonToken.START_OBJECT) {
                        sheetCount++;
                        if (sheetCount > SHEET_MAX_SHEETS) {
                            throw AppException.badRequest("工作表超过 " + SHEET_MAX_SHEETS + " 个上限，请拆分后再保存");
                        }
                        sheetDepth = depth;
                        cellDataDepth = 0;
                        rowDepth = 0;
                    } else if (sheetDepth > 0 && depth == sheetDepth + 1
                            && token == JsonToken.START_OBJECT && "cellData".equals(p.getCurrentName())) {
                        cellDataDepth = depth;
                    } else if (cellDataDepth > 0 && depth == cellDataDepth + 1 && token == JsonToken.START_OBJECT) {
                        rowDepth = depth;
                    }
                } else if (token == JsonToken.END_OBJECT || token == JsonToken.END_ARRAY) {
                    if (depth == rowDepth) rowDepth = 0;
                    if (depth == cellDataDepth) cellDataDepth = 0;
                    if (depth == sheetDepth) sheetDepth = 0;
                    if (depth == sheetsDepth) sheetsDepth = 0;
                    depth--;
                } else if (token == JsonToken.FIELD_NAME) {
                    if (rowDepth > 0 && depth == rowDepth) {
                        cellCount++;
                        if (cellCount > SHEET_MAX_CELLS) {
                            throw AppException.badRequest("表格超过 " + SHEET_MAX_CELLS
                                    + " 个单元格上限，请拆分后再保存");
                        }
                    }
                } else if (token == JsonToken.VALUE_NUMBER_INT && sheetDepth > 0 && depth == sheetDepth) {
                    String name = p.getCurrentName();
                    if ("rowCount".equals(name) && p.getIntValue() > SHEET_MAX_ROWS) {
                        throw AppException.badRequest("工作表超过 " + SHEET_MAX_ROWS + " 行上限");
                    }
                    if ("columnCount".equals(name) && p.getIntValue() > SHEET_MAX_COLS) {
                        throw AppException.badRequest("工作表超过 " + SHEET_MAX_COLS + " 列上限");
                    }
                } else if (token == JsonToken.VALUE_STRING) {
                    String name = p.getCurrentName();
                    if (sheetDepth > 0 && depth == sheetDepth && "name".equals(name)) {
                        appendExcerpt(text, p.getText());
                    } else if (rowDepth > 0 && depth == rowDepth + 1 && "v".equals(name)) {
                        appendExcerpt(text, p.getText());
                    }
                }
            }
        } catch (AppException e) {
            throw e;
        } catch (Exception e) {
            throw AppException.badRequest("表格正文格式不合法");
        }
        if (!rootObject || sheetCount == 0) {
            throw AppException.badRequest("表格正文格式不合法");
        }
        String excerpt = text.length() == 0 ? null
                : (text.length() <= EXCERPT_MAX ? text.toString() : text.substring(0, EXCERPT_MAX) + "…");
        return new SheetStats(content, excerpt);
    }

    private static void appendExcerpt(StringBuilder text, String raw) {
        if (text.length() >= EXCERPT_MAX * 4 || raw == null) {
            return;
        }
        String value = raw.replaceAll("\\s+", " ").trim();
        if (value.isEmpty()) {
            return;
        }
        if (text.length() > 0) {
            text.append(' ');
        }
        text.append(value);
    }

    /** 归属项目解析：空 = 空间级文档（返回 null，写权限走 assertWrite 对 null 项目的「非查看者」口径）；非空须是本空间项目。 */
    private String ensureProject(String workspaceId, String reqId) {
        String rid = Texts.trimToNull(reqId);
        if (rid == null) {
            return null;
        }
        Requirement r = reqMapper.selectById(rid);
        if (r == null || !workspaceId.equals(r.getWorkspaceId())) {
            throw AppException.badRequest("所属项目不存在：" + rid);
        }
        return rid;
    }

    /** 章节索引失败不影响文档保存；索引缺失时摘要/问答会按需重建 */
    private void rebuildSections(RequirementDoc d) {
        if (docSections != null) {
            docSections.rebuildQuietly(d);
        }
    }

    private void recordChange(String userId, String workspaceId, String id,
                              String field, Object oldValue, Object newValue) {
        if (!java.util.Objects.equals(oldValue, newValue)) {
            workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, id, userId, "update",
                    field + "：" + display(oldValue) + " → " + display(newValue));
        }
    }

    private String projectDisplay(String reqId) {
        Requirement project = reqId == null ? null : reqMapper.selectById(reqId);
        return project == null || Texts.trimToNull(project.getName()) == null ? display(reqId) : project.getName();
    }

    /** 项目所属项目集；项目为空 / 未归组返回 null（用于判断换项目是否跨集） */
    private String projectSetId(String workspaceId, String reqId) {
        Requirement project = reqId == null ? null : reqMapper.selectById(reqId);
        if (project == null || !workspaceId.equals(project.getWorkspaceId())) {
            return null;
        }
        return Texts.trimToNull(project.getSetId());
    }

    private static String display(Object value) {
        return value == null ? "（空）" : String.valueOf(value);
    }

    /** LIKE 通配符转义：用户输入里的 % _ \ 按字面匹配（SQL 侧 ESCAPE '\'）；列表与全局搜索共用 */
    public static String likePattern(String kw) {
        if (kw == null || kw.isEmpty()) {
            return null;
        }
        return kw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }

    /** 从 Markdown 抽纯文本摘要（列表用） */
    public static String excerptOfMarkdown(String markdown) {
        if (markdown == null || markdown.trim().isEmpty()) {
            return null;
        }
        String text = markdown
                .replaceAll("(?s)```.*?```", " ")
                .replaceAll("(?m)^\\s*#{1,6}\\s*", "")
                .replaceAll("(?m)^\\s*>\\s?", "")
                .replaceAll("(?m)^\\s*[-*+]\\s+", "")
                .replaceAll("(?m)^\\s*\\d+\\.\\s+", "")
                .replaceAll("!\\[([^\\]]*)\\]\\([^)]*\\)", "$1")
                .replaceAll("\\[([^\\]]*)\\]\\([^)]*\\)", "$1")
                .replaceAll("[`*_~]", "")
                .replaceAll("<[^>]+>", " ")
                .replaceAll("\\s+", " ")
                .trim();
        if (text.isEmpty()) {
            return null;
        }
        return text.length() <= EXCERPT_MAX ? text : text.substring(0, EXCERPT_MAX) + "…";
    }

    /** 从 HTML 片段抽纯文本摘要（列表与备份导入共用） */
    public static String excerptOf(String html) {
        if (html == null || html.trim().isEmpty()) {
            return null;
        }
        String text = Jsoup.parse(html).text().replaceAll("\\s+", " ").trim();
        if (text.isEmpty()) {
            return null;
        }
        return text.length() <= EXCERPT_MAX ? text : text.substring(0, EXCERPT_MAX) + "…";
    }
}

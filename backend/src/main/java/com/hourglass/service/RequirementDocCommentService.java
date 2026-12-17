package com.hourglass.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.Mentions;
import com.hourglass.common.Paging;
import com.hourglass.common.Texts;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReqDocCommentEditRequest;
import com.hourglass.dto.ReqDocCommentReactionView;
import com.hourglass.dto.ReqDocCommentRequest;
import com.hourglass.dto.ReqDocCommentView;
import com.hourglass.dto.ReqDocInvolvedActor;
import com.hourglass.dto.ReqDocInvolvedCounts;
import com.hourglass.dto.ReqDocInvolvedPage;
import com.hourglass.dto.ReqDocInvolvedView;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Attachment;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.RequirementDocComment;
import com.hourglass.entity.Task;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.RequirementDocCommentMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 文档评论：查看文档即可阅读；当前项目可写者可发表、回复、解决、删除评论。
 * 支持一层回复、@提及站内通知、评论转工作项并回链。
 */
@Service
public class RequirementDocCommentService {

    private static final Logger log = LoggerFactory.getLogger(RequirementDocCommentService.class);
    private static final int PREVIEW_LEN = 120;
    /** 「我参与的」摘要里最多列出的参与人数 */
    private static final int COMMENT_ACTOR_LIMIT = 5;
    /** 多轮回复的最大拉取深度：父子链超过该层不再继续展开（前端缩进也会封顶） */
    private static final int MAX_REPLY_DEPTH = 8;
    /** 固定回应集：前端按同一顺序渲染，避免任意 emoji 入库 */
    public static final List<String> ALLOWED_REACTIONS =
            Collections.unmodifiableList(Arrays.asList("👍", "❤️", "😄", "🎉", "👀"));
    private static final ObjectMapper JSON = new ObjectMapper();

    private final RequirementDocCommentMapper commentMapper;
    private final RequirementDocMapper docMapper;
    private final UserMapper userMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final ProjectAccessService projectAccess;
    private final WorkActivityService workActivityService;
    private final AuditService auditService;
    private final NotificationEventService notificationEvents;
    private final TaskCommandService taskCommandService;
    private final AttachmentService attachmentService;

    /** 「我发出的提及」记录：可选依赖，未注入时（旧单测）不影响评论主流程 */
    @Autowired(required = false)
    private MentionRecordService mentionRecordService;

    public RequirementDocCommentService(RequirementDocCommentMapper commentMapper,
                                        RequirementDocMapper docMapper,
                                        UserMapper userMapper,
                                        WorkspaceMemberMapper memberMapper,
                                        ProjectAccessService projectAccess,
                                        WorkActivityService workActivityService,
                                        AuditService auditService,
                                        NotificationEventService notificationEvents,
                                        TaskCommandService taskCommandService,
                                        AttachmentService attachmentService) {
        this.commentMapper = commentMapper;
        this.docMapper = docMapper;
        this.userMapper = userMapper;
        this.memberMapper = memberMapper;
        this.projectAccess = projectAccess;
        this.workActivityService = workActivityService;
        this.auditService = auditService;
        this.notificationEvents = notificationEvents;
        this.taskCommandService = taskCommandService;
        this.attachmentService = attachmentService;
    }

    public com.hourglass.dto.PageResult<ReqDocCommentView> list(String workspaceId, String userId, String docId,
                                                                 boolean unresolvedOnly, int offset, int limit) {
        RequirementDoc doc = requireVisibleDoc(workspaceId, userId, docId);
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        int total = commentMapper.countTopByDoc(workspaceId, docId, unresolvedOnly);
        List<RequirementDocComment> tops = total <= safeOffset ? new ArrayList<RequirementDocComment>()
                : commentMapper.selectTopByDoc(workspaceId, docId, unresolvedOnly, safeOffset, safeLimit);
        /* 多轮回复：自顶向下逐层拉取子孙，直到无新回复或达到深度上限（前端缩进同样封顶） */
        Map<String, List<RequirementDocComment>> childrenByParent = new HashMap<String, List<RequirementDocComment>>();
        List<String> frontier = new ArrayList<String>();
        for (RequirementDocComment t : tops) {
            frontier.add(t.getId());
        }
        int replyDepth = 0;
        while (!frontier.isEmpty() && replyDepth < MAX_REPLY_DEPTH) {
            List<RequirementDocComment> kids = commentMapper.selectRepliesByParents(workspaceId, docId, frontier);
            if (kids == null || kids.isEmpty()) {
                break;
            }
            List<String> next = new ArrayList<String>();
            for (RequirementDocComment k : kids) {
                List<RequirementDocComment> bucket = childrenByParent.get(k.getParentId());
                if (bucket == null) {
                    bucket = new ArrayList<RequirementDocComment>();
                    childrenByParent.put(k.getParentId(), bucket);
                }
                bucket.add(k);
                next.add(k.getId());
            }
            frontier = next;
            replyDepth++;
        }

        List<RequirementDocComment> all = new ArrayList<RequirementDocComment>(tops);
        for (List<RequirementDocComment> bucket : childrenByParent.values()) {
            all.addAll(bucket);
        }
        Map<String, String> userNames = namesOf(all);
        String role = docRole(doc, workspaceId, userId);
        boolean canWrite = RequirementDocService.DOC_ROLE_EDIT.equals(role);
        boolean canInteract = RequirementDocService.DOC_ROLE_COMMENT.equals(role) || canWrite;

        List<ReqDocCommentView> views = new ArrayList<ReqDocCommentView>(tops.size());
        for (RequirementDocComment t : tops) {
            views.add(buildViewTree(t, childrenByParent, userNames, canWrite, canInteract, userId));
        }
        fillAttachments(workspaceId, views);
        return com.hourglass.dto.PageResult.of(views, total, safeOffset, safeLimit);
    }

    /**
     * 取单条评论所在线程的完整视图（根评论 + 各层回复，最多 MAX_REPLY_DEPTH 层）。
     * 传入的 commentId 可以是根评论，也可以是其中一条回复：统一上溯到根评论再展开。
     * 可见口径与 {@link #list} 一致，只返回当前用户可见文档里的这一条线程。
     */
    public ReqDocCommentView threadViews(String workspaceId, String userId, String docId, String commentId) {
        RequirementDoc doc = requireVisibleDoc(workspaceId, userId, docId);
        RequirementDocComment c = requireComment(workspaceId, docId, commentId);
        /* 上溯父链找根评论；带 visited 防历史脏数据成环 */
        Set<String> visited = new HashSet<String>();
        visited.add(c.getId());
        int up = 0;
        while (Texts.trimToNull(c.getParentId()) != null && up < MAX_REPLY_DEPTH) {
            RequirementDocComment parent = commentMapper.selectById(c.getParentId());
            if (parent == null || !workspaceId.equals(parent.getWorkspaceId())
                    || !docId.equals(parent.getDocId()) || !visited.add(parent.getId())) {
                break;
            }
            c = parent;
            up++;
        }
        RequirementDocComment root = c;
        Map<String, List<RequirementDocComment>> childrenByParent = new HashMap<String, List<RequirementDocComment>>();
        List<String> frontier = new ArrayList<String>();
        frontier.add(root.getId());
        int depth = 0;
        while (!frontier.isEmpty() && depth < MAX_REPLY_DEPTH) {
            List<RequirementDocComment> kids = commentMapper.selectRepliesByParents(workspaceId, docId, frontier);
            if (kids == null || kids.isEmpty()) {
                break;
            }
            List<String> next = new ArrayList<String>();
            for (RequirementDocComment k : kids) {
                if (k == null || k.getId() == null || !visited.add(k.getId())) {
                    continue;
                }
                List<RequirementDocComment> bucket = childrenByParent.get(k.getParentId());
                if (bucket == null) {
                    bucket = new ArrayList<RequirementDocComment>();
                    childrenByParent.put(k.getParentId(), bucket);
                }
                bucket.add(k);
                next.add(k.getId());
            }
            frontier = next;
            depth++;
        }
        List<RequirementDocComment> all = new ArrayList<RequirementDocComment>();
        all.add(root);
        for (List<RequirementDocComment> bucket : childrenByParent.values()) {
            all.addAll(bucket);
        }
        Map<String, String> userNames = namesOf(all);
        boolean canWrite = projectAccess.canWrite(workspaceId, userId, doc.getReqId());
        boolean canInteract = projectAccess.canInteract(workspaceId, userId, doc.getReqId());
        ReqDocCommentView view = buildViewTree(root, childrenByParent, userNames, canWrite, canInteract, userId);
        fillAttachments(workspaceId, Collections.singletonList(view));
        return view;
    }

    /**
     * 我参与的讨论：我评论过、被回复、被 @ 的顶层评论，按文档最近活动倒序。
     * 可见口径与文档列表一致（项目可见 + 文档可见 + 草稿规则），不可见文档直接不出现。
     */
    public ReqDocInvolvedPage involved(String workspaceId, String userId, boolean unresolvedOnly,
                                       boolean mentionOnly, int offset, int limit) {
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(50, limit));
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        boolean seeAllDrafts = ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
        ReqDocInvolvedCounts counts = commentMapper.countInvolved(workspaceId, userId, viewerId, seeAllDrafts);
        if (counts == null) {
            counts = new ReqDocInvolvedCounts();
        }
        int total;
        if (mentionOnly) {
            total = unresolvedOnly ? counts.getUnresolvedMentionedCount() : counts.getMentionedCount();
        } else {
            total = unresolvedOnly ? counts.getUnresolvedCount() : counts.getAllCount();
        }
        List<ReqDocInvolvedView> rows = total <= safeOffset ? new ArrayList<ReqDocInvolvedView>()
                : commentMapper.selectInvolvedPage(workspaceId, userId, viewerId, seeAllDrafts,
                        unresolvedOnly, mentionOnly, safeOffset, safeLimit);
        fillInvolved(workspaceId, rows);
        ReqDocInvolvedPage page = new ReqDocInvolvedPage();
        page.setItems(rows);
        page.setTotal(total);
        page.setOffset(safeOffset);
        page.setLimit(safeLimit);
        page.setHasMore(safeOffset + rows.size() < total);
        page.setAllCount(counts.getAllCount());
        page.setUnresolvedCount(counts.getUnresolvedCount());
        page.setMentionedCount(counts.getMentionedCount());
        return page;
    }

    /** 参与人姓名一次批量解析；超过 5 人只保留最早发言的 5 个并标记还有更多 */
    private void fillInvolved(String workspaceId, List<ReqDocInvolvedView> rows) {
        if (rows == null || rows.isEmpty()) {
            return;
        }
        List<String> rootIds = new ArrayList<String>(rows.size());
        Set<String> userIds = new LinkedHashSet<String>();
        for (ReqDocInvolvedView row : rows) {
            rootIds.add(row.getRootId());
            if (row.getLatestUserId() != null) {
                userIds.add(row.getLatestUserId());
            }
        }
        List<ReqDocInvolvedActor> actors = commentMapper.selectInvolvedActors(workspaceId, rootIds);
        Map<String, List<String>> actorIdsByRoot = new HashMap<String, List<String>>();
        for (ReqDocInvolvedActor actor : actors) {
            if (actor == null || actor.getUserId() == null) {
                continue;
            }
            userIds.add(actor.getUserId());
            List<String> ids = actorIdsByRoot.get(actor.getRootId());
            if (ids == null) {
                ids = new ArrayList<String>();
                actorIdsByRoot.put(actor.getRootId(), ids);
            }
            if (!ids.contains(actor.getUserId())) {
                ids.add(actor.getUserId());
            }
        }
        Map<String, String> names = new HashMap<String, String>();
        if (!userIds.isEmpty()) {
            for (AppUser user : userMapper.selectByIds(new ArrayList<String>(userIds))) {
                names.put(user.getId(), user.getDisplayName());
            }
        }
        for (ReqDocInvolvedView row : rows) {
            row.setLatestUserName(displayName(row.getLatestUserId(), names));
            row.setLatestContent(Texts.cut(row.getLatestContent(), PREVIEW_LEN));
            List<String> actorIds = actorIdsByRoot.get(row.getRootId());
            List<String> actorNames = new ArrayList<String>();
            if (actorIds != null) {
                for (String id : actorIds) {
                    String name = displayName(id, names);
                    if (!actorNames.contains(name)) {
                        actorNames.add(name);
                    }
                }
            }
            if (actorNames.size() > COMMENT_ACTOR_LIMIT) {
                row.setActorMore(true);
                actorNames = new ArrayList<String>(actorNames.subList(0, COMMENT_ACTOR_LIMIT));
            }
            row.setActorNames(actorNames);
        }
    }

    /** 顶层与各层回复一次批量取附件，避免逐条评论查询 */    private void fillAttachments(String workspaceId, List<ReqDocCommentView> views) {
        if (views == null || views.isEmpty()) {
            return;
        }
        List<ReqDocCommentView> flat = new ArrayList<ReqDocCommentView>();
        List<String> ids = new ArrayList<String>();
        for (ReqDocCommentView v : views) {
            collectViewIds(v, flat, ids);
        }
        Map<String, List<Attachment>> byComment = new HashMap<String, List<Attachment>>();
        for (Attachment a : attachmentService.docCommentsAttachments(workspaceId, ids)) {
            List<Attachment> bucket = byComment.get(a.getTargetId());
            if (bucket == null) {
                bucket = new ArrayList<Attachment>();
                byComment.put(a.getTargetId(), bucket);
            }
            bucket.add(a);
        }
        for (ReqDocCommentView v : flat) {
            List<Attachment> list = byComment.get(v.getId());
            v.setAttachments(list == null ? Collections.<Attachment>emptyList() : list);
        }
    }

    private void collectViewIds(ReqDocCommentView v, List<ReqDocCommentView> flat, List<String> ids) {
        flat.add(v);
        ids.add(v.getId());
        if (v.getReplies() != null) {
            for (ReqDocCommentView r : v.getReplies()) {
                collectViewIds(r, flat, ids);
            }
        }
    }

    private ReqDocCommentView buildViewTree(RequirementDocComment c,
                                            Map<String, List<RequirementDocComment>> childrenByParent,
                                            Map<String, String> userNames, boolean canWrite, boolean canInteract,
                                            String actorId) {
        ReqDocCommentView v = toView(c, userNames, canWrite, canInteract, actorId);
        List<RequirementDocComment> kids = childrenByParent.get(c.getId());
        if (kids != null && !kids.isEmpty()) {
            List<ReqDocCommentView> replies = new ArrayList<ReqDocCommentView>(kids.size());
            for (RequirementDocComment k : kids) {
                replies.add(buildViewTree(k, childrenByParent, userNames, canWrite, canInteract, actorId));
            }
            v.setReplies(replies);
        }
        return v;
    }

    public Map<String, Integer> counts(String workspaceId, String userId, String docId) {
        requireVisibleDoc(workspaceId, userId, docId);
        Map<String, Integer> out = new HashMap<String, Integer>();
        out.put("total", commentMapper.countByDoc(workspaceId, docId));
        out.put("unresolved", commentMapper.countUnresolvedByDoc(workspaceId, docId));
        return out;
    }

    @Transactional
    public ReqDocCommentView create(String userId, String workspaceId, String docId, ReqDocCommentRequest req) {
        /* 行锁是当前事务的第一条文档查询：若可见范围刚收窄，这里读取提交后的最新状态，
           后续事务快照也在锁等待之后建立，评论与通知都不能再沿用旧名单。 */
        RequirementDoc doc = requireVisibleDocForUpdate(workspaceId, userId, docId);
        assertDocRoleFor(doc, workspaceId, userId, RequirementDocService.DOC_ROLE_COMMENT);
        String content = Texts.trimToNull(req.getContent());
        if (content == null) {
            throw AppException.badRequest("评论内容不能为空");
        }
        String parentId = Texts.trimToNull(req.getParentId());
        RequirementDocComment parent = null;
        if (parentId != null) {
            parent = commentMapper.selectById(parentId);
            if (parent == null || !workspaceId.equals(parent.getWorkspaceId()) || !docId.equals(parent.getDocId())) {
                throw AppException.notFound("父评论不存在：" + parentId);
            }
        }
        List<String> mentioned = mentionTargets(content, req.getMentionUserIds(), workspaceId, userId);
        String quoteText = Texts.cut(Texts.trimToNull(req.getQuoteText()), 500);
        /* 锚点只在同时给出合法区间时保留：起点非负、终点在起点之后且跨度不超过引用文本上限 */
        Integer quoteStart = req.getQuoteStart();
        Integer quoteEnd = req.getQuoteEnd();
        if (quoteText == null || quoteStart == null || quoteEnd == null
                || quoteStart < 0 || quoteEnd <= quoteStart || quoteEnd - quoteStart > 500) {
            quoteStart = null;
            quoteEnd = null;
        }
        RequirementDocComment c = new RequirementDocComment();
        c.setId(Ids.gen("DC"));
        c.setWorkspaceId(workspaceId);
        c.setDocId(docId);
        c.setUserId(userId);
        c.setContent(content);
        c.setQuoteText(quoteText);
        c.setQuoteStart(quoteStart);
        c.setQuoteEnd(quoteEnd);
        c.setParentId(parentId);
        c.setMentions(toJson(mentioned));
        commentMapper.insert(c);

        String author = displayName(userId);
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, docId, userId,
                "update", parent == null ? "发表了评论" : "回复了评论");
        auditService.recordCurrent(workspaceId, "comment_create", "comment", c.getId(), doc.getTitle(), true,
                "在文档「" + doc.getTitle() + "」下" + (parent == null ? "发表评论" : "回复评论"), null);

        notifyComment(doc, c, parent, author, content, mentioned, userId);
        return toView(c, workspaceId, userId, doc);
    }

    @Transactional
    public ReqDocCommentView edit(String userId, String workspaceId, String docId, String commentId,
                                  ReqDocCommentEditRequest req) {
        RequirementDoc doc = requireVisibleDoc(workspaceId, userId, docId);
        RequirementDocComment c = requireComment(workspaceId, docId, commentId);
        if (userId == null || !userId.equals(c.getUserId())) {
            throw new AppException(403, "只能编辑自己发表的评论");
        }
        assertDocRoleFor(doc, workspaceId, userId, RequirementDocService.DOC_ROLE_COMMENT);
        String content = Texts.trimToNull(req == null ? null : req.getContent());
        if (content == null) {
            throw AppException.badRequest("评论内容不能为空");
        }
        List<String> mentioned = mentionTargets(content,
                req == null ? null : req.getMentionUserIds(), workspaceId, userId);
        LocalDateTime now = LocalDateTime.now();
        commentMapper.updateContent(workspaceId, commentId, content, toJson(mentioned), now);
        c.setContent(content);
        c.setMentions(toJson(mentioned));
        c.setEditedAt(now);
        auditService.recordCurrent(workspaceId, "comment_edit", "comment", commentId, doc.getTitle(), true,
                "编辑了文档「" + doc.getTitle() + "」下的一条评论", null);
        if (mentionRecordService != null) {
            /* 编辑不重新通知，只把「我发出的提及」快照同步到最新正文与被 @ 人 */
            List<String> receivable = receivableMentions(doc, mentioned);
            if (receivable != null && !receivable.isEmpty()) {
                mentionRecordService.recordComment(workspaceId, userId, MentionRecordService.KIND_DOC,
                        MentionRecordService.KIND_DOC, docId, commentId, doc.getReqId(), doc.getTitle(),
                        "评论", content, receivable);
            } else if (receivable != null) {
                mentionRecordService.deleteByRef(workspaceId, MentionRecordService.KIND_DOC, docId, commentId);
            }
        }
        return toView(c, workspaceId, userId, doc);
    }

    @Transactional
    public ReqDocCommentView react(String userId, String workspaceId, String docId, String commentId, String emoji) {
        RequirementDoc doc = requireVisibleDoc(workspaceId, userId, docId);
        assertDocRoleFor(doc, workspaceId, userId, RequirementDocService.DOC_ROLE_COMMENT);
        String glyph = Texts.trimToNull(emoji);
        if (glyph == null || !ALLOWED_REACTIONS.contains(glyph)) {
            throw AppException.badRequest("不支持的表情回应");
        }
        RequirementDocComment c = requireComment(workspaceId, docId, commentId);
        Map<String, List<String>> map = reactionMap(c.getReactions());
        List<String> users = map.get(glyph);
        if (users == null) {
            users = new ArrayList<String>();
            map.put(glyph, users);
        }
        if (userId != null && users.contains(userId)) {
            users.remove(userId);
        } else {
            users.add(userId);
        }
        if (users.isEmpty()) {
            map.remove(glyph);
        }
        String json = map.isEmpty() ? null : toReactionJson(map);
        commentMapper.updateReactions(workspaceId, commentId, json);
        c.setReactions(json);
        return toView(c, workspaceId, userId, doc);
    }

    @Transactional
    public ReqDocCommentView resolve(String userId, String workspaceId, String docId, String commentId,
                                     boolean resolved) {
        RequirementDoc doc = requireVisibleDoc(workspaceId, userId, docId);
        assertDocRoleFor(doc, workspaceId, userId, RequirementDocService.DOC_ROLE_EDIT);
        RequirementDocComment c = requireComment(workspaceId, docId, commentId);
        LocalDateTime now = resolved ? LocalDateTime.now() : null;
        String by = resolved ? userId : null;
        commentMapper.updateResolve(workspaceId, commentId, now, by);
        c.setResolvedAt(now);
        c.setResolvedBy(by);
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, docId, userId,
                "update", resolved ? "解决了一条评论" : "重新打开了一条评论");
        auditService.recordCurrent(workspaceId, resolved ? "comment_resolve" : "comment_reopen",
                "comment", commentId, doc.getTitle(), true,
                (resolved ? "解决" : "重新打开") + "文档「" + doc.getTitle() + "」下的一条评论", null);
        return toView(c, workspaceId, userId, doc);
    }

    @Transactional
    public Map<String, Object> toTask(String userId, String workspaceId, String docId, String commentId,
                                      String reqId) {
        RequirementDoc doc = requireVisibleDoc(workspaceId, userId, docId);
        assertDocRoleFor(doc, workspaceId, userId, RequirementDocService.DOC_ROLE_EDIT);
        /* 文档有归属项目时沿用该项目的写校验；空间级文档没有项目，由调用方指定一个可写的项目 */
        String targetReqId = Texts.trimToNull(doc.getReqId());
        if (targetReqId == null) {
            targetReqId = Texts.trimToNull(reqId);
            if (targetReqId == null) {
                throw AppException.badRequest("这篇文档没有所属项目，请先选择工作项所属项目");
            }
        }
        projectAccess.assertWrite(workspaceId, userId, targetReqId);
        RequirementDocComment c = requireComment(workspaceId, docId, commentId);
        if (Texts.trimToNull(c.getTaskId()) != null) {
            throw AppException.badRequest("该评论已转为工作项");
        }
        String title = firstSentence(c.getContent());
        StringBuilder desc = new StringBuilder();
        if (Texts.trimToNull(c.getQuoteText()) != null) {
            desc.append("> ").append(c.getQuoteText().replace("\n", "\n> ")).append("\n\n");
        }
        desc.append(c.getContent()).append("\n\n");
        desc.append("来源：文档「").append(doc.getTitle()).append("」的评论");
        TaskSaveRequest req = new TaskSaveRequest();
        req.setTitle(Texts.cut(title, 60));
        req.setDescription(desc.toString());
        req.setReqId(targetReqId);
        req.setReqDocId(docId);
        req.setBoardColumn("backlog");
        req.setItemType("task");
        Task task = taskCommandService.create(userId, workspaceId, req);
        commentMapper.updateTaskId(workspaceId, commentId, task.getId());
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, docId, userId,
                "update", "把评论转为工作项「" + task.getTitle() + "」");
        auditService.recordCurrent(workspaceId, "comment_to_task", "comment", commentId, doc.getTitle(), true,
                "把文档「" + doc.getTitle() + "」下的评论转为工作项 " + task.getId(), null);
        Map<String, Object> out = new HashMap<String, Object>();
        out.put("taskId", task.getId());
        out.put("title", task.getTitle());
        return out;
    }

    @Transactional
    public void delete(String userId, String workspaceId, String docId, String commentId) {
        RequirementDoc doc = requireVisibleDoc(workspaceId, userId, docId);
        RequirementDocComment c = requireComment(workspaceId, docId, commentId);
        if (userId.equals(c.getUserId())) {
            assertDocRoleFor(doc, workspaceId, userId, RequirementDocService.DOC_ROLE_COMMENT);
        } else {
            assertDocRoleFor(doc, workspaceId, userId, RequirementDocService.DOC_ROLE_EDIT);
        }
        /* 多轮回复：删除某条评论时连同其整棵子树一起删除 */
        List<String> toDelete = new ArrayList<String>();
        toDelete.add(commentId);
        List<String> frontier = new ArrayList<String>();
        frontier.add(commentId);
        int depth = 0;
        while (!frontier.isEmpty() && depth < MAX_REPLY_DEPTH) {
            List<RequirementDocComment> kids = commentMapper.selectRepliesByParents(workspaceId, docId, frontier);
            if (kids == null || kids.isEmpty()) {
                break;
            }
            frontier = new ArrayList<String>();
            for (RequirementDocComment k : kids) {
                toDelete.add(k.getId());
                frontier.add(k.getId());
            }
            depth++;
        }
        for (String id : toDelete) {
            commentMapper.delete(workspaceId, id);
        }
        if (mentionRecordService != null) {
            mentionRecordService.markCommentsDeleted(workspaceId, MentionRecordService.KIND_DOC, docId, toDelete);
        }
        attachmentService.deleteByDocComments(workspaceId, toDelete);
        workActivityService.record(workspaceId, WorkActivityService.REQUIREMENT_DOC, docId, userId,
                "update", "删除了一条评论");
        auditService.recordCurrent(workspaceId, "comment_delete", "comment", commentId, doc.getTitle(), true,
                "删除文档「" + doc.getTitle() + "」下的一条评论", null);
    }

    /**
     * 批注锚点回写：正文编辑后把仍能匹配原引用文本的评论区间更新到最新位置。
     * 只有可编辑文档角色能提交；只改 quote_start / quote_end，不产生动态、历史或通知。
     */
    @Transactional
    public Map<String, Object> updateAnchors(String userId, String workspaceId, String docId,
                                             com.hourglass.dto.ReqDocCommentAnchorRequest req) {
        RequirementDoc doc = requireVisibleDocForUpdate(workspaceId, userId, docId);
        assertDocRoleFor(doc, workspaceId, userId, RequirementDocService.DOC_ROLE_EDIT);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        List<com.hourglass.dto.ReqDocCommentAnchorRequest.Anchor> anchors = req == null ? null : req.getAnchors();
        if (anchors == null || anchors.isEmpty()) {
            out.put("updated", 0);
            out.put("skipped", 0);
            return out;
        }
        if (anchors.size() > 500) {
            throw AppException.badRequest("批注锚点一次最多更新 500 条");
        }
        List<String> ids = new ArrayList<String>();
        for (com.hourglass.dto.ReqDocCommentAnchorRequest.Anchor a : anchors) {
            String id = a == null ? null : Texts.trimToNull(a.getId());
            if (id != null && !ids.contains(id)) {
                ids.add(id);
            }
        }
        Map<String, RequirementDocComment> existing = new HashMap<String, RequirementDocComment>();
        if (!ids.isEmpty()) {
            for (RequirementDocComment c : commentMapper.selectByIds(workspaceId, docId, ids)) {
                existing.put(c.getId(), c);
            }
        }
        int updated = 0;
        int skipped = 0;
        for (com.hourglass.dto.ReqDocCommentAnchorRequest.Anchor a : anchors) {
            String id = a == null ? null : Texts.trimToNull(a.getId());
            RequirementDocComment c = id == null ? null : existing.get(id);
            Integer start = a == null ? null : a.getQuoteStart();
            Integer end = a == null ? null : a.getQuoteEnd();
            if (c == null || start == null || end == null || start < 0 || end <= start || end - start > 500) {
                skipped++;
                continue;
            }
            if (start.equals(c.getQuoteStart()) && end.equals(c.getQuoteEnd())) {
                continue;
            }
            commentMapper.updateAnchors(workspaceId, docId, id, start, end);
            c.setQuoteStart(start);
            c.setQuoteEnd(end);
            updated++;
        }
        out.put("updated", updated);
        out.put("skipped", skipped);
        return out;
    }

    public List<WorkspaceMember> mentionCandidates(String userId, String workspaceId, String docId) {
        RequirementDoc doc = requireVisibleDoc(workspaceId, userId, docId);
        return projectAccess.filterVisibleMembers(workspaceId,
                memberMapper.selectByWorkspace(workspaceId), doc.getReqId());
    }

    /** @提及候选分页：可见成员过滤后内存切片，无参数默认首页。 */
    public PageResult<WorkspaceMember> mentionCandidatesPage(String userId, String workspaceId, String docId,
                                                             Integer offset, Integer limit) {
        return Paging.slicePage(mentionCandidates(userId, workspaceId, docId), offset, limit);
    }

    private void notifyComment(RequirementDoc doc, RequirementDocComment c, RequirementDocComment parent,
                               String author, String content, List<String> mentioned, String actorId) {
        String preview = author + "：" + Texts.cut(content, PREVIEW_LEN);
        Set<String> visibleMembers = new HashSet<String>();
        if (RequirementDocService.VIS_MEMBERS.equals(doc.getVisibility())) {
            try {
                visibleMembers.addAll(docMapper.selectVisibilityMemberIdsForUpdate(doc.getId()));
            } catch (Exception e) {
                log.warn("读取文档可见成员失败，本轮不投递评论通知：doc={}", doc.getId(), e);
                return;
            }
        }
        Set<String> skip = new HashSet<String>(mentioned);
        /* @ 提及走独立偏好（doc_mention），通知中心仍归入「评论」，深链落到具体评论 */
        List<String> notifiedMentions = new ArrayList<String>();
        for (String uid : mentioned) {
            if (!canReceiveComment(doc, uid, visibleMembers)) continue;
            notifiedMentions.add(uid);
            notificationEvents.notifyLinkedAsRef(uid, doc.getWorkspaceId(),
                    UserNotificationPreferenceService.DOC_MENTION,
                    UserNotificationPreferenceService.TASK_COMMENT,
                    "文档「" + doc.getTitle() + "」提到了你", preview, "doc", doc.getId(), c.getId(), doc.getReqId());
        }
        if (mentionRecordService != null) {
            mentionRecordService.recordComment(doc.getWorkspaceId(), actorId, MentionRecordService.KIND_DOC,
                    MentionRecordService.KIND_DOC, doc.getId(), c.getId(), doc.getReqId(), doc.getTitle(),
                    "评论", content, notifiedMentions);
        }
        /* 负责人、回复对象与关注人的评论通知按「同一文档 30 分钟」在通知中心聚合，
           避免讨论热烈时整屏都是同一篇文档；@ 提及仍逐条送达。 */
        String owner = Texts.trimToNull(doc.getOwnerUserId());
        if (owner != null && !owner.equals(actorId) && !skip.contains(owner)) {
            notificationEvents.notifyDocCommentDigest(owner, doc.getWorkspaceId(),
                    UserNotificationPreferenceService.TASK_COMMENT,
                    "文档「" + doc.getTitle() + "」有新评论", preview, "doc", doc.getId(), c.getId(), doc.getReqId(),
                    doc.getTitle(), author);
            skip.add(owner);
        }
        if (parent != null) {
            String parentAuthor = Texts.trimToNull(parent.getUserId());
            if (parentAuthor != null && !parentAuthor.equals(actorId) && !skip.contains(parentAuthor)
                    && canReceiveComment(doc, parentAuthor, visibleMembers)) {
                notificationEvents.notifyDocCommentDigest(parentAuthor, doc.getWorkspaceId(),
                        UserNotificationPreferenceService.TASK_COMMENT,
                        "文档「" + doc.getTitle() + "」的评论有回复", preview, "doc", doc.getId(), c.getId(),
                        doc.getReqId(), doc.getTitle(), author);
                skip.add(parentAuthor);
            }
        }
        /* 关注人：新评论 / 回复都通知；已被 @、负责人或回复对象覆盖的人不重复发。
           表缺失或读取异常只跳过关注通知，不让评论本身失败。 */
        List<String> watchers;
        try {
            watchers = docMapper.selectWatcherIds(doc.getWorkspaceId(), doc.getId());
        } catch (Exception e) {
            log.warn("读取文档关注人失败（不影响评论）：workspace={} doc={}", doc.getWorkspaceId(), doc.getId(), e);
            watchers = java.util.Collections.emptyList();
        }
        for (String watcher : watchers) {
            if (watcher == null || watcher.equals(actorId) || skip.contains(watcher)
                    || !canReceiveComment(doc, watcher, visibleMembers)) continue;
            notificationEvents.notifyDocCommentDigest(watcher, doc.getWorkspaceId(),
                    UserNotificationPreferenceService.DOC_WATCH,
                    "文档「" + doc.getTitle() + "」" + (parent != null ? "的评论有回复" : "有新评论"),
                    preview, "doc", doc.getId(), c.getId(), doc.getReqId(), doc.getTitle(), author);
        }
    }

    /** 文档可见范围内可收到 @ 提及的收件人；读取可见成员失败时返回 null（调用方跳过同步，不能误删记录） */
    private List<String> receivableMentions(RequirementDoc doc, List<String> mentioned) {
        if (mentioned == null || mentioned.isEmpty()) {
            return Collections.emptyList();
        }
        Set<String> visibleMembers = new HashSet<String>();
        if (RequirementDocService.VIS_MEMBERS.equals(doc.getVisibility())) {
            try {
                visibleMembers.addAll(docMapper.selectVisibilityMemberIdsForUpdate(doc.getId()));
            } catch (Exception e) {
                log.warn("读取文档可见成员失败，跳过提及记录同步：doc={}", doc.getId(), e);
                return null;
            }
        }
        List<String> out = new ArrayList<String>();
        for (String uid : mentioned) {
            if (canReceiveComment(doc, uid, visibleMembers)) {
                out.add(uid);
            }
        }
        return out;
    }

    private boolean canReceiveComment(RequirementDoc doc, String userId, Set<String> visibleMembers) {
        try {
            return RequirementDocService.canSeeDoc(doc.getVisibility(), doc.getOwnerUserId(), doc.getPublishedAt(),
                    userId, projectAccess.roleOf(doc.getWorkspaceId(), userId), visibleMembers.contains(userId));
        } catch (Exception e) {
            log.warn("校验评论通知接收人文档可见范围失败，按不可见处理：doc={} user={}", doc.getId(), userId, e);
            return false;
        }
    }

    private List<String> mentionTargets(String text, List<String> structuredIds,
                                        String workspaceId, String authorId) {
        List<WorkspaceMember> members;
        try {
            members = memberMapper.selectByWorkspace(workspaceId);
        } catch (Exception e) {
            log.warn("文档评论 @提及解析失败（不影响评论本身）：workspace={}", workspaceId, e);
            return Collections.emptyList();
        }
        Set<String> targets = new LinkedHashSet<String>(Mentions.mentionedUserIds(text, members));
        if (structuredIds != null) {
            Set<String> memberIds = new HashSet<String>();
            for (WorkspaceMember m : members) {
                if (m.getUserId() != null) {
                    memberIds.add(m.getUserId());
                }
            }
            for (String id : structuredIds) {
                String candidate = Texts.trimToNull(id);
                if (candidate != null && memberIds.contains(candidate)) {
                    targets.add(candidate);
                }
            }
        }
        targets.remove(authorId);
        return new ArrayList<String>(targets);
    }

    /** 当前查看人对文档的有效角色：项目能力为上限，指定成员档的成员角色可进一步收窄 */
    private String docRole(RequirementDoc doc, String workspaceId, String userId) {
        if (doc == null) {
            return RequirementDocService.DOC_ROLE_VIEW;
        }
        if (userId == null) {
            return RequirementDocService.DOC_ROLE_EDIT;
        }
        boolean canWrite = projectAccess.canWrite(workspaceId, userId, doc.getReqId());
        boolean canInteract = canWrite || projectAccess.canInteract(workspaceId, userId, doc.getReqId());
        String projectRole = canWrite ? RequirementDocService.DOC_ROLE_EDIT
                : (canInteract ? RequirementDocService.DOC_ROLE_COMMENT : RequirementDocService.DOC_ROLE_VIEW);
        if (RequirementDocService.DOC_ROLE_VIEW.equals(projectRole)
                || !RequirementDocService.VIS_MEMBERS.equals(doc.getVisibility())) {
            return projectRole;
        }
        String owner = Texts.trimToNull(doc.getOwnerUserId());
        if (userId.equals(owner) || projectAccess.canManage(workspaceId, userId)) {
            return projectRole;
        }
        String raw = docMapper.selectVisibilityMemberRole(doc.getId(), userId);
        if (raw == null) {
            return RequirementDocService.DOC_ROLE_VIEW;
        }
        String memberRole = normalizeDocRole(raw);
        return roleRank(memberRole) < roleRank(projectRole) ? memberRole : projectRole;
    }

    private void assertDocRoleFor(RequirementDoc doc, String workspaceId, String userId, String minRole) {
        if (RequirementDocService.DOC_ROLE_COMMENT.equals(minRole)) {
            projectAccess.assertInteract(workspaceId, userId, doc == null ? null : doc.getReqId());
        } else {
            projectAccess.assertWrite(workspaceId, userId, doc == null ? null : doc.getReqId());
        }
        if (!memberRoleAtLeast(doc, workspaceId, userId, minRole)) {
            throw new AppException(403, RequirementDocService.DOC_ROLE_COMMENT.equals(minRole)
                    ? "你对此文档只有查看权限，不能评论或回复"
                    : "你对此文档只有查看或评论权限，不能编辑正文");
        }
    }

    private boolean memberRoleAtLeast(RequirementDoc doc, String workspaceId, String userId, String minRole) {
        if (userId == null || doc == null || !RequirementDocService.VIS_MEMBERS.equals(doc.getVisibility())) {
            return true;
        }
        String owner = Texts.trimToNull(doc.getOwnerUserId());
        if (owner == null || owner.equals(userId) || projectAccess.canManage(workspaceId, userId)) {
            return true;
        }
        String raw = docMapper.selectVisibilityMemberRole(doc.getId(), userId);
        if (raw == null) {
            return false;
        }
        return roleRank(normalizeDocRole(raw)) >= roleRank(minRole);
    }

    private static String normalizeDocRole(String raw) {
        String v = Texts.trimToNull(raw);
        if (RequirementDocService.DOC_ROLE_VIEW.equals(v)
                || RequirementDocService.DOC_ROLE_COMMENT.equals(v)
                || RequirementDocService.DOC_ROLE_EDIT.equals(v)) {
            return v;
        }
        return RequirementDocService.DOC_ROLE_EDIT;
    }

    private static int roleRank(String role) {
        if (RequirementDocService.DOC_ROLE_EDIT.equals(role)) {
            return 2;
        }
        if (RequirementDocService.DOC_ROLE_COMMENT.equals(role)) {
            return 1;
        }
        return 0;
    }

    private RequirementDoc requireVisibleDocForUpdate(String workspaceId, String userId, String docId) {
        RequirementDoc doc = docMapper.selectByIdForUpdate(workspaceId, docId);
        if (doc == null || !workspaceId.equals(doc.getWorkspaceId())) {
            throw AppException.notFound("文档不存在：" + docId);
        }
        projectAccess.assertView(workspaceId, userId, doc.getReqId());
        boolean member = userId != null
                && RequirementDocService.VIS_MEMBERS.equals(doc.getVisibility())
                && docMapper.selectVisibilityMemberIdsForUpdate(docId).contains(userId);
        if (!RequirementDocService.canSeeDoc(doc.getVisibility(), doc.getOwnerUserId(), doc.getPublishedAt(),
                userId, projectAccess.roleOf(workspaceId, userId), member)) {
            throw AppException.notFound("文档不存在：" + docId);
        }
        return doc;
    }

    private RequirementDoc requireVisibleDoc(String workspaceId, String userId, String docId) {
        RequirementDoc doc = docMapper.selectById(docId);
        if (doc == null || !workspaceId.equals(doc.getWorkspaceId())) {
            throw AppException.notFound("文档不存在：" + docId);
        }
        projectAccess.assertView(workspaceId, userId, doc.getReqId());
        boolean member = userId != null
                && RequirementDocService.VIS_MEMBERS.equals(doc.getVisibility())
                && docMapper.countVisibilityMember(doc.getId(), userId) > 0;
        if (!RequirementDocService.canSeeDoc(doc.getVisibility(), doc.getOwnerUserId(), doc.getPublishedAt(),
                userId, projectAccess.roleOf(workspaceId, userId), member)) {
            throw AppException.notFound("文档不存在：" + docId);
        }
        return doc;
    }

    private RequirementDocComment requireComment(String workspaceId, String docId, String commentId) {
        RequirementDocComment c = commentMapper.selectById(commentId);
        if (c == null || !workspaceId.equals(c.getWorkspaceId()) || !docId.equals(c.getDocId())) {
            throw AppException.notFound("评论不存在：" + commentId);
        }
        return c;
    }

    private Map<String, String> namesOf(List<RequirementDocComment> rows) {
        Set<String> userIds = new LinkedHashSet<String>();
        for (RequirementDocComment row : rows) {
            if (row.getUserId() != null) {
                userIds.add(row.getUserId());
            }
            if (row.getResolvedBy() != null) {
                userIds.add(row.getResolvedBy());
            }
            for (List<String> reactionUsers : reactionMap(row.getReactions()).values()) {
                userIds.addAll(reactionUsers);
            }
        }
        Map<String, String> names = new HashMap<String, String>();
        if (!userIds.isEmpty()) {
            for (AppUser user : userMapper.selectByIds(new ArrayList<String>(userIds))) {
                names.put(user.getId(), user.getDisplayName());
            }
        }
        return names;
    }

    private ReqDocCommentView toView(RequirementDocComment c, String workspaceId, String actorId, RequirementDoc doc) {
        Map<String, String> names = namesOf(Collections.singletonList(c));
        String role = docRole(doc, workspaceId, actorId);
        boolean canWrite = RequirementDocService.DOC_ROLE_EDIT.equals(role);
        boolean canInteract = RequirementDocService.DOC_ROLE_COMMENT.equals(role) || canWrite;
        return toView(c, names, canWrite, canInteract, actorId);
    }

    private ReqDocCommentView toView(RequirementDocComment c, Map<String, String> names, boolean canWrite,
                                     boolean canInteract, String actorId) {
        ReqDocCommentView v = new ReqDocCommentView();
        v.setId(c.getId());
        v.setUserId(c.getUserId());
        v.setUserName(displayName(c.getUserId(), names));
        v.setContent(c.getContent());
        v.setQuoteText(c.getQuoteText());
        v.setQuoteStart(c.getQuoteStart());
        v.setQuoteEnd(c.getQuoteEnd());
        v.setParentId(c.getParentId());
        v.setCreatedAt(c.getCreatedAt());
        v.setEditedAt(c.getEditedAt());
        /* 可写成员可删任意评论；可测试成员只能删自己发表的 */
        boolean mine = canInteract && actorId != null && actorId.equals(c.getUserId());
        v.setEditable(mine);
        v.setDeletable(canWrite || mine);
        v.setResolved(c.getResolvedAt() != null);
        v.setResolvedAt(c.getResolvedAt());
        v.setResolvedBy(c.getResolvedBy());
        v.setResolvedByName(c.getResolvedBy() == null ? null : displayName(c.getResolvedBy(), names));
        v.setMentionUserIds(fromJson(c.getMentions()));
        v.setTaskId(c.getTaskId());
        v.setReactions(reactionViews(c.getReactions(), names, actorId));
        v.setAttachments(Collections.<Attachment>emptyList());
        return v;
    }

    private String displayName(String userId) {
        AppUser user = userMapper.selectById(userId);
        return user == null ? "—" : Texts.cut(user.getDisplayName(), 32);
    }

    private String displayName(String userId, Map<String, String> names) {
        if (userId == null) {
            return "—";
        }
        String name = names.get(userId);
        return name == null ? "—" : Texts.cut(name, 32);
    }

    private static String firstSentence(String content) {
        String text = Texts.trimToNull(content);
        if (text == null) {
            return "文档评论";
        }
        text = text.replaceAll("\\s+", " ").trim();
        int cut = text.length();
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (ch == '。' || ch == '！' || ch == '？' || ch == '\n' || ch == '.' || ch == '!' || ch == '?') {
                cut = i + 1;
                break;
            }
        }
        String title = text.substring(0, Math.min(cut, 60)).trim();
        return title.isEmpty() ? "文档评论" : title;
    }

    private static String toJson(List<String> ids) {
        if (ids == null || ids.isEmpty()) {
            return null;
        }
        try {
            return JSON.writeValueAsString(ids);
        } catch (Exception e) {
            return null;
        }
    }

    private static List<String> fromJson(String raw) {
        String text = Texts.trimToNull(raw);
        if (text == null) {
            return Collections.emptyList();
        }
        try {
            return JSON.readValue(text, new TypeReference<List<String>>() {});
        } catch (Exception e) {
            return Collections.emptyList();
        }
    }

    private static Map<String, List<String>> reactionMap(String raw) {
        String text = Texts.trimToNull(raw);
        Map<String, List<String>> out = new LinkedHashMap<String, List<String>>();
        if (text == null) {
            return out;
        }
        try {
            Map<String, List<String>> parsed = JSON.readValue(
                    text, new TypeReference<LinkedHashMap<String, List<String>>>() {});
            if (parsed != null) {
                for (Map.Entry<String, List<String>> e : parsed.entrySet()) {
                    if (e.getKey() != null && e.getValue() != null && !e.getValue().isEmpty()) {
                        out.put(e.getKey(), e.getValue());
                    }
                }
            }
        } catch (Exception e) {
            /* 坏数据按无回应处理，不阻塞评论列表 */
        }
        return out;
    }

    private static String toReactionJson(Map<String, List<String>> map) {
        try {
            return JSON.writeValueAsString(map);
        } catch (Exception e) {
            return null;
        }
    }

    private List<ReqDocCommentReactionView> reactionViews(String raw, Map<String, String> names, String actorId) {
        Map<String, List<String>> map = reactionMap(raw);
        List<ReqDocCommentReactionView> out = new ArrayList<ReqDocCommentReactionView>();
        for (String emoji : ALLOWED_REACTIONS) {
            List<String> users = map.get(emoji);
            if (users == null || users.isEmpty()) {
                continue;
            }
            ReqDocCommentReactionView v = new ReqDocCommentReactionView();
            v.setEmoji(emoji);
            v.setCount(users.size());
            v.setMine(actorId != null && users.contains(actorId));
            List<String> who = new ArrayList<String>(users.size());
            for (String uid : users) {
                who.add(displayName(uid, names));
            }
            v.setUserNames(who);
            out.add(v);
        }
        return out;
    }
}

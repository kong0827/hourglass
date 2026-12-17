package com.hourglass.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.Mentions;
import com.hourglass.common.Paging;
import com.hourglass.common.Texts;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.VersionCommentEditRequest;
import com.hourglass.dto.VersionCommentRequest;
import com.hourglass.dto.VersionCommentView;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.VersionComment;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.VersionCommentMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 版本评论：查看版本即可阅读；版本所属项目可写者可发表、回复、解决、删除评论。
 * 支持一层回复、@提及站内与邮件通知。评论区随版本删除一起清理。
 */
@Service
public class VersionCommentService {

    private static final Logger log = LoggerFactory.getLogger(VersionCommentService.class);
    private static final int PREVIEW_LEN = 120;
    private static final ObjectMapper JSON = new ObjectMapper();

    private final VersionCommentMapper commentMapper;
    private final ProjectVersionMapper versionMapper;
    private final ProjectVersionService versionService;
    private final UserMapper userMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final ProjectAccessService projectAccess;
    private final AuditService auditService;
    private final NotificationEventService notificationEvents;
    private final AttachmentService attachmentService;

    /** 「我发出的提及」记录：可选依赖，未注入时（旧单测）不影响评论主流程 */
    @Autowired(required = false)
    private MentionRecordService mentionRecordService;

    public VersionCommentService(VersionCommentMapper commentMapper,
                                 ProjectVersionMapper versionMapper,
                                 ProjectVersionService versionService,
                                 UserMapper userMapper,
                                 WorkspaceMemberMapper memberMapper,
                                 ProjectAccessService projectAccess,
                                 AuditService auditService,
                                 NotificationEventService notificationEvents,
                                 AttachmentService attachmentService) {
        this.commentMapper = commentMapper;
        this.versionMapper = versionMapper;
        this.versionService = versionService;
        this.userMapper = userMapper;
        this.memberMapper = memberMapper;
        this.projectAccess = projectAccess;
        this.auditService = auditService;
        this.notificationEvents = notificationEvents;
        this.attachmentService = attachmentService;
    }

    public com.hourglass.dto.PageResult<VersionCommentView> list(String workspaceId, String userId, String versionId,
                                                                 boolean unresolvedOnly, int offset, int limit) {
        requireVisibleVersion(workspaceId, userId, versionId);
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        int total = commentMapper.countTopByVersion(workspaceId, versionId, unresolvedOnly);
        List<VersionComment> tops = total <= safeOffset ? new ArrayList<VersionComment>()
                : commentMapper.selectTopByVersion(workspaceId, versionId, unresolvedOnly, safeOffset, safeLimit);
        List<String> parentIds = new ArrayList<String>();
        for (VersionComment t : tops) {
            parentIds.add(t.getId());
        }
        List<VersionComment> replies = parentIds.isEmpty() ? Collections.<VersionComment>emptyList()
                : commentMapper.selectRepliesByParents(workspaceId, versionId, parentIds);

        List<VersionComment> all = new ArrayList<VersionComment>(tops);
        all.addAll(replies);
        Map<String, String> userNames = namesOf(all);
        ProjectVersion version = versionMapper.selectById(versionId);
        boolean canWrite = projectAccess.canWrite(workspaceId, userId, version.getReqId());
        boolean canInteract = projectAccess.canInteract(workspaceId, userId, version.getReqId());

        Map<String, List<VersionCommentView>> replyMap = new HashMap<String, List<VersionCommentView>>();
        for (VersionComment r : replies) {
            List<VersionCommentView> bucket = replyMap.get(r.getParentId());
            if (bucket == null) {
                bucket = new ArrayList<VersionCommentView>();
                replyMap.put(r.getParentId(), bucket);
            }
            bucket.add(toView(r, userNames, canWrite, canInteract, userId));
        }
        List<VersionCommentView> views = new ArrayList<VersionCommentView>(tops.size());
        for (VersionComment t : tops) {
            VersionCommentView v = toView(t, userNames, canWrite, canInteract, userId);
            v.setReplies(replyMap.get(t.getId()));
            views.add(v);
        }
        fillAttachments(workspaceId, views);
        return com.hourglass.dto.PageResult.of(views, total, safeOffset, safeLimit);
    }

    public Map<String, Integer> counts(String workspaceId, String userId, String versionId) {
        requireVisibleVersion(workspaceId, userId, versionId);
        Map<String, Integer> out = new HashMap<String, Integer>();
        /* 与列表同口径：评论按顶层讨论计数，回复并入所属讨论，不单独占一条 */
        out.put("total", commentMapper.countTopByVersion(workspaceId, versionId, false));
        out.put("unresolved", commentMapper.countUnresolvedByVersion(workspaceId, versionId));
        return out;
    }

    @Transactional
    public VersionCommentView create(String userId, String workspaceId, String versionId,
                                     VersionCommentRequest req) {
        ProjectVersion version = requireVisibleVersion(workspaceId, userId, versionId);
        projectAccess.assertInteract(workspaceId, userId, version.getReqId());
        String content = Texts.trimToNull(req.getContent());
        if (content == null) {
            throw AppException.badRequest("评论内容不能为空");
        }
        String parentId = Texts.trimToNull(req.getParentId());
        VersionComment parent = null;
        if (parentId != null) {
            parent = commentMapper.selectById(parentId);
            if (parent == null || !workspaceId.equals(parent.getWorkspaceId())
                    || !versionId.equals(parent.getVersionId())) {
                throw AppException.notFound("父评论不存在：" + parentId);
            }
            if (parent.getParentId() != null) {
                throw AppException.badRequest("只支持一层回复");
            }
        }
        List<String> mentioned = mentionTargets(content, workspaceId, userId);
        VersionComment c = new VersionComment();
        c.setId(Ids.gen("VMC"));
        c.setWorkspaceId(workspaceId);
        c.setVersionId(versionId);
        c.setUserId(userId);
        c.setContent(content);
        c.setParentId(parentId);
        c.setMentions(toJson(mentioned));
        commentMapper.insert(c);

        auditService.recordCurrent(workspaceId, "comment_create", "version_comment", c.getId(), version.getName(),
                true, "在版本「" + version.getName() + "」下" + (parent == null ? "发表评论" : "回复评论"), null);

        notifyComment(version, c, parent, displayName(userId), content, mentioned, userId);
        return toView(c, workspaceId, userId, version.getReqId());
    }

    @Transactional
    public VersionCommentView edit(String userId, String workspaceId, String versionId, String commentId,
                                   VersionCommentEditRequest req) {
        ProjectVersion version = requireVisibleVersion(workspaceId, userId, versionId);
        VersionComment c = requireComment(workspaceId, versionId, commentId);
        if (userId == null || !userId.equals(c.getUserId())) {
            throw new AppException(403, "只能编辑自己发表的评论");
        }
        projectAccess.assertInteract(workspaceId, userId, version.getReqId());
        String content = Texts.trimToNull(req == null ? null : req.getContent());
        if (content == null) {
            throw AppException.badRequest("评论内容不能为空");
        }
        List<String> mentioned = mentionTargets(content, workspaceId, userId);
        LocalDateTime now = LocalDateTime.now();
        commentMapper.updateContent(workspaceId, commentId, content, toJson(mentioned), now);
        c.setContent(content);
        c.setMentions(toJson(mentioned));
        c.setEditedAt(now);
        auditService.recordCurrent(workspaceId, "comment_edit", "version_comment", commentId, version.getName(),
                true, "编辑了版本「" + version.getName() + "」下的一条评论", null);
        if (mentionRecordService != null) {
            /* 编辑不重新通知，只把「我发出的提及」快照同步到最新正文与被 @ 人 */
            mentionRecordService.recordComment(workspaceId, userId, MentionRecordService.KIND_VERSION,
                    MentionRecordService.KIND_VERSION, versionId, commentId, version.getReqId(),
                    version.getName(), "评论", content, mentioned);
        }
        return withAttachments(workspaceId, toView(c, workspaceId, userId, version.getReqId()));
    }

    @Transactional
    public VersionCommentView resolve(String userId, String workspaceId, String versionId, String commentId,
                                      boolean resolved) {
        ProjectVersion version = requireVisibleVersion(workspaceId, userId, versionId);
        projectAccess.assertWrite(workspaceId, userId, version.getReqId());
        VersionComment c = requireComment(workspaceId, versionId, commentId);
        LocalDateTime now = resolved ? LocalDateTime.now() : null;
        String by = resolved ? userId : null;
        commentMapper.updateResolve(workspaceId, commentId, now, by);
        c.setResolvedAt(now);
        c.setResolvedBy(by);
        auditService.recordCurrent(workspaceId, resolved ? "comment_resolve" : "comment_reopen",
                "version_comment", commentId, version.getName(), true,
                (resolved ? "解决" : "重新打开") + "版本「" + version.getName() + "」下的一条评论", null);
        return withAttachments(workspaceId, toView(c, workspaceId, userId, version.getReqId()));
    }

    @Transactional
    public void delete(String userId, String workspaceId, String versionId, String commentId) {
        ProjectVersion version = requireVisibleVersion(workspaceId, userId, versionId);
        VersionComment c = requireComment(workspaceId, versionId, commentId);
        if (userId.equals(c.getUserId())) {
            projectAccess.assertInteract(workspaceId, userId, version.getReqId());
        } else {
            projectAccess.assertWrite(workspaceId, userId, version.getReqId());
        }
        List<String> deletedIds = new ArrayList<String>();
        deletedIds.add(commentId);
        if (c.getParentId() == null) {
            /* 顶层评论连同回复一起删：回复上的附件也要清理，先收集 id 再删行 */
            for (VersionComment r : commentMapper.selectRepliesByParents(
                    workspaceId, versionId, Collections.singletonList(commentId))) {
                deletedIds.add(r.getId());
            }
            commentMapper.deleteByParent(workspaceId, versionId, commentId);
            commentMapper.delete(workspaceId, commentId);
        } else {
            commentMapper.delete(workspaceId, commentId);
        }
        if (mentionRecordService != null) {
            mentionRecordService.markCommentsDeleted(workspaceId, MentionRecordService.KIND_VERSION,
                    versionId, deletedIds);
        }
        attachmentService.deleteByVersionComments(workspaceId, deletedIds);
        auditService.recordCurrent(workspaceId, "comment_delete", "version_comment", commentId, version.getName(),
                true, "删除版本「" + version.getName() + "」下的一条评论", null);
    }

    public List<WorkspaceMember> mentionCandidates(String userId, String workspaceId, String versionId) {
        ProjectVersion version = requireVisibleVersion(workspaceId, userId, versionId);
        return projectAccess.filterVisibleMembers(workspaceId,
                memberMapper.selectByWorkspace(workspaceId), version.getReqId());
    }

    /** @提及候选分页：可见成员过滤后内存切片，无参数默认首页。 */
    public PageResult<WorkspaceMember> mentionCandidatesPage(String userId, String workspaceId, String versionId,
                                                             Integer offset, Integer limit) {
        return Paging.slicePage(mentionCandidates(userId, workspaceId, versionId), offset, limit);
    }

    private void notifyComment(ProjectVersion version, VersionComment c, VersionComment parent,
                               String author, String content, List<String> mentioned, String actorId) {
        String preview = author + "：" + Texts.cut(content, PREVIEW_LEN);
        /* 集级版本的宿主容器可能对接收人不可见：按覆盖项目放行，接收人可见任一覆盖项目即可送达 */
        List<String> coverage = versionService.coverageProjectIds(version.getWorkspaceId(), version);
        Set<String> skip = new HashSet<String>(mentioned);
        for (String uid : mentioned) {
            notificationEvents.notifyLinkedAsAnyRef(uid, version.getWorkspaceId(),
                    UserNotificationPreferenceService.TASK_COMMENT, NotificationEventService.MENTION_TYPE,
                    "版本「" + version.getName() + "」提到了你", preview,
                    "version", version.getId(), c.getId(), version.getReqId(), coverage);
        }
        if (mentionRecordService != null) {
            mentionRecordService.recordComment(version.getWorkspaceId(), actorId, MentionRecordService.KIND_VERSION,
                    MentionRecordService.KIND_VERSION, version.getId(), c.getId(), version.getReqId(),
                    version.getName(), "评论", content, mentioned);
        }
        if (parent != null) {
            String parentAuthor = Texts.trimToNull(parent.getUserId());
            if (parentAuthor != null && !parentAuthor.equals(actorId) && !skip.contains(parentAuthor)) {
                notificationEvents.notifyLinkedAsAny(parentAuthor, version.getWorkspaceId(),
                        UserNotificationPreferenceService.TASK_COMMENT, UserNotificationPreferenceService.TASK_COMMENT,
                        "版本「" + version.getName() + "」的评论有回复", preview,
                        "version", version.getId(), version.getReqId(), coverage);
            }
        }
    }

    private List<String> mentionTargets(String text, String workspaceId, String authorId) {
        List<WorkspaceMember> members;
        try {
            members = memberMapper.selectByWorkspace(workspaceId);
        } catch (Exception e) {
            log.warn("版本评论 @提及解析失败（不影响评论本身）：workspace={}", workspaceId, e);
            return Collections.emptyList();
        }
        Set<String> targets = new LinkedHashSet<String>(Mentions.mentionedUserIds(text, members));
        targets.remove(authorId);
        return new ArrayList<String>(targets);
    }

    private ProjectVersion requireVisibleVersion(String workspaceId, String userId, String versionId) {
        ProjectVersion version = versionMapper.selectById(versionId);
        if (version == null || !workspaceId.equals(version.getWorkspaceId())) {
            throw AppException.notFound("版本不存在：" + versionId);
        }
        versionService.assertViewVersion(workspaceId, userId, version);
        return version;
    }

    private VersionComment requireComment(String workspaceId, String versionId, String commentId) {
        VersionComment c = commentMapper.selectById(commentId);
        if (c == null || !workspaceId.equals(c.getWorkspaceId()) || !versionId.equals(c.getVersionId())) {
            throw AppException.notFound("评论不存在：" + commentId);
        }
        return c;
    }

    /** 顶层与回复一次批量取附件，避免逐条评论查询 */
    private void fillAttachments(String workspaceId, List<VersionCommentView> views) {
        if (views == null || views.isEmpty()) {
            return;
        }
        List<VersionCommentView> flat = new ArrayList<VersionCommentView>();
        List<String> ids = new ArrayList<String>();
        for (VersionCommentView v : views) {
            flat.add(v);
            ids.add(v.getId());
            if (v.getReplies() != null) {
                flat.addAll(v.getReplies());
                for (VersionCommentView r : v.getReplies()) {
                    ids.add(r.getId());
                }
            }
        }
        Map<String, List<com.hourglass.entity.Attachment>> byComment =
                new HashMap<String, List<com.hourglass.entity.Attachment>>();
        for (com.hourglass.entity.Attachment a : attachmentService.versionCommentsAttachments(workspaceId, ids)) {
            List<com.hourglass.entity.Attachment> bucket = byComment.get(a.getTargetId());
            if (bucket == null) {
                bucket = new ArrayList<com.hourglass.entity.Attachment>();
                byComment.put(a.getTargetId(), bucket);
            }
            bucket.add(a);
        }
        for (VersionCommentView v : flat) {
            List<com.hourglass.entity.Attachment> list = byComment.get(v.getId());
            v.setAttachments(list == null
                    ? Collections.<com.hourglass.entity.Attachment>emptyList() : list);
        }
    }

    private VersionCommentView withAttachments(String workspaceId, VersionCommentView view) {
        view.setAttachments(attachmentService.versionCommentsAttachments(workspaceId,
                Collections.singletonList(view.getId())));
        return view;
    }

    private Map<String, String> namesOf(List<VersionComment> rows) {
        Set<String> userIds = new LinkedHashSet<String>();
        for (VersionComment row : rows) {
            if (row.getUserId() != null) {
                userIds.add(row.getUserId());
            }
            if (row.getResolvedBy() != null) {
                userIds.add(row.getResolvedBy());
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

    private VersionCommentView toView(VersionComment c, String workspaceId, String actorId, String reqId) {
        Map<String, String> names = namesOf(Collections.singletonList(c));
        return toView(c, names,
                projectAccess.canWrite(workspaceId, actorId, reqId),
                projectAccess.canInteract(workspaceId, actorId, reqId), actorId);
    }

    private VersionCommentView toView(VersionComment c, Map<String, String> names, boolean canWrite,
                                      boolean canInteract, String actorId) {
        VersionCommentView v = new VersionCommentView();
        v.setId(c.getId());
        v.setUserId(c.getUserId());
        v.setUserName(displayName(c.getUserId(), names));
        v.setContent(c.getContent());
        v.setParentId(c.getParentId());
        v.setCreatedAt(c.getCreatedAt());
        v.setEditedAt(c.getEditedAt());
        /* 可写成员可删任意评论；可互动成员只能删自己发表的 */
        boolean mine = canInteract && actorId != null && actorId.equals(c.getUserId());
        v.setEditable(mine);
        v.setDeletable(canWrite || mine);
        v.setResolved(c.getResolvedAt() != null);
        v.setResolvedAt(c.getResolvedAt());
        v.setResolvedBy(c.getResolvedBy());
        v.setResolvedByName(c.getResolvedBy() == null ? null : displayName(c.getResolvedBy(), names));
        v.setMentionUserIds(fromJson(c.getMentions()));
        /* 附件在提交后单独上传；列表查询时批量填充，单条返回先给空数组 */
        v.setAttachments(Collections.<com.hourglass.entity.Attachment>emptyList());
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
}

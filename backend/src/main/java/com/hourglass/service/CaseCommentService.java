package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Mentions;
import com.hourglass.common.Paging;
import com.hourglass.common.Texts;
import com.hourglass.dto.PageResult;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.CaseComment;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.CaseCommentMapper;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * 用例评论 / @ 协作。
 * 用例评审意见与执行讨论都在这里，和用例变更记录（audit）分开：
 * 变更记录记「改了什么」，评论记「人说了什么」。用例删除时讨论随之清理。
 */
@Service
public class CaseCommentService {

    private static final Logger log = LoggerFactory.getLogger(CaseCommentService.class);
    public static final int MAX_LEN = 2000;
    private static final int PREVIEW_LEN = 160;

    private final CaseCommentMapper commentMapper;
    private final TestCaseMapper caseMapper;
    private final UserMapper userMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final ProjectAccessService projectAccess;
    private final NotificationEventService notificationEvents;
    private final AuditService auditService;

    /** 「我发出的提及」记录：可选依赖，未注入时（旧单测）不影响评论主流程 */
    @Autowired(required = false)
    private MentionRecordService mentionRecordService;

    public CaseCommentService(CaseCommentMapper commentMapper, TestCaseMapper caseMapper,
                              UserMapper userMapper, WorkspaceMemberMapper memberMapper,
                              ProjectAccessService projectAccess,
                              NotificationEventService notificationEvents,
                              AuditService auditService) {
        this.commentMapper = commentMapper;
        this.caseMapper = caseMapper;
        this.userMapper = userMapper;
        this.memberMapper = memberMapper;
        this.projectAccess = projectAccess;
        this.notificationEvents = notificationEvents;
        this.auditService = auditService;
    }

    public com.hourglass.dto.PageResult<CaseComment> list(
            String workspaceId, String userId, String caseId, int offset, int limit) {
        TestCase c = requireVisibleCase(workspaceId, userId, caseId);
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        int total = commentMapper.countByCaseId(workspaceId, c.getId());
        List<CaseComment> items = total <= safeOffset ? new ArrayList<CaseComment>()
                : commentMapper.selectByCaseId(workspaceId, c.getId(), safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    @Transactional
    public CaseComment create(String userId, String workspaceId, String caseId, String content,
                              List<String> structuredMentionIds) {
        TestCase c = requireInteractableCase(workspaceId, userId, caseId);
        String text = Texts.trimToNull(content);
        if (text == null) {
            throw AppException.badRequest("评论内容不能为空");
        }
        AppUser u = userMapper.selectById(userId);
        String author = (u == null || Texts.trimToNull(u.getDisplayName()) == null) ? "未知" : u.getDisplayName();

        CaseComment comment = new CaseComment();
        comment.setCaseId(c.getId());
        comment.setWorkspaceId(workspaceId);
        comment.setAuthorId(userId);
        comment.setAuthorName(author);
        comment.setContent(Texts.cut(text, MAX_LEN));
        comment.setCreatedAt(LocalDateTime.now());
        commentMapper.insert(comment);
        comment.setCurrentAuthorName(author);

        auditService.recordCurrent(workspaceId, "comment_create", "test_case", c.getId(), c.getTitle(), true,
                author + " 在用例「" + c.getTitle() + "」下发表评论", null);

        String preview = author + "：" + Texts.cut(text, PREVIEW_LEN);
        List<String> mentioned = mentionTargets(text, structuredMentionIds, workspaceId, userId);
        String subId = comment.getId() == null ? null : String.valueOf(comment.getId());
        Set<String> skip = new HashSet<String>(mentioned);
        for (String mentionedUserId : mentioned) {
            notificationEvents.notifyLinkedRef(mentionedUserId, workspaceId,
                    UserNotificationPreferenceService.TASK_COMMENT,
                    "用例「" + c.getTitle() + "」提到了你", preview, "case", c.getId(), subId, c.getReqId());
        }
        if (mentionRecordService != null && subId != null) {
            mentionRecordService.recordComment(workspaceId, userId, MentionRecordService.KIND_CASE,
                    MentionRecordService.KIND_CASE, c.getId(), subId, c.getReqId(), c.getTitle(),
                    "评论", comment.getContent(), mentioned);
        }
        String creator = Texts.trimToNull(c.getCreatedByUserId());
        if (creator != null && !creator.equals(userId) && !skip.contains(creator)) {
            notificationEvents.notifyLinked(creator, workspaceId,
                    UserNotificationPreferenceService.TASK_COMMENT,
                    "用例「" + c.getTitle() + "」有新评论", preview, "case", c.getId(), c.getReqId());
        }
        return comment;
    }

    /** @提及候选：只返回对该用例所在项目可见的空间成员 */
    public List<WorkspaceMember> mentionCandidates(String userId, String workspaceId, String caseId) {
        TestCase c = requireVisibleCase(workspaceId, userId, caseId);
        return projectAccess.filterVisibleMembers(workspaceId,
                memberMapper.selectByWorkspace(workspaceId), c.getReqId());
    }

    /** @提及候选分页：可见成员过滤后内存切片，无参数默认首页。 */
    public PageResult<WorkspaceMember> mentionCandidatesPage(String userId, String workspaceId, String caseId,
                                                             Integer offset, Integer limit) {
        return Paging.slicePage(mentionCandidates(userId, workspaceId, caseId), offset, limit);
    }

    @Transactional
    public void delete(String userId, String workspaceId, Long id) {
        CaseComment comment = commentMapper.selectById(id);
        if (comment == null || !workspaceId.equals(comment.getWorkspaceId())) {
            throw AppException.notFound("评论不存在：" + id);
        }
        if (!userId.equals(comment.getAuthorId())) {
            throw new AppException(403, "只能删除自己的评论");
        }
        TestCase c = caseMapper.selectById(comment.getCaseId());
        if (c != null) {
            projectAccess.assertView(workspaceId, userId, c.getReqId());
        }
        commentMapper.deleteById(id);
        if (mentionRecordService != null) {
            mentionRecordService.markCommentsDeleted(workspaceId, MentionRecordService.KIND_CASE,
                    comment.getCaseId(), Collections.singletonList(String.valueOf(id)));
        }
        if (c != null) {
            auditService.recordCurrent(workspaceId, "comment_delete", "test_case", c.getId(), c.getTitle(), true,
                    "删除用例「" + c.getTitle() + "」下的一条评论", null);
        }
    }

    private TestCase requireVisibleCase(String workspaceId, String userId, String caseId) {
        TestCase c = caseMapper.selectById(caseId);
        if (c == null || !workspaceId.equals(c.getWorkspaceId())) {
            throw AppException.notFound("用例不存在：" + caseId);
        }
        /* 与用例详情同口径：参与、维护用例或执行用例的成员都能读讨论 */
        projectAccess.assertAnyCapability(workspaceId, userId, c.getReqId(),
                AccessPolicyService.CAP_EDIT_WORKITEM, AccessPolicyService.CAP_MANAGE_CASE,
                AccessPolicyService.CAP_EXECUTE_CASE);
        return c;
    }

    private TestCase requireInteractableCase(String workspaceId, String userId, String caseId) {
        TestCase c = caseMapper.selectById(caseId);
        if (c == null || !workspaceId.equals(c.getWorkspaceId())) {
            throw AppException.notFound("用例不存在：" + caseId);
        }
        projectAccess.assertInteract(workspaceId, userId, c.getReqId());
        return c;
    }

    /**
     * 正文 @名字 与前端选中的成员合并去重；结构化 ID 只接受空间成员，
     * 这样重名成员也能精确通知，同时避免伪造 ID 跨空间打扰他人。
     */
    private List<String> mentionTargets(String text, List<String> structuredIds,
                                        String workspaceId, String authorId) {
        List<WorkspaceMember> members;
        try {
            members = memberMapper.selectByWorkspace(workspaceId);
        } catch (Exception e) {
            log.warn("用例评论 @提及解析失败（不影响评论本身）：workspace={}", workspaceId, e);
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
}

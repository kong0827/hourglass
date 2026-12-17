package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Paging;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReminderAnchor;
import com.hourglass.dto.ReminderOptionView;
import com.hourglass.dto.ReqDocView;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.RequirementDocComment;
import com.hourglass.mapper.RequirementDocCommentMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.UserMapper;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/** 文档：收件人范围 = 项目可见 + 文档级可见范围（空间级文档也要过文档级判定）。 */
@Component
public class DocReminderTargetProvider implements ReminderTargetProvider {

    private static final int MAX_OPTIONS = 20;

    private final RequirementDocMapper docMapper;
    private final RequirementMapper requirementMapper;
    private final RequirementDocCommentMapper docCommentMapper;
    private final UserMapper userMapper;
    private final ProjectAccessService projectAccess;
    private final RequirementDocService docService;

    public DocReminderTargetProvider(RequirementDocMapper docMapper, RequirementMapper requirementMapper,
                                     RequirementDocCommentMapper docCommentMapper, UserMapper userMapper,
                                     ProjectAccessService projectAccess, RequirementDocService docService) {
        this.docMapper = docMapper;
        this.requirementMapper = requirementMapper;
        this.docCommentMapper = docCommentMapper;
        this.userMapper = userMapper;
        this.projectAccess = projectAccess;
        this.docService = docService;
    }

    @Override
    public String type() {
        return ReminderService.TYPE_DOC;
    }

    @Override
    public String label() {
        return "文档";
    }

    @Override
    public ReminderService.Target resolve(String workspaceId, String objectId) {
        RequirementDoc doc = docMapper.selectById(objectId);
        if (doc == null || !workspaceId.equals(doc.getWorkspaceId())) {
            return null;
        }
        return new ReminderService.Target(objectId, doc.getTitle(), doc.getReqId());
    }

    @Override
    public boolean canView(String workspaceId, String userId, ReminderService.Target target) {
        if (target == null) {
            return false;
        }
        RequirementDoc doc = docMapper.selectById(target.getId());
        if (doc == null) {
            return false;
        }
        Requirement project = doc.getReqId() == null ? null : requirementMapper.selectById(doc.getReqId());
        if (!projectAccess.canViewDocProject(workspaceId, userId, project)) {
            return false;
        }
        boolean member = RequirementDocService.VIS_MEMBERS.equals(doc.getVisibility())
                && docMapper.countVisibilityMember(doc.getId(), userId) > 0;
        return RequirementDocService.canSeeDoc(doc.getVisibility(), doc.getOwnerUserId(), doc.getPublishedAt(),
                userId, projectAccess.roleOf(workspaceId, userId), member);
    }

    /** 文档支持：文档评论、正文选中文字、阅读模式表格单元格（{表序号}!{A1}）。 */
    @Override
    public ReminderAnchor normalizeAnchor(String workspaceId, String userId, String objectId, ReminderAnchor input) {
        String kind = ReminderAnchors.kindOf(input);
        if (ReminderAnchor.KIND_COMMENT.equals(kind)) {
            RequirementDocComment comment = findComment(workspaceId, objectId, input.getRef());
            if (comment == null) {
                throw AppException.badRequest("评论不属于该对象");
            }
            return ReminderAnchors.commentAnchor(comment.getId(), comment.getContent(),
                    "文档评论", displayName(comment.getUserId()), comment.getCreatedAt());
        }
        if (ReminderAnchor.KIND_TEXT.equals(kind)) {
            return ReminderAnchors.textAnchor(input, "文档正文");
        }
        if (ReminderAnchor.KIND_CELL.equals(kind)) {
            return ReminderAnchors.cellAnchor(input);
        }
        return ReminderAnchors.unsupported(kind);
    }

    @Override
    public boolean anchorAlive(String workspaceId, String objectId, ReminderAnchor anchor) {
        if (!ReminderAnchors.isComment(anchor)) {
            return true;
        }
        return findComment(workspaceId, objectId, anchor.getRef()) != null;
    }

    private RequirementDocComment findComment(String workspaceId, String docId, String rawId) {
        String id = rawId == null ? null : rawId.trim();
        if (id == null || id.isEmpty() || id.length() > 32) {
            return null;
        }
        RequirementDocComment comment = docCommentMapper.selectById(id);
        if (comment == null || !workspaceId.equals(comment.getWorkspaceId())
                || !docId.equals(comment.getDocId())) {
            return null;
        }
        return comment;
    }

    private String displayName(String userId) {
        if (userId == null) {
            return null;
        }
        try {
            AppUser user = userMapper.selectById(userId);
            return user == null ? null : user.getDisplayName();
        } catch (RuntimeException e) {
            return null;
        }
    }

    @Override
    public List<ReminderOptionView> search(String workspaceId, String userId, String keyword) {
        List<ReminderOptionView> out = new ArrayList<ReminderOptionView>();
        List<ReqDocView> docs;
        try {
            docs = docService.list(workspaceId, userId, keyword);
        } catch (AppException e) {
            return out;
        }
        if (docs != null) {
            for (ReqDocView doc : docs.subList(0, Math.min(docs.size(), MAX_OPTIONS))) {
                out.add(new ReminderOptionView(doc.getId(), doc.getTitle()));
            }
        }
        return out;
    }

    @Override
    public PageResult<ReminderOptionView> searchPage(String workspaceId, String userId, String keyword,
                                                     Integer offset, Integer limit) {
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        List<ReminderOptionView> out = new ArrayList<ReminderOptionView>();
        int total;
        try {
            PageResult<ReqDocView> page = docService.page(workspaceId, userId, keyword, off, lim);
            if (page != null && page.getItems() != null) {
                for (ReqDocView doc : page.getItems()) {
                    out.add(new ReminderOptionView(doc.getId(), doc.getTitle()));
                }
            }
            total = page == null ? 0 : page.getTotal();
        } catch (AppException e) {
            return PageResult.of(new ArrayList<ReminderOptionView>(), 0, off, lim);
        }
        return PageResult.of(out, total, off, lim);
    }
}

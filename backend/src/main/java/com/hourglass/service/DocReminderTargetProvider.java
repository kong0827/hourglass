package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Paging;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReminderOptionView;
import com.hourglass.dto.ReqDocView;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/** 文档：收件人范围 = 项目可见 + 文档级可见范围（空间级文档也要过文档级判定）。 */
@Component
public class DocReminderTargetProvider implements ReminderTargetProvider {

    private static final int MAX_OPTIONS = 20;

    private final RequirementDocMapper docMapper;
    private final RequirementMapper requirementMapper;
    private final ProjectAccessService projectAccess;
    private final RequirementDocService docService;

    public DocReminderTargetProvider(RequirementDocMapper docMapper, RequirementMapper requirementMapper,
                                     ProjectAccessService projectAccess, RequirementDocService docService) {
        this.docMapper = docMapper;
        this.requirementMapper = requirementMapper;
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

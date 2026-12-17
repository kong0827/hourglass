package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Paging;
import com.hourglass.dto.DemandPage;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.DemandQuery;
import com.hourglass.dto.ReminderAnchor;
import com.hourglass.dto.ReminderOptionView;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DemandComment;
import com.hourglass.mapper.DemandCommentMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.UserMapper;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/** 需求：收件人范围 = 能查看该需求所属项目的空间成员。 */
@Component
public class DemandReminderTargetProvider implements ReminderTargetProvider {

    private static final int MAX_OPTIONS = 20;

    private final DemandMapper demandMapper;
    private final DemandCommentMapper demandCommentMapper;
    private final UserMapper userMapper;
    private final ProjectAccessService projectAccess;
    private final DemandService demandService;

    public DemandReminderTargetProvider(DemandMapper demandMapper, DemandCommentMapper demandCommentMapper,
                                        UserMapper userMapper, ProjectAccessService projectAccess,
                                        DemandService demandService) {
        this.demandMapper = demandMapper;
        this.demandCommentMapper = demandCommentMapper;
        this.userMapper = userMapper;
        this.projectAccess = projectAccess;
        this.demandService = demandService;
    }

    @Override
    public String type() {
        return ReminderService.TYPE_DEMAND;
    }

    @Override
    public String label() {
        return "需求";
    }

    @Override
    public ReminderService.Target resolve(String workspaceId, String objectId) {
        Demand demand = demandMapper.selectById(objectId);
        if (demand == null || !workspaceId.equals(demand.getWorkspaceId())) {
            return null;
        }
        boolean done = "done".equals(demand.getStatus()) || "closed".equals(demand.getStatus());
        return new ReminderService.Target(objectId, demand.getTitle(), demand.getReqId(),
                demand.getPlannedEnd(), demand.getExpectDate(), done);
    }

    @Override
    public boolean canView(String workspaceId, String userId, ReminderService.Target target) {
        return target != null && projectAccess.canView(workspaceId, userId, target.getReqId());
    }

    /** 需求支持：评论（精确到那条评论）与需求描述选中文字；不支持表格单元格。 */
    @Override
    public ReminderAnchor normalizeAnchor(String workspaceId, String userId, String objectId, ReminderAnchor input) {
        String kind = ReminderAnchors.kindOf(input);
        if (ReminderAnchor.KIND_COMMENT.equals(kind)) {
            DemandComment comment = findComment(workspaceId, objectId, input.getRef());
            if (comment == null) {
                throw AppException.badRequest("评论不属于该对象");
            }
            return ReminderAnchors.commentAnchor(comment.getId(), comment.getContent(),
                    "评论", displayName(comment.getUserId()), comment.getCreatedAt());
        }
        if (ReminderAnchor.KIND_TEXT.equals(kind)) {
            return ReminderAnchors.textAnchor(input, "需求描述");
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

    private DemandComment findComment(String workspaceId, String demandId, String rawId) {
        String id = rawId == null ? null : rawId.trim();
        if (id == null || id.isEmpty() || id.length() > 32) {
            return null;
        }
        DemandComment comment = demandCommentMapper.selectById(id);
        if (comment == null || !workspaceId.equals(comment.getWorkspaceId())
                || !demandId.equals(comment.getDemandId())) {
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
        DemandQuery dq = new DemandQuery();
        dq.setQ(keyword);
        dq.setOffset(0);
        dq.setLimit(MAX_OPTIONS);
        DemandPage page = demandService.page(workspaceId, userId, dq);
        if (page != null && page.getItems() != null) {
            for (Demand d : page.getItems()) {
                out.add(new ReminderOptionView(d.getId(), d.getTitle()));
            }
        }
        return out;
    }

    @Override
    public PageResult<ReminderOptionView> searchPage(String workspaceId, String userId, String keyword,
                                                     Integer offset, Integer limit) {
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        DemandQuery dq = new DemandQuery();
        dq.setQ(keyword);
        dq.setOffset(off);
        dq.setLimit(lim);
        DemandPage page = demandService.page(workspaceId, userId, dq);
        List<ReminderOptionView> out = new ArrayList<ReminderOptionView>();
        if (page != null && page.getItems() != null) {
            for (Demand d : page.getItems()) {
                out.add(new ReminderOptionView(d.getId(), d.getTitle()));
            }
        }
        int total = page == null ? 0 : page.getTotal();
        return PageResult.of(out, total, off, lim);
    }
}

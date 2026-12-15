package com.hourglass.service;

import com.hourglass.common.Paging;
import com.hourglass.dto.DemandPage;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.DemandQuery;
import com.hourglass.dto.ReminderOptionView;
import com.hourglass.entity.Demand;
import com.hourglass.mapper.DemandMapper;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/** 需求：收件人范围 = 能查看该需求所属项目的空间成员。 */
@Component
public class DemandReminderTargetProvider implements ReminderTargetProvider {

    private static final int MAX_OPTIONS = 20;

    private final DemandMapper demandMapper;
    private final ProjectAccessService projectAccess;
    private final DemandService demandService;

    public DemandReminderTargetProvider(DemandMapper demandMapper, ProjectAccessService projectAccess,
                                        DemandService demandService) {
        this.demandMapper = demandMapper;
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

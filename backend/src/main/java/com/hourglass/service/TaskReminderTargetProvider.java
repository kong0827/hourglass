package com.hourglass.service;

import com.hourglass.common.Consts;
import com.hourglass.common.Paging;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.BoardQuery;
import com.hourglass.dto.ReminderOptionView;
import com.hourglass.dto.TaskListResponse;
import com.hourglass.entity.Task;
import com.hourglass.mapper.TaskMapper;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/** 工作项：收件人范围 = 能查看该工作项所属项目的空间成员。 */
@Component
public class TaskReminderTargetProvider implements ReminderTargetProvider {

    private static final int MAX_OPTIONS = 20;

    private final TaskMapper taskMapper;
    private final ProjectAccessService projectAccess;
    private final TaskQueryService taskQueryService;

    public TaskReminderTargetProvider(TaskMapper taskMapper, ProjectAccessService projectAccess,
                                      TaskQueryService taskQueryService) {
        this.taskMapper = taskMapper;
        this.projectAccess = projectAccess;
        this.taskQueryService = taskQueryService;
    }

    @Override
    public String type() {
        return ReminderService.TYPE_TASK;
    }

    @Override
    public String label() {
        return "工作项";
    }

    @Override
    public ReminderService.Target resolve(String workspaceId, String objectId) {
        Task task = taskMapper.selectById(objectId);
        if (task == null || task.getDeletedAt() != null || !workspaceId.equals(task.getWorkspaceId())) {
            return null;
        }
        return new ReminderService.Target(objectId, task.getTitle(), task.getReqId(),
                task.getDueDate(), null, Consts.COL_DONE.equals(task.getBoardColumn()));
    }

    @Override
    public boolean canView(String workspaceId, String userId, ReminderService.Target target) {
        return target != null && projectAccess.canView(workspaceId, userId, target.getReqId());
    }

    @Override
    public List<ReminderOptionView> search(String workspaceId, String userId, String keyword) {
        List<ReminderOptionView> out = new ArrayList<ReminderOptionView>();
        BoardQuery bq = new BoardQuery();
        bq.setQ(keyword);
        TaskListResponse resp = taskQueryService.list(workspaceId, userId, bq, "updated",
                0, MAX_OPTIONS, true);
        if (resp != null && resp.getItems() != null) {
            for (Task t : resp.getItems()) {
                if (t.getDeletedAt() == null) {
                    out.add(new ReminderOptionView(t.getId(), t.getTitle()));
                }
            }
        }
        return out;
    }

    @Override
    public PageResult<ReminderOptionView> searchPage(String workspaceId, String userId, String keyword,
                                                     Integer offset, Integer limit) {
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        BoardQuery bq = new BoardQuery();
        bq.setQ(keyword);
        TaskListResponse resp = taskQueryService.list(workspaceId, userId, bq, "updated", off, lim, true);
        List<ReminderOptionView> out = new ArrayList<ReminderOptionView>();
        if (resp != null && resp.getItems() != null) {
            for (Task t : resp.getItems()) {
                if (t.getDeletedAt() == null) {
                    out.add(new ReminderOptionView(t.getId(), t.getTitle()));
                }
            }
        }
        int total = resp == null ? 0 : resp.getTotal();
        return PageResult.of(out, total, off, lim);
    }
}

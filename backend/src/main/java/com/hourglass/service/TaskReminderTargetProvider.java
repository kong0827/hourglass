package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Consts;
import com.hourglass.common.Paging;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.BoardQuery;
import com.hourglass.dto.ReminderAnchor;
import com.hourglass.dto.ReminderOptionView;
import com.hourglass.dto.TaskListResponse;
import com.hourglass.entity.Task;
import com.hourglass.entity.TaskComment;
import com.hourglass.mapper.TaskCommentMapper;
import com.hourglass.mapper.TaskMapper;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/** 工作项：收件人范围 = 能查看该工作项所属项目的空间成员。 */
@Component
public class TaskReminderTargetProvider implements ReminderTargetProvider {

    private static final int MAX_OPTIONS = 20;

    private final TaskMapper taskMapper;
    private final TaskCommentMapper taskCommentMapper;
    private final ProjectAccessService projectAccess;
    private final TaskQueryService taskQueryService;

    public TaskReminderTargetProvider(TaskMapper taskMapper, TaskCommentMapper taskCommentMapper,
                                      ProjectAccessService projectAccess, TaskQueryService taskQueryService) {
        this.taskMapper = taskMapper;
        this.taskCommentMapper = taskCommentMapper;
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

    /** 工作项支持：评论（精确到那条评论）与描述选中文字；不支持表格单元格。 */
    @Override
    public ReminderAnchor normalizeAnchor(String workspaceId, String userId, String objectId, ReminderAnchor input) {
        String kind = ReminderAnchors.kindOf(input);
        if (ReminderAnchor.KIND_COMMENT.equals(kind)) {
            TaskComment comment = findComment(workspaceId, objectId, input.getRef());
            if (comment == null) {
                throw AppException.badRequest("评论不属于该对象");
            }
            String author = comment.getAuthorName();
            return ReminderAnchors.commentAnchor(String.valueOf(comment.getId()), comment.getContent(),
                    "评论", author, comment.getCreatedAt());
        }
        if (ReminderAnchor.KIND_TEXT.equals(kind)) {
            return ReminderAnchors.textAnchor(input, "描述");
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

    private TaskComment findComment(String workspaceId, String taskId, String rawId) {
        String text = rawId == null ? null : rawId.trim();
        if (text == null || text.isEmpty() || text.length() > 19) {
            return null;
        }
        Long id;
        try {
            id = Long.valueOf(text);
        } catch (NumberFormatException e) {
            return null;
        }
        TaskComment comment = taskCommentMapper.selectById(id);
        if (comment == null || !workspaceId.equals(comment.getWorkspaceId())
                || !taskId.equals(comment.getTaskId())) {
            return null;
        }
        return comment;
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

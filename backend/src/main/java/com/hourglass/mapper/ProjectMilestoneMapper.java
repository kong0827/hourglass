package com.hourglass.mapper;

import com.hourglass.dto.MilestoneTaskLink;
import com.hourglass.entity.ProjectMilestone;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

@Mapper
public interface ProjectMilestoneMapper {

    List<ProjectMilestone> selectByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int countByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    List<ProjectMilestone> selectByReqPage(@Param("workspaceId") String workspaceId,
                                           @Param("reqId") String reqId,
                                           @Param("offset") int offset,
                                           @Param("limit") int limit);

    /**
     * 组合路线图：整空间未取消、未人工达成的里程碑，按目标日截断到 to。
     * 版本型里程碑在所属版本已发布/关闭/取消后不再出现在路线图里。
     */
    List<ProjectMilestone> selectUpcomingForRoadmap(@Param("workspaceId") String workspaceId,
                                                    @Param("to") LocalDate to);

    ProjectMilestone selectById(@Param("workspaceId") String workspaceId, @Param("id") String id);

    ProjectMilestone selectByIdForUpdate(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 提醒扫描候选：未取消、目标日不晚于 to，达成状态由服务层推导 */
    List<ProjectMilestone> selectReminderCandidates(@Param("workspaceId") String workspaceId,
                                                    @Param("to") LocalDate to);

    int insertReminderIgnore(@Param("workspaceId") String workspaceId,
                             @Param("milestoneId") String milestoneId,
                             @Param("userId") String userId,
                             @Param("slot") String slot,
                             @Param("targetDate") LocalDate targetDate);

    int deleteReminder(@Param("workspaceId") String workspaceId,
                       @Param("milestoneId") String milestoneId,
                       @Param("userId") String userId,
                       @Param("slot") String slot,
                       @Param("targetDate") LocalDate targetDate);

    int deleteRemindersByMilestone(@Param("workspaceId") String workspaceId,
                                   @Param("milestoneId") String milestoneId);

    int deleteRemindersByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int deleteRemindersByWorkspace(@Param("workspaceId") String workspaceId);

    int countByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    int insert(ProjectMilestone milestone);

    int updateMeta(@Param("workspaceId") String workspaceId, @Param("id") String id,
                   @Param("name") String name, @Param("ownerUserId") String ownerUserId,
                   @Param("keyMilestone") Boolean keyMilestone, @Param("note") String note,
                   @Param("revision") Long revision);

    int reschedule(@Param("workspaceId") String workspaceId, @Param("id") String id,
                   @Param("targetDate") LocalDate targetDate, @Param("revision") Long revision);

    int cancel(@Param("workspaceId") String workspaceId, @Param("id") String id,
               @Param("reason") String reason, @Param("revision") Long revision);

    int achieveManual(@Param("workspaceId") String workspaceId, @Param("id") String id,
                      @Param("note") String note, @Param("userId") String userId,
                      @Param("revision") Long revision);

    int revokeManual(@Param("workspaceId") String workspaceId, @Param("id") String id,
                     @Param("revision") Long revision);

    List<MilestoneTaskLink> selectTaskLinksByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int insertTasks(@Param("workspaceId") String workspaceId, @Param("milestoneId") String milestoneId,
                    @Param("taskIds") List<String> taskIds);

    int deleteTasks(@Param("workspaceId") String workspaceId, @Param("milestoneId") String milestoneId);

    int verifyTasks(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                    @Param("taskIds") List<String> taskIds);

    int insertLog(@Param("workspaceId") String workspaceId, @Param("milestoneId") String milestoneId,
                  @Param("action") String action, @Param("detail") String detail,
                  @Param("operatorUserId") String operatorUserId);

    List<Map<String, Object>> selectLogs(@Param("workspaceId") String workspaceId,
                                         @Param("milestoneId") String milestoneId);

    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);

    int deleteTaskLinksByTaskIds(@Param("workspaceId") String workspaceId, @Param("taskIds") List<String> taskIds);

    int deleteTaskLinksByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int deleteTaskLinksByWorkspace(@Param("workspaceId") String workspaceId);

    int deleteLogsByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int deleteLogsByWorkspace(@Param("workspaceId") String workspaceId);
}

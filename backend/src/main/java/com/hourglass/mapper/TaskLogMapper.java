package com.hourglass.mapper;

import com.hourglass.dto.TaskBlockedAt;
import com.hourglass.entity.TaskLog;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface TaskLogMapper {

    int insert(TaskLog log);

    /** 查询/删除一律带空间条件：任务 ID 跨空间复用时防止误读误删 */
    List<TaskLog> selectByTaskId(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId,
                                 @Param("offset") int offset, @Param("limit") int limit);

    int countByTaskId(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);

    /** 一批任务最近一次「标记为被阻塞」的时间；没有日志的阻塞任务不返回。 */
    List<TaskBlockedAt> selectLastBlockedAt(@Param("workspaceId") String workspaceId,
                                            @Param("taskIds") List<String> taskIds);

    /** 空间内阻塞 / 解除阻塞事件（按 id 升序），用于还原 7 天前的阻塞状态做环比。 */
    List<TaskLog> selectBlockedEvents(@Param("workspaceId") String workspaceId);

    /** 该任务最近一次“移入已完成列”之前所在的列；没有结构化日志时返回 null */
    String selectLastDoneFromColumn(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);

    /** 缺陷重开次数：关闭后回到非完成列的移动次数，按任务聚合（缺陷度量用） */
    List<com.hourglass.dto.TaskReopenCount> selectBugReopenCounts(@Param("workspaceId") String workspaceId,
                                                                  @Param("reqIds") List<String> reqIds);

    /**
     * 空间级活动流（O-9）：倒序取 limit 条。
     * viewerId 非空时过滤隐藏项目；includeConfig 为 false 时连配置类哨兵事件（task_id = CFG）一并隐藏，
     * 避免成员从审计文案看到自己无权访问的项目名或成员变更。
     */
    List<TaskLog> selectByWorkspace(@Param("workspaceId") String workspaceId,
                                    @Param("viewerId") String viewerId,
                                    @Param("includeConfig") boolean includeConfig,
                                    @Param("offset") int offset, @Param("limit") int limit);

    int countByWorkspace(@Param("workspaceId") String workspaceId,
                         @Param("viewerId") String viewerId,
                         @Param("includeConfig") boolean includeConfig);

    /**
     * 某个时间段内"有活动"的任务 ID（去重）。
     * 周回顾看历史周期时用它判断"那一周确实碰过哪些任务" —— 没有状态快照，
     * 只能靠日志近似还原，否则切到上周会把本周才开工的任务也列进去。
     */
    List<String> selectActiveTaskIds(@Param("workspaceId") String workspaceId,
                                     @Param("from") java.time.LocalDate from,
                                     @Param("to") java.time.LocalDate to);

    int deleteByTaskIds(@Param("workspaceId") String workspaceId, @Param("taskIds") List<String> taskIds);

    /** 删除项目时给仍挂在该项目下的任务（含回收站）批量补「解除关联」时间线，一条 INSERT ... SELECT */
    int insertUnlinkReqLogs(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                            @Param("actorId") String actorId, @Param("detail") String detail);

    /** 级联修改任务字段（删列/模块/需求/文档/分支）后批量补时间线；调用方负责分片 */
    int insertBatch(@Param("workspaceId") String workspaceId, @Param("taskIds") List<String> taskIds,
                    @Param("actorId") String actorId, @Param("action") String action,
                    @Param("detail") String detail);

    int deleteAllByWorkspace(@Param("workspaceId") String workspaceId);
}

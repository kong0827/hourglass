package com.hourglass.mapper;

import com.hourglass.dto.PlanVersionRow;
import com.hourglass.dto.ReleasePlanOptionRow;
import com.hourglass.dto.TaskVersionBinding;
import com.hourglass.entity.Demand;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Task;
import com.hourglass.entity.VersionRelease;
import com.hourglass.entity.VersionReleaseItem;
import com.hourglass.entity.VersionReleasePlan;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

@Mapper
public interface ReleaseMapper {
    String lockProject(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    Task selectTaskForUpdate(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);
    List<Task> selectScope(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    List<Task> selectScopeForVersions(@Param("workspaceId") String workspaceId, @Param("versionIds") List<String> versionIds);
    int countScopeForVersions(@Param("workspaceId") String workspaceId, @Param("versionIds") List<String> versionIds);
    List<Task> selectScopeForVersionsPage(@Param("workspaceId") String workspaceId,
                                          @Param("versionIds") List<String> versionIds,
                                          @Param("offset") int offset, @Param("limit") int limit);
    /** 版本范围的工作项 ID（不加锁，发布检查只读用） */
    List<String> selectScopeTaskIds(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    /** 目标版本为本版本的需求 ID（用于发布检查的需求级覆盖分母） */
    List<String> selectDemandIdsByVersion(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                                          @Param("versionId") String versionId);
    /** 版本范围内未关闭的缺陷：发现版本或改版本命中本版本，已取消/已完成不算 */
    List<Task> selectOpenDefectsByVersion(@Param("workspaceId") String workspaceId,
                                          @Param("versionId") String versionId);
    List<PlanVersionRow> selectPlanVersions(@Param("workspaceId") String workspaceId, @Param("planId") String planId);
    List<ReleasePlanOptionRow> selectPlanVersionOptions(@Param("workspaceId") String workspaceId);
    /** 计划可选版本覆盖的项目（去重），供服务层先按发布权限过滤再分页 */
    List<String> selectPlanVersionOptionProjects(@Param("workspaceId") String workspaceId);
    int countPlanVersionOptions(@Param("workspaceId") String workspaceId, @Param("reqIds") List<String> reqIds);
    List<ReleasePlanOptionRow> selectPlanVersionOptionsPage(@Param("workspaceId") String workspaceId,
                                                            @Param("reqIds") List<String> reqIds,
                                                            @Param("offset") int offset, @Param("limit") int limit);
    int insertPlanVersion(@Param("workspaceId") String workspaceId, @Param("planId") String planId,
                          @Param("versionId") String versionId, @Param("reqId") String reqId);
    int deletePlanVersions(@Param("workspaceId") String workspaceId, @Param("planId") String planId);
    int countPlanVersions(@Param("workspaceId") String workspaceId, @Param("planId") String planId);
    List<TaskVersionBinding> selectTaskVersionRowsForUpdate(@Param("workspaceId") String workspaceId,
                                                          @Param("taskIds") List<String> taskIds);
    /** Project-scoped current reads; the all-tasks guard deliberately includes trash and unbound tasks. */
    List<Task> selectActiveTasksByProjectForUpdate(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    /** 项目集级版本：一次锁住覆盖范围内全部项目的活动工作项 */
    List<Task> selectActiveTasksByProjectsForUpdate(@Param("workspaceId") String workspaceId,
                                                    @Param("projectIds") List<String> projectIds);
    List<Task> selectAllTasksByProjectForUpdate(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    List<VersionRelease> selectRecordsByProjectForUpdate(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    List<VersionRelease> selectRecordsForUpdate(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    Requirement selectProjectForUpdate(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    List<Demand> selectDemandsByProjectForUpdate(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    List<VersionReleasePlan> selectPlans(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    int countPlans(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    List<VersionReleasePlan> selectPlansPage(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                                             @Param("offset") int offset, @Param("limit") int limit);
    List<com.hourglass.dto.ReleasePlanRow> selectPlanSchedule(@Param("workspaceId") String workspaceId,
                                                             @Param("from") LocalDate from,
                                                             @Param("to") LocalDate to,
                                                             @Param("reqId") String reqId,
                                                             @Param("environment") String environment,
                                                             @Param("statuses") List<String> statuses,
                                                             @Param("viewerId") String viewerId,
                                                             @Param("limit") int limit);
    int countPlanSchedule(@Param("workspaceId") String workspaceId,
                          @Param("from") LocalDate from,
                          @Param("to") LocalDate to,
                          @Param("reqId") String reqId,
                          @Param("environment") String environment,
                          @Param("statuses") List<String> statuses,
                          @Param("viewerId") String viewerId);
    List<com.hourglass.dto.ReleasePlanRow> selectPlanSchedulePage(@Param("workspaceId") String workspaceId,
                                                                  @Param("from") LocalDate from,
                                                                  @Param("to") LocalDate to,
                                                                  @Param("reqId") String reqId,
                                                                  @Param("environment") String environment,
                                                                  @Param("statuses") List<String> statuses,
                                                                  @Param("viewerId") String viewerId,
                                                                  @Param("offset") int offset,
                                                                  @Param("limit") int limit);
    /** 项目集聚合：只取包含该集可见版本的计划，供项目集「版本与发布」一次拉取。 */
    List<com.hourglass.dto.ReleasePlanRow> selectPlanScheduleBySet(@Param("workspaceId") String workspaceId,
                                                                  @Param("viewerId") String viewerId,
                                                                  @Param("setId") String setId,
                                                                  @Param("limit") int limit);
    /** 当前用户在空间内关注的全部计划 ID（列表批量回填 watching 用） */
    List<String> selectWatchedPlanIds(@Param("workspaceId") String workspaceId, @Param("userId") String userId);
    VersionReleasePlan selectPlanForUpdate(@Param("workspaceId") String workspaceId, @Param("planId") String planId);
    /** 只读取计划：交付说明聚合不占计划行锁 */
    VersionReleasePlan selectPlan(@Param("workspaceId") String workspaceId, @Param("planId") String planId);
    List<String> selectPlannedTaskIds(@Param("workspaceId") String workspaceId, @Param("planId") String planId);
    List<String> selectPlannedTaskIdsForUpdate(@Param("workspaceId") String workspaceId, @Param("planId") String planId);
    int deletePlanTasks(@Param("workspaceId") String workspaceId, @Param("planId") String planId);
    int insertPlanTask(@Param("workspaceId") String workspaceId, @Param("planId") String planId, @Param("taskId") String taskId);
    VersionRelease selectRecordForUpdate(@Param("workspaceId") String workspaceId, @Param("releaseId") String releaseId);
    List<VersionRelease> selectDemandRecords(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId);
    List<VersionRelease> selectPublicationRecords(@Param("workspaceId") String workspaceId, @Param("taskIds") List<String> taskIds);
    VersionRelease selectByKeyForUpdate(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                                       @Param("key") String key);
    List<VersionReleaseItem> selectItemsForUpdate(@Param("workspaceId") String workspaceId, @Param("releaseId") String releaseId);
    int insertPlan(VersionReleasePlan plan);
    int updatePlan(VersionReleasePlan plan);
    int completePlan(@Param("workspaceId") String workspaceId, @Param("id") String id, @Param("revision") Long revision);
    VersionRelease selectByKey(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                              @Param("key") String key);
    VersionRelease selectSuccess(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    List<VersionRelease> selectRecords(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    int countRecords(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    List<VersionRelease> selectRecordsPage(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                                           @Param("offset") int offset, @Param("limit") int limit);
    List<VersionRelease> selectTaskRecords(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);
    int insertRecord(VersionRelease record);
    /** 项目内下一个发布记录编号（sql/82）；并发撞 uk_release_no 时由调用方重算重试 */
    int selectNextReleaseNo(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    /** 按 ID 取编号：回滚关联的事件可能属于别的版本，不在本版本记录列表里 */
    Integer selectReleaseNo(@Param("workspaceId") String workspaceId, @Param("releaseId") String releaseId);
    int insertItem(VersionReleaseItem item);
    List<VersionReleaseItem> selectItems(@Param("workspaceId") String workspaceId, @Param("releaseId") String releaseId);
    /** JSON target identity lists; explicit mapping avoids global List type-handler side effects. */
    class StringListTypeHandler extends org.apache.ibatis.type.BaseTypeHandler<List<String>> {
        private static final com.fasterxml.jackson.databind.ObjectMapper JSON = new com.fasterxml.jackson.databind.ObjectMapper();
        @Override
        public void setNonNullParameter(java.sql.PreparedStatement ps, int i, List<String> value,
                                        org.apache.ibatis.type.JdbcType jdbcType) throws java.sql.SQLException {
            try { ps.setString(i, JSON.writeValueAsString(value)); }
            catch (java.io.IOException e) { throw new java.sql.SQLException("Invalid target identities", e); }
        }
        private List<String> parse(String value) throws java.sql.SQLException {
            if (value == null) return new java.util.ArrayList<String>();
            try { return JSON.readValue(value, new com.fasterxml.jackson.core.type.TypeReference<List<String>>() {}); }
            catch (java.io.IOException e) { throw new java.sql.SQLException("Invalid target identities", e); }
        }
        @Override public List<String> getNullableResult(java.sql.ResultSet rs, String name) throws java.sql.SQLException { return parse(rs.getString(name)); }
        @Override public List<String> getNullableResult(java.sql.ResultSet rs, int i) throws java.sql.SQLException { return parse(rs.getString(i)); }
        @Override public List<String> getNullableResult(java.sql.CallableStatement cs, int i) throws java.sql.SQLException { return parse(cs.getString(i)); }
    }
    int insertLog(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                  @Param("action") String action, @Param("actorId") String actorId,
                  @Param("reason") String reason, @Param("changeData") String changeData);
    int insertTaskChangeLog(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId,
                            @Param("actorId") String actorId, @Param("detail") String detail,
                            @Param("changeData") String changeData);
    List<Map<String, Object>> selectLogs(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    int countLogs(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    List<Map<String, Object>> selectLogsPage(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                                             @Param("offset") int offset, @Param("limit") int limit);
    int countRecordsByProject(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    int countSuccessByProject(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    int countSuccessByWorkspace(@Param("workspaceId") String workspaceId);
    int countSuccessByTask(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);
    /** 版本仍生效的发布条目工作项 / 项目：回滚撤销后不再计入 */
    List<String> selectEffectivePublishedTaskIds(@Param("workspaceId") String workspaceId,
                                                 @Param("versionId") String versionId);
    List<String> selectEffectivePublishedProjectIds(@Param("workspaceId") String workspaceId,
                                                    @Param("versionId") String versionId);
    int countRecordsByPlan(@Param("workspaceId") String workspaceId, @Param("planId") String planId);
    int reopenPlan(@Param("workspaceId") String workspaceId, @Param("id") String id,
                   @Param("revision") Long revision);
    int deletePlanRow(@Param("workspaceId") String workspaceId, @Param("id") String id);
    int insertAutoDemand(@Param("workspaceId") String workspaceId, @Param("planId") String planId,
                         @Param("demandId") String demandId, @Param("versionId") String versionId);
    List<Map<String, Object>> selectAutoDemands(@Param("workspaceId") String workspaceId,
                                                @Param("planId") String planId);
    int deleteAutoDemands(@Param("workspaceId") String workspaceId, @Param("planId") String planId);
    int deleteLogsByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    int deleteLogsByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    int deletePlansByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
}

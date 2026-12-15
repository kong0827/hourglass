package com.hourglass.mapper;

import com.hourglass.dto.CrossProjectVersionRow;
import com.hourglass.entity.ProjectVersion;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface ProjectVersionMapper {

    List<ProjectVersion> selectByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 本项目自己的版本 + 覆盖本项目的集级版本（测试计划版本候选） */
    List<ProjectVersion> selectByReqCovering(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 备份导出：整空间版本（含已发布） */
    List<ProjectVersion> selectByWorkspace(@Param("workspaceId") String workspaceId);

    /** 跨项目版本候选（轻量）：给定项目集合，返回它们自己的版本 + 覆盖其中任一项目的集级版本 */
    List<com.hourglass.dto.VersionOptionView> selectOptionsByProjects(@Param("workspaceId") String workspaceId,
                                                                     @Param("reqIds") List<String> reqIds);

    int countOptionsByProjects(@Param("workspaceId") String workspaceId, @Param("reqIds") List<String> reqIds);

    List<com.hourglass.dto.VersionOptionView> selectOptionsByProjectsPage(@Param("workspaceId") String workspaceId,
                                                                          @Param("reqIds") List<String> reqIds,
                                                                          @Param("offset") int offset,
                                                                          @Param("limit") int limit);

    /** 跨项目版本清单分页：可见项目在 SQL 侧排除，避免分页后再过滤导致页大小失真 */
    List<CrossProjectVersionRow> selectCrossProjectRowsPage(@Param("workspaceId") String workspaceId,
                                                            @Param("setId") String setId,
                                                            @Param("hiddenIds") List<String> hiddenIds,
                                                            @Param("offset") int offset,
                                                            @Param("limit") int limit);

    List<CrossProjectVersionRow> selectCrossProjectRowsBySetPage(@Param("workspaceId") String workspaceId,
                                                                 @Param("setId") String setId,
                                                                 @Param("hiddenIds") List<String> hiddenIds,
                                                                 @Param("offset") int offset,
                                                                 @Param("limit") int limit);

    int countCrossProjectRows(@Param("workspaceId") String workspaceId, @Param("setId") String setId,
                              @Param("hiddenIds") List<String> hiddenIds);

    /** 跨项目版本清单：工作项数与最近生产发布时间在 SQL 侧聚合，版本按目标/发布日期倒序；setId 为空表示全部项目 */
    List<CrossProjectVersionRow> selectCrossProjectRows(@Param("workspaceId") String workspaceId,
                                                        @Param("setId") String setId);

    /** 项目集聚合视图：只取指定项目集内项目的版本，其余口径与跨项目清单一致 */
    List<CrossProjectVersionRow> selectCrossProjectRowsBySet(@Param("workspaceId") String workspaceId,
                                                             @Param("setId") String setId);

    /** 组合路线图：未完成且有目标日的版本，带上工作项总数与完成数（不查需求覆盖等重口径） */
    List<ProjectVersion> selectUpcomingForRoadmap(@Param("workspaceId") String workspaceId,
                                                  @Param("to") java.time.LocalDate to);

    ProjectVersion selectById(String id);

    /** Current reads used only after acquiring the project delivery mutex. */
    ProjectVersion selectByIdForUpdate(@Param("workspaceId") String workspaceId, @Param("id") String id);

    List<ProjectVersion> selectByReqForUpdate(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    List<ProjectVersion> selectByNameForUpdate(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                                             @Param("name") String name, @Param("excludeId") String excludeId);

    int countByName(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                    @Param("name") String name, @Param("excludeId") String excludeId);

    /** 项目列表用：一次 GROUP BY 取全部项目的版本数 */
    List<java.util.Map<String, Object>> countGroupByReq(@Param("workspaceId") String workspaceId);

    int insert(ProjectVersion version);

    int update(ProjectVersion version);

    /** 关闭/取消版本：写入终态、原因与时间，并按 revision 做并发保护 */
    int endVersion(@Param("workspaceId") String workspaceId, @Param("id") String id,
                   @Param("status") String status, @Param("reason") String reason,
                   @Param("revision") Long revision);

    /** 标记承诺基线已快照；只在尚未记录时写入，保证基线不被覆盖 */
    int markCommitment(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 正式生产发布成功后收口为已发布：只从计划中/进行中推进，发布日取首次且不被覆盖 */
    int markReleased(@Param("workspaceId") String workspaceId, @Param("id") String id,
                     @Param("releasedAt") java.time.LocalDateTime releasedAt);

    /** 回滚撤销后版本不再全量交付：退回进行中并清空发布日 */
    int unmarkReleased(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 版本是否已按全部覆盖项目完成正式生产发布（回滚会撤销对应条目） */
    boolean isVersionEffectivelyReleased(@Param("workspaceId") String workspaceId,
                                         @Param("versionId") String versionId);

    /** 已成立发布事实的最新生产发布日；用于按事实收口时补写 released_at */
    java.time.LocalDateTime selectEffectiveReleasedAt(@Param("workspaceId") String workspaceId,
                                                      @Param("versionId") String versionId);

    /** 工作项是否已随该版本正式发布且未被回滚 */
    boolean isTaskEffectivelyPublishedInVersion(@Param("workspaceId") String workspaceId,
                                                @Param("versionId") String versionId,
                                                @Param("taskId") String taskId);

    /** 成员关系在任务侧变化时推进 revision（版本侧表单据此识别过期快照） */
    int touchRevision(@Param("workspaceId") String workspaceId, @Param("id") String id);

    int deleteById(@Param("workspaceId") String workspaceId, @Param("id") String id);

    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);

    /** 版本删除时解除测试计划对它的关联（计划保留，回到「不关联版本」） */
    int clearTestPlanVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
}

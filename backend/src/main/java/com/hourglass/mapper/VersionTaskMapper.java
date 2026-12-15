package com.hourglass.mapper;

import com.hourglass.entity.Task;
import com.hourglass.dto.TaskVersionBinding;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import java.util.List;
import java.util.ArrayList;
import java.util.Map;
import java.util.HashMap;

@Mapper
public interface VersionTaskMapper {
    List<Task> selectOptionsByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                                  @Param("userId") String userId, @Param("viewerId") String viewerId,
                                  @Param("seeAllDrafts") boolean seeAllDrafts);
    int countOptionsByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    List<Task> selectOptionsByReqPage(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                                      @Param("userId") String userId, @Param("viewerId") String viewerId,
                                      @Param("seeAllDrafts") boolean seeAllDrafts,
                                      @Param("offset") int offset, @Param("limit") int limit);
    int countOptionsByProjects(@Param("workspaceId") String workspaceId, @Param("reqIds") List<String> reqIds);
    List<Task> selectOptionsByProjectsPage(@Param("workspaceId") String workspaceId,
                                           @Param("reqIds") List<String> reqIds,
                                           @Param("userId") String userId, @Param("viewerId") String viewerId,
                                           @Param("seeAllDrafts") boolean seeAllDrafts,
                                           @Param("offset") int offset, @Param("limit") int limit);
    /** 版本范围候选：按 version_task 绑定 + 覆盖项目校验取数，不再局限宿主项目 */
    List<Task> selectOptionsByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                                      @Param("userId") String userId, @Param("viewerId") String viewerId,
                                      @Param("seeAllDrafts") boolean seeAllDrafts);
    int countOptionsByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                              @Param("visibleReqIds") List<String> visibleReqIds);
    List<Task> selectOptionsByVersionPage(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                                          @Param("userId") String userId, @Param("viewerId") String viewerId,
                                          @Param("seeAllDrafts") boolean seeAllDrafts,
                                          @Param("visibleReqIds") List<String> visibleReqIds,
                                          @Param("offset") int offset, @Param("limit") int limit);
    List<com.hourglass.entity.VersionRelease> selectReleaseRecordsByReq(@Param("workspaceId") String workspaceId,
                                                                        @Param("reqId") String reqId);
    List<Task> selectStatsByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    /** 版本统计：这些版本实际绑定的工作项（覆盖项目内也算），用于集级版本的完成/工时口径 */
    List<Task> selectStatsByVersionIds(@Param("workspaceId") String workspaceId,
                                       @Param("versionIds") List<String> versionIds);

    /** 集级版本统计：多个版本绑定的工作项（可能来自覆盖项目）一次取回 */
    List<Task> selectStatsByVersions(@Param("workspaceId") String workspaceId,
                                     @Param("versionIds") List<String> versionIds);

    /** 承诺基线快照来源：版本当前绑定的工作项与预估 */
    List<Task> selectCommitmentTasks(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    List<String> selectVersionIdsByTask(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);
    /** 版本当前绑定的全部工作项 ID（不做可见性过滤，批量调整范围时用于保留不可见成员） */
    List<String> selectTaskIdsByVersion(@Param("workspaceId") String workspaceId,
                                        @Param("versionId") String versionId);
    /** 版本报告：版本当前绑定的未取消工作项及完成/预估/实际工时 */
    List<Task> selectReportTasks(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    /** 各项目在版本范围内关联到工作项的用例数：测试编排判断是否还有可带入内容 */
    List<Map<String, Object>> selectCaseCandidateCountsByVersion(@Param("workspaceId") String workspaceId,
                                                                 @Param("versionId") String versionId);
    List<TaskVersionBinding> selectVersionRowsByTaskIds(@Param("workspaceId") String workspaceId,
                                                       @Param("taskIds") List<String> taskIds);
    List<TaskVersionBinding> selectBindingsByWorkspace(@Param("workspaceId") String workspaceId);
    int deleteByTaskId(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);
    int deleteBinding(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId,
                      @Param("versionId") String versionId);
    int insertBatch(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                    @Param("taskIds") List<String> taskIds);
    int deleteByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    int deleteByTaskIds(@Param("workspaceId") String workspaceId, @Param("taskIds") List<String> taskIds);
    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    int deleteByWorkspace(@Param("workspaceId") String workspaceId);

    /** One relation query per batch, preserving task cardinality and deterministic aligned arrays. */
    default void enrichTasks(String workspaceId, List<Task> tasks) {
        if (tasks == null || tasks.isEmpty()) return;
        Map<String, List<Task>> byId = new HashMap<String, List<Task>>();
        for (Task task : tasks) {
            task.setVersionIds(new ArrayList<String>());
            task.setVersionNames(new ArrayList<String>());
            byId.computeIfAbsent(task.getId(), key -> new ArrayList<Task>()).add(task);
        }
        List<String> ids = new ArrayList<String>(byId.keySet());
        java.util.Collections.sort(ids);
        for (int from = 0; from < ids.size(); from += 500) {
            for (TaskVersionBinding row : selectVersionRowsByTaskIds(workspaceId,
                    ids.subList(from, Math.min(from + 500, ids.size())))) {
                for (Task task : byId.get(row.getTaskId())) {
                    if (!task.getVersionIds().contains(row.getVersionId())) {
                        task.getVersionIds().add(row.getVersionId());
                        task.getVersionNames().add(row.getVersionName());
                    }
                }
            }
        }
    }
}

package com.hourglass.mapper;

import com.hourglass.dto.GanttQuery;
import com.hourglass.entity.Task;
import com.hourglass.entity.TaskFacetRow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface TaskMapper {

    List<Task> selectAll(@Param("workspaceId") String workspaceId);

    /** 空间整体删除前的当前读，包含回收站；调用方须先锁全部涉及项目。 */
    List<Task> selectTasksForScope(@Param("workspaceId") String workspaceId);

    /** 全量任务，但排除 viewer 被显式设为不可见的项目（viewerId 为 null 时等同 selectAll） */
    List<Task> selectAllVisible(@Param("workspaceId") String workspaceId,
                                @Param("viewerId") String viewerId);

    /** 新建缺陷时的相似度候选：只看未删除的缺陷，按更新时间倒序限量，描述截 400 字 */
    List<com.hourglass.dto.SimilarSourceRow> selectSimilarDefects(@Param("workspaceId") String workspaceId,
                                                                  @Param("viewerId") String viewerId,
                                                                  @Param("excludeId") String excludeId,
                                                                  @Param("limit") int limit);

    /** 导入预检时的相似工作项候选：非缺陷、未删除，按更新时间倒序限量 */
    List<com.hourglass.dto.SimilarSourceRow> selectSimilarTasks(@Param("workspaceId") String workspaceId,
                                                                 @Param("viewerId") String viewerId,
                                                                 @Param("excludeId") String excludeId,
                                                                 @Param("limit") int limit);

    /** 关联推荐候选：按可见范围取工作项（projectId 非空时限该项目），标题/描述截断用于字面比对 */
    List<com.hourglass.dto.RelevanceTaskRow> selectRelevanceCandidates(@Param("workspaceId") String workspaceId,
                                                                       @Param("viewerId") String viewerId,
                                                                       @Param("projectId") String projectId,
                                                                       @Param("excludeId") String excludeId,
                                                                       @Param("limit") int limit);

    /** 需求详情「关联已有工作项」候选：同项目未取消、未关联本需求的工作项，标题/描述截断用于字面比对 */
    List<com.hourglass.dto.DemandTaskLinkCandidateRow> selectLinkTaskCandidates(
            @Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId,
            @Param("projectId") String projectId, @Param("demandId") String demandId,
            @Param("q") String q, @Param("limit") int limit);

    /** 文档当前关联的工作项 ID：文档侧推荐时排除已关联项 */
    List<String> selectIdsByReqDoc(@Param("workspaceId") String workspaceId,
                                   @Param("reqDocId") String reqDocId);

    /** 只取某一列的任务（拖拽排序用，避免整空间 selectAll） */
    List<Task> selectColumnTasks(@Param("workspaceId") String workspaceId,
                                 @Param("column") String column);

    /* ---- 看板 / 列表 / 日历：筛选与分页下推（BE-Q-1） ---- */

    /** 看板未完成单列总数（不受筛选影响） */
    int countOpenColumn(@Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId,
                        @Param("column") String column, @Param("fallback") boolean fallback,
                        @Param("knownColumns") List<String> knownColumns);

    /** 看板未完成单列筛选后总数 */
    int countOpenMatched(@Param("workspaceId") String workspaceId, @Param("query") GanttQuery query,
                         @Param("column") String column, @Param("fallback") boolean fallback,
                         @Param("knownColumns") List<String> knownColumns);

    /** 看板未完成单列分页 */
    List<Task> selectOpenPage(@Param("workspaceId") String workspaceId, @Param("query") GanttQuery query,
                              @Param("column") String column, @Param("fallback") boolean fallback,
                              @Param("knownColumns") List<String> knownColumns,
                              @Param("offset") int offset, @Param("limit") int limit);

    /** 已完成列：全部条数（不受 doneScope / 筛选影响） */
    int countDoneAll(@Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId);

    /** 已完成列：当前 doneScope（仅本周 / 全部）内的条数 */
    int countDoneInScope(@Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId,
                         @Param("weekStart") LocalDate weekStart, @Param("weekEnd") LocalDate weekEnd);

    /** 已完成列：since 之后完成的条数（since=null 表示全部历史） */
    int countDoneSince(@Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId,
                       @Param("since") LocalDate since);

    /* ---- 终态「已取消」：独立视图查询，不进看板开口列 ---- */

    /** 已取消总数（受项目可见范围限制） */
    int countCanceled(@Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId);

    /** 已取消按原因计数（name=原因码，空串表示历史无原因数据） */
    List<com.hourglass.dto.NameCountRow> countCanceledReasons(
            @Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId);

    /** 已取消明细：取消时间倒序；reason 非空时只取该原因 */
    List<Task> selectCanceledPage(@Param("workspaceId") String workspaceId,
                                  @Param("viewerId") String viewerId,
                                  @Param("reason") String reason,
                                  @Param("offset") int offset, @Param("limit") int limit);

    /* ---- 列状态工作页：列计数 / 明细 / 聚合（单次明细 ≤100） ---- */

    /** 工作页列计数：filtered=false 只算列范围，true 叠加筛选 */
    int countWorkColumn(@Param("workspaceId") String workspaceId,
                        @Param("q") com.hourglass.dto.WorkColumnQuery q,
                        @Param("query") GanttQuery query);

    /** 工作页明细分页：已完成按完成时间倒序，未完成按 sort 指定口径 */
    List<Task> selectWorkPage(@Param("workspaceId") String workspaceId,
                              @Param("q") com.hourglass.dto.WorkColumnQuery q,
                              @Param("query") GanttQuery query, @Param("sort") String sort,
                              @Param("sortDir") String sortDir,
                              @Param("offset") int offset, @Param("limit") int limit);

    /** 工作页指标：条件聚合成一行，不返回明细 */
    com.hourglass.dto.TaskWorkMetricsRow selectWorkMetrics(
            @Param("workspaceId") String workspaceId,
            @Param("q") com.hourglass.dto.WorkColumnQuery q, @Param("query") GanttQuery query);

    /** 工作页实际工时合计（time_log 按任务汇总） */
    long sumWorkLoggedMinutes(@Param("workspaceId") String workspaceId,
                              @Param("q") com.hourglass.dto.WorkColumnQuery q,
                              @Param("query") GanttQuery query);

    /** 已完成列：doneScope + 看板筛选后的条数（ganttWhere 与 TaskQueryService.match 同口径） */
    int countDoneMatched(@Param("workspaceId") String workspaceId, @Param("query") GanttQuery query,
                         @Param("scopeAll") boolean scopeAll,
                         @Param("weekStart") LocalDate weekStart, @Param("weekEnd") LocalDate weekEnd);

    /** 已完成列分页：ORDER BY sort_order, id + LIMIT/OFFSET */
    List<Task> selectDonePage(@Param("workspaceId") String workspaceId, @Param("query") GanttQuery query,
                              @Param("scopeAll") boolean scopeAll,
                              @Param("weekStart") LocalDate weekStart, @Param("weekEnd") LocalDate weekEnd,
                              @Param("offset") int offset, @Param("limit") int limit);

    /** 列表视图筛选后的总数（可能大于单页上限） */
    int countTaskList(@Param("workspaceId") String workspaceId, @Param("query") GanttQuery query);

    /** 列表视图分页：筛选 + 排序 + LIMIT 都在 SQL 完成 */
    List<Task> selectTaskList(@Param("workspaceId") String workspaceId, @Param("query") GanttQuery query,
                              @Param("columnIds") List<String> columnIds, @Param("sort") String sort,
                              @Param("sortDir") String sortDir,
                              @Param("limit") int limit, @Param("offset") int offset);

    /** 日历：与月份区间有交集的候选任务（due_date 收敛区间，精确判定仍在 Java）；limit 防止单月全量下发 */
    List<Task> selectCalendar(@Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId,
                              @Param("first") LocalDate first, @Param("last") LocalDate last,
                              @Param("limit") int limit);

    /** 看板 meta 与到期计数用的窄列投影（顺序与 selectAll 一致） */
    List<TaskFacetRow> selectBoardFacets(@Param("workspaceId") String workspaceId,
                                         @Param("viewerId") String viewerId);

    /* ---- 甘特图：SQL 区间过滤 + 稳定排序 + 分页 ---- */

    List<Task> selectGantt(@Param("workspaceId") String workspaceId, @Param("query") GanttQuery query,
                           @Param("offset") int offset, @Param("limit") int limit);

    int countGantt(@Param("workspaceId") String workspaceId, @Param("query") GanttQuery query);

    List<Task> selectGanttUnscheduled(@Param("workspaceId") String workspaceId,
                                      @Param("query") GanttQuery query, @Param("limit") int limit);

    List<Task> selectGanttUnscheduledPage(@Param("workspaceId") String workspaceId,
                                          @Param("query") GanttQuery query,
                                          @Param("offset") int offset, @Param("limit") int limit);

    int countGanttUnscheduled(@Param("workspaceId") String workspaceId, @Param("query") GanttQuery query);

    /** 本页任务的评论数（甘特图分页后按 id 批量查，避免全空间扫描） */
    List<com.hourglass.entity.TaskCountAgg> countCommentsByTaskIds(
            @Param("workspaceId") String workspaceId, @Param("taskIds") List<String> taskIds);

    List<Task> selectDeleted(@Param("workspaceId") String workspaceId);

    List<Task> selectDeletedPage(@Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId,
                                 @Param("q") String q, @Param("itemNo") Integer itemNo,
                                 @Param("reqId") String reqId, @Param("deletedByUserId") String deletedByUserId,
                                 @Param("days") Integer days,
                                 @Param("offset") int offset, @Param("limit") int limit);

    int countDeletedVisible(@Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId,
                            @Param("q") String q, @Param("itemNo") Integer itemNo,
                            @Param("reqId") String reqId, @Param("deletedByUserId") String deletedByUserId,
                            @Param("days") Integer days);

    /** 删除确认：返回标题、项目与将被清理的关联规模 */
    java.util.Map<String, Object> selectDeletePreview(@Param("workspaceId") String workspaceId,
                                                      @Param("id") String id);

    /** 账号删除后清理负责人引用，保留显示名快照 */
    int clearOwnerUser(@Param("userId") String userId);

    Task selectById(String id);

    /** 项目锁后的当前读，避免 MySQL REPEATABLE READ 使用锁前的一致性快照。 */
    com.hourglass.entity.Demand selectDemandForScope(@Param("workspaceId") String workspaceId,
                                                   @Param("demandId") String demandId);

    com.hourglass.entity.ProjectVersion selectVersionForScope(@Param("workspaceId") String workspaceId,
                                                              @Param("versionId") String versionId);

    List<String> selectTaskVersionsForScope(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);

    List<String> selectSuccessfulVersionIds(@Param("workspaceId") String workspaceId);

    List<String> selectVersionReferenceTaskIdsForScope(@Param("workspaceId") String workspaceId,
                                                      @Param("versionId") String versionId);

    List<String> selectVersionDemandIdsForScope(@Param("workspaceId") String workspaceId,
                                               @Param("versionId") String versionId);

    List<String> selectReleasePlanTaskIdsForScope(@Param("workspaceId") String workspaceId);

    List<String> selectTaskPlanIdsForScope(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);

    List<String> selectTaskRecordIdsForScope(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);
    List<String> selectVersionSuccessIdsForScope(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    /** 版本内容冻结：成功的生产部署 / 重部署记录（加锁读） */
    List<String> selectVersionFormalSuccessIdsForScope(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    /** 版本内容冻结（只读判断，供候选列表等读路径使用） */
    boolean hasVersionFormalRelease(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    /** 项目下已有正式交付（成功生产部署 / 重部署）的版本 ID */
    List<String> selectFormalSuccessVersionIdsByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
    List<String> selectVersionPlanIdsForScope(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    /** 版本下未完成（草稿 / 就绪）的发布计划：关闭或取消版本前必须先处理 */
    List<String> selectVersionOpenPlanIdsForScope(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    List<Long> selectVersionAuditIdsForScope(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
    List<String> selectEpicChildIdsForScope(@Param("workspaceId") String workspaceId, @Param("epicId") String epicId);

    /** 空间重建先用当前读锁住全部项目，不能用锁前的项目列表快照。 */
    List<String> selectProjectIdsForScope(@Param("workspaceId") String workspaceId);

    /** 包括回收站中的关联任务；项目锁后按 ID 顺序取得任务行锁。 */
    List<Task> selectTasksByDemandForScope(@Param("workspaceId") String workspaceId,
                                         @Param("demandId") String demandId);

    /**
     * 需求迁移前不可回退的交付事实：发布记录（含人工标记）与已关闭/已取消版本的冻结成员关系。
     * 版本绑定、用例关联与工时随工作项级联处理，不再阻断。只查命中的任务，返回 (taskId, reason) 行。
     */
    List<com.hourglass.dto.TaskMoveBlocker> selectMoveBlockers(@Param("workspaceId") String workspaceId,
                                                              @Param("taskIds") List<String> taskIds);

    /** 不可变发布尝试，包括失败记录；空间覆盖/清空必须保留。 */
    List<String> selectReleaseIdsForScope(@Param("workspaceId") String workspaceId);

    List<String> selectReleasePlanIdsForScope(@Param("workspaceId") String workspaceId);

    List<Long> selectVersionLogIdsForScope(@Param("workspaceId") String workspaceId);

    List<Long> selectReleaseItemIdsForScope(@Param("workspaceId") String workspaceId);

    /** 仅成功记录的旧查询；不能用于判断空间是否可破坏性重建。 */
    List<String> selectSuccessfulReleaseIdsForScope(@Param("workspaceId") String workspaceId);

    int insert(Task task);

    /** 备份导入：按批多值写入（含回收站的 deleted_at） */
    int insertBatch(@Param("list") List<Task> list);

    /** 备份导入前预判 ID：本空间数据已清空，只有其它空间的同 ID 才需要重映射 */
    List<String> selectIdsInOtherWorkspaces(@Param("workspaceId") String workspaceId,
                                            @Param("ids") List<String> ids);

    int update(Task task);

    /** 只改关联需求，不覆盖标题/负责人/标签等未提交字段；调用方须已锁任务并校验权限与项目一致。 */
    @Update("UPDATE task SET demand_id = #{demandId}, "
            + "updated_at = GREATEST(NOW(), DATE_ADD(updated_at, INTERVAL 1 SECOND)) "
            + "WHERE workspace_id = #{workspaceId} AND id = #{taskId} AND deleted_at IS NULL")
    int bindDemand(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId,
                   @Param("demandId") String demandId);

    /**
     * 文档阅读页「推荐关联」：只改关联文档，不覆盖其它字段；调用方须已锁任务并校验权限。
     * 仅当工作项尚未关联其它文档时生效，避免并发把原有关联悄悄改掉。
     */
    @Update("UPDATE task SET req_doc_id = #{reqDocId}, "
            + "updated_at = GREATEST(NOW(), DATE_ADD(updated_at, INTERVAL 1 SECOND)) "
            + "WHERE workspace_id = #{workspaceId} AND id = #{taskId} AND deleted_at IS NULL "
            + "AND (req_doc_id IS NULL OR req_doc_id = '' OR req_doc_id = #{reqDocId})")
    int bindReqDoc(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId,
                   @Param("reqDocId") String reqDocId);

    /**
     * 关联治理撤销：把需求与负责人恢复到写入前的值（两者都可为空）。
     * 只改这两组字段，不覆盖标题、状态等其它字段；调用方须已锁任务并校验权限。
     */
    @Update("UPDATE task SET demand_id = #{demandId}, owner_user_id = #{ownerUserId}, owner = #{owner}, "
            + "updated_at = GREATEST(NOW(), DATE_ADD(updated_at, INTERVAL 1 SECOND)) "
            + "WHERE workspace_id = #{workspaceId} AND id = #{taskId} AND deleted_at IS NULL")
    int restoreGovernanceFields(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId,
                                @Param("demandId") String demandId,
                                @Param("ownerUserId") String ownerUserId,
                                @Param("owner") String owner);

    /** 版本范围真实变化后仅推进抽屉 CAS 时间戳；秒精度下也严格递增，调用方须持有项目/任务锁。 */
    int touchDeliveryRevision(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);

    int deleteById(String id);

    /** 回收站批量彻底删除 */
    int deleteByIds(@Param("ids") List<String> ids);

    int deleteAllByWorkspace(@Param("workspaceId") String workspaceId);

    int softDelete(@Param("id") String id, @Param("userName") String userName,
                   @Param("userId") String userId, @Param("reason") String reason);

    int restore(String id);

    List<Task> selectPurgeable(@Param("cutoff") LocalDateTime cutoff, @Param("limit") int limit);

    /** 彻底删除前检查：这些任务是否已被发布计划引用（FK RESTRICT，不能物理删除） */
    List<String> selectPlanReferencedTaskIds(@Param("workspaceId") String workspaceId,
                                             @Param("taskIds") List<String> taskIds);

    /** 全库到期未提醒的任务（跨空间一次取回，调用方按 workspace_id 分组） */
    List<Task> selectRemindDueAll(@Param("now") LocalDateTime now,
                                  @Param("windowStart") LocalDateTime windowStart);

    /** 提醒时间已错过重试窗口的任务（标记为已处理，避免永久静默挂起） */
    List<Task> selectRemindExpiredAll(@Param("before") LocalDateTime before);

    int markRemindSent(String id);

    /** 只更新循环派生关联（仅当尚无关联时生效）：并发完成时后到的更新影响 0 行，调用方据此回删刚插入的任务 */
    int setRecurNext(@Param("id") String id, @Param("recurNextId") String recurNextId);

    /** 清除所有指向这些任务的循环派生关联（彻底删除时调用，防止 ID 复用后误认） */
    int clearRecurNextByTaskIds(@Param("taskIds") List<String> taskIds);

    int updateSortOrder(@Param("id") String id, @Param("sortOrder") int sortOrder);

    /** 备份导入：全部任务落库后按映射回填 Epic 归属 */
    int setEpic(@Param("id") String id, @Param("epicId") String epicId);

    Integer maxSortOrder(@Param("workspaceId") String workspaceId, @Param("boardColumn") String boardColumn);

    /**
     * 项目内下一个工作项编号（sql/82）。含软删除行：回收站里的编号不能发给新工作项。
     * 按生成列 no_scope 分组，与唯一键 uk_task_item_no 同一口径（无项目归空串）。
     */
    int selectNextItemNo(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 删除项目时解绑工作项，并在「无项目」编号桶里从 baseNo 之后重新取号（含回收站） */
    int clearReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId, @Param("baseNo") int baseNo);

    /** 某项目下挂着的任务数（含回收站，与 clearReq 的解绑范围一致；删除项目前统计用） */
    int countTasksByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** Epic 改为普通类型 / 删除时，解除其子任务归属（任务本身保留） */
    int clearEpicChildren(@Param("workspaceId") String workspaceId, @Param("epicId") String epicId);

    /** 批量彻底删除前，解除被删任务作为 Epic 的子任务归属 */
    int clearEpicChildrenByTaskIds(@Param("workspaceId") String workspaceId, @Param("taskIds") List<String> taskIds);

    /** 级联解绑前取受影响任务 ID（含回收站）：删除需求/分支/文档/列/模块后逐条补时间线 */
    List<String> selectIdsByDemandForCascade(@Param("workspaceId") String workspaceId,
                                              @Param("demandId") String demandId);

    List<String> selectIdsByBranchForCascade(@Param("workspaceId") String workspaceId,
                                              @Param("branchId") String branchId);

    List<String> selectIdsByReqDocForCascade(@Param("workspaceId") String workspaceId,
                                              @Param("reqDocId") String reqDocId);

    /** 文档换项目时只解绑仍留在旧项目的任务；与 clearTaskRefExceptReq 同口径 */
    List<String> selectIdsByReqDocExceptReqForCascade(@Param("workspaceId") String workspaceId,
                                                       @Param("reqDocId") String reqDocId,
                                                       @Param("reqId") String reqId);

    List<String> selectIdsByColumnForCascade(@Param("workspaceId") String workspaceId,
                                              @Param("column") String column);

    /** 分支被删除时，把挂在它上面的任务解绑（任务本身保留） */
    int clearBranchRef(@Param("workspaceId") String workspaceId, @Param("branchId") String branchId);

    /** 需求池条目被删除时，把关联任务上的 demand_id 解绑（任务本身保留） */
    int clearDemandRef(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId);

    /** 分支详情：挂在某条分支上的未删除任务（未完成的排前面） */
    List<com.hourglass.entity.Task> selectByBranch(@Param("workspaceId") String workspaceId,
                                                          @Param("branchId") String branchId);

    List<Task> selectByBranchPage(@Param("workspaceId") String workspaceId, @Param("branchId") String branchId,
                                  @Param("viewerId") String viewerId,
                                  @Param("offset") int offset, @Param("limit") int limit);

    int countActiveByBranch(@Param("workspaceId") String workspaceId, @Param("branchId") String branchId,
                            @Param("viewerId") String viewerId);

    /** 项目详情：直接查看项目下的全部未删除任务 */
    List<Task> selectByReq(@Param("workspaceId") String workspaceId,
                           @Param("reqId") String reqId);

    List<Task> selectByReqPage(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                               @Param("offset") int offset, @Param("limit") int limit);

    int countActiveByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 需求详情「关联任务」透视：挂在某条需求池需求上的未删除任务 */
    List<Task> selectByDemand(@Param("workspaceId") String workspaceId,
                              @Param("demandId") String demandId);

    List<Task> selectByDemandPage(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId,
                                  @Param("offset") int offset, @Param("limit") int limit);

    /** 需求阶段工时：按工作项返回类型、预估与累计/测试窗口内计时 */
    List<Task> selectHoursByDemand(@Param("workspaceId") String workspaceId,
                                   @Param("demandId") String demandId);

    int countActiveByDemand(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId);

    int countByWorkspace(@Param("workspaceId") String workspaceId);

    /** 该空间内仍引用指定任务ID的子记录数（附件/日志/子任务/工时/标签）：导入保留子记录后 ID 视作占用 */
    int countChildRefs(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);

    /** 用户改名后同步任务负责人（限其参与的空间；回收站任务一并更新） */
    int renameOwner(@Param("userId") String userId, @Param("oldName") String oldName, @Param("newName") String newName);

    /** 用户改名后同步测试负责人显示名快照（账号ID权威，文本仅展示） */
    int renameTestOwner(@Param("userId") String userId, @Param("oldName") String oldName, @Param("newName") String newName);

    /* ==================== 2026-10-16 评估报告改造新增 ==================== */

    /** 任务深链（O-3）：只在「我参与的空间」内查找，避免越权与存在性泄露 */
    Task selectByIdInMyWorkspaces(@Param("id") String id, @Param("userId") String userId);

    /**
     * 跨空间「我的任务」（N-3）：按账号ID匹配，历史数据（owner_user_id 为空）回落显示名文本，
     * 因此不做数据回填也能立即生效。TOP-6：分页下推 SQL（LIMIT/OFFSET，上限由调用方收敛到 100）。
     */
    List<Task> selectMyTasks(com.hourglass.dto.MyTasksQuery query);

    /** 「我的任务」全量计数：与 selectMyTasks 共用 myTasksWhere 片段，口径不会漂移 */
    int countMyTasks(com.hourglass.dto.MyTasksQuery query);

    /** 「我的任务」覆盖到的空间（按筛选后的全量任务统计，不受分页影响） */
    List<com.hourglass.dto.MyTaskWorkspace> selectMyTaskWorkspaces(
            com.hourglass.dto.MyTasksQuery query);

    /** 每任务评论数（看板角标） */
    List<com.hourglass.entity.TaskCountAgg> countCommentsByTask(@Param("workspaceId") String workspaceId);

    /** 可选回填脚本（sql/04）用：取出仍未绑定账号的负责人文本 */
    List<String> selectDistinctOwnerTexts();

    /** 可选回填脚本（sql/04）用：按显示名把某账号在本空间内的任务补上 owner_user_id（仅填空值） */
    int backfillOwnerUserId(@Param("userId") String userId, @Param("displayName") String displayName);

    /* ==================== 统计类服务 SQL 聚合（BE-Q-3） ==================== */

    /** 近 N 周新增 / 完成：一次扫描按周聚合（UNION ALL + GROUP BY） */
    List<com.hourglass.dto.WeekCountRow> countCreatedCompletedByWeek(
            @Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId,
            @Param("from") LocalDate from, @Param("before") LocalDate before);

    /** 区间内完成项按项目分布：name 为项目 ID（空串=无项目） */
    List<com.hourglass.dto.NameCountRow> countCompletedByProject(
            @Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId,
            @Param("from") LocalDate from, @Param("before") LocalDate before);

    /** 区间内完成项按负责人文本分布 */
    List<com.hourglass.dto.NameCountRow> countCompletedByOwner(
            @Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId,
            @Param("from") LocalDate from, @Param("before") LocalDate before);

    /** 当前各列计数与逾期（含自定义列） */
    com.hourglass.dto.TaskBucketRow countBuckets(@Param("workspaceId") String workspaceId,
                                                        @Param("viewerId") String viewerId,
                                                        @Param("today") LocalDate today);

    /** 报表下钻：与 count* 聚合同口径的明细分页 */
    int countDrillTasks(@Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId,
                        @Param("q") com.hourglass.dto.TaskDrillQuery q);

    List<com.hourglass.dto.TaskDrillRow> selectDrillTasks(
            @Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId,
            @Param("q") com.hourglass.dto.TaskDrillQuery q,
            @Param("offset") int offset, @Param("limit") int limit);

    /**
     * 周回顾的负责人收敛参数：ownerUserId 非空时只看该用户负责的工作项；
     * ownerName 是显示名，用于未回填 owner_user_id 的历史数据兜底。
     */
    /** 最近一个完成日（周回顾 autoOffset 用；没有完成记录时为 null） */
    LocalDateTime selectLatestCompletedAt(@Param("workspaceId") String workspaceId,
                                      @Param("viewerId") String viewerId,
                                      @Param("reqId") String reqId,
                                      @Param("ownerUserId") String ownerUserId,
                                      @Param("ownerName") String ownerName);

    /** 指定周内的已完成任务（按完成时间倒序）；reqId 非空时只看该项目 */
    List<Task> selectCompletedBetween(@Param("workspaceId") String workspaceId,
                                      @Param("viewerId") String viewerId,
                                      @Param("reqId") String reqId,
                                      @Param("ownerUserId") String ownerUserId,
                                      @Param("ownerName") String ownerName,
                                      @Param("from") LocalDate from, @Param("before") LocalDate before);

    /** 进度 100% 但不在已完成列的任务 */
    List<Task> selectPendingDone(@Param("workspaceId") String workspaceId,
                                 @Param("viewerId") String viewerId,
                                 @Param("reqId") String reqId,
                                 @Param("ownerUserId") String ownerUserId,
                                 @Param("ownerName") String ownerName);

    /**
     * 周回顾「进行中」：非待处理 / 非已完成且进度 &lt; 100。
     * history=true 时再收敛到「该周有日志活动」且「周结束前已创建」。
     */
    List<Task> selectProgressTasks(@Param("workspaceId") String workspaceId,
                                   @Param("viewerId") String viewerId,
                                   @Param("reqId") String reqId,
                                   @Param("ownerUserId") String ownerUserId,
                                   @Param("ownerName") String ownerName,
                                   @Param("from") LocalDate from, @Param("before") LocalDate before,
                                   @Param("history") boolean history);

    /** 周回顾：未完成任务计数与到期分布 */
    com.hourglass.dto.ReviewCountRow countReviewStatus(@Param("workspaceId") String workspaceId,
                                                       @Param("viewerId") String viewerId,
                                                       @Param("reqId") String reqId,
                                                       @Param("ownerUserId") String ownerUserId,
                                                       @Param("ownerName") String ownerName,
                                                       @Param("today") LocalDate today);

    /** 未删除任务总数（估时统计的分母） */
    int countLive(@Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId);

    /** 估时统计：只取填了预估的任务及其累计工时 */
    List<Task> selectEstimateTasks(@Param("workspaceId") String workspaceId,
                                   @Param("viewerId") String viewerId);

    /** AI 拆分 few-shot：同项目若干条已有标题（保持旧 selectAll 顺序） */
    List<String> selectTitlesByReq(@Param("workspaceId") String workspaceId,
                                   @Param("reqId") String reqId, @Param("limit") int limit);

    /** AI 工作项整理成文档：按 ID 批量取当前空间内的任务（调用方校验项目一致与可见性） */
    List<Task> selectByIdsInWorkspace(@Param("workspaceId") String workspaceId, @Param("ids") List<String> ids);

    /** 文档陈旧检测：含回收站任务，用于判断文档更新后新增 / 修改 / 删除 */
    List<Task> selectByReqDocForStaleness(@Param("workspaceId") String workspaceId,
                                          @Param("reqDocId") String reqDocId);

    /** AI 体检：某需求下的任务（只取展示 / 判定所需列） */
    List<Task> selectByReqDoc(@Param("workspaceId") String workspaceId,
                              @Param("reqDocId") String reqDocId);

    /** 文档详情「关联任务」分页：viewerId 非空时排除任务所在项目对查看者隐藏的项（跨项目引用口径） */
    List<Task> selectByReqDocPage(@Param("workspaceId") String workspaceId, @Param("reqDocId") String reqDocId,
                                  @Param("viewerId") String viewerId,
                                  @Param("offset") int offset, @Param("limit") int limit);

    int countActiveByReqDoc(@Param("workspaceId") String workspaceId, @Param("reqDocId") String reqDocId,
                            @Param("viewerId") String viewerId);

    /** AI 落库去重：空间内当前用户可见的任务标题（viewerId 非空时排除隐藏项目） */
    List<String> selectTitles(@Param("workspaceId") String workspaceId,
                              @Param("viewerId") String viewerId);

    /** 项目进度：一次 GROUP BY 汇总各项目的任务数 / 完成数 / 进度和 */
    List<com.hourglass.dto.ReqTaskAggRow> countByReq(@Param("workspaceId") String workspaceId);

    /** 逾期提醒规则：截止日不晚于阈值、仍未完成的工作项 */
    List<Task> selectAutomationOverdue(@Param("workspaceId") String workspaceId,
                                       @Param("threshold") LocalDate threshold);

    /** 个人周报：我负责的未完成工作项 + 本周内完成的工作项（一次取回由服务层汇总） */
    List<Task> selectWeeklyReportTasks(@Param("workspaceId") String workspaceId,
                                       @Param("userId") String userId,
                                       @Param("displayName") String displayName,
                                       @Param("from") LocalDateTime from,
                                       @Param("to") LocalDateTime to,
                                       @Param("limit") int limit);
}

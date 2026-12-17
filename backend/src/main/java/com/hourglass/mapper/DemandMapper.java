package com.hourglass.mapper;

import com.hourglass.dto.DemandQuery;
import com.hourglass.entity.Demand;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

@Mapper
public interface DemandMapper {

    List<Demand> selectByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    List<Demand> selectByWorkspace(@Param("workspaceId") String workspaceId);

    /** 新建需求时的相似度候选：只取可见项目、按更新时间倒序限量，描述截 400 字 */
    List<com.hourglass.dto.SimilarSourceRow> selectSimilarSources(@Param("workspaceId") String workspaceId,
                                                                  @Param("viewerId") String viewerId,
                                                                  @Param("excludeId") String excludeId,
                                                                  @Param("limit") int limit);

    /** 可合并需求候选：只取可见项目、未归属为空、活跃状态与同项目，可按项目收窄，描述截 400 字 */
    List<com.hourglass.dto.SimilarSourceRow> selectMergeCandidates(@Param("workspaceId") String workspaceId,
                                                                   @Param("viewerId") String viewerId,
                                                                   @Param("projectId") String projectId,
                                                                   @Param("limit") int limit);

    /** 分页：筛选/排序/LIMIT 全在 SQL 完成 */
    List<Demand> selectPage(@Param("q") DemandQuery query);

    /** 分页总数（与 selectPage 同一 WHERE） */
    int countPage(@Param("q") DemandQuery query);

    /** 各状态计数（status 条件由调用方置空，即忽略状态） */
    List<Map<String, Object>> countGroupByStatus(@Param("q") DemandQuery query);

    /** 看板筛选项计数：按 优先级 × 类型 × 模块 一次分组，由调用方聚合成三个维度 */
    List<Map<String, Object>> countGroupByFacets(@Param("q") DemandQuery query);

    /** 搜索页项目筛选项计数：与当前搜索/状态/优先级条件同口径 */
    List<Map<String, Object>> countGroupByReqScoped(@Param("q") DemandQuery query);

    /** 已排期交付阶段计数：使用与工作项、用例、发布明细相同的证据口径 */
    List<Map<String, Object>> countGroupByDeliveryStage(@Param("q") DemandQuery query);

    /** 工作页指标：只返回一行聚合结果，不加载需求明细 */
    Map<String, Object> workpageMetrics(@Param("q") DemandQuery query);

    /** 交付驾驶舱版本筛选项：按当前其他筛选条件聚合 */
    List<Map<String, Object>> selectWorkpageVersions(@Param("q") DemandQuery query);

    /** 待确认汇总：与队列同一筛选口径，按原因聚合；snoozed 计数由调用方另查。 */
    Map<String, Object> confirmCounts(@Param("q") DemandQuery query);

    /** 待确认「稍后提醒」：同一需求同一人只保留一条到期时间。 */
    int upsertConfirmSnooze(@Param("workspaceId") String workspaceId,
                            @Param("demandId") String demandId,
                            @Param("userId") String userId,
                            @Param("until") java.time.LocalDateTime until);

    int deleteConfirmSnooze(@Param("workspaceId") String workspaceId,
                            @Param("demandId") String demandId,
                            @Param("userId") String userId);

    int deleteConfirmSnoozes(@Param("workspaceId") String workspaceId,
                             @Param("userId") String userId,
                             @Param("ids") List<String> ids);

    /** 项目列表需求计数：只返回聚合结果，不加载需求明细 */
    List<Map<String, Object>> countGroupByReq(@Param("workspaceId") String workspaceId);

    int countByStatus(@Param("workspaceId") String workspaceId, @Param("status") String status,
                      @Param("viewerId") String viewerId);

    Demand selectById(String id);

    /** 版本已排入的需求 ID：版本范围推荐时优先提示同一需求下的工作项 */
    List<String> selectIdsByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    /**
     * 按 id 批量取需求（限定空间）。用于存量跨项目关联的只读展示回填：
     * sql/106 口径 7 保留工作项与需求的跨项目关系，这些需求不在当前项目范围内。
     * 调用方需保证 ids 非空，IN 不成立时不要调用。
     */
    List<Demand> selectByIds(@Param("workspaceId") String workspaceId, @Param("ids") List<String> ids);

    /** 详情：附带交付证据、派生阶段与当前人工判定（q.workspaceId 必填）。 */
    Demand selectDetail(@Param("q") DemandQuery query, @Param("id") String id);

    /**
     * 完成判定证据：真实发布 / 人工交付判定 / 工作项与用例结果。
     * 与交付阶段派生同一口径，单条需求使用，避免为一次判定拉全量需求。
     */
    Map<String, Object> selectCompletionEvidence(@Param("workspaceId") String workspaceId,
                                                 @Param("demandId") String demandId);

    /** 自动完成：只允许 已排期 → 已完成，返回 0 表示状态已被其他写路径改变。 */
    int markDone(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 完成条件不再成立：只允许 已完成 → 已排期，保留目标版本与计划日期。 */
    int reopenFromDone(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 项目锁之后使用当前读，避免 REPEATABLE READ 的旧快照。 */
    Demand selectByIdForUpdate(@Param("workspaceId") String workspaceId, @Param("id") String id);

    com.hourglass.entity.ProjectVersion selectScheduleVersion(@Param("workspaceId") String workspaceId,
            @Param("reqId") String reqId, @Param("id") String id);

    List<Demand> selectByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    /** 版本统计用：一次取多个版本的目标需求（排除已关闭/驳回/取消） */
    List<Demand> selectByVersions(@Param("workspaceId") String workspaceId,
            @Param("versionIds") List<String> versionIds);

    /** 版本关闭 / 取消 / 删除时清空指向它的需求候选 */
    int clearCandidateVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    /** 需求详情关联任务：任务实际版本与发布时间，区别于需求目标版本。 */
    List<com.hourglass.entity.Task> selectDemandTasks(@Param("workspaceId") String workspaceId,
            @Param("demandId") String demandId, @Param("offset") int offset, @Param("limit") int limit);

    /** 排期带入候选：需求名下尚未绑定该版本的工作项（已删除不计）。 */
    List<com.hourglass.entity.Task> selectVersionCandidates(@Param("workspaceId") String workspaceId,
            @Param("demandId") String demandId, @Param("versionId") String versionId,
            @Param("offset") int offset, @Param("limit") int limit);

    int countVersionCandidates(@Param("workspaceId") String workspaceId,
            @Param("demandId") String demandId, @Param("versionId") String versionId);

    int insert(Demand demand);


    int update(Demand demand);

    /**
     * 认领评审：只写评审人与 revision，条件同时限定「待评审 + 未指派」，
     * 并发认领只有一人成功；返回 0 表示状态或评审人已变化。
     */
    int claimReviewer(@Param("workspaceId") String workspaceId, @Param("id") String id,
                      @Param("userId") String userId);

    /** 仅更换所属项目与模块，避免把整行字段一起写回；仍按 revision 做 CAS。 */
    int updateProject(Demand demand);

    /** 看板列内手动排序：只写 sort_rank，不递增 revision。 */
    int updateSortRank(@Param("workspaceId") String workspaceId, @Param("id") String id, @Param("rank") int rank);

    int deleteById(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /* ---------------- 回收站（P0-1） ---------------- */

    List<com.hourglass.dto.DemandRecycleRow> selectRecyclePage(
            @Param("q") com.hourglass.dto.DemandRecycleQuery query);

    int countRecyclePage(@Param("q") com.hourglass.dto.DemandRecycleQuery query);

    /** 删除前预览：关联工作项 / 用例 / 文档 / 关注人数量，只读。 */
    Map<String, Object> selectDeletePreview(@Param("workspaceId") String workspaceId,
                                            @Param("id") String id);

    /** 软删除：只写删除标记，关联数据全部保留；重复删除返回 0。 */
    int markDeleted(@Param("workspaceId") String workspaceId, @Param("id") String id,
                    @Param("userId") String userId, @Param("userName") String userName,
                    @Param("reason") String reason);

    /** 从回收站恢复：清空删除标记，其余字段保持删除前原样。 */
    int restoreDeleted(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 彻底删除：物理删除，仅对已在回收站的记录生效。 */
    int purgeDeletedById(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 到期自动清理：返回超过 30 天仍留在回收站的需求 ID（由调用方逐条物理清理）。 */
    List<String> selectExpiredDeletedIds();

    Demand selectDeletedByIdForUpdate(@Param("workspaceId") String workspaceId,
                                      @Param("id") String id);

    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);

    int deleteLogsByWorkspace(@Param("workspaceId") String workspaceId);

    /** 单条需求被删除时清掉它的流转日志，避免留下指向已删记录的孤儿行 */
    int deleteLogsByDemand(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId);

    /** 甘特批量：每条需求最后一次通过/拒绝/排期/调期/取消时间 */
    List<Map<String, Object>> selectLogTimeline(@Param("workspaceId") String workspaceId,
                                                @Param("ids") List<String> ids);

    /** 甘特批量：关联文档首建/最晚发布与发布数（可见范围与文档列表一致） */
    List<Map<String, Object>> selectDocTimeline(@Param("workspaceId") String workspaceId,
                                                @Param("ids") List<String> ids,
                                                @Param("viewerId") String viewerId,
                                                @Param("userId") String userId,
                                                @Param("seeAllDrafts") boolean seeAllDrafts);

    /** 甘特批量：关联工作项完成数与最晚完成日 */
    List<Map<String, Object>> selectTaskTimeline(@Param("workspaceId") String workspaceId,
                                                 @Param("ids") List<String> ids);

    /** 甘特批量：真实开工日（首次离开待处理 / 首次计时），不含计划开始日期 */
    List<Map<String, Object>> selectTaskStartTimeline(@Param("workspaceId") String workspaceId,
                                                      @Param("ids") List<String> ids);

    /** 甘特批量：用例执行起止与未执行 / 未通过数 */
    List<Map<String, Object>> selectTestTimeline(@Param("workspaceId") String workspaceId,
                                                 @Param("ids") List<String> ids);

    /** 甘特批量：需求快照中成功产品发布条目的最晚实际发布日期，不依赖当前目标或任务关联。 */
    List<Map<String, Object>> selectDemandReleaseTimeline(@Param("workspaceId") String workspaceId,
                                                         @Param("ids") List<String> ids);

    List<com.hourglass.entity.VersionRelease> selectActualRecords(@Param("workspaceId") String workspaceId,
                                                                 @Param("ids") List<String> ids);

    int insertLog(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId,
                  @Param("action") String action, @Param("note") String note, @Param("operator") String operator);

    /** 保留文字日志，并追加结构化 before/after 快照（JSON 字符串） */
    int insertChangeLog(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId,
                        @Param("action") String action, @Param("note") String note,
                        @Param("operator") String operator, @Param("changeData") String changeData);

    List<Map<String, Object>> selectLogs(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId,
                                         @Param("offset") int offset, @Param("limit") int limit);

    int countLogs(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId);

    int deleteLogsByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 版本被覆盖重建、需求池未随备份恢复时：清掉指向旧版本ID的目标版本 */
    default int clearVersionRefsByWorkspace(String workspaceId) {
        return clearVersionRefs(workspaceId, null);
    }

    /** 删除版本/恢复备份时，同样逐条使用旧 revision CAS，不能绕过需求并发保护。 */
    default int clearVersionRefsByVersion(String workspaceId, String versionId) {
        return clearVersionRefs(workspaceId, versionId);
    }

    default int clearVersionRefs(String workspaceId, String versionId) {
        int changed = 0;
        for (Demand demand : selectByWorkspace(workspaceId)) {
            if (demand.getVersionId() == null
                    || (versionId != null && !versionId.equals(demand.getVersionId()))) {
                continue;
            }
            demand.setVersionId(null);
            if (update(demand) != 1) {
                throw com.hourglass.common.AppException.conflict("需求已被其他人修改，请刷新后重试");
            }
            changed++;
        }
        return changed;
    }
}

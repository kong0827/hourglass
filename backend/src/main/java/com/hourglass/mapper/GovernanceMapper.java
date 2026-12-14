package com.hourglass.mapper;

import com.hourglass.dto.DemandCandidateRow;
import com.hourglass.dto.GovernanceBatchRow;
import com.hourglass.dto.GovernanceOverview;
import com.hourglass.dto.GovernanceTaskRow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 关联治理读取与批次持久化。
 *
 * <p>清单查询共用「成员被设为 none 的项目不可见」口径，与需求池、看板列表一致；
 * 归因写入本身仍走 TaskCommandService，权限与字段口径不在这里复制。
 */
@Mapper
public interface GovernanceMapper {

    int countUnlinkedTasks(@Param("workspaceId") String workspaceId,
                           @Param("viewerId") String viewerId,
                           @Param("projectId") String projectId,
                           @Param("ownerUserId") String ownerUserId,
                           @Param("includeIgnored") boolean includeIgnored);

    List<GovernanceOverview.GovernanceRow> selectUnlinkedTasks(@Param("workspaceId") String workspaceId,
                                                               @Param("viewerId") String viewerId,
                                                               @Param("projectId") String projectId,
                                                               @Param("ownerUserId") String ownerUserId,
                                                               @Param("includeIgnored") boolean includeIgnored,
                                                               @Param("limit") int limit,
                                                               @Param("offset") int offset);

    int countDemandsWithoutTask(@Param("workspaceId") String workspaceId,
                                @Param("viewerId") String viewerId,
                                @Param("projectId") String projectId,
                                @Param("ownerUserId") String ownerUserId,
                                @Param("includeIgnored") boolean includeIgnored);

    List<GovernanceOverview.GovernanceRow> selectDemandsWithoutTask(@Param("workspaceId") String workspaceId,
                                                                    @Param("viewerId") String viewerId,
                                                                    @Param("projectId") String projectId,
                                                                    @Param("ownerUserId") String ownerUserId,
                                                                    @Param("includeIgnored") boolean includeIgnored,
                                                                    @Param("limit") int limit,
                                                                    @Param("offset") int offset);

    int countDemandsWithoutDoc(@Param("workspaceId") String workspaceId,
                               @Param("viewerId") String viewerId,
                               @Param("projectId") String projectId,
                               @Param("ownerUserId") String ownerUserId,
                               @Param("includeIgnored") boolean includeIgnored);

    List<GovernanceOverview.GovernanceRow> selectDemandsWithoutDoc(@Param("workspaceId") String workspaceId,
                                                                   @Param("viewerId") String viewerId,
                                                                   @Param("projectId") String projectId,
                                                                   @Param("ownerUserId") String ownerUserId,
                                                                   @Param("includeIgnored") boolean includeIgnored,
                                                                   @Param("limit") int limit,
                                                                   @Param("offset") int offset);

    List<GovernanceOverview.OwnerCount> selectUnlinkedTaskOwners(@Param("workspaceId") String workspaceId,
                                                                 @Param("viewerId") String viewerId,
                                                                 @Param("projectId") String projectId,
                                                                 @Param("ownerUserId") String ownerUserId);

    List<GovernanceOverview.OwnerCount> selectDemandTaskOwners(@Param("workspaceId") String workspaceId,
                                                               @Param("viewerId") String viewerId,
                                                               @Param("projectId") String projectId,
                                                               @Param("ownerUserId") String ownerUserId);

    List<GovernanceOverview.OwnerCount> selectDemandDocOwners(@Param("workspaceId") String workspaceId,
                                                              @Param("viewerId") String viewerId,
                                                              @Param("projectId") String projectId,
                                                              @Param("ownerUserId") String ownerUserId);

    List<GovernanceTaskRow> selectTaskRows(@Param("workspaceId") String workspaceId,
                                           @Param("ids") List<String> ids,
                                           @Param("viewerId") String viewerId);

    List<DemandCandidateRow> selectDemandCandidates(@Param("workspaceId") String workspaceId,
                                                    @Param("projectId") String projectId,
                                                    @Param("viewerId") String viewerId,
                                                    @Param("limit") int limit);

    List<GovernanceTaskRow> selectProjectUnlinkedTasks(@Param("workspaceId") String workspaceId,
                                                       @Param("projectId") String projectId,
                                                       @Param("viewerId") String viewerId,
                                                       @Param("limit") int limit);

    int countDemandTasks(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId);

    int countDemandDocs(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId);

    int upsertIgnore(@Param("workspaceId") String workspaceId,
                     @Param("kind") String kind,
                     @Param("targetId") String targetId,
                     @Param("reason") String reason,
                     @Param("createdBy") String createdBy);

    int deleteIgnore(@Param("workspaceId") String workspaceId,
                     @Param("kind") String kind,
                     @Param("targetId") String targetId);

    int insertBatch(@Param("id") String id,
                    @Param("workspaceId") String workspaceId,
                    @Param("userId") String userId,
                    @Param("batchNo") String batchNo,
                    @Param("itemCount") int itemCount);

    int updateBatchCount(@Param("workspaceId") String workspaceId,
                         @Param("batchId") String batchId,
                         @Param("itemCount") int itemCount);

    int insertBatchItem(@Param("batchId") String batchId,
                        @Param("targetType") String targetType,
                        @Param("targetId") String targetId,
                        @Param("field") String field,
                        @Param("beforeValue") String beforeValue,
                        @Param("beforeLabel") String beforeLabel,
                        @Param("afterValue") String afterValue,
                        @Param("afterLabel") String afterLabel);

    GovernanceBatchRow selectBatch(@Param("workspaceId") String workspaceId, @Param("batchId") String batchId);

    List<GovernanceBatchRow> selectBatchItems(@Param("batchId") String batchId);

    int markBatchUndone(@Param("workspaceId") String workspaceId, @Param("batchId") String batchId);
}

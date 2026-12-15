package com.hourglass.mapper;

import com.hourglass.entity.DeliveryNote;
import com.hourglass.entity.DeliveryNotePlan;
import com.hourglass.entity.DeliveryNoteShare;
import com.hourglass.entity.DeliveryNoteShareVisit;
import com.hourglass.entity.DeliveryNoteSnapshot;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface DeliveryNoteMapper {

    DeliveryNote selectByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    DeliveryNote selectByVersionForUpdate(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    int upsert(DeliveryNote note);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);

    DeliveryNotePlan selectPlanByPlan(@Param("workspaceId") String workspaceId, @Param("planId") String planId);

    DeliveryNotePlan selectPlanByPlanForUpdate(@Param("workspaceId") String workspaceId, @Param("planId") String planId);

    int upsertPlan(DeliveryNotePlan note);

    int deletePlanNotesByWorkspace(@Param("workspaceId") String workspaceId);

    int insertSnapshot(DeliveryNoteSnapshot snapshot);

    DeliveryNoteSnapshot selectSnapshotById(@Param("id") String id);

    /** 列表不带 payload：一份文档几十 KB，列表只需要编号与摘要 */
    List<DeliveryNoteSnapshot> selectSnapshotsByVersion(@Param("workspaceId") String workspaceId,
                                                       @Param("versionId") String versionId);

    int countSnapshotsByVersion(@Param("workspaceId") String workspaceId,
                                @Param("versionId") String versionId);

    List<DeliveryNoteSnapshot> selectSnapshotsByVersionPage(@Param("workspaceId") String workspaceId,
                                                            @Param("versionId") String versionId,
                                                            @Param("offset") int offset,
                                                            @Param("limit") int limit);

    Integer selectMaxSeq(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    List<String> selectSnapshotIdsByVersion(@Param("workspaceId") String workspaceId,
                                            @Param("versionId") String versionId);

    List<DeliveryNoteSnapshot> selectSnapshotsByScope(@Param("workspaceId") String workspaceId,
                                                      @Param("scopeType") String scopeType,
                                                      @Param("scopeId") String scopeId);

    int countSnapshotsByScope(@Param("workspaceId") String workspaceId,
                              @Param("scopeType") String scopeType,
                              @Param("scopeId") String scopeId);

    List<DeliveryNoteSnapshot> selectSnapshotsByScopePage(@Param("workspaceId") String workspaceId,
                                                          @Param("scopeType") String scopeType,
                                                          @Param("scopeId") String scopeId,
                                                          @Param("offset") int offset,
                                                          @Param("limit") int limit);

    Integer selectMaxSeqByScope(@Param("workspaceId") String workspaceId,
                                @Param("scopeType") String scopeType,
                                @Param("scopeId") String scopeId);

    List<String> selectSnapshotIdsByScope(@Param("workspaceId") String workspaceId,
                                          @Param("scopeType") String scopeType,
                                          @Param("scopeId") String scopeId);

    int deleteSnapshotsByWorkspace(@Param("workspaceId") String workspaceId);

    DeliveryNoteShare selectShareBySnapshot(@Param("workspaceId") String workspaceId,
                                            @Param("snapshotId") String snapshotId);

    DeliveryNoteShare selectShareByToken(@Param("token") String token);

    int upsertShare(DeliveryNoteShare share);

    int deleteShare(@Param("workspaceId") String workspaceId, @Param("snapshotId") String snapshotId);

    int increaseViewCount(@Param("workspaceId") String workspaceId, @Param("snapshotId") String snapshotId);

    int insertShareVisit(DeliveryNoteShareVisit visit);

    List<DeliveryNoteShareVisit> selectShareVisits(@Param("workspaceId") String workspaceId,
                                                   @Param("snapshotId") String snapshotId,
                                                   @Param("limit") int limit);

    int countShareVisits(@Param("workspaceId") String workspaceId,
                         @Param("snapshotId") String snapshotId);

    List<DeliveryNoteShareVisit> selectShareVisitsPage(@Param("workspaceId") String workspaceId,
                                                       @Param("snapshotId") String snapshotId,
                                                       @Param("offset") int offset,
                                                       @Param("limit") int limit);

    int countShareVisitsSince(@Param("workspaceId") String workspaceId,
                              @Param("snapshotId") String snapshotId,
                              @Param("since") java.time.LocalDateTime since);

    /** 按链接与动作统计窗口内的访问记录，用于密码失败限流。 */
    int countShareAttempts(@Param("token") String token, @Param("action") String action,
                           @Param("since") java.time.LocalDateTime since);

    int deleteShareVisitsByWorkspace(@Param("workspaceId") String workspaceId);

    int deleteSharesByWorkspace(@Param("workspaceId") String workspaceId);
}
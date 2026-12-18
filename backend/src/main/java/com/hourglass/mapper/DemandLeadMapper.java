package com.hourglass.mapper;

import com.hourglass.entity.DemandLead;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface DemandLeadMapper {

    int insert(DemandLead lead);

    DemandLead selectById(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 串行化同一条线索的 convert / merge / reject（须在事务内调用） */
    DemandLead selectByIdForUpdate(@Param("workspaceId") String workspaceId, @Param("id") String id);

    List<DemandLead> selectPage(@Param("workspaceId") String workspaceId,
                                @Param("status") String status,
                                @Param("q") String q,
                                @Param("leadNo") Integer leadNo,
                                @Param("sourceType") String sourceType,
                                @Param("mineUserId") String mineUserId,
                                @Param("demandId") String demandId,
                                @Param("offset") int offset,
                                @Param("limit") int limit);

    int countPage(@Param("workspaceId") String workspaceId,
                  @Param("status") String status,
                  @Param("q") String q,
                  @Param("leadNo") Integer leadNo,
                  @Param("sourceType") String sourceType,
                  @Param("mineUserId") String mineUserId,
                  @Param("demandId") String demandId);

    /** status 为空时统计全部 */
    int countByStatus(@Param("workspaceId") String workspaceId, @Param("status") String status);

    int countMine(@Param("workspaceId") String workspaceId, @Param("userId") String userId);

    int countToday(@Param("workspaceId") String workspaceId);

    /** 待梳理线索（查重比对用，只取必要列） */
    List<DemandLead> selectOpenTriage(@Param("workspaceId") String workspaceId, @Param("limit") int limit);

    int updateConverted(@Param("workspaceId") String workspaceId, @Param("id") String id,
                        @Param("demandId") String demandId);

    int updateMerged(@Param("workspaceId") String workspaceId, @Param("id") String id,
                     @Param("targetId") String targetId);

    int updateRejected(@Param("workspaceId") String workspaceId, @Param("id") String id,
                       @Param("reason") String reason, @Param("note") String note);

    /** 注册申请审批通过后按邮箱回填匿名线索的提交人账号 */
    int backfillSubmitterUser(@Param("workspaceId") String workspaceId, @Param("email") String email,
                              @Param("userId") String userId);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);
}

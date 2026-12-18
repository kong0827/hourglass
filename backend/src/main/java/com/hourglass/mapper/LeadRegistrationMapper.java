package com.hourglass.mapper;

import com.hourglass.entity.LeadRegistration;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface LeadRegistrationMapper {

    int insert(LeadRegistration registration);

    LeadRegistration selectById(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 串行化同一条申请的审批（须在事务内调用） */
    LeadRegistration selectByIdForUpdate(@Param("workspaceId") String workspaceId, @Param("id") String id);

    LeadRegistration selectPendingByEmail(@Param("workspaceId") String workspaceId, @Param("email") String email);

    List<LeadRegistration> selectPage(@Param("workspaceId") String workspaceId,
                                      @Param("status") String status,
                                      @Param("offset") int offset,
                                      @Param("limit") int limit);

    int countPage(@Param("workspaceId") String workspaceId, @Param("status") String status);

    int countPending(@Param("workspaceId") String workspaceId);

    int updateLeadId(@Param("workspaceId") String workspaceId, @Param("id") String id,
                     @Param("leadId") String leadId);

    int updateApproved(@Param("workspaceId") String workspaceId, @Param("id") String id,
                       @Param("userId") String userId, @Param("username") String username,
                       @Param("handledBy") String handledBy, @Param("handledByName") String handledByName,
                       @Param("handledAt") LocalDateTime handledAt, @Param("mailSent") boolean mailSent);

    int updateRejected(@Param("workspaceId") String workspaceId, @Param("id") String id,
                       @Param("handledBy") String handledBy, @Param("handledByName") String handledByName,
                       @Param("handledAt") LocalDateTime handledAt, @Param("handleNote") String handleNote);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);
}

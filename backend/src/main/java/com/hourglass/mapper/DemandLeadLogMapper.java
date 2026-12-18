package com.hourglass.mapper;

import com.hourglass.entity.DemandLeadLog;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface DemandLeadLogMapper {

    int insert(DemandLeadLog log);

    int countByLead(@Param("workspaceId") String workspaceId, @Param("leadId") String leadId);

    List<DemandLeadLog> selectPage(@Param("workspaceId") String workspaceId, @Param("leadId") String leadId,
                                   @Param("offset") int offset, @Param("limit") int limit);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);
}

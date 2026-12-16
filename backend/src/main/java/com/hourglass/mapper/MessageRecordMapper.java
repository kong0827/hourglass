package com.hourglass.mapper;

import com.hourglass.dto.MessageRecord;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface MessageRecordMapper {

    int count(@Param("workspaceId") String workspaceId, @Param("channel") String channel);

    List<MessageRecord> selectPage(@Param("workspaceId") String workspaceId,
                                   @Param("channel") String channel,
                                   @Param("offset") int offset,
                                   @Param("limit") int limit);
}

package com.hourglass.mapper;

import com.hourglass.dto.WorkSnoozeRow;
import com.hourglass.entity.WorkSnooze;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface WorkSnoozeMapper {

    int upsert(WorkSnooze snooze);

    WorkSnooze selectOne(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                         @Param("objectType") String objectType, @Param("objectId") String objectId);

    /**
     * 当前有效的稍后条目：工作项跨空间全取；其余类型只取当前空间。
     * 对象归属空间名一并返回，跨空间任务在面板上能看出在哪。
     */
    List<WorkSnoozeRow> selectActive(@Param("userId") String userId, @Param("workspaceId") String workspaceId,
                                     @Param("now") LocalDateTime now);

    int countActive(@Param("userId") String userId, @Param("workspaceId") String workspaceId,
                    @Param("now") LocalDateTime now);

    List<WorkSnoozeRow> selectActivePage(@Param("userId") String userId, @Param("workspaceId") String workspaceId,
                                         @Param("now") LocalDateTime now,
                                         @Param("offset") int offset, @Param("limit") int limit);

    int deleteById(@Param("id") String id, @Param("userId") String userId);

    int deleteExpired(@Param("userId") String userId, @Param("now") LocalDateTime now);
}

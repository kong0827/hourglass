package com.hourglass.mapper;

import com.hourglass.dto.OperationWorkspaceOption;
import com.hourglass.dto.PlatformOperationItem;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

/** 全站操作流水：跨空间聚合业务日志与安全审计，平台管理员只读。 */
@Mapper
public interface PlatformOperationMapper {

    List<PlatformOperationItem> selectPage(@Param("source") String source,
                                           @Param("category") String category,
                                           @Param("workspaceId") String workspaceId,
                                           @Param("actorId") String actorId,
                                           @Param("fromTs") LocalDateTime fromTs,
                                           @Param("toTs") LocalDateTime toTs,
                                           @Param("keyword") String keyword,
                                           @Param("offset") int offset,
                                           @Param("limit") int limit);

    int count(@Param("source") String source,
              @Param("category") String category,
              @Param("workspaceId") String workspaceId,
              @Param("actorId") String actorId,
              @Param("fromTs") LocalDateTime fromTs,
              @Param("toTs") LocalDateTime toTs,
              @Param("keyword") String keyword);

    List<OperationWorkspaceOption> selectWorkspaces();
}

package com.hourglass.mapper;

import com.hourglass.dto.VersionWatchRow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface VersionWatchMapper {

    int insertIgnore(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                     @Param("userId") String userId, @Param("addedBy") String addedBy);

    int delete(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
               @Param("userId") String userId);

    int countMine(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                  @Param("userId") String userId);

    int countWatchers(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    List<String> selectUserIdsByVersion(@Param("workspaceId") String workspaceId,
                                        @Param("versionId") String versionId);

    /** 当前用户在空间内关注的全部版本 ID（列表批量回填 watching 用） */
    List<String> selectWatchedVersionIds(@Param("workspaceId") String workspaceId,
                                         @Param("userId") String userId);

    /** 我的关注：进行中 + 所选时间窗内结束的已交付版本（since 为空表示全部历史） */
    int countMyWatched(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                       @Param("viewerId") String viewerId, @Param("since") java.time.LocalDateTime since);

    List<VersionWatchRow> selectMyWatched(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                                          @Param("viewerId") String viewerId, @Param("since") java.time.LocalDateTime since,
                                          @Param("offset") int offset, @Param("limit") int limit);

    int deleteByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);

    int deleteByWorkspaceUser(@Param("workspaceId") String workspaceId, @Param("userId") String userId);

    int deleteAllByUser(@Param("userId") String userId);
}

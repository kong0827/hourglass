package com.hourglass.mapper;

import com.hourglass.entity.VersionComment;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface VersionCommentMapper {

    int insert(VersionComment comment);

    VersionComment selectById(@Param("id") String id);

    List<VersionComment> selectTopByVersion(@Param("workspaceId") String workspaceId,
                                            @Param("versionId") String versionId,
                                            @Param("unresolvedOnly") boolean unresolvedOnly,
                                            @Param("offset") int offset, @Param("limit") int limit);

    List<VersionComment> selectRepliesByParents(@Param("workspaceId") String workspaceId,
                                                @Param("versionId") String versionId,
                                                @Param("parentIds") List<String> parentIds);

    int countByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    int countTopByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                          @Param("unresolvedOnly") boolean unresolvedOnly);

    int countUnresolvedByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    int updateResolve(@Param("workspaceId") String workspaceId, @Param("id") String id,
                      @Param("resolvedAt") LocalDateTime resolvedAt, @Param("resolvedBy") String resolvedBy);

    int updateContent(@Param("workspaceId") String workspaceId, @Param("id") String id,
                      @Param("content") String content, @Param("mentions") String mentions,
                      @Param("editedAt") LocalDateTime editedAt);

    int delete(@Param("workspaceId") String workspaceId, @Param("id") String id);

    int deleteByParent(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                       @Param("parentId") String parentId);

    int deleteByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    /** 版本删除前收集评论 id，用于级联清理评论附件 */
    List<String> selectIdsByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    /** 项目删除前收集评论 id，用于级联清理评论附件 */
    List<String> selectIdsByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 项目删除时按项目清理：评论强归属版本与项目 */
    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);
}

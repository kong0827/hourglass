package com.hourglass.mapper;

import com.hourglass.dto.ReqDocInvolvedActor;
import com.hourglass.dto.ReqDocInvolvedCounts;
import com.hourglass.dto.ReqDocInvolvedView;
import com.hourglass.entity.RequirementDocComment;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface RequirementDocCommentMapper {

    int insert(RequirementDocComment comment);

    RequirementDocComment selectById(@Param("id") String id);

    List<RequirementDocComment> selectByDoc(@Param("workspaceId") String workspaceId, @Param("docId") String docId,
                                            @Param("offset") int offset, @Param("limit") int limit);

    List<RequirementDocComment> selectByIds(@Param("workspaceId") String workspaceId,
                                            @Param("docId") String docId,
                                            @Param("ids") List<String> ids);

    List<RequirementDocComment> selectTopByDoc(@Param("workspaceId") String workspaceId, @Param("docId") String docId,
                                               @Param("unresolvedOnly") boolean unresolvedOnly,
                                               @Param("offset") int offset, @Param("limit") int limit);

    List<RequirementDocComment> selectRepliesByParents(@Param("workspaceId") String workspaceId,
                                                       @Param("docId") String docId,
                                                       @Param("parentIds") List<String> parentIds);

    int countByDoc(@Param("workspaceId") String workspaceId, @Param("docId") String docId);

    int countTopByDoc(@Param("workspaceId") String workspaceId, @Param("docId") String docId,
                      @Param("unresolvedOnly") boolean unresolvedOnly);

    int countUnresolvedByDoc(@Param("workspaceId") String workspaceId, @Param("docId") String docId);

    List<RequirementDocComment> selectByWorkspace(@Param("workspaceId") String workspaceId);

    /** 我参与的讨论：我评论过、被回复、被 @ 的顶层评论，按文档最近活动倒序 */
    List<ReqDocInvolvedView> selectInvolvedPage(@Param("workspaceId") String workspaceId,
                                                @Param("userId") String userId,
                                                @Param("viewerId") String viewerId,
                                                @Param("seeAllDrafts") boolean seeAllDrafts,
                                                @Param("unresolvedOnly") boolean unresolvedOnly,
                                                @Param("mentionOnly") boolean mentionOnly,
                                                @Param("offset") int offset,
                                                @Param("limit") int limit);

    ReqDocInvolvedCounts countInvolved(@Param("workspaceId") String workspaceId,
                                       @Param("userId") String userId,
                                       @Param("viewerId") String viewerId,
                                       @Param("seeAllDrafts") boolean seeAllDrafts);

    List<ReqDocInvolvedActor> selectInvolvedActors(@Param("workspaceId") String workspaceId,
                                                   @Param("rootIds") List<String> rootIds);

    int updateResolve(@Param("workspaceId") String workspaceId, @Param("id") String id,
                      @Param("resolvedAt") LocalDateTime resolvedAt, @Param("resolvedBy") String resolvedBy);

    int updateContent(@Param("workspaceId") String workspaceId, @Param("id") String id,
                      @Param("content") String content, @Param("mentions") String mentions,
                      @Param("editedAt") LocalDateTime editedAt);

    int updateReactions(@Param("workspaceId") String workspaceId, @Param("id") String id,
                        @Param("reactions") String reactions);

    int updateAnchors(@Param("workspaceId") String workspaceId, @Param("docId") String docId,
                      @Param("id") String id, @Param("quoteStart") Integer quoteStart,
                      @Param("quoteEnd") Integer quoteEnd);

    int updateTaskId(@Param("workspaceId") String workspaceId, @Param("id") String id,
                     @Param("taskId") String taskId);

    int clearTaskRefsByTaskIds(@Param("workspaceId") String workspaceId,
                               @Param("taskIds") List<String> taskIds);

    int delete(@Param("workspaceId") String workspaceId, @Param("id") String id);

    int deleteByParent(@Param("workspaceId") String workspaceId, @Param("docId") String docId,
                       @Param("parentId") String parentId);

    int deleteByDoc(@Param("workspaceId") String workspaceId, @Param("docId") String docId);

    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);
}

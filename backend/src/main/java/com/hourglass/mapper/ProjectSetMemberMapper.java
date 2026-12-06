package com.hourglass.mapper;

import com.hourglass.entity.ProjectSetMember;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface ProjectSetMemberMapper {

    List<ProjectSetMember> selectByWorkspace(@Param("workspaceId") String workspaceId);

    List<ProjectSetMember> selectByUser(@Param("workspaceId") String workspaceId,
                                        @Param("userId") String userId);

    ProjectSetMember selectOne(@Param("workspaceId") String workspaceId,
                               @Param("setId") String setId,
                               @Param("userId") String userId);

    int upsert(ProjectSetMember member);

    int deleteOne(@Param("workspaceId") String workspaceId,
                  @Param("setId") String setId,
                  @Param("userId") String userId);

    int deleteBySet(@Param("workspaceId") String workspaceId,
                    @Param("setId") String setId);

    int deleteByUser(@Param("workspaceId") String workspaceId,
                     @Param("userId") String userId);

    int deleteAllByWorkspace(@Param("workspaceId") String workspaceId);

    int deleteAllByUser(@Param("userId") String userId);
}

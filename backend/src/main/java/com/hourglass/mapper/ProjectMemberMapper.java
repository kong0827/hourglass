package com.hourglass.mapper;

import com.hourglass.entity.ProjectMember;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface ProjectMemberMapper {

    List<ProjectMember> selectByWorkspace(@Param("workspaceId") String workspaceId);

    List<ProjectMember> selectByUser(@Param("workspaceId") String workspaceId,
                                     @Param("userId") String userId);

    ProjectMember selectOne(@Param("workspaceId") String workspaceId,
                            @Param("projectId") String projectId,
                            @Param("userId") String userId);

    int upsert(ProjectMember member);

    /**
     * 为 assigned 成员补齐缺失项目的 none 种子行（不覆盖已有 write/read/none）。
     * 幂等：只插入 project_member 中还没有记录的成员×项目组合。
     */
    int seedAssignedNone(@Param("workspaceId") String workspaceId);

    /** 只删除项目级覆盖；项目集继承行与种子行保留，由调用方重新物化 */
    int deleteOverride(@Param("workspaceId") String workspaceId,
                       @Param("projectId") String projectId,
                       @Param("userId") String userId);

    /** 删除某项目上由项目集授权物化的行（项目换集 / 项目集删除前） */
    int deleteSetRowsByProject(@Param("workspaceId") String workspaceId,
                               @Param("projectId") String projectId);

    /** 删除某成员在某项目集项目上的继承行 */
    int deleteSetRowsByUserSet(@Param("workspaceId") String workspaceId,
                               @Param("userId") String userId,
                               @Param("setId") String setId);

    /** 删除某项目集下全部继承行（项目集删除前） */
    int deleteSetRowsBySet(@Param("workspaceId") String workspaceId,
                           @Param("setId") String setId);

    /** 把某成员的项目集授权展开到集内全部项目；不覆盖项目级覆盖 */
    int materializeSetGrant(@Param("workspaceId") String workspaceId,
                            @Param("userId") String userId,
                            @Param("setId") String setId,
                            @Param("access") String access);

    /** 项目新建 / 换集：把该集全部成员的授权展开到这一个项目；不覆盖项目级覆盖 */
    int materializeProjectSet(@Param("workspaceId") String workspaceId,
                              @Param("projectId") String projectId,
                              @Param("setId") String setId);

    int deleteOne(@Param("workspaceId") String workspaceId,
                  @Param("projectId") String projectId,
                  @Param("userId") String userId);

    int deleteByProject(@Param("workspaceId") String workspaceId,
                        @Param("projectId") String projectId);

    int deleteByUser(@Param("workspaceId") String workspaceId,
                     @Param("userId") String userId);

    int deleteAllByWorkspace(@Param("workspaceId") String workspaceId);

    int deleteAllByUser(@Param("userId") String userId);
}

package com.hourglass.mapper;

import com.hourglass.entity.Requirement;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface RequirementMapper {

    List<Requirement> selectAll(@Param("workspaceId") String workspaceId);

    List<Requirement> selectPage(@Param("workspaceId") String workspaceId,
                                 @Param("viewerId") String viewerId,
                                 @Param("offset") int offset, @Param("limit") int limit);

    int countVisible(@Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId);

    /** 未归档项目数：与列表同口径，「我的工作」用它判断空间里是否还没有项目 */
    int countActive(@Param("workspaceId") String workspaceId, @Param("viewerId") String viewerId);

    Requirement selectById(String id);

    /** 项目行锁 + 当前读：抢到锁后复查归档状态，避免用加锁前的快照判断 */
    Requirement selectByIdForUpdate(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 按 id 批量取项目名称（只取 id/name） */
    List<Requirement> selectNamesByIds(@Param("workspaceId") String workspaceId,
                                       @Param("ids") List<String> ids);

    /** 同一项目集下的所有项目（含容器项目）：公共区可见性与集内引用校验用 */
    List<Requirement> selectBySet(@Param("workspaceId") String workspaceId,
                                  @Param("setId") String setId);

    int insert(Requirement requirement);

    /** 空间内最大排序号；空空间返回 -1，新项目取 +1 排到末尾 */
    int selectMaxSortOrder(@Param("workspaceId") String workspaceId);

    int updateSortOrder(@Param("workspaceId") String workspaceId, @Param("id") String id,
                        @Param("sortOrder") int sortOrder);

    int update(Requirement requirement);

    /** 发布检查策略：strict / standard / loose */
    int updateReleasePolicy(@Param("workspaceId") String workspaceId, @Param("id") String id,
                            @Param("policy") String policy);

    /** 启用用例评审开关（sql/157）：0/1 */
    int updateCaseReviewEnabled(@Param("workspaceId") String workspaceId, @Param("id") String id,
                                @Param("enabled") int enabled);

    /** 项目集归组：null=解除归组；旧客户端不带该字段时不会调用 */
    int updateSetId(@Param("workspaceId") String workspaceId, @Param("id") String id,
                    @Param("setId") String setId);

    int setArchived(@Param("workspaceId") String workspaceId, @Param("id") String id,
                    @Param("archived") boolean archived);

    /** 标记首版上线日（阶段归组口径，见 sql/23） */
    int markFirstReleased(@Param("workspaceId") String workspaceId, @Param("id") String id,
                          @Param("date") java.time.LocalDate date);

    int deleteById(String id);

    int deleteAllByWorkspace(@Param("workspaceId") String workspaceId);

    int countByWorkspace(@Param("workspaceId") String workspaceId);
}

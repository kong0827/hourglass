package com.hourglass.mapper;

import com.hourglass.dto.VersionCoverageView;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface VersionProjectMapper {

    /** 显式覆盖项目；空表示版本只覆盖自身 req_id。 */
    List<String> selectProjectIds(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    /** 逐版本逐项目的任务/需求/发布事实；没有显式覆盖行时回落到 req_id。 */
    List<VersionCoverageView> selectCoverageViews(@Param("workspaceId") String workspaceId,
                                                  @Param("versionIds") List<String> versionIds);

    int insertBatch(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
                    @Param("projectIds") List<String> projectIds);

    int deleteByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);
}

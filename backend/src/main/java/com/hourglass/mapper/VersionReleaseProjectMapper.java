package com.hourglass.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface VersionReleaseProjectMapper {

    List<String> selectProjectIds(@Param("workspaceId") String workspaceId, @Param("releaseId") String releaseId);

    int insertBatch(@Param("workspaceId") String workspaceId, @Param("releaseId") String releaseId,
                    @Param("versionId") String versionId, @Param("projectIds") List<String> projectIds);

    int deleteByRelease(@Param("workspaceId") String workspaceId, @Param("releaseId") String releaseId);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);
}

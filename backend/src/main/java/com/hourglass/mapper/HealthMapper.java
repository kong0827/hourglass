package com.hourglass.mapper;

import com.hourglass.dto.HealthCaseRow;
import com.hourglass.dto.HealthDemandRow;
import com.hourglass.dto.HealthTaskRow;
import com.hourglass.dto.HealthVersionRow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 链路体检的只读查询：需求 → 工作项 → 用例 → 测试计划 → 发布证据。
 *
 * <p>范围只有两种：版本（versionId 非空）或项目（reqId）。所有列表都带 offset/limit，
 * 计数与明细分查，避免一次把整库拖进内存。
 */
@Mapper
public interface HealthMapper {

    int countDemands(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                     @Param("versionId") String versionId);

    int countTasks(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                   @Param("versionId") String versionId);

    int countCases(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                   @Param("versionId") String versionId);

    int countPlans(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                   @Param("versionId") String versionId);

    int countReleasedVersions(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                              @Param("versionId") String versionId);

    int countNoTask(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                    @Param("versionId") String versionId);

    List<HealthDemandRow> selectNoTask(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                                       @Param("versionId") String versionId,
                                       @Param("offset") int offset, @Param("limit") int limit);

    int countNoCase(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                    @Param("versionId") String versionId);

    List<HealthTaskRow> selectNoCase(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                                     @Param("versionId") String versionId,
                                     @Param("offset") int offset, @Param("limit") int limit);

    int countNoPlan(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                    @Param("versionId") String versionId);

    List<HealthCaseRow> selectNoPlan(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                                     @Param("versionId") String versionId,
                                     @Param("offset") int offset, @Param("limit") int limit);

    int countNoEvidence(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                        @Param("versionId") String versionId);

    List<HealthVersionRow> selectNoEvidence(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                                            @Param("versionId") String versionId,
                                            @Param("offset") int offset, @Param("limit") int limit);
}

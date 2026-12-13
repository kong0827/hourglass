package com.hourglass.mapper;

import com.hourglass.dto.RegressionCaseRow;
import com.hourglass.dto.RegressionDemandRow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 智能回归推荐的只读查询：直接候选复用 TestPlanMapper.selectCasesByVersion，
 * 这里只补「同模块历史失败」「版本需求覆盖缺口」与范围统计。
 */
@Mapper
public interface RegressionMapper {

    /** 版本范围内工作项所在目录 ID（去重，空目录不返回）；用于判断「同模块」 */
    List<String> selectVersionCategoryIds(@Param("workspaceId") String workspaceId,
                                          @Param("versionId") String versionId);

    /** 近 90 天失败 / 阻塞过、且验证的工作项落在给定目录的用例（已排除当前计划内用例） */
    List<RegressionCaseRow> selectRecentFailedCases(@Param("workspaceId") String workspaceId,
                                                    @Param("reqId") String reqId,
                                                    @Param("planId") String planId,
                                                    @Param("categoryIds") List<String> categoryIds,
                                                    @Param("limit") int limit);

    /** 版本需求里还没有任何用例的需求，先补用例再谈回归 */
    List<RegressionDemandRow> selectDemandGaps(@Param("workspaceId") String workspaceId,
                                               @Param("versionId") String versionId,
                                               @Param("limit") int limit);

    int countVersionDemands(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    int countVersionDemandsWithCases(@Param("workspaceId") String workspaceId,
                                     @Param("versionId") String versionId);
}

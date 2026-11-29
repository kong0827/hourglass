package com.hourglass.mapper;

import com.hourglass.dto.ProjectRiskView;
import com.hourglass.entity.ProjectRisk;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface ProjectRiskMapper {

    /**
     * @param status active=open+monitoring / closed / 具体状态 / all 或空=全部
     */
    List<ProjectRiskView> selectList(@Param("workspaceId") String workspaceId,
                                     @Param("reqId") String reqId,
                                     @Param("status") String status,
                                     @Param("ownerUserId") String ownerUserId);

    ProjectRisk selectById(@Param("workspaceId") String workspaceId, @Param("id") String id);

    ProjectRisk selectByIdForUpdate(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 同一工作项未关闭的风险，用于一键转风险去重。 */
    ProjectRisk selectOpenByTask(@Param("workspaceId") String workspaceId, @Param("taskId") String taskId);

    int insert(ProjectRisk risk);

    int update(ProjectRisk risk);

    int delete(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 彻底删除工作项时保留风险记录，只解除工作项引用。 */
    int clearTaskRefsByTaskIds(@Param("workspaceId") String workspaceId, @Param("taskIds") List<String> taskIds);

    /** 需求或版本被删除：风险仍在，但关联字段失效，置空后仍可继续跟进。 */
    int clearDemandRef(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId);

    int clearVersionRef(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    /** 项目删除：风险强归属项目，随项目一并清理。 */
    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 空间清空 / 覆盖导入：风险登记不属于备份格式的一部分，随工作数据清空。 */
    int deleteByWorkspace(@Param("workspaceId") String workspaceId);
}
package com.hourglass.mapper;

import com.hourglass.dto.TestPlanCaseView;
import com.hourglass.entity.TestPlanCase;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface TestPlanCaseMapper {

    int insert(TestPlanCase row);

    /** 已在计划内的用例 ID（圈选去重用） */
    List<String> selectCaseIds(@Param("planId") String planId);

    /** 计划内全部用例行（复制计划用，排除已删除用例） */
    List<TestPlanCase> selectAllByPlan(@Param("planId") String planId);

    /** 计划详情的用例行（本体信息 + 计划内结果） */
    List<TestPlanCaseView> selectViewByPlan(@Param("planId") String planId,
                                            @Param("offset") int offset, @Param("limit") int limit);

    int countByPlan(@Param("planId") String planId);

    /** 发布必测统计：passed / failed(含 blocked) / untested，一次聚合不拉计划内全部用例 */
    com.hourglass.dto.TestPlanRequiredStats selectRequiredStats(@Param("planId") String planId);

    /** 发布检查：按版本汇总其测试计划内的用例（同一用例多计划出现时由服务层取最差结果） */
    List<com.hourglass.dto.ReleaseCheckCase> selectEvidenceCasesByVersion(@Param("workspaceId") String workspaceId,
                                                                         @Param("versionId") String versionId);

    TestPlanCase selectByPlanAndCase(@Param("planId") String planId, @Param("caseId") String caseId);

    /** 批量执行结果回写（计划内口径） */
    int updateResult(@Param("planId") String planId, @Param("caseId") String caseId,
                     @Param("result") String result, @Param("note") String note,
                     @Param("by") String by, @Param("byUserId") String byUserId);

    /** 发布必测标记（逐条切换） */
    int updateRequired(@Param("planId") String planId, @Param("caseId") String caseId,
                       @Param("required") boolean required);

    /** 预分配执行人（assigneeUserId 为空表示取消分派） */
    int updateAssignee(@Param("planId") String planId, @Param("caseId") String caseId,
                       @Param("assigneeUserId") String assigneeUserId, @Param("assignee") String assignee);

    /** 计划详情「按执行人」进度：未分配归入 assigneeUserId 为空的一行 */
    List<com.hourglass.dto.PlanAssigneeStat> selectAssigneeStats(@Param("planId") String planId);

    /** 分派给我、计划未完成、项目可见且未归档的用例数（pendingOnly 只算未执行） */
    int countMyCases(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                     @Param("pendingOnly") boolean pendingOnly);

    /** 分派给我的用例明细：跨计划聚合，未执行优先、计划结束日近的在前 */
    List<com.hourglass.dto.MyTestTaskRow> selectMyCases(@Param("workspaceId") String workspaceId,
                                                        @Param("userId") String userId,
                                                        @Param("pendingOnly") boolean pendingOnly,
                                                        @Param("offset") int offset, @Param("limit") int limit);

    int deleteByPlanAndCase(@Param("planId") String planId, @Param("caseId") String caseId);

    int deleteByPlan(@Param("planId") String planId);

    /** 用例被删除时解除计划圈选（保留计划本体） */
    int deleteByCase(@Param("caseId") String caseId);

    /** 包含该用例的未完成计划名（draft / running），用于阻止用例被改到其他项目 */
    List<String> selectOpenPlanNamesByCase(@Param("workspaceId") String workspaceId, @Param("caseId") String caseId);

    /** 项目删除级联：计划随项目走 */
    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
}

package com.hourglass.mapper;

import com.hourglass.entity.TestCaseRun;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface TestCaseRunMapper {

    int insert(TestCaseRun run);

    /** 备份导出：空间下全部执行流水 */
    List<TestCaseRun> selectByWorkspace(@Param("workspaceId") String workspaceId);

    TestCaseRun selectLatestByCase(@Param("caseId") String caseId);

    /** 单条执行记录（失败证据附件按 run id 挂载，校验归属用） */
    TestCaseRun selectById(@Param("id") String id);

    /** 转缺陷时锁定该轮执行，避免并发为同一失败记录创建多个缺陷 */
    TestCaseRun selectByIdForUpdate(@Param("id") String id);

    /** 用例执行历史：最近在前，报告与详情共用 */
    List<TestCaseRun> selectByCase(@Param("workspaceId") String workspaceId,
                                   @Param("caseId") String caseId,
                                   @Param("offset") int offset, @Param("limit") int limit);

    int countByCase(@Param("workspaceId") String workspaceId, @Param("caseId") String caseId);

    /** 项目执行流水聚合事实行：dim=executor/environment/round，按维度+结果计数，轮次按用例内执行序号分桶 */
    List<java.util.Map<String, Object>> selectRunStats(@Param("workspaceId") String workspaceId,
                                                       @Param("reqId") String reqId);

    /** 执行统计下钻：某桶（dim+key）内的执行流水明细，轮次口径与 selectRunStats 一致 */
    List<com.hourglass.dto.CaseRunDrillRow> selectRunsByDimension(@Param("workspaceId") String workspaceId,
                                                                  @Param("reqId") String reqId,
                                                                  @Param("dim") String dim,
                                                                  @Param("key") String key,
                                                                  @Param("limit") int limit);

    int countRunsByDimension(@Param("workspaceId") String workspaceId,
                             @Param("reqId") String reqId,
                             @Param("dim") String dim,
                             @Param("key") String key);

    List<com.hourglass.dto.CaseRunDrillRow> selectRunsByDimensionPage(@Param("workspaceId") String workspaceId,
                                                                      @Param("reqId") String reqId,
                                                                      @Param("dim") String dim,
                                                                      @Param("key") String key,
                                                                      @Param("offset") int offset,
                                                                      @Param("limit") int limit);

    /** 最近失败转出缺陷时回填该轮流水（仅当该轮为 failed 时由服务层判断） */
    int updateBugTask(@Param("id") String id, @Param("bugTaskId") String bugTaskId);

    /** 缺陷反查用例：项目内执行流水记录过的 bug_task_id → 用例（同一缺陷同一用例去重） */
    List<com.hourglass.dto.CaseBugLink> selectBugCaseLinks(@Param("workspaceId") String workspaceId,
                                                           @Param("reqId") String reqId);

    int countBugCaseLinks(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    List<com.hourglass.dto.CaseBugLink> selectBugCaseLinksPage(@Param("workspaceId") String workspaceId,
                                                               @Param("reqId") String reqId,
                                                               @Param("offset") int offset,
                                                               @Param("limit") int limit);

    /** 缺陷详情反查来源用例：跨项目按 bug_task_id 聚合 */
    List<com.hourglass.dto.CaseBugLink> selectByBugTask(@Param("workspaceId") String workspaceId,
                                                        @Param("bugTaskId") String bugTaskId);

    /** 缺陷任务被彻底删除时解除引用 */
    int clearBugTaskRefs(@Param("workspaceId") String workspaceId,
                         @Param("taskIds") List<String> taskIds);

    /** 空间内任务整体清空时解除全部缺陷引用 */
    int clearAllBugTaskRefs(@Param("workspaceId") String workspaceId);

    int deleteByCase(@Param("workspaceId") String workspaceId, @Param("caseId") String caseId);

    /** 项目删除级联：按所属项目清流水 */
    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 空间级清理：删除/清空空间与覆盖导入共用 */
    int deleteByWorkspace(@Param("workspaceId") String workspaceId);
}

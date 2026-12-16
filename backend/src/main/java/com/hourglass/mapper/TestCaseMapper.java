package com.hourglass.mapper;

import com.hourglass.dto.TestCaseView;
import com.hourglass.entity.TestCase;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

@Mapper
public interface TestCaseMapper {

    TestCase selectById(@Param("id") String id);

    /** 导入缺陷时按编号/标题解析关联用例：项目内轻量字段，避免整行步骤 JSON */
    List<TestCase> selectMiniByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 用例覆盖版本：经验证工作项反查版本任务 → 项目版本（含集级版本），按版本去重 */
    List<com.hourglass.dto.CaseVersionRow> selectVersionsByCase(@Param("workspaceId") String workspaceId,
                                                                @Param("caseId") String caseId);

    int countVersionsByCase(@Param("workspaceId") String workspaceId, @Param("caseId") String caseId);

    List<com.hourglass.dto.CaseVersionRow> selectVersionsByCasePage(@Param("workspaceId") String workspaceId,
                                                                    @Param("caseId") String caseId,
                                                                    @Param("offset") int offset,
                                                                    @Param("limit") int limit);

    /** 备份导出：空间下全部用例 */
    List<TestCase> selectByWorkspace(@Param("workspaceId") String workspaceId);

    /** 项目下用例列表：带转出缺陷任务标题，按创建时间倒序（新的在前） */
    List<TestCaseView> selectViewByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 分页列表（筛选 + LIMIT 下推） */
    List<TestCaseView> selectViewByQuery(@Param("q") com.hourglass.dto.CaseQuery query);

    int countByQuery(@Param("q") com.hourglass.dto.CaseQuery query);

    /** 按筛选取全部命中 ID（批量动作 / 按筛选导出 / 圈选入计划 / 动态分组刷新），条数上限由服务层把关 */
    List<String> selectIdsByQuery(@Param("q") com.hourglass.dto.CaseQuery query);

    /** 批量动作前一次性取回用例本体（权限校验与撤销用的原归属） */
    List<TestCase> selectByIds(@Param("workspaceId") String workspaceId, @Param("ids") List<String> ids);

    /** 导出所选：与列表行同口径 */
    List<TestCaseView> selectViewByIds(@Param("workspaceId") String workspaceId, @Param("ids") List<String> ids);

    /** 分组段头计数（当前筛选范围内）：k + cnt + 各执行结果数 */
    List<Map<String, Object>> countGroupsByQuery(@Param("q") com.hourglass.dto.CaseQuery query);

    /** 自定义分组段头计数：多归属，段间可重叠 */
    List<Map<String, Object>> countGroupsBySet(@Param("q") com.hourglass.dto.CaseQuery query);

    /** 目录节点候选计数（不受当前筛选影响） */
    List<Map<String, Object>> countFacetsByModuleId(@Param("workspaceId") String workspaceId,
                                                    @Param("reqId") String reqId);

    /** 目录节点删除前检查：仍直接挂载的用例数 */
    int countByModuleId(@Param("workspaceId") String workspaceId, @Param("moduleId") String moduleId);

    /** 目录改名：同步 module 展示快照（关联与筛选仍只认 module_id） */
    int updateModuleSnapshot(@Param("workspaceId") String workspaceId, @Param("moduleId") String moduleId,
                             @Param("module") String module);

    /** 目录删除：把其下用例迁到目标目录，快照与 module_id 一起改 */
    int moveCasesToModule(@Param("workspaceId") String workspaceId, @Param("fromId") String fromId,
                          @Param("toId") String toId, @Param("module") String module);

    /** 手动排序：项目内当前最大值（新用例追加到末尾） */
    Integer maxSortOrder(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int updateSortOrder(@Param("workspaceId") String workspaceId, @Param("id") String id,
                        @Param("sortOrder") int sortOrder);

    /** 手动排序的当前顺序：目录内（__none = 未归类；null = 整个项目）按序号读取 */
    List<String> selectIdsForOrder(@Param("workspaceId") String workspaceId,
                                   @Param("reqId") String reqId,
                                   @Param("moduleId") String moduleId);

    /** 筛选下拉候选值（不受当前筛选影响） */
    List<String> selectModules(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 项目内已有用例标题（AI 生成时去重，避免同一功能重复建用例） */
    List<String> selectTitlesByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    List<String> selectOwners(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 创建人候选（显示名）：创建时写入一次，存量用例无记录 */
    List<String> selectCreators(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 筛选项计数（不受当前筛选影响）：模块 / 优先级 / 执行人 */
    List<Map<String, Object>> countFacetsByModule(@Param("workspaceId") String workspaceId,
                                                  @Param("reqId") String reqId);

    List<Map<String, Object>> countFacetsByPriority(@Param("workspaceId") String workspaceId,
                                                    @Param("reqId") String reqId);

    List<Map<String, Object>> countFacetsByOwner(@Param("workspaceId") String workspaceId,
                                                 @Param("reqId") String reqId);

    /** 创建人计数（不受当前筛选影响），键为显示名，空值归 __none */
    List<Map<String, Object>> countFacetsByCreator(@Param("workspaceId") String workspaceId,
                                                   @Param("reqId") String reqId);

    /** 项目用例概览：latest_status 计数（未执行不在此列，由调用方按总数反推） */
    List<Map<String, Object>> countGroupByStatus(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 最近执行区间与超 30 天未跑数：只统计执行过的用例 */
    Map<String, Object> selectLatestSpan(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 用例有效性补充：转出过缺陷的用例数 / 缺陷转出次数 / 长期未执行用例数 */
    Map<String, Object> selectEffectiveness(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int insert(TestCase testCase);


    int update(TestCase testCase);

    /** 批量改模块 / 优先级；moduleSet / prioritySet 为 false 时对应列不动 */
    int batchUpdate(@Param("workspaceId") String workspaceId,
                    @Param("ids") List<String> ids,
                    @Param("moduleSet") boolean moduleSet, @Param("module") String module,
                    @Param("moduleId") String moduleId,
                    @Param("prioritySet") boolean prioritySet, @Param("priority") String priority);

    /** 批量归类到目录节点（单归属）：只改 module_id 与展示快照 */
    int updateModuleBatch(@Param("workspaceId") String workspaceId,
                          @Param("ids") List<String> ids,
                          @Param("moduleId") String moduleId,
                          @Param("module") String module);

    int updateLatest(@Param("workspaceId") String workspaceId, @Param("id") String id,
                     @Param("status") String status, @Param("note") String note,
                     @Param("by") String by, @Param("byUserId") String byUserId);

    int updateLatestBug(@Param("workspaceId") String workspaceId, @Param("id") String id,
                        @Param("bugTaskId") String bugTaskId);

    /** 提交评审：draft/rejected/none → pending，记录提交人并清空上一次评审结论 */
    int submitReview(@Param("workspaceId") String workspaceId, @Param("id") String id,
                     @Param("requestedBy") String requestedBy);

    /** 评审结论：pending → approved / rejected，记录评审人与意见 */
    int decideReview(@Param("workspaceId") String workspaceId, @Param("id") String id,
                     @Param("status") String status, @Param("note") String note,
                     @Param("reviewedBy") String reviewedBy, @Param("reviewedByUserId") String reviewedByUserId);

    /** 评审被编辑后退回草稿：清空评审结论，保留提交人以便追责 */
    int resetReviewDraft(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 启用评审时把历史 none 用例批量转为 draft，让项目立即有一致的评审队列 */
    int markDraftForAllNone(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 项目待评审数（评审队列角标） */
    int countPendingReview(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 缺陷任务被彻底删除时解除引用，避免列表显示失效缺陷 */
    int clearBugTaskRefs(@Param("workspaceId") String workspaceId,
                         @Param("taskIds") List<String> taskIds);

    /** 空间内任务整体清空时解除全部缺陷引用（旧备份保留用例时也不会留下悬空缺陷） */
    int clearAllBugTaskRefs(@Param("workspaceId") String workspaceId);

    /** 需求删除级联：解除用例上的关联需求引用 */
    int clearDemandRefs(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId);

    /** 更换需求所属项目前检查：该需求是否已关联用例 */
    int countByDemandRef(@Param("workspaceId") String workspaceId, @Param("demandId") String demandId);

    /** 需求迁移：该需求主归口的全部用例，按 ID 顺序行锁 */
    List<TestCase> selectByDemandForUpdate(@Param("workspaceId") String workspaceId,
                                           @Param("demandId") String demandId);

    /** 需求迁移预览：这些用例在原项目测试计划里的圈选条数 */
    int countPlanCasesByDemand(@Param("workspaceId") String workspaceId,
                               @Param("demandId") String demandId);

    /** 需求迁移：测试计划属于原项目，圈选关系随用例迁出整体解除 */
    int deletePlanCasesByCaseIds(@Param("caseIds") List<String> caseIds);

    int delete(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 项目删除级联：用例数（确认提示用）与整项目用例清理 */
    int countByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 覆盖矩阵：按需求池需求聚合用例结果（含零用例的需求） */
    List<com.hourglass.dto.CaseCoverageRow> selectCoverageByDemand(@Param("workspaceId") String workspaceId,
                                                                   @Param("reqId") String reqId);

    int countCoverageByDemand(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                              @Param("q") String q, @Param("scope") String scope,
                              @Param("demandIds") List<String> demandIds);

    List<com.hourglass.dto.CaseCoverageRow> selectCoverageByDemandPage(@Param("workspaceId") String workspaceId,
                                                                       @Param("reqId") String reqId,
                                                                       @Param("q") String q,
                                                                       @Param("scope") String scope,
                                                                       @Param("demandIds") List<String> demandIds,
                                                                       @Param("offset") int offset,
                                                                       @Param("limit") int limit);

    /** 需求覆盖率汇总：一次 SQL 算「有用例 / 已执行 / 全通过」 */
    com.hourglass.dto.CaseCoverageSummary selectCoverageSummary(@Param("workspaceId") String workspaceId,
                                                                @Param("reqId") String reqId);

    /** 覆盖矩阵：未关联任何需求的用例单独成行 */
    com.hourglass.dto.CaseCoverageRow selectUnlinkedCoverage(@Param("workspaceId") String workspaceId,
                                                             @Param("reqId") String reqId);

    /** 是否存在未关联需求的用例：分页算 total 时先用存在性判断，避免每页都做聚合 */
    int existsUnlinkedCoverage(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                               @Param("failedOnly") boolean failedOnly);

    /** 全局搜索：跨项目匹配标题/模块/前置条件/编号，viewerId 非空时排除无权限项目 */
    List<com.hourglass.dto.SearchHit> searchVisible(@Param("workspaceId") String workspaceId,
                                                    @Param("viewerId") String viewerId,
                                                    @Param("q") String q,
                                                    @Param("caseNo") Integer caseNo,
                                                    @Param("limit") int limit);

    /**
     * 全局搜索（带范围）：在 searchVisible 的可见口径上叠加项目 / 执行结果 / 执行人 / 更新日期区间。
     * q 为空时只按范围返回；status=__untested 表示尚未执行。
     */
    List<com.hourglass.dto.SearchHit> searchFiltered(@Param("workspaceId") String workspaceId,
                                                     @Param("viewerId") String viewerId,
                                                     @Param("q") String q,
                                                     @Param("caseNo") Integer caseNo,
                                                     @Param("reqId") String reqId,
                                                     @Param("status") String status,
                                                     @Param("owner") String owner,
                                                     @Param("from") String from,
                                                     @Param("to") String to,
                                                     @Param("limit") int limit,
                                                     @Param("offset") int offset);

    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 空间级清理：删除/清空空间与覆盖导入共用 */
    int deleteByWorkspace(@Param("workspaceId") String workspaceId);

    /** 整空间删除专用：测试计划圈选行 / 测试计划 / 用例模块（备份不含这三类，导入覆盖时不清） */
    int deletePlanCasesByWorkspace(@Param("workspaceId") String workspaceId);

    int deletePlansByWorkspace(@Param("workspaceId") String workspaceId);

    int deleteModulesByWorkspace(@Param("workspaceId") String workspaceId);

    /** 新建用例查重候选：同空间内可查看项目的用例（标题为主，前置条件作描述相似度辅料） */
    List<com.hourglass.dto.SimilarSourceRow> selectSimilarCases(@Param("workspaceId") String workspaceId,
                                                                @Param("viewerId") String viewerId,
                                                                @Param("excludeId") String excludeId,
                                                                @Param("limit") int limit);
}

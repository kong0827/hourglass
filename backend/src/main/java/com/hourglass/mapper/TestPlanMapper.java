package com.hourglass.mapper;

import com.hourglass.dto.TestPlanView;
import com.hourglass.entity.TestPlan;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface TestPlanMapper {

    int insert(TestPlan plan);

    int update(TestPlan plan);

    TestPlan selectById(@Param("id") String id);

    /** 导入缺陷时按名称/ID 解析关联计划：只取定位与版本字段 */
    List<TestPlan> selectMiniByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 项目下计划列表（含圈选/执行汇总，一次聚合带回）；status 可选按状态过滤 */
    List<TestPlanView> selectViewByReq(@Param("workspaceId") String workspaceId,
                                       @Param("reqId") String reqId,
                                       @Param("versionId") String versionId,
                                       @Param("status") String status,
                                       @Param("offset") int offset, @Param("limit") int limit);

    int countByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId,
                   @Param("versionId") String versionId,
                   @Param("status") String status);

    /** 版本范围（工作项 → 用例）内的候选用例：带验证工作项，服务层按用例去重 */
    List<com.hourglass.dto.VersionTestCaseRow> selectCasesByVersion(@Param("workspaceId") String workspaceId,
                                                                    @Param("reqId") String reqId,
                                                                    @Param("versionId") String versionId);

    /** 版本范围内还没有任何用例的工作项（按计划所属项目收窄，集级版本不串项目） */
    List<com.hourglass.dto.VersionTestCaseRow> selectTasksWithoutCases(@Param("workspaceId") String workspaceId,
                                                                       @Param("reqId") String reqId,
                                                                       @Param("versionId") String versionId);

    /** 某版本下的全部计划：交付说明按版本下推，避免先截断项目近期计划再筛版本 */
    List<TestPlanView> selectViewByVersion(@Param("workspaceId") String workspaceId,
                                           @Param("versionId") String versionId);

    /** 某版本下各计划转出的缺陷 ID（已去重，排除回收站）：跨计划同一缺陷只计一次 */
    List<String> selectDefectIdsByVersion(@Param("workspaceId") String workspaceId,
                                          @Param("versionId") String versionId);

    /** 关联到某版本的测试计划数：发布检查据此区分「版本未关联计划」与「计划没有用例」 */
    int countByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    /** 已进入执行的计划数（running/done）：草稿计划不参与发布证据核对 */
    int countActiveByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    /** 列表批量：每个版本只取最新一条非草稿计划与执行结果，未关联计划的版本不返回行 */
    List<com.hourglass.dto.VersionTestPlanSummary> selectLatestSummaries(@Param("workspaceId") String workspaceId,
                                                                         @Param("versionIds") List<String> versionIds);

    TestPlanView selectViewById(@Param("id") String id);

    /** 报告发布证据：本项目最近更新的已完成计划（取不到则无证据，不拉全量计划列表） */
    TestPlanView selectLatestDoneByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    /** 计划状态流转（draft/running/done）：独立语句，避免与编辑信息互相覆盖 */
    int updateStatus(@Param("id") String id, @Param("status") String status);

    /** 只改关联版本，供批量关联版本使用 */
    int updateVersionId(@Param("id") String id, @Param("versionId") String versionId);

    int deleteById(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 项目删除级联 */
    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);
}

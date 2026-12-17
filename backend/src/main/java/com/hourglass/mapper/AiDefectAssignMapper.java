package com.hourglass.mapper;

import com.hourglass.dto.AiDefectAssignRow;
import com.hourglass.dto.AiDefectOwnerContextRow;
import com.hourglass.dto.AiDefectOwnerLoadRow;
import com.hourglass.dto.AiDefectOwnerMemberRow;
import com.hourglass.dto.AiDefectOwnerSimilarRow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 缺陷改派建议的只读查询。
 *
 * <p>可见范围与需求池、看板、治理清单同口径：成员被设为 none 的项目里的工作项不出现。
 * 建议只读，不改数据；真正的改派走既有工作项保存接口。
 */
@Mapper
public interface AiDefectAssignMapper {

    /** 按 ID 取缺陷行（带关联需求的评审人/创建人），过滤不可见与已删除 */
    List<AiDefectAssignRow> selectDefectRows(@Param("workspaceId") String workspaceId,
                                             @Param("ids") List<String> ids,
                                             @Param("viewerId") String viewerId);

    /** 同模块（分类）近期缺陷的负责人序列，按更新时间倒序，供众数统计 */
    List<String> selectCategoryRecentOwners(@Param("workspaceId") String workspaceId,
                                            @Param("categoryId") String categoryId,
                                            @Param("limit") int limit);

    /** 转缺陷弹窗上下文：用例 + 所属项目 + 关联需求（评审人/创建人）+ 模块 */
    AiDefectOwnerContextRow selectCaseContext(@Param("workspaceId") String workspaceId,
                                              @Param("caseId") String caseId);

    /** 待领取缺陷上下文：缺陷 + 所属项目 + 关联需求（评审人/创建人）+ 模块 */
    AiDefectOwnerContextRow selectTaskContext(@Param("workspaceId") String workspaceId,
                                              @Param("taskId") String taskId);

    /** 同项目缺陷（带负责人），用于相似缺陷负责人信号 */
    List<AiDefectOwnerSimilarRow> selectSimilarDefectRows(@Param("workspaceId") String workspaceId,
                                                          @Param("reqId") String reqId,
                                                          @Param("excludeTaskId") String excludeTaskId,
                                                          @Param("limit") int limit);

    /** 候选负责人的空间成员信息（校验成员/查看者/停用并补展示名与岗位） */
    List<AiDefectOwnerMemberRow> selectOwnerMembers(@Param("workspaceId") String workspaceId,
                                                    @Param("userIds") List<String> userIds);

    /** 候选负责人当前未完成工作项数（当前负载信号） */
    List<AiDefectOwnerLoadRow> selectOpenLoadRows(@Param("workspaceId") String workspaceId,
                                                  @Param("userIds") List<String> userIds);
}

package com.hourglass.mapper;

import com.hourglass.dto.AiDefectAssignRow;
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
}

package com.hourglass.mapper;

import com.hourglass.entity.TestBugLink;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/** 导入缺陷 ↔ 用例/计划关联：只增、查与清理，关联关系不参与计划执行统计。 */
@Mapper
public interface TestBugLinkMapper {

    int insert(TestBugLink link);

    /** 缺陷与用例是否已有手工追溯关联（重复点击不重复插入） */
    int countByBugAndCase(@Param("workspaceId") String workspaceId,
                          @Param("bugTaskId") String bugTaskId,
                          @Param("caseId") String caseId);

    /** 缺陷工作项被彻底删除：解除导入时建立的追溯关联 */
    int deleteByBugTaskIds(@Param("workspaceId") String workspaceId,
                           @Param("taskIds") List<String> taskIds);

    /** 空间清空 / 覆盖导入：任务与关联整体清空 */
    int deleteByWorkspace(@Param("workspaceId") String workspaceId);
}

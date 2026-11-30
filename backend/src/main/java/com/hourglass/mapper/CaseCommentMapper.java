package com.hourglass.mapper;

import com.hourglass.entity.CaseComment;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface CaseCommentMapper {

    List<CaseComment> selectByCaseId(@Param("workspaceId") String workspaceId, @Param("caseId") String caseId,
                                     @Param("offset") int offset, @Param("limit") int limit);

    int countByCaseId(@Param("workspaceId") String workspaceId, @Param("caseId") String caseId);

    CaseComment selectById(@Param("id") Long id);

    int insert(CaseComment comment);

    int deleteById(@Param("id") Long id);

    /** 用例删除时级联清理讨论 */
    int deleteByCase(@Param("workspaceId") String workspaceId, @Param("caseId") String caseId);

    /** 项目删除级联：用例行已无 req_id，按用例归属子查询清理 */
    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int deleteAllByWorkspace(@Param("workspaceId") String workspaceId);

    /** 备份导出：空间内全部用例评论（含已删用例残留，按用例映射跳过） */
    List<CaseComment> selectAllByWorkspace(@Param("workspaceId") String workspaceId);

    /** 备份导入：按批多值写入 */
    int insertBatch(@Param("list") List<CaseComment> list);
}

package com.hourglass.mapper;

import com.hourglass.entity.RequirementDocHistory;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface RequirementDocHistoryMapper {

    int insert(RequirementDocHistory history);

    /** 版本列表（不含正文，避免把多版大正文一次拉出来） */
    List<RequirementDocHistory> selectByDoc(@Param("workspaceId") String workspaceId,
                                            @Param("docId") String docId,
                                            @Param("offset") int offset, @Param("limit") int limit);

    int countByDoc(@Param("workspaceId") String workspaceId, @Param("docId") String docId);

    /** 最近一版快照是否由该作者在 minutes 分钟内保存（时间比较在库内做，避免应用与数据库时钟不一致） */
    int countRecentByAuthor(@Param("workspaceId") String workspaceId, @Param("docId") String docId,
                            @Param("userId") String userId, @Param("minutes") int minutes);

    /** 单个版本（含正文） */
    RequirementDocHistory selectById(@Param("id") String id);

    /** 最新一版快照（含正文与属性）：新快照落库前算「相对上一版」的变更摘要 */
    RequirementDocHistory selectLatest(@Param("workspaceId") String workspaceId, @Param("docId") String docId);

    /** 当前最大版本号（无历史时为 0） */
    int maxVersionNo(@Param("docId") String docId);

    /** 只保留最近 keep 版（按 version_no 倒序截断） */
    int deleteOld(@Param("docId") String docId, @Param("keep") int keep);

    int deleteByDoc(@Param("workspaceId") String workspaceId, @Param("docId") String docId);

    int deleteByReq(@Param("workspaceId") String workspaceId, @Param("reqId") String reqId);

    int deleteAllByWorkspace(@Param("workspaceId") String workspaceId);
}

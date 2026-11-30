package com.hourglass.mapper;

import com.hourglass.entity.ReqDocShare;
import com.hourglass.entity.ReqDocShareVisit;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface ReqDocShareMapper {

    ReqDocShare selectByDoc(@Param("workspaceId") String workspaceId, @Param("docId") String docId);

    ReqDocShare selectByToken(@Param("token") String token);

    int upsert(ReqDocShare share);

    int deleteByDoc(@Param("workspaceId") String workspaceId, @Param("docId") String docId);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);

    /** 已打开次数 +1；到达上限不再自增不阻断（上限判定在服务层按读到的次数做） */
    int increaseVisitCount(@Param("workspaceId") String workspaceId, @Param("docId") String docId);

    int insertVisit(ReqDocShareVisit visit);

    /** 统计窗口内某类访问（如 unlock_fail）次数，用于短密码暴力枚举锁定 */
    int countAttempts(@Param("token") String token, @Param("action") String action,
                      @Param("since") java.time.LocalDateTime since);
}

package com.hourglass.mapper;

import com.hourglass.entity.ReviewWeeklyDraft;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDate;

@Mapper
public interface ReviewWeeklyDraftMapper {

    ReviewWeeklyDraft select(@Param("workspaceId") String workspaceId,
                             @Param("reqId") String reqId,
                             @Param("weekStart") LocalDate weekStart);

    int upsert(ReviewWeeklyDraft draft);
}

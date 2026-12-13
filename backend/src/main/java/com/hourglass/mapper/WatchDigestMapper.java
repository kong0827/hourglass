package com.hourglass.mapper;

import com.hourglass.dto.WatchDigestRow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

/** 关注周摘要：跨五张关注表挑出「仍在进行、但长期没有变化」的对象。 */
@Mapper
public interface WatchDigestMapper {

    List<WatchDigestRow> selectStale(@Param("cutoff") LocalDateTime cutoff,
                                     @Param("limit") int limit);
}

package com.hourglass.mapper;

import com.hourglass.entity.AiDomainSetting;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface AiDomainMapper {

    List<AiDomainSetting> selectByWorkspace(@Param("workspaceId") String workspaceId);

    int upsert(AiDomainSetting setting);
}

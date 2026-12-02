package com.hourglass.mapper;

import com.hourglass.entity.PlatformSetting;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface PlatformSettingMapper {

    List<PlatformSetting> selectAll();

    int upsert(PlatformSetting setting);

    int deleteByKey(@Param("settingKey") String settingKey);
}

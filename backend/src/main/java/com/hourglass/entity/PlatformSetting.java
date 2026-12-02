package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 平台级运行参数：一行一个键，覆盖环境变量默认值。
 *
 * <p>只由平台管理员在「设置 → 平台 → 运行与限制」写入；读取统一走 PlatformSettings（带缓存）。
 */
@Data
public class PlatformSetting {

    private String settingKey;
    private String settingValue;
    /** 最近修改人显示名 */
    private String updatedBy;
    private LocalDateTime updatedAt;
}

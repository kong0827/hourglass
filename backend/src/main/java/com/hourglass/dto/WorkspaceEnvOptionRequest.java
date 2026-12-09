package com.hourglass.dto;

import lombok.Data;

@Data
public class WorkspaceEnvOptionRequest {
    /** 执行环境取值（浏览器 / 版本 / 设备 / 环境口径），最长 120 字 */
    private String name;
}

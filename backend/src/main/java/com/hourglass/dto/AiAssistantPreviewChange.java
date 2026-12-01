package com.hourglass.dto;

import lombok.Data;

/** 执行前预检的一行字段变化：before 为当前值，after 为本次将要写入的值 */
@Data
public class AiAssistantPreviewChange {

    /** 机器字段名，前端据此高亮或折叠；创建类为 kind/create 等 */
    private String field;
    /** 展示标签 */
    private String label;
    private String before;
    private String after;
}

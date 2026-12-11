package com.hourglass.dto;

import lombok.Data;

/** 发布检查中的缺陷证据行：只带判断和跳转所需字段。 */
@Data
public class ReleaseCheckDefect {

    private String id;
    private String projectId;
    private Integer itemNo;
    private String title;
    private String severity;
    private String severityName;
    private String owner;
    private String ownerUserId;
    private String boardColumn;
    private String columnName;
    /** 当前策略下是否进入阻断（strict 下所有未关闭缺陷都为 true） */
    private Boolean blocks;
}

package com.hourglass.dto;

import lombok.Data;

/** 同项目缺陷行：用于按标题/描述相似度找历史缺陷负责人 */
@Data
public class AiDefectOwnerSimilarRow {

    private String id;
    private Integer itemNo;
    private String title;
    private String description;
    private String ownerUserId;
    private String owner;
}

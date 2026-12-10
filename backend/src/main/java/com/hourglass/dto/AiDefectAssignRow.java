package com.hourglass.dto;

import lombok.Data;

/**
 * 缺陷改派建议行：缺陷与关联需求的合并视图。
 *
 * <p>负责人推荐信号按优先级取：关联需求评审人 → 需求创建人 → 同模块历史缺陷指派众数。
 * 需求没有负责人字段，评审人与创建人是需求侧最接近「该找谁」的事实。
 */
@Data
public class AiDefectAssignRow {

    private String id;
    private String title;
    private String severity;
    /** 看板列名（待修复 / 修复中 …） */
    private String status;
    private String categoryId;
    private String categoryName;
    private String projectId;
    private String projectName;
    private String ownerUserId;
    private String owner;
    private String demandId;
    private String demandTitle;
    private String demandReviewerUserId;
    private String demandReviewerName;
    private String demandCreatedBy;
}

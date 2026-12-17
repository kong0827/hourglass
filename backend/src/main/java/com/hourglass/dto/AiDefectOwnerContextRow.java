package com.hourglass.dto;

import lombok.Data;

/** 负责人建议上下文行：用例或缺陷 + 项目 + 关联需求（评审人/创建人）+ 模块 */
@Data
public class AiDefectOwnerContextRow {

    private String id;
    private String title;
    private String description;
    private String itemType;
    private Integer itemNo;
    private String reqId;
    private String reqName;
    private String demandId;
    private Integer demandNo;
    private String demandTitle;
    private String demandReviewerUserId;
    private String demandCreatedBy;
    private String categoryId;
    private String categoryName;
    private String ownerUserId;
    private String owner;
    /** 1=已完成/已取消（含终态列），不再给负责人建议 */
    private Integer closed;
}

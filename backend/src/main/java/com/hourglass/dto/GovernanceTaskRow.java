package com.hourglass.dto;

import lombok.Data;

/** 归因计算的工作项输入：只取规则与模型都需要的列，不含正文 */
@Data
public class GovernanceTaskRow {

    private String id;
    private String title;
    /** 规则比对用的纯文本摘要，SQL 已截断 */
    private String description;
    private String itemType;
    private String status;
    private String projectId;
    private String projectName;
    private String owner;
    private String ownerUserId;
    private String demandId;
}

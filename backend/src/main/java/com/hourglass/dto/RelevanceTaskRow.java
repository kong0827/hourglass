package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;

/** 关联推荐候选行：工作项标题/描述/所属需求与状态，只取比对与展示需要的列 */
@Data
public class RelevanceTaskRow {

    private String id;
    private Integer itemNo;
    private String title;
    private String description;
    private String projectId;
    private String projectName;
    private String status;
    private String statusName;
    private String itemType;
    private String demandId;
    /** 已关联的文档 ID；非空表示工作项已挂到某篇文档上 */
    private String reqDocId;
    private LocalDate dueDate;
}

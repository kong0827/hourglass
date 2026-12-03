package com.hourglass.dto;

import lombok.Data;

/** 同项目需求候选：标题相似度在内存里算，SQL 只负责口径与可见范围 */
@Data
public class DemandCandidateRow {

    private String id;
    private String demandNo;
    private String title;
    private String description;
    private String projectId;
    private String projectName;
    private String status;
    private String reviewerUserId;
    private String reviewerName;
}

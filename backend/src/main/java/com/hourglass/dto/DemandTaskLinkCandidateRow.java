package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** 需求关联工作项候选行：只取比对与展示需要的列 */
@Data
public class DemandTaskLinkCandidateRow {

    private String id;
    private Integer itemNo;
    private String title;
    private String description;
    private String projectId;
    private String projectName;
    private String status;
    private String statusName;
    private String itemType;
    private String owner;
    private String ownerUserId;
    private String demandId;
    private String demandTitle;
    private LocalDate dueDate;
    private LocalDateTime updatedAt;
}

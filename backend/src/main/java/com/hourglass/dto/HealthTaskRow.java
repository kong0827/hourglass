package com.hourglass.dto;

import lombok.Data;

/** 链路体检：工作项无用例。 */
@Data
public class HealthTaskRow {

    private String taskId;
    private Integer itemNo;
    private String title;
    private String reqId;
    private String projectName;
    private String moduleName;
    private String boardColumn;
    private String priority;
    private String ownerName;
    private String demandId;
    private String demandTitle;
    private String updatedAt;
}

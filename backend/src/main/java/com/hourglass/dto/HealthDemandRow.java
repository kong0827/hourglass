package com.hourglass.dto;

import lombok.Data;

/** 链路体检：需求无工作项。只带行展示需要的字段，明细一律在服务端分页。 */
@Data
public class HealthDemandRow {

    private String demandId;
    private Integer demandNo;
    private String title;
    private String reqId;
    private String projectName;
    private String status;
    private String priority;
    private String itemKind;
    private String ownerName;
    private String createdAt;
}

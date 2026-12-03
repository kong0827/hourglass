package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;

/** 「待我处理」里的人工确认里程碑；status/gapText 由服务层按目标日派生。 */
@Data
public class MyMilestoneRow {

    private String id;
    private String reqId;
    private String reqName;
    private String name;
    private LocalDate targetDate;
    private String ownerUserId;
    private String ownerName;
    private Boolean keyMilestone;
    private String note;
    private String status;
    private String gapText;
}

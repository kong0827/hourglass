package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 线索处理记录：create / convert / merge / reject。 */
@Data
public class DemandLeadLog {

    private Long id;
    private String workspaceId;
    private String leadId;
    private String action;
    private String actorId;
    private String actorName;
    private String detail;
    private LocalDateTime createdAt;

    /** 动作中文（非表字段） */
    private String actionLabel;
}

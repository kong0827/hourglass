package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** 分派给我的计划内用例：跨计划聚合，供测试工作台「待我执行」与个人待办使用。 */
@Data
public class MyTestTaskRow {

    private String planId;
    private String planName;
    private String planStatus;
    private String reqId;
    private String reqName;
    private String versionName;
    private LocalDate plannedEnd;
    private String caseId;
    private Integer caseNo;
    private String title;
    private String module;
    private String priority;
    private String result;
    private String demandId;
    private String demandTitle;
    private Boolean required;
    private LocalDateTime executedAt;
}

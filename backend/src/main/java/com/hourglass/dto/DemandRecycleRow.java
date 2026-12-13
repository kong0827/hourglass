package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 回收站行：保留删除前的归属与状态，并带回剩余可恢复天数。 */
@Data
public class DemandRecycleRow {

    private String id;
    private Integer demandNo;
    private String title;
    private String reqId;
    private String projectName;
    /** 删除前主状态 */
    private String status;
    private String closeReason;
    private String priority;
    private LocalDateTime deletedAt;
    private String deletedBy;
    private String deletedByUserId;
    private String deleteReason;
    /** 距离 30 天自动清理还剩多少天（0=今天清理） */
    private Integer remainDays;
    /** 关联证据数量：只展示，不随删除级联 */
    private Integer taskCount;
    private Integer caseCount;
    private Integer docCount;
}

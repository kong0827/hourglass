package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

@Data
public class ProjectRiskView {

    private String id;
    private String reqId;
    private String projectName;
    private String versionId;
    private String versionName;
    private String demandId;
    private String demandTitle;
    private String taskId;
    private String taskTitle;
    private String title;
    private String description;
    private String probability;
    private String impact;
    private String ownerUserId;
    private String ownerName;
    private String response;
    private LocalDate reviewDate;
    private String status;
    private String closeNote;
    private String source;
    private LocalDateTime closedAt;
    private Long revision;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    /** 概率与影响都为 high */
    private boolean high;
    /** 复盘日期已过且未关闭 */
    private boolean reviewOverdue;
    /** 7 天内（含今天）需要复盘 */
    private boolean dueSoon;
    /** 超过 14 天没有更新且未关闭 */
    private boolean stale;
}
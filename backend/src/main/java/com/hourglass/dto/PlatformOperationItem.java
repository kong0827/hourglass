package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 全站操作流水行：业务日志与安全审计统一成同一结构，跨空间按时间倒序。 */
@Data
public class PlatformOperationItem {

    /** 聚合内唯一键（来源:主键） */
    private String uid;
    private LocalDateTime at;
    /** business=业务操作 / security=安全事件 */
    private String source;
    /** task/demand/project/doc/branch/version/config 或审计 target_type */
    private String category;
    private String categoryLabel;
    private String workspaceId;
    private String workspaceName;
    private String actorId;
    private String actorName;
    private String action;
    private String actionLabel;
    private String entityId;
    private String entityTitle;
    private String entityNo;
    private String projectName;
    /** 仅安全事件：success/fail */
    private String result;
    private String detail;
}

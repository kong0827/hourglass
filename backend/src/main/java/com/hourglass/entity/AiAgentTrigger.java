package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

@Data
public class AiAgentTrigger {
    private String id;
    private String workspaceId;
    private String ownerUserId;
    private String triggerKey;
    private String name;
    private String triggerType;
    private String scheduleCron;
    private String eventType;
    private String prompt;
    private String projectId;
    private Boolean enabled;
    private Integer configVersion;
    private LocalDateTime lastRunAt;
    private LocalDateTime nextRunAt;
    private String lastResult;
    private String lockedBy;
    private LocalDateTime lockedUntil;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}

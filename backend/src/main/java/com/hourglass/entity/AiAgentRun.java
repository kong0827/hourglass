package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

@Data
public class AiAgentRun {
    private String id;
    private String workspaceId;
    private String userId;
    private String parentRunId;
    private String runKey;
    private String title;
    private String summary;
    private String status;
    private Integer version;
    private Boolean cancelRequested;
    private String skipJson;
    private String editsJson;
    private String lockedBy;
    private LocalDateTime lockedUntil;
    private String lastError;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    private LocalDateTime startedAt;
    private LocalDateTime finishedAt;
}

package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

@Data
public class AiAgentGrant {
    private String id;
    private String workspaceId;
    private String userId;
    private String action;
    private String projectId;
    private String mode;
    private Boolean enabled;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}

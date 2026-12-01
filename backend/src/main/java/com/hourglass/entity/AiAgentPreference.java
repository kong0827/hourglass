package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

@Data
public class AiAgentPreference {
    private String workspaceId;
    private String userId;
    private String prefKey;
    private String prefValue;
    private LocalDateTime updatedAt;
}

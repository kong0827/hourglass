package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

@Data
public class AiAgentStep {
    private String id;
    private String runId;
    private Integer version;
    private Integer stepNo;
    private String action;
    private String label;
    private String stepJson;
    private String status;
    private String message;
    private String resultJson;
    private String beforeJson;
    private String afterJson;
    private String idempotencyKey;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}

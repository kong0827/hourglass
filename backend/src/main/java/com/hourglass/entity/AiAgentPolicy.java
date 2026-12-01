package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

@Data
public class AiAgentPolicy {
    private String workspaceId;
    private Boolean killSwitch;
    private Integer dailyCallBudget;
    private Integer dailyTokenBudget;
    private Integer reservedCalls;
    private Long reservedTokens;
    private java.time.LocalDate reservationDay;
    private String updatedBy;
    private LocalDateTime updatedAt;
}

package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 团队 AI 能力域设置：一行一个空间下的能力域开关与授权档位。 */
@Data
public class AiDomainSetting {
    private String workspaceId;
    /** draft / compose / attribution / governance */
    private String domain;
    private Boolean enabled;
    /** suggest = 只建议；confirm = 确认执行 */
    private String tier;
    private String updatedBy;
    private LocalDateTime updatedAt;
}

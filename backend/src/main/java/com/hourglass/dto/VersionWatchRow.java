package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** 我的关注 · 版本行：关注时间与版本清单字段一致，进度细节由版本详情页提供。 */
@Data
public class VersionWatchRow {
    private String id;
    private String name;
    private String reqId;
    private String projectName;
    private String status;
    private LocalDate targetDate;
    private LocalDateTime releasedAt;
    private LocalDateTime updatedAt;
    private LocalDateTime watchedAt;
}

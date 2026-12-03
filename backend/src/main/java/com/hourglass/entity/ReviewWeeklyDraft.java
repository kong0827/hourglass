package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** 团队周回顾草稿：按「空间 + 项目 + 周一」保存人编辑后的总结与下周关注点。 */
@Data
public class ReviewWeeklyDraft {
    private String workspaceId;
    /** 空串 = 全空间周回顾 */
    private String reqId;
    /** 周一日期，周的唯一标识 */
    private LocalDate weekStart;
    private String summary;
    private String nextFocus;
    private String updatedBy;
    private LocalDateTime updatedAt;
}

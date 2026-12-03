package com.hourglass.dto;

import lombok.Data;

/**
 * 团队周回顾草稿的读取 / 保存响应。
 *
 * <p>saved=false 时 summary / nextFocus 为空，页面仍展示 AI 起草入口；
 * 数字口径不在这里，页面上的统计始终来自 /api/review?scope=team。
 */
@Data
public class ReviewWeeklyDraftView {

    private Integer weekOffset;
    /** 本周 / 上周 / 该周期 */
    private String label;
    /** yyyy-MM-dd */
    private String weekStart;
    private String weekEnd;
    private String reqId;
    /** 是否已有保存过的草稿 */
    private boolean saved;
    private String summary;
    private String nextFocus;
    /** 最近保存人显示名 */
    private String updatedBy;
    /** yyyy-MM-dd HH:mm */
    private String updatedAt;
}

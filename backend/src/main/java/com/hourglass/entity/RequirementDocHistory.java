package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 文档历史快照：正文有变化时自动留存一版，用于查看与恢复旧版本 */
@Data
public class RequirementDocHistory {

    private String id;
    private String docId;
    private String workspaceId;
    /** 同一文档内从 1 递增 */
    private Integer versionNo;
    private String title;
    private String content;
    /** 表格正文快照（Univer 工作簿 JSON）；format=sheet 时使用 */
    private String sheetContent;
    private String format;
    /** 保存人显示名 */
    private String savedBy;
    private String savedByUserId;
    /** 快照时的可见范围（team / members / personal；存量快照为 null） */
    private String visibility;
    /** 快照时是否已发布（存量快照为 null） */
    private Boolean published;
    /** 相对上一版快照的变更摘要 JSON（仅展示用；存量快照为 null） */
    private String summary;
    private LocalDateTime createdAt;
}

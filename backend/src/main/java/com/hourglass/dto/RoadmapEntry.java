package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;

/**
 * 组合路线图条目：版本与里程碑共用一套时间轴读模型。
 * 只承载「什么时候、哪个项目、哪件事」，进度与状态以现有版本 / 里程碑详情为准。
 */
@Data
public class RoadmapEntry {

    /** version / milestone */
    private String type;
    private String id;
    private String reqId;
    private String projectName;
    private String title;
    /** 里程碑归属版本；版本条目为空 */
    private String versionId;
    /** 版本 planned/active；里程碑 pending/overdue */
    private String status;
    private LocalDate startDate;
    private LocalDate targetDate;
    private Integer progressPct;
    private Boolean keyMilestone;
    private Boolean overdue;
}
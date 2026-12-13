package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 后台导出任务：记录条件快照、进度与文件，完成后由消息中心通知发起人。 */
@Data
public class ExportTask {

    public static final String STATUS_QUEUED = "queued";
    public static final String STATUS_RUNNING = "running";
    public static final String STATUS_SUCCESS = "success";
    public static final String STATUS_FAILED = "failed";
    public static final String STATUS_CANCELED = "canceled";

    private String id;
    private String workspaceId;
    private String userId;
    private String scope;
    private String format;
    private String status;
    @com.fasterxml.jackson.annotation.JsonIgnore
    private String queryJson;
    private String queryLabel;
    private Integer total;
    private Integer processed;
    private String fileName;
    @com.fasterxml.jackson.annotation.JsonIgnore
    private String filePath;
    private String error;
    private LocalDateTime createdAt;
    private LocalDateTime startedAt;
    private LocalDateTime finishedAt;
}

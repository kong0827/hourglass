package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 「已稍后」面板的一行：对象标题与项目名用稍后时的快照。 */
@Data
public class WorkSnoozeRow {

    private String id;
    private String workspaceId;
    private String workspaceName;
    private String objectType;
    private String objectId;
    private String objectTitle;
    private String projectName;
    private LocalDateTime snoozeUntil;
}

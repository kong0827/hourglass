package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 「我的工作」按人稍后的待办；到点自动回到队列，只影响本人。 */
@Data
public class WorkSnooze {

    private String id;
    private String workspaceId;
    private String userId;
    /** task | demand | test_plan | milestone */
    private String objectType;
    private String objectId;
    /** 标题快照：对象删除后「已稍后」面板仍能说明是哪条 */
    private String objectTitle;
    private String projectName;
    private LocalDateTime snoozeUntil;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}

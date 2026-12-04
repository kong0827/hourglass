package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 版本覆盖项目：项目集级版本声明由哪些项目共同交付。 */
@Data
public class VersionProject {

    private String workspaceId;
    private String versionId;
    private String projectId;
    private LocalDateTime createdAt;
}

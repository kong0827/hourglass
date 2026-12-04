package com.hourglass.entity;

import lombok.Data;

/** 单次发布记录实际覆盖的项目（集级版本部分发布时只落选中的项目）。 */
@Data
public class VersionReleaseProject {

    private String workspaceId;
    private String releaseId;
    private String versionId;
    private String projectId;
}

package com.hourglass.dto;

import lombok.Data;

/** 版本覆盖项目及其就绪事实；released 表示该项目已有成功的生产部署/重部署记录。 */
@Data
public class VersionCoverageView {

    private String versionId;
    private String projectId;
    private String projectName;
    private Integer taskCount;
    private Integer doneCount;
    private Integer blockedCount;
    private Integer demandCount;
    private Boolean released;
}

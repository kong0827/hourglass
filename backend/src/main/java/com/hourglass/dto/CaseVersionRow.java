package com.hourglass.dto;

import lombok.Data;

/** 用例覆盖版本（派生）：用例验证的工作项 → 版本任务 → 项目版本；只读，不落库。 */
@Data
public class CaseVersionRow {

    private String versionId;
    private String versionName;
    private String versionStatus;
    private String projectId;
    private String projectName;
}

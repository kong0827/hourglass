package com.hourglass.dto;

import lombok.Data;

/** 一键稍后：对象定位 + 到期时间；标题与项目名由前端按当前行传入做快照。 */
@Data
public class WorkSnoozeCreateRequest {

    /** task | demand | test_plan | milestone */
    private String objectType;
    private String objectId;
    /** 工作项跨空间，需显式带上归属空间；其余类型缺省取当前空间 */
    private String workspaceId;
    private String objectTitle;
    private String projectName;
    /** yyyy-MM-ddTHH:mm 或 yyyy-MM-dd HH:mm */
    private String until;
}

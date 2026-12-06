package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 版本测试范围的一行：进度仍读工作项看板列，提测时间读单点提测字段。 */
@Data
public class VersionTestTaskRow {

    private String id;
    private String title;
    private String itemType;
    /** 所属项目：集级版本下可能来自覆盖项目 */
    private String reqId;
    private String projectName;
    private String owner;
    private String ownerUserId;
    private String boardColumn;
    private Integer sortOrder;
    /** 单点提测时间（开发把该条拖入待测试时写入）；版本提测不代填 */
    private LocalDateTime testRoundRequestedAt;
    /** 该工作项关联的用例数 */
    private Integer caseCount;
    /** 关联用例的最近执行结果；无关联用例或未执行时为 null */
    private String latestCaseStatus;
}

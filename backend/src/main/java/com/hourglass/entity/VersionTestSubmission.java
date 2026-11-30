package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/** 版本提测单：每轮一张，范围快照（scopeTaskIds）发出即冻结。 */
@Data
public class VersionTestSubmission {

    private String id;
    private String workspaceId;
    private String reqId;
    private String versionId;
    /** TS-yyyyMMdd-NN，空间内唯一 */
    private String submissionNo;
    private Integer roundNo;
    private String note;
    /** inapp/mail/wecom 逗号分隔；空串表示仅留痕不发送 */
    private String channels;
    private List<String> scopeTaskIds = new ArrayList<String>();
    private Integer scopeCount;
    private String createdByUserId;
    private String createdByName;
    private LocalDateTime createdAt;
}

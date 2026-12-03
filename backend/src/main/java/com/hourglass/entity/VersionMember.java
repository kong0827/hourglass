package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 版本相关人员手动名单：负责人与测试收件人仍从业务数据实时派生，不落本表。 */
@Data
public class VersionMember {

    private String versionId;
    private String userId;
    private String workspaceId;
    private String addedBy;
    private LocalDateTime createdAt;
}

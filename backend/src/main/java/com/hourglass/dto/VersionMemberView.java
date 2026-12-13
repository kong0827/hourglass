package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 版本相关人员行：手动名单与自动派生共用；userId 为空表示只有文本负责人、无法通知。 */
@Data
public class VersionMemberView {

    private String userId;
    private String userName;
    private String companyName;
    private String department;
    private String jobTitle;
    private String addedBy;
    private String addedByName;
    private LocalDateTime createdAt;
}

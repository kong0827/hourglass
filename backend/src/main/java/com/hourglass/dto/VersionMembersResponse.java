package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 版本人员聚合：手动名单可增删，负责人与测试收件人只读；totalCount 按人去重。 */
@Data
public class VersionMembersResponse {

    private List<VersionMemberView> manual;
    private List<VersionMemberView> owners;
    private List<VersionMemberView> testers;
    private int totalCount;
    private boolean canManage;
}

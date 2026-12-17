package com.hourglass.dto;

import lombok.Data;

/** 候选负责人的空间成员信息：校验成员/查看者/停用并补展示名与岗位 */
@Data
public class AiDefectOwnerMemberRow {

    private String userId;
    private String name;
    private String username;
    private String role;
    private String jobTitle;
    private Boolean disabled;
}

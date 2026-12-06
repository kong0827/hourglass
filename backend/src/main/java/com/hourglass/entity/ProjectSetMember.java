package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 项目集级成员授权。没有记录 = 跟随成员默认口径（all→可参与，assigned→不可见）。
 * 保存时物化到 project_member（origin=set），项目级覆盖（origin=project）优先。
 */
@Data
public class ProjectSetMember {

    private String workspaceId;
    private String setId;
    private String userId;
    /** write / test / read / none */
    private String access;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}

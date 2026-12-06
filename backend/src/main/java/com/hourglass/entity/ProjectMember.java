package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 项目级成员可见范围。没有记录 = 默认参与（保持存量数据全员可见）。
 */
@Data
public class ProjectMember {

    private String workspaceId;
    private String projectId;
    private String userId;
    /** none / read / write / test；历史 pm/dev/qa 读取时归为默认参与 */
    private String access;
    /** 授权来源：project=项目级覆盖 / set=项目集继承 / seed=按项目分配的不可见种子 */
    private String origin;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}

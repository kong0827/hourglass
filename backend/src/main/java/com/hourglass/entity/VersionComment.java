package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 版本评论：对某个版本的讨论与评审意见 */
@Data
public class VersionComment {

    private String id;
    private String workspaceId;
    private String versionId;
    private String userId;
    private String content;
    /** 父评论 ID（一层回复；空 = 顶层评论） */
    private String parentId;
    /** 解决时间（空 = 未解决） */
    private LocalDateTime resolvedAt;
    /** 解决人账号 ID */
    private String resolvedBy;
    /** @提及账号 ID JSON 数组 */
    private String mentions;
    /** 最近一次编辑时间（空 = 未编辑过） */
    private LocalDateTime editedAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}

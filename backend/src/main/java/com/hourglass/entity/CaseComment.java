package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 用例评论（评审与执行讨论，随用例硬删除一起清理） */
@Data
public class CaseComment {

    private Long id;
    private String caseId;
    private String workspaceId;
    private String authorId;
    /** 作者显示名快照：作者改名或被删后历史评论仍可读 */
    private String authorName;
    private String content;
    private LocalDateTime createdAt;

    /** 非表字段：作者当前显示名（联表取，优先于快照） */
    private String currentAuthorName;
}

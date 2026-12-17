package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 「我发出的提及」记录：一次评论（ref_sub_id=评论 ID）或一篇文档正文/表格（ref_sub_id 为空串）一条快照。
 * 编辑时更新正文与收件人、不重复记一条；评论删除只标记 commentDeleted，保留记录。
 */
@Data
public class MentionRecord {

    private Long id;
    private String workspaceId;
    /** 发送者账号 ID（我） */
    private String actorId;
    /** 对象类型：task | doc | sheet | demand | case | version */
    private String kind;
    /** 关联对象类型：task | doc | demand | case | version */
    private String refKind;
    /** 关联对象 ID（工作项 / 文档 / 需求 / 用例 / 版本） */
    private String refId;
    /** 评论 ID；文档正文/表格为空串 */
    private String refSubId;
    private String reqId;
    private String objectTitle;
    /** 位置：评论 / 正文 / 表格 单元格 B14 */
    private String location;
    /** 正文快照：编辑后更新为最新内容 */
    private String content;
    /** 原评论是否已删除：1=已删除（保留记录） */
    private Integer commentDeleted;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}

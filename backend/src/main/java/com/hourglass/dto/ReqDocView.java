package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 文档列表项：不带完整正文，只给纯文本摘要 + 项目名 + 关联任务数 */
@Data
public class ReqDocView {

    private String id;
    private String reqId;
    /** 父文档 ID（空 = 根文档） */
    private String parentId;
    /** 所属分类 ID（doc_category.id；空 = 未分类） */
    private String categoryId;
    /** 所属项目名 */
    private String reqName;
    /** 所属项目所在项目集（空 = 未归集）；前端判定「集内 / 公共区 / 集外」用，受限成员的项目列表里可能没有容器项目 */
    private String reqSetId;
    /** 所属项目的容器类型（split_container = 项目集公共区），口径同 requirement.container_kind */
    private String reqContainerKind;
    private String title;
    /** 分类代码，见 DocumentType */
    private String docType;
    /** 正文格式：html / markdown */
    private String format;
    private Integer sortOrder;
    private String status;
    private String owner;
    /** 负责人账号 ID（草稿可见性按作者判定） */
    private String ownerUserId;
    /** 发布时间（空 = 草稿） */
    private LocalDateTime publishedAt;
    /** 可见范围：team / members / personal（仅对已发布生效） */
    private String visibility;
    /** 编辑权限：editable=可编辑 / readonly=仅可读（仅对已发布生效） */
    private String editMode;
    /** 指定可见成员数（visibility=members 时展示「指定 N 人」） */
    private Integer memberCount;
    /** 正文纯文本摘要（服务端从 HTML 抽出来，最长 80 字） */
    private String excerpt;
    private Integer taskCount;
    private Integer doneCount;
    /** 评论总数（含已解决与回复） */
    private Integer commentCount;
    /** 未解决评论数（仅顶层评论 resolved_at 为空；回复随主评论解决，列表筛选与角标用） */
    private Integer unresolvedCommentCount;
    /** 当前查看人是否已关注（决定新评论是否通知） */
    private Boolean following;
    private LocalDateTime updatedAt;
    /** 创建时间（列表里展示「谁在什么时候建的」） */
    private LocalDateTime createdAt;
    /** 版本关联来源：manual=版本级显式挂载 / task=版本工作项引用 / demand=需求排入版本（仅版本详情使用） */
    private String source;

    /** 仅用于 SQL 取正文片段，服务层转成 excerpt 后置空，不返回给前端 */
    private transient String contentBrief;
}

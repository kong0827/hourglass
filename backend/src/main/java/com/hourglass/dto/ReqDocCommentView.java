package com.hourglass.dto;

import com.hourglass.entity.Attachment;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/** 文档评论列表项（含评论人显示名、回复与解决状态） */
@Data
public class ReqDocCommentView {

    private String id;
    private String userId;
    private String userName;
    private String content;
    private String quoteText;
    private Integer quoteStart;
    private Integer quoteEnd;
    private String parentId;
    private LocalDateTime createdAt;
    private boolean deletable;
    private boolean resolved;
    private LocalDateTime resolvedAt;
    private String resolvedBy;
    private String resolvedByName;
    private List<String> mentionUserIds;
    private String taskId;
    /** 评论附件（attachment.target_kind = doc_comment） */
    private List<Attachment> attachments;
    private List<ReqDocCommentView> replies;
}

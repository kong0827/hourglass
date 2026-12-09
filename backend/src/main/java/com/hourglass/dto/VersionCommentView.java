package com.hourglass.dto;

import com.hourglass.entity.Attachment;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/** 版本评论列表项（含评论人显示名、回复与解决状态） */
@Data
public class VersionCommentView {

    private String id;
    private String userId;
    private String userName;
    private String content;
    private String parentId;
    private LocalDateTime createdAt;
    private LocalDateTime editedAt;
    private boolean editable;
    private boolean deletable;
    private boolean resolved;
    private LocalDateTime resolvedAt;
    private String resolvedBy;
    private String resolvedByName;
    private List<String> mentionUserIds;
    private List<Attachment> attachments;
    private List<VersionCommentView> replies;
}

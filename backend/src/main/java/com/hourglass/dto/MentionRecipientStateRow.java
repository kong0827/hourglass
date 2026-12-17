package com.hourglass.dto;

import lombok.Data;

/** 某一页提及记录对应的通知阅读状态聚合（按 mention_id + recipient_id 分组）。 */
@Data
public class MentionRecipientStateRow {

    private Long mentionId;
    private String recipientId;
    private int unreadCount;
    private int readCount;

    public String state() {
        if (unreadCount > 0) {
            return "unread";
        }
        if (readCount > 0) {
            return "read";
        }
        return "none";
    }
}

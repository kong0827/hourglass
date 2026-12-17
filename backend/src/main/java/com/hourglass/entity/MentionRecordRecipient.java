package com.hourglass.entity;

import lombok.Data;

/** 「我发出的提及」的被 @ 人：只在写入时记一次显示名快照，未读/已读查询时按站内通知实时派生。 */
@Data
public class MentionRecordRecipient {

    private Long id;
    private String workspaceId;
    private Long mentionId;
    private String recipientId;
    private String recipientName;
}

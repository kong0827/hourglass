package com.hourglass.dto;

import lombok.Data;

/** 一页提及记录对应的被 @ 人行。 */
@Data
public class MentionRecipientRow {

    private Long mentionId;
    private String recipientId;
    private String recipientName;
    /** unread / read / none：查询时实时派生 */
    private String state;
}

package com.hourglass.dto;

import lombok.Data;

/** 单条「我发出的提及」中的被 @ 人及其提醒状态：unread=未读，read=已读，none=未生成或已过保留期。 */
@Data
public class MentionRecipientView {

    private String id;
    private String name;
    private String state;
}

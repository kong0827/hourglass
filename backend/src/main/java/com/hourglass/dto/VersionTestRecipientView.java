package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 提测单收件人（接收回执）：pending=未接收，received=已接收。 */
@Data
public class VersionTestRecipientView {

    private String userId;
    private String userName;
    private String status;
    private LocalDateTime receivedAt;
    /** 通知是否至少投递出一个渠道；仅用于追溯，不卡发布 */
    private Boolean delivered;
}

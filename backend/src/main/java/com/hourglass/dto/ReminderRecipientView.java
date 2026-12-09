package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 提醒的单个收件人及投递结果。 */
@Data
public class ReminderRecipientView {

    private String userId;
    private String userName;
    private Boolean mailEnabled;
    /** waiting | sent | skipped | failed */
    private String deliverStatus;
    private String skipReason;
    private LocalDateTime deliveredAt;

    public ReminderRecipientView() {
    }

    public ReminderRecipientView(String userId, String userName, Boolean mailEnabled,
                                 String deliverStatus, String skipReason, LocalDateTime deliveredAt) {
        this.userId = userId;
        this.userName = userName;
        this.mailEnabled = mailEnabled;
        this.deliverStatus = deliverStatus;
        this.skipReason = skipReason;
        this.deliveredAt = deliveredAt;
    }
}

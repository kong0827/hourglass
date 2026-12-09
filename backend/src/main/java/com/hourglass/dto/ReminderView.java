package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 提醒卡片：对象、时间、收件人与当前用户可执行的动作。 */
@Data
public class ReminderView {

    private String id;
    private String objectType;
    private String objectId;
    private String objectTitle;
    private String reqId;
    private String creatorId;
    private String creatorName;
    private String note;
    private LocalDateTime fireAt;
    private String status;
    private LocalDateTime sentAt;
    private LocalDateTime createdAt;
    /** 前端深链：#/go?kind=...&id=... */
    private String href;
    /** 我设置的 */
    private boolean creator;
    private boolean canEdit;
    private boolean canCancel;
    /** 我是收件人且不是设置人：可以把自己移出 */
    private boolean canRemoveSelf;
    private java.util.List<ReminderRecipientView> recipients = new java.util.ArrayList<ReminderRecipientView>();
}

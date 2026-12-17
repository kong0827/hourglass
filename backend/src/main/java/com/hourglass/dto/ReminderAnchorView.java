package com.hourglass.dto;

import lombok.Data;

/**
 * 深链解析用：按提醒 ID 取对象与锚点（只允许设置人 / 在册收件人，且仍需对象可见）。
 * 对应 GET /api/reminders/{id}/anchor，不用于列表。
 */
@Data
public class ReminderAnchorView {

    private String id;
    private String objectType;
    private String objectId;
    private String objectTitle;
    private String href;
    /** 对象级提醒（个人提醒或存量）为 null */
    private ReminderAnchor anchor;
}

package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 提醒卡片：对象、时间、收件人、附件与当前用户可执行的动作。 */
@Data
public class ReminderView {

    private String id;
    private String objectType;
    /** 类型展示名：个人 / 需求 / 工作项 / 文档 / 版本 / 测试计划 */
    private String objectTypeLabel;
    private String objectId;
    private String objectTitle;
    private String reqId;
    private String creatorId;
    private String creatorName;
    private String note;
    /** 相对/重复规则原文；一次性提醒为 null */
    private String repeatRule;
    /** 规则展示文案：每周一 9:00 / 截止前 1 天 9:00 / 期望交付前 3 天 9:00 */
    private String repeatLabel;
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
    /** 对象内锚点（评论 / 选中文字 / 表格单元格）；对象级提醒为 null */
    private ReminderAnchor anchor;
    /** 提醒附件：设置人与收件人可看，设置人可增删 */
    private java.util.List<com.hourglass.entity.Attachment> attachments =
            new java.util.ArrayList<com.hourglass.entity.Attachment>();
}

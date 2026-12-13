package com.hourglass.dto;

import lombok.Data;

/**
 * 打开临期对象时的提醒建议：只提示、不落库，用户点了才创建提醒。
 * suggest=false 时前端不显示任何条带，其余字段为空。
 */
@Data
public class ReminderSuggestionView {

    private boolean suggest;
    /** 建议原因，如「还有 2 天到期」「已逾期 3 天」 */
    private String reason;
    private String title;
    private String objectType;
    private String objectId;
    /** 建议的一次性提醒时间（Asia/Shanghai，yyyy-MM-dd HH:mm） */
    private String fireAt;
    /** 预填备注 */
    private String note;
    /** 基准日期（截止/期望交付），用于前端展示 */
    private String dueDate;

    public static ReminderSuggestionView none() {
        ReminderSuggestionView v = new ReminderSuggestionView();
        v.setSuggest(false);
        return v;
    }
}

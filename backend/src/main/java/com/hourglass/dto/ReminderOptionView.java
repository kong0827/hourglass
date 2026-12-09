package com.hourglass.dto;

import lombok.Data;

/** 提醒对象候选：AI 卡片上只选了类型时，按标题关键词给当前用户可见的对象。 */
@Data
public class ReminderOptionView {

    private String id;
    private String title;

    public ReminderOptionView() {
    }

    public ReminderOptionView(String id, String title) {
        this.id = id;
        this.title = title;
    }
}

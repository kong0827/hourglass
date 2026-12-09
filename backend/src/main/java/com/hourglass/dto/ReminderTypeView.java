package com.hourglass.dto;

import lombok.Data;

/** 提醒目标类型：前端页签由服务端注册的类型生成，新增类型不再改前端。 */
@Data
public class ReminderTypeView {

    private String type;
    private String label;

    public ReminderTypeView() {
    }

    public ReminderTypeView(String type, String label) {
        this.type = type;
        this.label = label;
    }
}

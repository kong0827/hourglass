package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Size;

/** 修改提醒时间 / 备注；两项都不传视为没有修改。 */
@Data
public class ReminderUpdateRequest {

    @Size(max = 32, message = "提醒时间不合法")
    private String fireAt;

    @Size(max = 200, message = "备注不能超过 200 字")
    private String note;
}

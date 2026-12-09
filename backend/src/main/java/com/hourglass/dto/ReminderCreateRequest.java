package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;
import java.util.List;

/** 新建定时提醒：对象 + 时间 + 收件人 + 备注。时间支持 yyyy-MM-dd HH:mm 与自然语言短句。 */
@Data
public class ReminderCreateRequest {

    @NotBlank(message = "缺少对象类型")
    @Size(max = 16, message = "对象类型不合法")
    private String objectType;

    @NotBlank(message = "缺少对象ID")
    @Size(max = 32, message = "对象ID不合法")
    private String objectId;

    @NotBlank(message = "请选择提醒时间")
    @Size(max = 32, message = "提醒时间不合法")
    private String fireAt;

    /** 不传表示只提醒自己；最多 20 人 */
    @Size(max = 20, message = "提醒对象最多 20 人")
    private List<String> recipientIds;

    @Size(max = 200, message = "备注不能超过 200 字")
    private String note;
}

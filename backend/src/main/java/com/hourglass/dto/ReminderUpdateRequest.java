package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Size;
import java.util.List;

/** 修改提醒时间 / 收件人 / 备注；都不传视为没有修改。 */
@Data
public class ReminderUpdateRequest {

    @Size(max = 32, message = "提醒时间不合法")
    private String fireAt;

    @Size(max = 200, message = "备注不能超过 200 字")
    private String note;

    /** 传空串表示改回一次性绝对时间；传规则由服务端按对象日期重算。 */
    @Size(max = 40, message = "提醒规则不合法")
    private String repeatRule;

    /** 传则整体替换收件人（空数组回退为只提醒自己）；不传表示不改收件人。 */
    @Size(max = 20, message = "提醒对象最多 20 人")
    private List<String> recipientIds;
}

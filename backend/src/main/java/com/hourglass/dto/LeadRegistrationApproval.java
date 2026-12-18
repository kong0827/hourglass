package com.hourglass.dto;

import com.hourglass.entity.LeadRegistration;
import lombok.Data;

/** 审批通过注册申请的结果：邮件未发出时一次性返回初始密码，供空间主当面告知 */
@Data
public class LeadRegistrationApproval {

    private LeadRegistration registration;
    /** 是否新建了账号（false 表示命中已有账号，直接加入空间） */
    private boolean newAccount;
    private String username;
    /** 账号信息邮件是否已入队 */
    private boolean mailSent;
    /** 仅 newAccount && !mailSent 时返回一次 */
    private String initialPassword;
}

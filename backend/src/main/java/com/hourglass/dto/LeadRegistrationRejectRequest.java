package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Size;

/** 拒绝注册申请 */
@Data
public class LeadRegistrationRejectRequest {

    @Size(max = 500, message = "说明不能超过 500 字")
    private String note;

    /** 是否邮件告知申请人，默认 true */
    private Boolean notify;
}

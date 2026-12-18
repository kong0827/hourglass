package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 公开页单独发起注册申请 */
@Data
public class PublicRegistrationRequest {

    @NotBlank(message = "请填写姓名")
    @Size(max = 64, message = "姓名不能超过 64 字")
    private String name;

    @NotBlank(message = "请填写邮箱")
    @Size(max = 254, message = "邮箱不能超过 254 个字符")
    private String email;

    @Size(max = 500, message = "备注不能超过 500 字")
    private String note;
}

package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 公开线索收集页：访客匿名提交线索，可同时申请账号 */
@Data
public class PublicLeadRequest {

    @NotBlank(message = "请填写线索标题")
    @Size(max = 120, message = "线索标题不能超过 120 字")
    private String title;

    @Size(max = 4000, message = "补充说明不能超过 4000 字")
    private String description;

    @Size(max = 200, message = "使用场景不能超过 200 字")
    private String scene;

    @Size(max = 32, message = "来源类型不能超过 32 字")
    private String sourceType;

    @Size(max = 64, message = "来源人不能超过 64 字")
    private String sourceName;

    @Size(max = 120, message = "客户/提出方不能超过 120 字")
    private String customer;

    @NotBlank(message = "请填写你的姓名")
    @Size(max = 64, message = "姓名不能超过 64 字")
    private String submitterName;

    @Size(max = 254, message = "邮箱不能超过 254 个字符")
    private String submitterEmail;

    @Size(max = 64, message = "提交人角色不能超过 64 字")
    private String submitterRole;

    @Size(max = 500, message = "备注不能超过 500 字")
    private String note;

    /** 同时申请开通账号：审批通过后账号与初始密码发到邮箱 */
    private Boolean requestAccount;
}

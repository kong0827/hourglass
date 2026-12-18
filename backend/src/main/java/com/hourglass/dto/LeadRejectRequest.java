package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Size;

/** 线索标为不采纳 */
@Data
public class LeadRejectRequest {

    @Size(max = 40, message = "不采纳原因不能超过 40 字")
    private String reason;

    @Size(max = 500, message = "说明不能超过 500 字")
    private String note;

    /** 是否回告提交人，默认 true */
    private Boolean notify;
}

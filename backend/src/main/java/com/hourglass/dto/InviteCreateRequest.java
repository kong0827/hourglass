package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Email;
import javax.validation.constraints.Size;
import java.util.List;

/** 生成邀请链接：可附带项目预分配（access 接受 write/test/read，未列出的项目默认不可见） */
@Data
public class InviteCreateRequest {

    @Email(message = "受邀邮箱格式不正确")
    @Size(max = 254, message = "受邀邮箱不能超过 254 个字符")
    private String targetEmail;

    private List<Grant> grants;

    @Data
    public static class Grant {
        private String projectId;
        private String access;
    }
}

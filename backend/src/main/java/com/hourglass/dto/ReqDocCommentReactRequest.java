package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;

/** 文档评论表情回应：同一 emoji 再点一次即取消 */
@Data
public class ReqDocCommentReactRequest {

    @NotBlank(message = "表情不能为空")
    private String emoji;
}

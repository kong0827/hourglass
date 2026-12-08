package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 版本评论提交 */
@Data
public class VersionCommentRequest {

    @NotBlank(message = "评论内容不能为空")
    @Size(max = 1000, message = "评论最多 1000 字")
    private String content;

    /** 父评论 ID（一层回复；空 = 顶层评论） */
    @Size(max = 32, message = "父评论ID不合法")
    private String parentId;
}

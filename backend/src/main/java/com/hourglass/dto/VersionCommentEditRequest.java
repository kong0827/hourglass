package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 编辑版本评论：只改正文，@提及按新正文重新解析 */
@Data
public class VersionCommentEditRequest {

    @NotBlank(message = "评论内容不能为空")
    @Size(max = 1000, message = "评论最多 1000 字")
    private String content;
}

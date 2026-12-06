package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;
import java.util.List;

/** 编辑文档评论：只改正文，@提及按新正文重新解析 */
@Data
public class ReqDocCommentEditRequest {

    @NotBlank(message = "评论内容不能为空")
    @Size(max = 1000, message = "评论最多 1000 字")
    private String content;

    /** 前端选中的 @成员账号 ID；服务端仍按空间成员校验 */
    private List<String> mentionUserIds;
}

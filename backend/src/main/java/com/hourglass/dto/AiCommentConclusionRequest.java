package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 提炼单条划线讨论的结论：只读该线程（主评论 + 回复），不写库 */
@Data
public class AiCommentConclusionRequest {

    /** 线程里的任意一条评论 id（可为根评论或回复，服务端统一上溯到根评论） */
    @NotBlank(message = "请指定要提炼的讨论")
    @Size(max = 32, message = "评论编号不合法")
    private String commentId;

    /** 用户本次补充要求（可为空）：只调整整理方式与详略，不改变事实来源 */
    @Size(max = 200, message = "补充要求最多 200 字")
    private String instruction;
}

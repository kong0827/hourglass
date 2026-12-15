package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Pattern;
import javax.validation.constraints.Size;

/** 把单条讨论的结论写入正文：仅 Markdown / 富文本文档，需文档写权限 */
@Data
public class AiCommentConclusionApplyRequest {

    @NotBlank(message = "请指定要写入的讨论")
    @Size(max = 32, message = "评论编号不合法")
    private String commentId;

    @NotBlank(message = "结论内容不能为空")
    @Size(max = 200, message = "结论最多 200 字")
    private String conclusion;

    /** end = 文末「结论与决策」区；inline = 引用段落下方 */
    @NotBlank(message = "请选择写回位置")
    @Pattern(regexp = "^(end|inline)$", message = "写回位置不合法")
    private String location;

    /** 提炼时拿到的文档 updatedAt（ISO）：与当前不一致说明正文已变，拒绝写入 */
    @NotBlank(message = "缺少文档版本，请重新提炼结论")
    @Size(max = 40, message = "文档版本不合法")
    private String baseUpdatedAt;
}

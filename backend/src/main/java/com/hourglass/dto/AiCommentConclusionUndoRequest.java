package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Pattern;
import javax.validation.constraints.Size;

/** 撤销一次结论写入：按结论块的 blockId 从正文移除 */
@Data
public class AiCommentConclusionUndoRequest {

    @NotBlank(message = "缺少结论块标识")
    @Pattern(regexp = "^[A-Za-z0-9_-]{4,80}$", message = "结论块标识不合法")
    private String blockId;

    @Size(max = 32, message = "评论编号不合法")
    private String commentId;

    /** 当前看到的文档 updatedAt（ISO）：他人先改过则 409，避免覆盖新正文 */
    @NotBlank(message = "缺少文档版本，请刷新后重试")
    @Size(max = 40, message = "文档版本不合法")
    private String baseUpdatedAt;
}

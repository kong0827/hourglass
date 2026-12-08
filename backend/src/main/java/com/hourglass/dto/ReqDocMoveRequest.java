package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 文档更换所属项目：迁移后回到目标项目根级；目标分类可选，原分类必然失效 */
@Data
public class ReqDocMoveRequest {

    @NotBlank(message = "请选择目标项目")
    @Size(max = 32, message = "目标项目不合法")
    private String reqId;

    /** 目标项目下的分类 ID（可选）；省略/空表示迁移后不归类 */
    @Size(max = 32, message = "目标分类不合法")
    private String categoryId;
}

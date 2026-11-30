package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 单文档问答：问题只在本篇已索引的章节里检索，不跨项目、不跨文档。 */
@Data
public class AiDocAskRequest {

    @NotBlank(message = "请填写问题")
    @Size(max = 500, message = "问题最多 500 字")
    private String question;
}

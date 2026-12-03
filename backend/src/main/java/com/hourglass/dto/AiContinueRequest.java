package com.hourglass.dto;

import lombok.Data;

/** 描述续写：只带光标前后的草稿文本，不落库 */
@Data
public class AiContinueRequest {

    /** demand / task */
    private String kind;
    private String id;
    /** demand: description / acceptText；task: description */
    private String field;
    /** 光标前的正文（可为空） */
    private String before;
    /** 光标后的正文（可为空） */
    private String after;
}

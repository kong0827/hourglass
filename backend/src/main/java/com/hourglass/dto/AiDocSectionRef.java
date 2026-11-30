package com.hourglass.dto;

import lombok.Data;

/** 章节引用/目录项：head 为阅读大纲的 ?h= 序号，-1 表示该格式没有可跳转的标题（在线文档 / 表格）。 */
@Data
public class AiDocSectionRef {

    private String slug;
    private String heading;
    private int head = -1;
    /** 引用时模型摘出的原文片段（目录项为空） */
    private String quote;
}

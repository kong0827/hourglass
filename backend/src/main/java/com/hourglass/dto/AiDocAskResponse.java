package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 文档问答结果：引用只认检索到的章节，模型编出来的锚点一律丢弃。 */
@Data
public class AiDocAskResponse {

    private String reqDocId;
    private String reqDocTitle;
    private String answer;
    /** 可点回章节的引用；为空表示这次回答没有可核对的原文依据 */
    private List<AiDocSectionRef> citations = new ArrayList<AiDocSectionRef>();
    /** 检索到的章节数；为 0 时回答只会是「文档里没有找到」 */
    private int matched;
    private AiUsage usage;
}

package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 文档摘要：只回显给当前页面，不写正文、不落库。 */
@Data
public class AiDocSummaryResponse {

    private String reqDocId;
    private String reqDocTitle;
    /** Markdown 文本，可直接复制 */
    private String summary;
    /** 参与摘要的章节目录，供界面说明「覆盖了哪些节」 */
    private List<AiDocSectionRef> sections = new ArrayList<AiDocSectionRef>();
    /** 正文过长只取了前若干章节 */
    private boolean truncated;
    private AiUsage usage;
}

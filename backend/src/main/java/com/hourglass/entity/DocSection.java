package com.hourglass.entity;

import lombok.Data;

/** 文档章节索引：保存时按正文重建，AI 摘要分块与问答检索读这里（sql/156_doc_section.sql）。 */
@Data
public class DocSection {

    private String id;
    private String workspaceId;
    private String docId;
    private String slug;
    private String heading;
    private Integer level;
    private Integer sortOrder;
    private String text;
    private String contentHash;

    /** 阅读大纲的 ?h= 序号；无标题章节（在线文档 / 表格）为 -1，前端不跳标题 */
    public int headIndex() {
        return sortOrder == null ? -1 : Math.max(0, sortOrder - 1);
    }
}

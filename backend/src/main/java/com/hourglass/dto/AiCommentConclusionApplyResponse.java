package com.hourglass.dto;

import lombok.Data;

/** 结论写入 / 撤销后的文档状态：新版本号、最新正文与时间 */
@Data
public class AiCommentConclusionApplyResponse {

    private String docId;
    private String blockId;
    private String commentId;
    /** end / inline；撤销时为 null */
    private String location;
    /** 保存后的文档当前版本号（与历史版本页一致） */
    private int versionNo;
    /** 保存后的文档 updatedAt（ISO） */
    private String updatedAt;
    /** 保存后的正文（富文本为服务端白名单清洗后的结果） */
    private String content;
    private String format;
    private String message;
}

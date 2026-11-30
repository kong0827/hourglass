package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 附件正文索引：一行对应一个附件，随附件删除级联清理。 */
@Data
public class AttachmentText {

    public static final String STATUS_OK = "ok";
    public static final String STATUS_EMPTY = "empty";
    public static final String STATUS_FAILED = "failed";

    private String attachmentId;
    private String workspaceId;
    /** 抽取扩展名：doc / docx / xls / xlsx / txt / md */
    private String ext;
    /** 抽取出的纯文本（入库前截断） */
    private String contentText;
    /** ok=已索引 / empty=无文本 / failed=抽取失败 */
    private String status;
    private LocalDateTime indexedAt;
}

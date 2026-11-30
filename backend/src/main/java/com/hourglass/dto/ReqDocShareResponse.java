package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 文档分享公开页数据：只含正文与展示字段，不含评论、历史与内部 ID。 */
@Data
public class ReqDocShareResponse {

    private String workspaceName;
    private String docId;
    private String title;
    private String docType;
    /** 正文格式：html / markdown */
    private String format;
    private String content;
    private String status;
    private String owner;
    private LocalDateTime updatedAt;
    private LocalDateTime generatedAt;
    /** 是否允许复制与打印 */
    private boolean allowCopy = true;
    /** 是否需要访问密码：true 时只回壳（无 content），校验通过后再取正文 */
    private boolean passwordRequired;
    /** 公开页与打印水印；空=无水印 */
    private String watermarkText;
}

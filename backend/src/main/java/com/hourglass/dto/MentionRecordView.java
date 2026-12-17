package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/** 「我发出的提及」列表项：一次发表（评论或文档正文）及被 @ 人与通知状态。 */
@Data
public class MentionRecordView {

    private Long id;
    /** 对象类型：task | doc | sheet | demand | case | version */
    private String kind;
    private String refKind;
    private String refId;
    /** 评论 ID；文档正文/表格为空串 */
    private String refSubId;
    private String reqId;
    private String objectTitle;
    private String location;
    private String content;
    /** 原评论是否已删除：true 时保留记录但不可再打开原评论 */
    private boolean commentDeleted;
    private LocalDateTime createdAt;
    private List<MentionRecipientView> recipients = new ArrayList<MentionRecipientView>();
}

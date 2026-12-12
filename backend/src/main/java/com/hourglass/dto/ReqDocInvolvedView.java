package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/** 「我参与的」跨文档评论视图：一条顶层讨论及所在文档、最新回复 */
@Data
public class ReqDocInvolvedView {

    private String rootId;
    private String docId;
    private String docTitle;
    private String reqId;
    private String reqName;
    private String latestCommentId;
    private String latestUserId;
    private String latestUserName;
    private String latestContent;
    private LocalDateTime latestAt;
    private int replyCount;
    private boolean unresolved;
    private String quoteText;
    private boolean mentionedMe;
    /** 参与人显示名，按首次发言排序，最多 5 个 */
    private List<String> actorNames;
    /** 参与人超过 5 个时前端补「等」 */
    private boolean actorMore;
}

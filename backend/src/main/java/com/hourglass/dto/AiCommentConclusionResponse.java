package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * 单条划线讨论的结论草稿：是否达成一致、一句话结论、参与人态度与分歧。
 * 只读输出，不写正文、不改评论与解决状态；basis 逐条来自真实评论。
 */
@Data
public class AiCommentConclusionResponse {

    private String docId;
    private String docTitle;
    /** 根评论 id（前端据此把结论卡挂回线程） */
    private String commentId;
    /** 根评论划线的原句（可为空） */
    private String quoteText;
    private String quoteAuthor;
    /** 提炼时文档的 updatedAt（ISO），写入时作为版本闸门带回 */
    private String docUpdatedAt;
    /** 提炼时文档当前版本号（无历史时为 1） */
    private int docVersion;
    /** 是否已形成可写入的一致结论；仍有分歧、缺结论时为 false */
    private boolean consensus;
    /** 一句话结论；未达成一致时为空 */
    private String conclusion;
    private List<Participant> participants = new ArrayList<Participant>();
    private List<String> openPositions = new ArrayList<String>();
    /** 还缺什么；未达成一致时给出缺口的直白描述 */
    private String missing;
    /** 依据：线程里的真实评论（根评论 + 回复），供展开核对 */
    private List<Basis> basis = new ArrayList<Basis>();
    /** 回复条数（不含根评论） */
    private int replyCount;
    /** 生成时间（yyyy-MM-dd HH:mm） */
    private String asOf;
    private AiUsage usage;

    @Data
    public static class Participant {
        /** 只保留线程里真实出现过的发言人姓名 */
        private String name;
        /** 立场一句话（取自回复原文） */
        private String stance;
    }

    @Data
    public static class Basis {
        private String id;
        private String userName;
        private String content;
        private LocalDateTime createdAt;
        private boolean resolved;
    }
}

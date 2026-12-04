package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 文档评论 AI 总结：结论、未决、待办与风险、逐条建议。
 * 只读输出，不写评论、不改解决状态；suggestions 只引用本次输入里的评论 id。
 */
@Data
public class AiCommentSummaryResponse {

    private String docId;
    private String docTitle;
    private int commentCount;
    private int unresolvedCount;
    /** 评论过多时只取了最近一部分 */
    private boolean truncated;
    private List<String> decisions = new ArrayList<String>();
    private List<OpenIssue> openIssues = new ArrayList<OpenIssue>();
    private List<Todo> todos = new ArrayList<Todo>();
    private List<String> risks = new ArrayList<String>();
    private List<Suggestion> suggestions = new ArrayList<Suggestion>();
    /** 生成时间（yyyy-MM-dd HH:mm） */
    private String asOf;
    private AiUsage usage;

    @Data
    public static class OpenIssue {
        private String text;
        private List<String> people = new ArrayList<String>();
    }

    @Data
    public static class Todo {
        private String text;
        /** 评论里明确提到的负责人；没提到就为空 */
        private String owner;
        /** 对应评论 id，可将待办挂回该评论转工作项 */
        private String commentId;
    }

    @Data
    public static class Suggestion {
        private String commentId;
        private String text;
    }
}

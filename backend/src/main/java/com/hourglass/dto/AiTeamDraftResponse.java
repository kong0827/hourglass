package com.hourglass.dto;

import lombok.Data;

/**
 * 团队周回顾「AI 起草」结果：总结段与下周关注点，人工编辑后由草稿接口保存。
 *
 * <p>与个人 AI 周报不同，这里不落库、不生成整篇 Markdown，只回两个可编辑字段；
 * 数字全部来自团队周回顾现有统计（{@link ReviewTeamResponse}），模型只引用不新增。
 */
@Data
public class AiTeamDraftResponse {

    private Integer weekOffset;
    /** 本周 / 上周 / 该周期 */
    private String label;
    private String weekStart;
    private String weekEnd;
    private String reqId;
    private String reqName;
    /** 本周总结，多条时以「- 」开头，一条一行 */
    private String summary;
    /** 下周关注点，同上 */
    private String nextFocus;
    /** 喂给模型的事实规模，界面上说明「基于 N 条记录」 */
    private Source source = new Source();
    private AiUsage usage;

    @Data
    public static class Source {
        private int created;
        private int completed;
        private int transitions;
        private int tests;
        private int docs;
        private int risks;
        /** 实际喂进去的字符数 */
        private int chars;
    }
}

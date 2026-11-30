package com.hourglass.dto;

import lombok.Data;

/**
 * 组合概览 AI 分析结果。
 *
 * <p>与其他 AI 总结一致：正文是纯文本 Markdown，数字全部由服务端算好；
 * source 用来说明「这份分析基于多少项目、多少件事」，也方便排查模型是否漏项。
 */
@Data
public class AiPortfolioSummaryResponse {

    /** yyyy-MM-dd */
    private String today;
    /** Markdown 正文 */
    private String report;
    private Source source = new Source();
    private AiUsage usage;

    @Data
    public static class Source {
        /** 参与分析的项目数 */
        private int projects;
        /** 进行中项目数 */
        private int activeProjects;
        /** 未完成工作项 */
        private int undone;
        /** 逾期工作项 */
        private int overdue;
        /** 未来 N 周的交付节点总数 */
        private int nodes;
        /** 目标日已过的未交付节点 */
        private int overdueNodes;
        /** 7 天内要交付的节点 */
        private int dueSoonNodes;
        /** 按人去重后的超载成员 */
        private int overloaded;
        /** 被阻塞工作项 */
        private int blocked;
        /** 未关闭风险 */
        private int risks;
        /** 逾期 / 节点 / 风险明细是否有截断 */
        private boolean truncated;
        /** 实际喂进模型的字符数 */
        private int chars;
    }
}
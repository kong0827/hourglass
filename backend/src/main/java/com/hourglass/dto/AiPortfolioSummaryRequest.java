package com.hourglass.dto;

import lombok.Data;

/**
 * 组合概览 AI 分析入参。
 *
 * <p>只决定「看多远的交付节点」，不改变统计口径：数字全部由服务端算好后塞进提示词。
 */
@Data
public class AiPortfolioSummaryRequest {
    /** 交付节点展望周数，缺省 8，范围 4–12 */
    private Integer weeks;
}
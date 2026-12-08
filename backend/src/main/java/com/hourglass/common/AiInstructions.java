package com.hourglass.common;

/**
 * AI 生成结果的「补充要求」清洗：只调整本次整理方式与详略，不落库。
 *
 * <p>各 AI 结果区（文档摘要、评论总结、投入/组合总结、发布摘要、需求文档、字段草稿）
 * 共用同一口径：压成单行、去控制字符、按码点截断，空串表示原样重跑。
 */
public final class AiInstructions {

    /** 够写一两句取舍，避免把提示词挤爆 */
    public static final int MAX = 200;

    private AiInstructions() {
    }

    public static String clean(String raw) {
        if (raw == null) {
            return "";
        }
        String s = raw.replaceAll("[\\p{Cntrl}]+", " ").replaceAll("\\s+", " ").trim();
        int count = s.codePointCount(0, s.length());
        if (count <= MAX) {
            return s;
        }
        return s.substring(0, s.offsetByCodePoints(0, MAX)).trim();
    }
}

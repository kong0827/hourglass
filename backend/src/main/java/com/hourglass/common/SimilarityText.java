package com.hourglass.common;

import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * 相似条目的字面匹配：不做语义判断，只回答「标题/描述有多少字面重合」。
 *
 * <p>中文按字符二元组（bigram）比较，不做分词；标点、空格与大小写先归一。
 * 结果只用于提示，阈值取保守值，宁可少提示也不把无关条目推到用户面前。
 */
public final class SimilarityText {

    private SimilarityText() {
    }

    /** 只留字母、数字与汉字；全角标点、空白与常见符号都去掉 */
    public static String normalize(String raw) {
        if (raw == null) {
            return "";
        }
        String s = raw.toLowerCase(Locale.ROOT);
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (Character.isLetterOrDigit(c)) {
                sb.append(c);
            }
        }
        return sb.toString();
    }

    private static Set<String> grams(String norm) {
        Set<String> out = new HashSet<String>();
        if (norm.isEmpty()) {
            return out;
        }
        if (norm.length() == 1) {
            out.add(norm);
            return out;
        }
        for (int i = 0; i < norm.length() - 1; i++) {
            out.add(norm.substring(i, i + 2));
        }
        return out;
    }

    /** Dice 系数：2×交集 /（两侧二元组总数），比 Jaccard 对长短标题更公平 */
    public static double dice(String normA, String normB) {
        if (normA == null || normB == null) {
            return 0;
        }
        return prepared(normA).dice(prepared(normB));
    }

    /**
     * 标题相似度：完全一致记 1；一方包含另一方且都不短时给一个低于 1 的下限，
     * 避免「登录白屏」与「登录后白屏」这类包含关系被二元组稀释到阈值以下。
     */
    public static double titleScore(String rawA, String rawB) {
        return prepare(rawA).titleScore(prepare(rawB));
    }

    /** 归一化并预计算 bigram；批量两两比较时同一条目只算一次 */
    public static Prepared prepare(String raw) {
        return prepared(normalize(raw));
    }

    private static Prepared prepared(String normalized) {
        return new Prepared(normalized == null ? "" : normalized);
    }

    /** 已归一化文本及其 bigram 集合；只读，可跨比较复用 */
    public static final class Prepared {
        private final String norm;
        private final Set<String> bigrams;

        private Prepared(String norm) {
            this.norm = norm;
            this.bigrams = grams(norm);
        }

        public String norm() {
            return norm;
        }

        public double dice(Prepared other) {
            if (norm.isEmpty() || other.norm.isEmpty()) {
                return 0;
            }
            if (norm.equals(other.norm)) {
                return 1;
            }
            return diceSets(bigrams, other.bigrams);
        }

        public double titleScore(Prepared other) {
            if (norm.isEmpty() || other.norm.isEmpty()) {
                return 0;
            }
            if (norm.equals(other.norm)) {
                return 1;
            }
            double score = diceSets(bigrams, other.bigrams);
            if (norm.length() >= 4 && other.norm.length() >= 4
                    && (norm.contains(other.norm) || other.norm.contains(norm))) {
                int shortLen = Math.min(norm.length(), other.norm.length());
                int longLen = Math.max(norm.length(), other.norm.length());
                score = Math.max(score, 0.72 + 0.28 * shortLen / longLen);
            }
            return score;
        }
    }

    private static double diceSets(Set<String> a, Set<String> b) {
        if (a.isEmpty() || b.isEmpty()) {
            return 0;
        }
        Set<String> small = a.size() <= b.size() ? a : b;
        Set<String> large = small == a ? b : a;
        int inter = 0;
        for (String g : small) {
            if (large.contains(g)) {
                inter++;
            }
        }
        return 2.0 * inter / (a.size() + b.size());
    }

    /** 描述只取一段纯文本摘要：去标签、压空白，用于展示与描述相似度 */
    public static String plainSnippet(String raw, int max) {
        if (raw == null) {
            return "";
        }
        String t = raw.replaceAll("(?is)<(script|style)[^>]*>.*?</\\1>", " ")
                .replaceAll("<[^>]+>", " ")
                .replaceAll("&nbsp;", " ")
                .replaceAll("\\s+", " ")
                .trim();
        if (t.length() > max) {
            return t.substring(0, max) + "…";
        }
        return t;
    }
}

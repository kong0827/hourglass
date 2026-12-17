package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Texts;
import com.hourglass.dto.ReminderAnchor;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 锚点规范化公共工具：各 Provider 只负责「这个评论 belongs to 这个对象吗」，
 * 文案、引用长度、哈希与格式规则统一放这里，避免各类型口径漂移。
 */
final class ReminderAnchors {

    static final int QUOTE_MAX = 500;
    static final int LABEL_MAX = 120;
    private static final DateTimeFormatter COMMENT_TIME = DateTimeFormatter.ofPattern("MM-dd HH:mm");
    private static final Pattern CELL_REF = Pattern.compile("^([1-9]|1[0-9]|20)!([A-Z]{1,3}[1-9][0-9]{0,4})$");

    private ReminderAnchors() {
    }

    /** 取锚点类型；null 或空白返回 null。 */
    static String kindOf(ReminderAnchor input) {
        return input == null ? null : Texts.trimToNull(input.getKind());
    }

    /** 空白折叠并去掉首尾空白，便于正文引用精确匹配与长度口径统一。 */
    static String collapse(String raw) {
        if (raw == null) {
            return "";
        }
        return raw.replaceAll("[\\s\\u00a0\\u3000]+", " ").trim();
    }

    static String cut(String text, int max) {
        if (text == null) {
            return null;
        }
        return text.length() <= max ? text : text.substring(0, max);
    }

    /** 评论正文引用快照：空白折叠后截 500 字；空正文返回 null。 */
    static String commentQuote(String content) {
        String text = collapse(content);
        return text.isEmpty() ? null : cut(text, QUOTE_MAX);
    }

    /** 正文/描述选中文字：要求 2–500 字，ref 用 t: + 规范化文本 SHA-256 前 12 位。 */
    static ReminderAnchor textAnchor(ReminderAnchor input, String labelPrefix) {
        String quote = cut(collapse(input.getQuote()), QUOTE_MAX);
        if (quote.length() < 2) {
            throw AppException.badRequest("选中的文字太短，至少 2 个字才能提醒");
        }
        return new ReminderAnchor(ReminderAnchor.KIND_TEXT, "t:" + hash12(quote), quote,
                cut(labelPrefix + " · 选中文字", LABEL_MAX), false);
    }

    static String hash12(String text) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(text.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 6; i++) {
                sb.append(String.format("%02x", digest[i] & 0xff));
            }
            return sb.toString();
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    /** 评论锚点：ref 统一按字符串存（task_comment 自增 bigint 也转字符串），quote/label 由服务端落快照。 */
    static ReminderAnchor commentAnchor(String ref, String content, String labelPrefix, String authorName,
                                        LocalDateTime createdAt) {
        String label = labelPrefix;
        String name = Texts.trimToNull(authorName);
        if (name != null) {
            label = label + " · " + name;
        }
        String time = createdAt == null ? null : createdAt.format(COMMENT_TIME);
        if (time != null) {
            label = label + (name == null ? " · " : " ") + time;
        }
        return new ReminderAnchor(ReminderAnchor.KIND_COMMENT, ref, commentQuote(content), cut(label, LABEL_MAX), false);
    }

    /** 文档表格单元格：ref = {表序号}!{A1}，表序号 1–20，A1 如 B14、AA3。 */
    static ReminderAnchor cellAnchor(ReminderAnchor input) {
        String raw = input == null ? null : Texts.trimToNull(input.getRef());
        if (raw != null) {
            raw = raw.toUpperCase(Locale.ROOT);
        }
        Matcher m = raw == null ? null : CELL_REF.matcher(raw);
        if (m == null || !m.matches()) {
            throw AppException.badRequest("表格单元格位置不合法");
        }
        String ref = m.group(1) + "!" + m.group(2);
        String quote = cut(collapse(input.getQuote()), QUOTE_MAX);
        return new ReminderAnchor(ReminderAnchor.KIND_CELL, ref, quote.isEmpty() ? null : quote,
                cut("文档表格 · 表" + ref, LABEL_MAX), false);
    }

    /** 类型不支持锚点时的统一提示。 */
    static ReminderAnchor unsupported(String kind) {
        if (kind != null) {
            throw AppException.badRequest("这类对象不支持按选中内容提醒");
        }
        throw AppException.badRequest("这类对象不支持按选中内容提醒");
    }

    static boolean isComment(ReminderAnchor anchor) {
        return anchor != null && ReminderAnchor.KIND_COMMENT.equals(Texts.trimToNull(anchor.getKind()));
    }

    static boolean isText(ReminderAnchor anchor) {
        return anchor != null && ReminderAnchor.KIND_TEXT.equals(Texts.trimToNull(anchor.getKind()));
    }

    static boolean isCell(ReminderAnchor anchor) {
        return anchor != null && ReminderAnchor.KIND_CELL.equals(Texts.trimToNull(anchor.getKind()));
    }
}

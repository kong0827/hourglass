package com.hourglass.dto;

import lombok.Data;

/**
 * 提醒锚点：对象内一个位置的短快照（评论 / 选中文字 / 表格单元格 / 字段）。
 * kind 为空表示对象级提醒（存量口径）。客户端提交时只需 kind/ref/quote，
 * label 与 comment 的 quote 由服务端按规则重算，不信任客户端。
 */
@Data
public class ReminderAnchor {

    public static final String KIND_COMMENT = "comment";
    public static final String KIND_TEXT = "text";
    public static final String KIND_CELL = "cell";
    public static final String KIND_FIELD = "field";

    /** comment | text | cell | field；空 = 对象级 */
    private String kind;
    /** 评论ID / t:哈希 / 表序号!A1 / 字段名 */
    private String ref;
    /** 引用快照（评论正文 / 选中文字 / 单元格摘要） */
    private String quote;
    /** 展示文案快照：评论 · 周远 12-17 09:42 / 文档表格 · 表1!B14 */
    private String label;
    /** 只读展示：锚点是否已失效（如原评论已删除）；正文/表格由前端定位时容错 */
    private boolean stale;

    public ReminderAnchor() {
    }

    public ReminderAnchor(String kind, String ref, String quote, String label, boolean stale) {
        this.kind = kind;
        this.ref = ref;
        this.quote = quote;
        this.label = label;
        this.stale = stale;
    }
}

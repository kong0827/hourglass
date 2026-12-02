package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 目录重排建议：只回预览，不落库。
 *
 * <p>前端展示「操作序列 + 目录对比 + 新正文预览」，人确认后才写回编辑器并走原有保存，
 * 因此这里不给任何直接写库的入口。
 */
@Data
public class AiTocResponse {

    private String docId;
    private String title;
    /** html / markdown；在线文档与表格暂不支持重排 */
    private String format;

    /** 人读的操作序列；为空表示没有值得调整的结构 */
    private List<Op> ops = new ArrayList<Op>();
    private List<Section> before = new ArrayList<Section>();
    private List<Section> after = new ArrayList<Section>();

    /** 重排后的完整正文（与 format 一致），确认后由前端写回编辑器 */
    private String content;
    private AiUsage usage;

    @Data
    public static class Op {
        /** move / level / merge */
        private String kind;
        private String title;
        private String detail;
    }

    @Data
    public static class Section {
        private String id;
        private int level;
        private String title;
        /** 预览标注：自 4 移入 / 合并 5.1、5.2 / 降为子节 */
        private String note = "";
    }
}

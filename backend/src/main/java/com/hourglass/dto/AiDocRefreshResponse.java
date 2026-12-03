package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 文档过时内容修订草稿：按 Markdown 章节给出改前 / 改后正文，勾选确认后才写回。
 *
 * <p>前端用 preamble + heading + 选中的 after（未选中用 before）拼回 Markdown，
 * 未改动章节原样保留；保存走原有文档保存接口，进历史版本可一步撤销。
 */
@Data
public class AiDocRefreshResponse {

    private String docId;
    private String title;
    private String format = "markdown";
    private boolean stale;
    /** 一句话说明这次修订依据的变更；没有可修订章节时说明原因 */
    private String reason = "";
    /** 第一个标题之前的内容，按原文保留 */
    private String preamble = "";
    private List<Section> sections = new ArrayList<Section>();
    private AiUsage usage;

    @Data
    public static class Section {
        /** 章节序号，从 1 开始，按原文顺序 */
        private int id;
        private int level;
        private String title;
        /** 原始标题行（不含换行），应用时原样写回 */
        private String heading;
        /** 原文正文（含块后空白），未选中修订时原样保留 */
        private String before;
        /** 修订后的正文；没有修订时等于 before */
        private String after;
        private boolean changed;
    }
}

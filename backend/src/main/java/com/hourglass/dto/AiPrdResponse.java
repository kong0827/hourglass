package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 需求 → 需求文档草稿（预览态）。
 *
 * <p>只回草稿不落库：六段正文、缺口清单与追溯事实都返回给前端预览，
 * 人确认后前端走原有新建文档接口落 <code>req_doc</code> 草稿，历史与权限复用既有链路。
 */
@Data
public class AiPrdResponse {

    private String demandId;
    /** 建议的文档标题（需求标题 + · 需求文档），前端确认时可直接采用 */
    private String title;
    private String format = "markdown";
    /** 六段拼好的 Markdown 正文；确认保存时原样提交 */
    private String content;
    private List<Section> sections = new ArrayList<Section>();
    /** 缺口：缺数据、待人工补充的点，同时写进第 6 段与缺口清单 */
    private List<String> gaps = new ArrayList<String>();
    private Facts facts = new Facts();
    private AiUsage usage;

    @Data
    public static class Section {
        /** background / scope / solution / acceptance / risks / trace */
        private String key;
        private int no;
        private String title;
        private String content;
        /** 段级锁：前端回传的人工编辑段原样保留，重生成时不重写 */
        private boolean locked;
        /** 数据不足、正文为「待补充」 */
        private boolean missing;
    }

    @Data
    public static class Facts {
        private int taskCount;
        private int caseCount;
        private int docCount;
        private int taskWithoutCase;
    }
}

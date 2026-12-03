package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 工作项 → 文档草稿（预览态）。
 *
 * <p>按模块聚章，正文与章节都由服务端拼好；确认后前端走 {@code /api/ai/tasks/doc-apply}
 * 建文档草稿，可选同时创建需求草稿并回填任务的 demand_id。
 */
@Data
public class AiDocComposeResponse {

    private String reqId;
    private String projectName;
    /** 建议的文档标题，前端可编辑后提交 */
    private String title;
    private String format = "markdown";
    /** 拼好的 Markdown 正文；确认保存时原样提交 */
    private String content;
    private List<Group> groups = new ArrayList<Group>();
    private Facts facts = new Facts();
    /** 反推需求草稿（预填表单，人确认后才创建） */
    private DemandDraft demandDraft = new DemandDraft();
    /** model = 标题/章节导语由模型润色；rules = 未配置模型或模型失败，纯规则聚合 */
    private String source = "rules";
    private AiUsage usage;

    @Data
    public static class Group {
        private String categoryId;
        private String name;
        /** 模型给的章节导语，可为空 */
        private String lead = "";
        private List<Item> tasks = new ArrayList<Item>();
    }

    @Data
    public static class Item {
        private String id;
        private String itemNo;
        private String title;
        private String columnName;
        private String owner;
        private String priority;
        /** 工作项描述摘要（纯文本，最多 160 字），用于给文档补充上下文 */
        private String excerpt = "";
    }

    @Data
    public static class Facts {
        private int taskCount;
        private int groupCount;
    }

    @Data
    public static class DemandDraft {
        private String title;
        private String description;
    }
}

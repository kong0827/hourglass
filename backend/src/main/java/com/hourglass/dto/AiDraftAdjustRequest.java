package com.hourglass.dto;

import lombok.Data;

import javax.validation.Valid;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Pattern;
import javax.validation.constraints.Size;
import java.util.ArrayList;
import java.util.List;

/**
 * 确认台上的自然语言调整请求：把「当前这批草稿 + 一句话要求」交给模型，
 * 只回字段补丁，用户看过标记后再决定是否创建。
 *
 * <p>刻意不在服务端做落库：调整只是改面前的草稿，最终创建仍走原来的 apply 接口。
 */
@Data
public class AiDraftAdjustRequest {

    /** task = 工作项草稿（需求/文档拆分），case = 测试用例草稿，attr = 关联归因建议 */
    @NotBlank(message = "请指明要调整的是工作项、用例还是关联建议")
    @Pattern(regexp = "task|case|attr", message = "只支持调整工作项、测试用例或关联归因草稿")
    private String kind;

    /** 用户原话，例如「第 2 条拆大一点，处理人都给张伟，优先级别低于 P1」 */
    @NotBlank(message = "请先说一句想怎么调")
    @Size(max = 500, message = "一句话调整最多 500 字")
    private String text;

    /** 来源标题（文档名 / 需求标题），帮助模型理解上下文 */
    @Size(max = 200, message = "来源标题最多 200 字")
    private String sourceTitle;

    /** 当前确认台上的草稿；index 由前端分配，回包按它对齐 */
    @NotNull(message = "没有可调整的草稿")
    @Size(max = 30, message = "一次最多调整 30 条草稿")
    @Valid
    private List<Item> items = new ArrayList<Item>();

    /** 可选值清单：模型只能从这些 id 里挑选处理人 / 分类 / 版本 / 需求 */
    private Options options;

    @Data
    public static class Item {
        @NotNull(message = "草稿缺少下标")
        private Integer index;

        private String title;
        @Size(max = 1000, message = "描述最多 1000 字")
        private String description;
        /** task/story/bug，仅任务草稿使用 */
        private String itemType;
        private String priority;
        /** 处理人显示名（只读回显，改人时以 ownerUserId 为准） */
        private String owner;
        private String ownerUserId;
        private Double estimateDays;
        private String startDate;
        private String dueDate;
        private String categoryId;
        private String categoryName;
        private String testOwner;
        private String testOwnerUserId;
        private String demandId;
        private String demandTitle;
        private String versionId;
        private String versionName;
        /** blocker/critical/major/minor，仅缺陷草稿使用 */
        private String severity;
        private Integer dependsOnIndex;

        /** 以下为用例草稿字段 */
        private String module;
        private String precondition;
        private String testData;
        private String caseType;
        private String stage;
        @Valid
        @Size(max = 30, message = "步骤最多 30 条")
        private List<AiCaseStep> steps = new ArrayList<AiCaseStep>();

        /** 以下为关联归因草稿字段：该工作项所属项目与可选的候选需求 */
        private String projectName;
        @Valid
        @Size(max = 10, message = "候选需求最多 10 条")
        private List<Option> candidates = new ArrayList<Option>();
    }

    @Data
    public static class Options {
        @Valid
        private List<Option> owners = new ArrayList<Option>();
        @Valid
        private List<Option> testOwners = new ArrayList<Option>();
        @Valid
        private List<Option> categories = new ArrayList<Option>();
        @Valid
        private List<Option> versions = new ArrayList<Option>();
        @Valid
        private List<Option> demands = new ArrayList<Option>();
        /** 已有测试分类名，用例草稿的 module 从中挑选 */
        private List<String> modules = new ArrayList<String>();
    }

    @Data
    public static class Option {
        @NotBlank(message = "候选值缺少 id")
        private String id;
        @NotBlank(message = "候选值缺少名称")
        private String name;
    }
}

package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Size;
import java.util.ArrayList;
import java.util.List;

/**
 * AI 拆分需求的产出：一批**任务草稿**。
 * 刻意不直接落库 —— 模型拆错了要能改能删，不能污染看板。
 */
@Data
public class AiSplitResponse {

    private String reqDocId;
    private String reqDocTitle;
    /** 正文长度（字数），用于在界面提示"这次喂了多少字" */
    private int docChars;
    /** 需求池来源（从需求详情拆分时填写，文档来源为空） */
    private String demandId;
    private String demandTitle;
    /** 需求描述 + 验收标准的字数，口径同 docChars */
    private int demandChars;
    /** 一句话说明这次怎么拆的 / 是否覆盖验收标准，不给模型打分 */
    private String summary;
    private List<DraftTask> tasks = new ArrayList<DraftTask>();
    private AiUsage usage;

    @Data
    public static class DraftTask {
        private String title;
        private String description;
        /** P0-P3，后端已做合法值兜底 */
        private String priority;
        /** 依赖的草稿下标（-1 表示无依赖）；创建时两端都选中才会连成依赖 */
        private int dependsOnIndex = -1;
        /** 该草稿在原拆分结果里的下标（提交时回传，用于解析 dependsOnIndex；缺省按提交顺序） */
        private Integer draftIndex;
        /** 模型给出的拆分理由，界面上折叠展示，方便判断拆得对不对 */
        private String reason;
        /** 确认弹窗里改过的处理人显示名；为空则由服务端按当前账号兜底 */
        @Size(max = 32, message = "处理人不能超过 32 字")
        private String owner;
        /** 处理人账号ID；与 owner 同时提交，创建时以账号为准补齐显示名 */
        @Size(max = 32, message = "处理人账号ID不合法")
        private String ownerUserId;
        /** 需求下已有同名工作项：默认不勾选，避免重复创建 */
        private boolean duplicate;
        /** 命中的已有工作项标题（仅 duplicate=true 时有值） */
        private String duplicateOf;
        /** 默认勾选（前端可改） */
        private boolean selected = true;
        /** 确认弹窗里选的关联需求；须与文档同项目，服务端复核可见范围 */
        @Size(max = 32, message = "需求ID不合法")
        private String demandId;
        /** 确认弹窗里改过的工作项类型：task/story/bug，缺省 task */
        @Size(max = 16, message = "工作项类型不合法")
        private String itemType;
        /** 类型为 bug 时的严重度：blocker/critical/major/minor；缺省按「一般」创建 */
        @Size(max = 16, message = "缺陷严重度不合法")
        private String severity;
        /** 确认弹窗里选的版本；须属于文档所属项目 */
        @Size(max = 32, message = "版本ID不合法")
        private String versionId;
        /** AI 预估 / 确认弹窗改过的预计工时（天，0.5 步进）；缺省按 1 天排期 */
        private Double estimateDays;
        /** AI 预估 / 确认弹窗改过的计划开始（yyyy-MM-dd）；缺省由服务端按依赖排 */
        @Size(max = 10, message = "开始日期不合法")
        private String startDate;
        /** AI 预估 / 确认弹窗改过的截止（yyyy-MM-dd）；缺省按工时和依赖排 */
        @Size(max = 10, message = "截止日期不合法")
        private String dueDate;
        /** 确认弹窗里改过的分类（category.id）；为空沿用需求分类或项目默认 */
        @Size(max = 32, message = "分类ID不合法")
        private String categoryId;
        /** 确认弹窗里改过的测试负责人账号ID；为空表示暂不指定 */
        @Size(max = 32, message = "测试负责人账号ID不合法")
        private String testOwnerUserId;
        /** 测试负责人显示名；与账号ID同时提交，创建时以账号为准补齐 */
        @Size(max = 32, message = "测试负责人不能超过 32 字")
        private String testOwner;
    }
}

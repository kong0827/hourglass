package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 缺陷改派建议：规则层先按信号出候选，模型只复核挑谁与理由。
 * degraded=true 表示模型不可用或返回无法解析，界面按规则结果展示并提示人工判断。
 * 写入不在这里：前端确认后仍走既有单条工作项保存接口，逐条校验权限。
 */
@Data
public class AiDefectAssignResponse {

    private boolean degraded;
    private String degradedReason;
    /** 是否真的调用过模型（没有可复核内容时不调用） */
    private boolean modelUsed;
    /** 模型用量；规则降级时为空 */
    private AiUsage usage;
    private List<Item> items = new ArrayList<Item>();

    @Data
    public static class Item {
        private String taskId;
        private String title;
        private String severity;
        private String status;
        private String projectId;
        private String projectName;
        private String currentOwnerUserId;
        private String currentOwner;
        /** 规则候选（0~2 个，按信号优先级排序）；模型只能在其中挑 */
        private List<Candidate> candidates = new ArrayList<Candidate>();
        /** 默认取第一个候选；模型复核后可换成候选里的另一个。无人选时为 null */
        private Candidate recommendation;
    }

    @Data
    public static class Candidate {
        private String userId;
        private String name;
        /** demand_reviewer = 关联需求评审人；demand_creator = 需求创建人；category_history = 同模块历史指派众数 */
        private String source;
        private double confidence;
        private String reason;
        /** confidence 低于 0.6：默认不勾选，避免低置信度批量改派 */
        private boolean lowConfidence;
    }
}

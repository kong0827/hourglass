package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 归因建议：规则层永远产出候选，模型只复核置信度与理由。
 * degraded=true 表示模型不可用或返回无法解析，界面按规则结果展示并提示「人工判断」。
 */
@Data
public class GovernanceSuggestResponse {

    private boolean degraded;
    private String degradedReason;
    /** 是否真的调用过模型（规则层不调用时为 false） */
    private boolean modelUsed;
    /** 模型用量；规则降级时为空 */
    private AiUsage usage;
    private List<Item> items = new ArrayList<Item>();

    @Data
    public static class Item {
        private String taskId;
        private String title;
        private String projectId;
        private String projectName;
        private List<Candidate> candidates = new ArrayList<Candidate>();
        private Owner owner;
    }

    @Data
    public static class Candidate {
        private String demandId;
        private String demandNo;
        private String title;
        private String projectId;
        private String projectName;
        private double score;
        private double confidence;
        private String reason;
        /** confidence 低于 0.6：默认不勾选，避免低置信度批量写入 */
        private boolean lowConfidence;
    }

    @Data
    public static class Owner {
        private String userId;
        private String name;
        private double confidence;
        private String reason;
    }
}

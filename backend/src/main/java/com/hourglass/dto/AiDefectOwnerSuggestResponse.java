package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 缺陷负责人建议：规则信号出候选，模型只在候选内复核，不编造候选外的人。
 * 只读、不落库；采纳由前端另走创建缺陷或工作项保存/领取接口，并由人确认。
 */
@Data
public class AiDefectOwnerSuggestResponse {

    /** 上下文有效（用例/缺陷存在且当前用户可见，缺陷仍处于待领取） */
    private boolean found;
    private boolean degraded;
    private String degradedReason;
    /** 是否真的调用过模型（没有候选时不调用） */
    private boolean modelUsed;
    private AiUsage usage;
    /** case | task */
    private String objectType;
    private String objectId;
    private String title;
    private String projectId;
    private String projectName;
    private String demandId;
    private String categoryId;
    private String currentOwnerUserId;
    private String currentOwner;
    /** 当前用户是否可采纳（非查看者且有对应写入能力） */
    private boolean canAssign;
    private String readonlyReason;
    private String note;
    /** 规则候选（按信号优先级排序）；模型只能在其中复核 */
    private List<Candidate> candidates = new ArrayList<Candidate>();
    /** 默认取第一个候选；模型复核后可换成候选里的另一个。无候选时为 null */
    private Candidate recommendation;

    @Data
    public static class Candidate {
        private String userId;
        private String name;
        private String roleLabel;
        /** demand_reviewer / demand_creator / category_history / similar_defect */
        private String source;
        private String sourceLabel;
        private double confidence;
        private String reason;
        private List<String> signals = new ArrayList<String>();
        /** confidence 低于 0.6：标「建议核对」 */
        private boolean lowConfidence;
        private int openCount;
    }
}

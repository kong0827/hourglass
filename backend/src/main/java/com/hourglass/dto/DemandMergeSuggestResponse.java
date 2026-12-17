package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 需求池可合并需求：同项目内标题/描述字面高度相近的活跃需求对；只提示，不自动合并 */
@Data
public class DemandMergeSuggestResponse {

    private List<Pair> items = new ArrayList<Pair>();
    /** 截断前匹配到的配对总数 */
    private int total;
    /** 是否因上限只返回了前部分配对 */
    private boolean truncated;

    @Data
    public static class Pair {
        /** 稳定配对键：两个需求 id 按字典序拼接 */
        private String key;
        private Ref a;
        private Ref b;
        /** 0-1，只表示字面重合度，不代表语义相同 */
        private double confidence;
        private String reason;
        /** 低于 0.75：展示时标注需人工核对 */
        private boolean lowConfidence;
    }

    @Data
    public static class Ref {
        private String id;
        private String itemNo;
        private String title;
        private String status;
        private String statusName;
        private String projectId;
        private String projectName;
        private String snippet;
    }
}

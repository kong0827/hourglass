package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 关联推荐：只读字面匹配结果，只提示不阻断；confidence 仅表示字面重合度 */
@Data
public class RelevanceSuggestResponse {

    private List<Item> items = new ArrayList<Item>();

    @Data
    public static class Item {
        private String id;
        /** 展示编号（TC-001 / WI-008 / DM-012 / REL 等）；null 表示未取号 */
        private String itemNo;
        private String title;
        private String status;
        private String statusName;
        private String projectId;
        private String projectName;
        private String snippet;
        /** 0-1，只表示字面重合度，不代表语义相同 */
        private double confidence;
        private String reason;
        /** 低于 0.6：展示时标注需人工判断 */
        private boolean lowConfidence;
        /** 工作项已关联的文档 ID；文档侧推荐用它区分「可直接关联」与「已关联其他文档」 */
        private String reqDocId;
    }
}

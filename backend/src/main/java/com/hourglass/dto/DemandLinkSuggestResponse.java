package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 工作项抽屉里的「推荐关联需求」：只读规则结果，不写库、不阻断提交 */
@Data
public class DemandLinkSuggestResponse {

    private List<Item> items = new ArrayList<Item>();

    @Data
    public static class Item {
        private String id;
        /** 项目内编号（DM-012）；null 表示尚未取号 */
        private String itemNo;
        private String title;
        private String status;
        /** 0-1，只表示字面重合度，不代表语义相同 */
        private double confidence;
        private String reason;
        /** 低于 0.6：展示时标注需人工判断 */
        private boolean lowConfidence;
    }
}

package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/** 需求详情「关联已有工作项」候选：字面相似度只做排序提示，不替用户判定归属 */
@Data
public class DemandTaskLinkCandidates {

    private List<Item> items = new ArrayList<Item>();

    @Data
    public static class Item {
        private String id;
        /** 项目内编号（WI-012）；空表示尚未取号 */
        private String itemNo;
        private String title;
        private String status;
        private String statusName;
        private String itemType;
        private String owner;
        private String ownerUserId;
        /** 当前已关联的需求（另一条需求时由前端二次确认改绑） */
        private String demandId;
        private String demandTitle;
        private LocalDate dueDate;
        private LocalDateTime updatedAt;
        private String snippet;
        /** 0-1，只表示标题与描述的字面重合度，不代表语义相同 */
        private double score;
        private String reason;
        /** 低于 0.6：展示时标注需人工核对 */
        private boolean lowConfidence;
        private boolean recommended;
    }
}

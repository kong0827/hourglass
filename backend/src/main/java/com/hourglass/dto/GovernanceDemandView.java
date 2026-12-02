package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 需求详情里的关联与覆盖：缺口计数 + 同项目未关联工作项（按标题相似度排序）。
 * 只做建议，采纳仍走批量归因的写入接口（单条也走同一条路径）。
 */
@Data
public class GovernanceDemandView {

    private String demandId;
    private String demandNo;
    private String title;
    private String status;
    private String projectId;
    private String projectName;
    private int taskCount;
    private int docCount;
    private List<TaskSuggestion> suggestions = new ArrayList<TaskSuggestion>();

    @Data
    public static class TaskSuggestion {
        private String taskId;
        private String title;
        private String itemType;
        private String status;
        private String owner;
        private double score;
        private double confidence;
        private String reason;
        private boolean lowConfidence;
    }
}

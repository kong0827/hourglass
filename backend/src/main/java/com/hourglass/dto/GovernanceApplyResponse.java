package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 批量归因结果：batchId 用于 30 天内撤销；逐项失败只回报原因，不回滚已写入项 */
@Data
public class GovernanceApplyResponse {

    private String batchId;
    private String batchNo;
    private int updated;
    private List<Failure> failed = new ArrayList<Failure>();
    private List<Applied> applied = new ArrayList<Applied>();

    @Data
    public static class Failure {
        private String taskId;
        private String title;
        private String message;

        public Failure() {
        }

        public Failure(String taskId, String title, String message) {
            this.taskId = taskId;
            this.title = title;
            this.message = message;
        }
    }

    @Data
    public static class Applied {
        private String taskId;
        private String title;
        private String demandId;
        private String demandTitle;
        private String ownerUserId;
        private String ownerName;
    }
}

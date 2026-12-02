package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 撤销一批归因写入：只恢复仍等于「写入后值」的字段，已被他人改过的项跳过 */
@Data
public class GovernanceUndoResponse {

    private String batchId;
    private int restored;
    private List<Skipped> skipped = new ArrayList<Skipped>();

    @Data
    public static class Skipped {
        private String taskId;
        private String title;
        private String message;

        public Skipped() {
        }

        public Skipped(String taskId, String title, String message) {
            this.taskId = taskId;
            this.title = title;
            this.message = message;
        }
    }
}

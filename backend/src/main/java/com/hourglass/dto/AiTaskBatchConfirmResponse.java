package com.hourglass.dto;

import java.util.ArrayList;
import java.util.List;

/** 批量调整确认结果：逐条写入，单项失败不影响其他。 */
public class AiTaskBatchConfirmResponse {

    private int updated;
    private List<Failure> failed = new ArrayList<Failure>();
    private String message;

    public int getUpdated() {
        return updated;
    }

    public void setUpdated(int updated) {
        this.updated = updated;
    }

    public List<Failure> getFailed() {
        return failed;
    }

    public void setFailed(List<Failure> failed) {
        this.failed = failed;
    }

    public String getMessage() {
        return message;
    }

    public void setMessage(String message) {
        this.message = message;
    }

    public static class Failure {
        private String taskId;
        private String title;
        private String reason;

        public Failure() {
        }

        public Failure(String taskId, String title, String reason) {
            this.taskId = taskId;
            this.title = title;
            this.reason = reason;
        }

        public String getTaskId() {
            return taskId;
        }

        public void setTaskId(String taskId) {
            this.taskId = taskId;
        }

        public String getTitle() {
            return title;
        }

        public void setTitle(String title) {
            this.title = title;
        }

        public String getReason() {
            return reason;
        }

        public void setReason(String reason) {
            this.reason = reason;
        }
    }
}

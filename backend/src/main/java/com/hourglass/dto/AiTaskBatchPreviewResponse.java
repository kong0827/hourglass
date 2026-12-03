package com.hourglass.dto;

import java.util.ArrayList;
import java.util.List;

/** 批量一句话调整的预览结果：逐条列出会改什么，确认前不写库。 */
public class AiTaskBatchPreviewResponse {

    private String requestId;
    private String answer;
    private List<Item> items = new ArrayList<Item>();
    /** 解析层面的整体提示（如没找到成员、没识别出可调整字段） */
    private List<String> warnings = new ArrayList<String>();

    public String getRequestId() {
        return requestId;
    }

    public void setRequestId(String requestId) {
        this.requestId = requestId;
    }

    public String getAnswer() {
        return answer;
    }

    public void setAnswer(String answer) {
        this.answer = answer;
    }

    public List<Item> getItems() {
        return items;
    }

    public void setItems(List<Item> items) {
        this.items = items;
    }

    public List<String> getWarnings() {
        return warnings;
    }

    public void setWarnings(List<String> warnings) {
        this.warnings = warnings;
    }

    public static class Item {
        private String taskId;
        private String itemNo;
        private String title;
        private String projectId;
        private String projectName;
        private String columnName;
        /** 有可应用变更且当前账号可写 */
        private boolean applicable;
        /** 不可应用或不完整的原因（逐条展示，不阻断其他行） */
        private String reason;
        private List<Change> changes = new ArrayList<Change>();

        public String getTaskId() {
            return taskId;
        }

        public void setTaskId(String taskId) {
            this.taskId = taskId;
        }

        public String getItemNo() {
            return itemNo;
        }

        public void setItemNo(String itemNo) {
            this.itemNo = itemNo;
        }

        public String getTitle() {
            return title;
        }

        public void setTitle(String title) {
            this.title = title;
        }

        public String getProjectId() {
            return projectId;
        }

        public void setProjectId(String projectId) {
            this.projectId = projectId;
        }

        public String getProjectName() {
            return projectName;
        }

        public void setProjectName(String projectName) {
            this.projectName = projectName;
        }

        public String getColumnName() {
            return columnName;
        }

        public void setColumnName(String columnName) {
            this.columnName = columnName;
        }

        public boolean isApplicable() {
            return applicable;
        }

        public void setApplicable(boolean applicable) {
            this.applicable = applicable;
        }

        public String getReason() {
            return reason;
        }

        public void setReason(String reason) {
            this.reason = reason;
        }

        public List<Change> getChanges() {
            return changes;
        }

        public void setChanges(List<Change> changes) {
            this.changes = changes;
        }
    }

    public static class Change {
        private String field;
        private String label;
        private String before;
        private String after;

        public Change() {
        }

        public Change(String field, String label, String before, String after) {
            this.field = field;
            this.label = label;
            this.before = before;
            this.after = after;
        }

        public String getField() {
            return field;
        }

        public void setField(String field) {
            this.field = field;
        }

        public String getLabel() {
            return label;
        }

        public void setLabel(String label) {
            this.label = label;
        }

        public String getBefore() {
            return before;
        }

        public void setBefore(String before) {
            this.before = before;
        }

        public String getAfter() {
            return after;
        }

        public void setAfter(String after) {
            this.after = after;
        }
    }
}

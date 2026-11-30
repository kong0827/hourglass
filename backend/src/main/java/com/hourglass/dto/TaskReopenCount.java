package com.hourglass.dto;

/** 缺陷重开次数：关闭后回到非完成列的移动次数（task_log 派生，不落库）。 */
public class TaskReopenCount {

    private String taskId;
    private Integer reopenCount;

    public String getTaskId() {
        return taskId;
    }

    public void setTaskId(String taskId) {
        this.taskId = taskId;
    }

    public Integer getReopenCount() {
        return reopenCount;
    }

    public void setReopenCount(Integer reopenCount) {
        this.reopenCount = reopenCount;
    }
}

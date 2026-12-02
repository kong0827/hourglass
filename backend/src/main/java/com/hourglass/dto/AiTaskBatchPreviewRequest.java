package com.hourglass.dto;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotEmpty;
import javax.validation.constraints.Size;
import java.util.List;

/** 列表多选后「用一句话调整」的解析请求：只解析，不写入。 */
public class AiTaskBatchPreviewRequest {

    @NotEmpty(message = "请先选择要调整的工作项")
    private List<String> taskIds;

    @NotBlank(message = "请先描述要调整的内容")
    @Size(max = 300, message = "描述不能超过 300 字")
    private String command;

    public List<String> getTaskIds() {
        return taskIds;
    }

    public void setTaskIds(List<String> taskIds) {
        this.taskIds = taskIds;
    }

    public String getCommand() {
        return command;
    }

    public void setCommand(String command) {
        this.command = command;
    }
}

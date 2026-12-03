package com.hourglass.dto;

import javax.validation.constraints.NotBlank;
import java.util.List;

/** 批量调整确认：requestId 来自预览；taskIds 为本次勾选要应用的子集，空则应用全部可应用行。 */
public class AiTaskBatchConfirmRequest {

    @NotBlank(message = "预览已失效，请重新解析")
    private String requestId;

    private List<String> taskIds;

    public String getRequestId() {
        return requestId;
    }

    public void setRequestId(String requestId) {
        this.requestId = requestId;
    }

    public List<String> getTaskIds() {
        return taskIds;
    }

    public void setTaskIds(List<String> taskIds) {
        this.taskIds = taskIds;
    }
}

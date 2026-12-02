package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 计划批量执行结果：业务结果与技术保存失败分开返回。 */
@Data
public class PlanBatchRunResult {

    private int requested;
    private int succeeded;
    private int skipped;
    private int failed;
    private List<Item> items = new ArrayList<Item>();

    @Data
    public static class Item {
        private String caseId;
        /** saved / skipped / failed */
        private String outcome;
        private String status;
        private String runId;
        private String errorCode;
        private String message;
    }
}

package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 工作项 → 文档落库结果：文档始终返回；需求与逐条回填可能部分失败。 */
@Data
public class AiDocComposeApplyResponse {

    private Doc doc;
    private Demand demand;
    /** 成功回填 demand_id 的工作项数 */
    private int linked;
    private List<Failure> failed = new ArrayList<Failure>();

    @Data
    public static class Doc {
        private String id;
        private String title;
        private String reqId;
        private String status;
    }

    @Data
    public static class Demand {
        private String id;
        private String title;
        private Integer demandNo;
    }

    @Data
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
    }
}

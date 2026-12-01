package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/** 助手运行审计：本人最近执行过的计划与步骤轨迹，只读，不含模型提示词或正文 */
@Data
public class AiAssistantRunView {

    private String id;
    private String title;
    private String summary;
    private String status;
    private boolean cancelRequested;
    private String lastError;
    private LocalDateTime createdAt;
    private LocalDateTime finishedAt;
    private List<Step> steps = new ArrayList<Step>();

    @Data
    public static class Step {
        private int index;
        private String action;
        private String label;
        private String status;
        private String message;
        /** true=执行后已回读核对；false=核对未通过；null=无需核对或未核对 */
        private Boolean verified;
        private String href;
    }
}

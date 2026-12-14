package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 批量忽略 / 恢复结果：成功计数 + 逐项失败原因 */
@Data
public class GovernanceIgnoreBatchResponse {

    private int updated;
    private List<Failure> failed = new ArrayList<Failure>();

    @Data
    public static class Failure {
        private String targetId;
        private String message;

        public Failure() {
        }

        public Failure(String targetId, String message) {
            this.targetId = targetId;
            this.message = message;
        }
    }
}

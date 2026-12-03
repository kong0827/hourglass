package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 发布表单 AI 修正建议：只回给表单，用户勾选确认后才会改写当前表单。 */
@Data
public class AiReleaseFixResponse {

    private String mode;
    private List<Change> changes = new ArrayList<Change>();
    private String note;
    private AiUsage usage;

    @Data
    public static class Change {
        /** 表单字段名，服务端已按场景与候选白名单校验过 */
        private String field;
        /** 字段中文名，服务端固定映射，不采用模型自报 */
        private String label;
        /** 当前值（原始值） */
        private String from;
        /** 当前值展示文案 */
        private String fromLabel;
        /** 建议值，只可能是候选 id / 枚举值 / 候选目标键 */
        private String to;
        /** 建议值展示文案，服务端按候选反查 */
        private String toLabel;
        /** 为什么改，模型给出、服务端截断 */
        private String reason;
    }
}

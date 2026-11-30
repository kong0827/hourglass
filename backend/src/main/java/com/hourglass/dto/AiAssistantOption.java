package com.hourglass.dto;

import lombok.Data;
import lombok.NoArgsConstructor;

/** 缺失字段的候选项；只来自服务端已校验的集合。recommended 为服务端按上下文给出的首选 */
@Data
@NoArgsConstructor
public class AiAssistantOption {

    private String value;
    private String label;
    private boolean recommended;
    private String hint;

    public AiAssistantOption(String value, String label) {
        this.value = value;
        this.label = label;
    }

    public AiAssistantOption(String value, String label, boolean recommended, String hint) {
        this.value = value;
        this.label = label;
        this.recommended = recommended;
        this.hint = hint;
    }
}

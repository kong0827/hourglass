package com.hourglass.dto;

import lombok.Data;

/** 能力参数：给人看的提示，也是后续助手按能力调用时的入参契约 */
@Data
public class AiCapabilityParam {

    private String name;
    /** 必填参数；可选项前端可以省略 */
    private boolean required;
    private String desc;

    public static AiCapabilityParam of(String name, boolean required, String desc) {
        AiCapabilityParam p = new AiCapabilityParam();
        p.name = name;
        p.required = required;
        p.desc = desc;
        return p;
    }
}

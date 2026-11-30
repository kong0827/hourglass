package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 当前空间下 AI 能力的可用视图：前端据此渲染菜单，助手据此决定可调用哪些能力 */
@Data
public class AiCapabilitiesView {

    private boolean aiReady;
    /** 不可用时的一句话原因（与 AI 设置页同口径） */
    private String aiStatus;
    /** 实际来源：team / workspace / personal / none */
    private String aiSource;
    private String aiSourceName;
    /** 当前空间角色：owner / admin / member / viewer */
    private String role;
    /** 当前用户是否至少有一个可写项目；无则写类能力置灰 */
    private boolean canWriteAnyProject;
    private List<AiCapability> capabilities = new ArrayList<AiCapability>();
}

package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 执行前预检结果：只读计算「这次确认会改什么」，不写库、不调用模型。
 *
 * <p>前端在确认前展示字段变化；{@link #canExecute} 为 false 时说明目标已变化或权限不足，
 * 真正的确认执行仍会在服务端重新校验并可能给出更具体的错误。
 */
@Data
public class AiAssistantPreview {

    private String requestId;
    private String action;
    private String actionName;
    /** task | demand | subtask | dependency | comment | time | query */
    private String kind;
    private String title;
    private String targetHref;
    private List<AiAssistantPreviewChange> changes = new ArrayList<AiAssistantPreviewChange>();
    /** 无法执行或需要注意的原因；不暴露不可见目标是否存在 */
    private List<String> warnings = new ArrayList<String>();
    private boolean canExecute = true;
    private String message;
}

package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 工作项 → 文档草稿：勾选的工作项与可选标题，只回预览不落库。 */
@Data
public class AiDocComposeRequest {

    /** 勾选的工作项 ID，最多 20 个，必须属于同一项目 */
    private List<String> taskIds;
    /** 文档标题，留空由服务端按项目名给建议 */
    private String title;
}

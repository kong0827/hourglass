package com.hourglass.dto;

import lombok.Data;

/** 执行成功后的最小回执：目标 ID、标题、新状态与可直接打开的站内链接 */
@Data
public class AiAssistantConfirmResponse {

    /** task | demand | subtask | dependency | comment | time | query */
    private String kind;
    private String taskId;
    private String demandId;
    private String title;
    private String href;
    /** 目标所在项目：计划里后续步骤用它确定项目，不需要再查一次 */
    private String reqId;
    /** 需求新状态名 / 工作项新列名 */
    private String statusName;
    /** 只读查询的摘要与工具名，不把敏感正文塞进执行回执 */
    private String answer;
    private String queryType;
    /** 给人看的结果说明 */
    private String message;
}
package com.hourglass.dto;

import lombok.Data;

/** 执行成功后的最小回执：目标 ID、标题、新状态与可直接打开的站内链接 */
@Data
public class AiAssistantConfirmResponse {

    /** task | demand | subtask | dependency | comment | time | version | query */
    private String kind;
    private String taskId;
    private String demandId;
    private String versionId;
    private String docId;
    private String caseId;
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
    /** 执行后回读核对：true=目标状态与预期一致；false=未核对通过；null=无需核对 */
    private Boolean verified;
    /** 核对说明；未核对通过时提示打开目标人工确认 */
    private String verifyNote;
    /** 本次写入的 AI 操作台账 id，界面用它展示「查看 diff / 撤销」 */
    private String ledgerId;
    /** 批量新建工作项：逐条回执（成功与失败原因） */
    private java.util.List<AiAssistantConfirmResponse> items = new java.util.ArrayList<AiAssistantConfirmResponse>();
}
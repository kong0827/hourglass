package com.hourglass.dto;

import lombok.Data;

/** 当前页面上下文：只作为提示词线索，服务端会重新校验可见性 */
@Data
public class AiAssistantContext {

    private String view;
    /** 同一路由下的子视图（周回顾页的 team / me），只用于把报表能力落到正确范围 */
    private String subView;
    private String projectId;
    private String taskId;
    private String demandId;
    private String versionId;
    /** 当前发布计划 id（发布工作台/计划交付说明页），只用于把就绪检查收窄到该计划 */
    private String releasePlanId;
    /** 测试用例 / 测试计划的详情页上下文；服务端仍按可见范围重新校验 */
    private String caseId;
    private String testPlanId;
    private String docId;
    /** 当前页面标题快照，仅用于消除「这个版本/这篇文档」指代，不代替服务端可见性校验 */
    private String pageTitle;
    /** 列表/看板/我的工作等页面的筛选摘要（负责人、优先级等），只作为理解「当前视图」的线索 */
    private String filters;
    /** 用户在上下文栏确认带入的依据行：每行是「标签：摘要」，未带入的不发送 */
    private java.util.List<String> packet;
}

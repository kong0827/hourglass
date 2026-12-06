package com.hourglass.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/** 用例列表行：步骤已解析为结构化数组，最近执行结果与转出缺陷一并下发。 */
@Data
public class TestCaseView {

    private String id;
    private String reqId;
    private String demandId;
    private String demandTitle;
    /** 项目内稳定编号（TC-001），与列表序号无关 */
    private Integer caseNo;
    private String title;
    private String precondition;
    private String testData;
    private String module;
    /** 所属目录节点 ID；module 是节点名快照，路径由前端按目录树拼 */
    private String moduleId;
    private String priority;
    /** 用例类型：functional/api/perf/security/compat/usability，空 = 未设置 */
    private String caseType;
    /** 适用阶段：smoke/regress/accept/system，空 = 不限定 */
    private String stage;
    /** 用例标签（服务端从 tags_json 解析为数组下发） */
    private List<String> tags;
    private List<Map<String, String>> steps;
    private String latestStatus;
    private String latestNote;
    private String latestBy;
    private LocalDateTime latestAt;
    private String latestBugTaskId;
    private String latestBugTaskTitle;
    /** 关联缺陷的负责人 / 严重度 / 当前列 / 更新时间：报告行直接给出处理状态，不再只显示标题 */
    private String latestBugOwner;
    private String latestBugSeverity;
    private String latestBugColumn;
    private LocalDateTime latestBugUpdatedAt;
    private Integer latestBugItemNo;
    /** 最近一轮执行自身关联的缺陷；用于区分旧缺陷与新失败轮次 */
    private String latestRunBugTaskId;
    /** 关联缺陷已修复关闭（未删除且 board_column=done）：最新执行仍失败时前端提示「待复测」 */
    private Boolean latestBugResolved;
    /** 评审批（sql/157）：项目关闭评审时为 none，前端不展示 */
    private String reviewStatus;
    private String reviewNote;
    private String reviewRequestedBy;
    private LocalDateTime reviewRequestedAt;
    private String reviewedBy;
    private String reviewedByUserId;
    private LocalDateTime reviewedAt;
    /** 验证的工作项（多对多）；空数组表示只到需求级覆盖 */
    private List<CaseTaskLink> tasks;
    /** 最近一轮执行挂载的证据附件数（失败截图等） */
    private Integer latestEvidenceCount;
    /** 创建人显示名：与最近执行人区分 */
    private String createdBy;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    /** 库内原始 JSON（仅服务端解析用，不下发） */
    @JsonIgnore
    private String stepsJson;
    /** 库内原始标签 JSON（仅服务端解析用，不下发） */
    @JsonIgnore
    private String tagsJson;
}

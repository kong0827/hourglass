package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Max;
import javax.validation.constraints.Min;
import javax.validation.constraints.NotNull;
import javax.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;

/**
 * 计划卡上的行内修改：只带用户改过的字段，未出现的按计划原值执行。
 *
 * <p>目标需求 / 工作项 / 项目只接受服务端此前下发的候选值，确认时仍按当前用户的
 * 可见 / 可写范围重新校验；不开放自由填写。
 */
@Data
public class AiAssistantPlanStepEdit {

    @NotNull(message = "步骤序号不合法")
    private Integer index;

    @Size(max = 80, message = "标题不能超过 80 字")
    private String title;

    @Size(max = 16, message = "缺陷严重度不合法")
    private String severity;

    @Size(max = 4, message = "优先级不合法")
    private String priority;

    /* ---- 目标补选（候选来自服务端，确认时重新复核） ---- */
    /** 所属项目（新建工作项 / 需求） */
    @Size(max = 32, message = "项目ID不合法")
    private String reqId;
    /** 目标需求（需求流转 / 更新 / 评论） */
    @Size(max = 32, message = "需求ID不合法")
    private String demandId;
    /** 目标工作项（移列 / 更新 / 子任务 / 依赖后继 / 评论 / 工时） */
    @Size(max = 32, message = "工作项ID不合法")
    private String taskId;

    /* ---- create_demand ---- */
    @Size(max = 16, message = "需求类型不合法")
    private String itemKind;
    @Size(max = 40, message = "来源不能超过 40 字")
    private String source;
    private LocalDate expectDate;
    /** 绑定目标「换一个」；按可见、同项目与写权限重新校验 */
    @Size(max = 32, message = "工作项ID不合法")
    private String bindTaskId;

    /* ---- create_version ---- */
    private LocalDate targetDate;

    /* ---- demand_action ---- */
    @Size(max = 16, message = "需求动作不合法")
    private String demandAction;
    @Size(max = 500, message = "原因不能超过 500 字")
    private String note;
    @Size(max = 32, message = "版本ID不合法")
    private String versionId;
    private LocalDate plannedStart;
    private LocalDate plannedEnd;

    /* ---- update_task ---- */
    @Size(max = 32, message = "负责人账号ID不合法")
    private String ownerUserId;
    private LocalDate startDate;
    private LocalDate dueDate;
    @Size(max = 2000, message = "描述不能超过 2000 字")
    private String description;
    @Size(max = 32, message = "需求ID不合法")
    private String linkDemandId;

    /* ---- update_demand / add_subtask / add_dependency / add_comment / log_time ---- */
    @Size(max = 2000, message = "验收标准不能超过 2000 字")
    private String acceptText;
    @Size(max = 32, message = "前驱工作项ID不合法")
    private String dependsOnTaskId;
    @Size(max = 2, message = "依赖类型不合法")
    private String dependencyType;
    private Integer lagDays;
    @Size(max = 16, message = "评论目标类型不合法")
    private String commentTargetType;
    @Size(max = 500, message = "评论不能超过 500 字")
    private String content;
    private List<String> mentionUserIds;
    private LocalDate timeDate;
    @Min(value = 1, message = "工时必须至少 1 分钟")
    @Max(value = 1440, message = "单条工时不能超过 1440 分钟")
    private Integer minutes;
    @Size(max = 32, message = "工时记录人ID不合法")
    private String forUserId;
    @Size(max = 200, message = "工时说明不能超过 200 字")
    private String timeNote;

    /* ---- move_task ---- */
    @Size(max = 16, message = "目标列不合法")
    private String targetColumn;

    /* ---- save_release_plan（计划名称复用 title，变更原因复用 note） ---- */
    @Size(max = 32, message = "发布计划ID不合法")
    private String releasePlanId;
    @Size(max = 16, message = "发布计划状态不合法")
    private String releasePlanStatus;
    @Size(max = 16, message = "发布环境不合法")
    private String releasePlanEnvironment;
    @Size(max = 16, message = "覆盖范围不合法")
    private String releasePlanCoverage;
    private java.time.LocalDateTime releasePlanPlannedAt;
    private List<String> releasePlanTargets;
    private List<String> releasePlanTaskIds;
    @Size(max = 2000, message = "发布说明过长")
    private String releasePlanNotes;
    @Size(max = 1000, message = "风险说明过长")
    private String releasePlanRisks;

    /** 更新步骤上明确留空的字段；这些字段不参与本次更新 */
    @Size(max = 16, message = "清空字段列表不合法")
    private List<String> clearFields;
}

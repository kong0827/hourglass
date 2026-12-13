package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;

/** 需求流转请求：调期/撤排/取消/恢复必须带 note 原因，所有计划写入口必须带 revision。 */
@Data
public class DemandActionRequest {

    private String note;

    /** cancel：rej评审不通过/cancel中途取消/dup重复需求/defer暂缓待复核，缺省 cancel */
    @javax.validation.constraints.Pattern(regexp = "rej|cancel|dup|defer", message = "关闭原因类型不合法")
    private String closeReason;

    /** 暂缓：复核日期；不自动恢复，到期后在需求池提示复核 */
    private LocalDate decisionDueDate;

    /** 冻结：预计恢复日期（仅提醒） */
    private LocalDate holdUntil;

    /** plan/replan：需求目标版本，必须未发布且同项目 */
    private String versionId;

    /** 仅 plan 可带：期望随排期一起调整的交付时间 */
    private LocalDate expectDate;

    /** 需求计划区间，不联动关联任务日期 */
    private LocalDate plannedStart;
    private LocalDate plannedEnd;

    /** 列表轻量编辑：更换所属项目时的目标项目ID */
    @javax.validation.constraints.Size(max = 32, message = "所属项目ID不合法")
    private String reqId;

    @javax.validation.constraints.Pattern(regexp = "P0|P1|P2|P3", message = "优先级不合法")
    private String priority;

    /** 就地更换评审人：null / 空串表示取消指派，回到公共可认领队列 */
    @javax.validation.constraints.Size(max = 40, message = "评审人ID不合法")
    private String reviewerUserId;

    /** 就地调整 WSJF 四项分值：任意一项可留空，四项齐全且工作量大于 0 才计分 */
    @javax.validation.constraints.Min(value = 0, message = "WSJF 分值不能为负")
    @javax.validation.constraints.Max(value = 10, message = "WSJF 单项最多 10")
    private Integer wsjfBusiness;
    @javax.validation.constraints.Min(value = 0, message = "WSJF 分值不能为负")
    @javax.validation.constraints.Max(value = 10, message = "WSJF 单项最多 10")
    private Integer wsjfUrgency;
    @javax.validation.constraints.Min(value = 0, message = "WSJF 分值不能为负")
    @javax.validation.constraints.Max(value = 10, message = "WSJF 单项最多 10")
    private Integer wsjfRisk;
    @javax.validation.constraints.Min(value = 0, message = "WSJF 分值不能为负")
    @javax.validation.constraints.Max(value = 10, message = "WSJF 单项最多 10")
    private Integer wsjfEffort;

    /** 排期写入口必填；评审动作提供时也校验 */
    @javax.validation.constraints.Min(value = 0, message = "revision 不合法")
    private Long revision;
}

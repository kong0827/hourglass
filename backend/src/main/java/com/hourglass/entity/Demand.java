package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** 需求池条目：评审、目标排期与关闭归档；交付阶段由执行和发布证据派生。 */
@Data
public class Demand {

    private String id;
    private String workspaceId;
    /** 所属项目ID（requirement 表） */
    private String reqId;
    /** 项目内需求编号（sql/84，展示为 DM-001；null 表示存量尚未取号） */
    private Integer demandNo;
    private String title;
    /** 为什么做（背景与价值） */
    private String description;
    /** 来源（谁提的，如「财务 · 刘」） */
    private String source;
    /** 业务提出日期（业务第一次提出这件事的日期；与提交时间 created_at 分开记录） */
    private LocalDate proposedDate;
    /** 新功能/体验优化/缺陷/其他 */
    private String itemKind;
    /** 模块ID（category.id；null 表示未指定） */
    private String categoryId;
    /** P0/P1/P2/P3 */
    private String priority;
    /** review待评审/pass已通过/plan已排期/done已完成/closed已关闭（完成≠交付） */
    private String status;
    /** 关闭原因：rej评审不通过/cancel中途取消/dup重复需求/defer暂缓待复核 */
    private String closeReason;
    /** 关闭前主状态：review/pass/plan/done，决定恢复去向 */
    private String closeStage;
    /** 暂缓复核日期：closeReason=defer 时提示到期复核；空=未设置 */
    private LocalDate decisionDueDate;
    /** 是否冻结：正交标记，不改主状态；冻结期间暂停流转与自动完成 */
    private Boolean held;
    /** 冻结原因 */
    private String holdReason;
    /** 预计恢复日期（仅提醒，不自动解冻） */
    private LocalDate holdUntil;
    /** 冻结人显示名快照 */
    private String heldBy;
    /** 冻结人账号ID */
    private String heldByUserId;
    private LocalDateTime heldAt;
    /** 回收站：移入时间（NULL=未删除） */
    private LocalDateTime deletedAt;
    /** 回收站：删除人显示名快照 */
    private String deletedBy;
    /** 回收站：删除人账号ID */
    private String deletedByUserId;
    /** 回收站：删除原因 */
    private String deleteReason;
    /** 期望交付时间 */
    private LocalDate expectDate;
    /** 需求层计划时间，与任务执行日期独立 */
    private LocalDate plannedStart;
    private LocalDate plannedEnd;
    /** 乐观锁：每次写更新递增 */
    private Long revision = 0L;
    /** 当前用户是否可排期/调期/取消/恢复（非表字段） */
    private Boolean canSchedule;
    /** 验收标准 */
    private String acceptText;
    /** 目标版本（project_version，排期时选择） */
    private String versionId;
    /** 版本候选：待评审需求被列入的意向版本（project_version.id），正式排期或关闭后清空 */
    private String candidateVersionId;
    /** 目标版本名称（非表字段，分页列表联查返回） */
    private String versionName;
    /** 目标版本状态 planned/active/released（非表字段，分页列表联查返回；released 表示需求已随版本交付） */
    private String versionStatus;
    /** 评审备注（通过理由/拒绝原因/排期说明） */
    private String reviewNote;
    /** WSJF 分量 0-10（effort 为分母） */
    private Integer wsjfBusiness;
    private Integer wsjfUrgency;
    private Integer wsjfRisk;
    private Integer wsjfEffort;
    /** 提交人账号ID */
    private String createdBy;
    /** 提交人显示名（非表字段，列表/详情读取时按 createdBy 回填；查不到时保持 null，前端显示“—”） */
    private String createdByName;
    /** 评审人账号ID（空=未指派，进入公共可认领队列） */
    private String reviewerUserId;
    /** 同一主状态内的手动顺序（看板拖拽排序；0=未排序，按原默认规则兜底） */
    private Integer sortRank;
    /** 评审人显示名（非表字段，按 reviewerUserId 回填；查不到时保持 null，前端显示“未指派”） */
    private String reviewerName;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    /** WSJF 得分（非表字段，读取时计算：(business+urgency+risk)÷effort，保留 1 位） */
    private Double wsjfScore;

    /** 交付阶段派生（非表字段）：plan 上为 waiting/active，done 上为 donePending/delivered */
    private String deliveryStage;
    /** 阶段来源（非表字段）：release真实发布优先 / manual人工判定 / derived自动派生 */
    private String deliveryStageSource;
    private Integer taskCount;
    private Integer taskDone;
    private Integer caseCount;
    private Integer casePassed;
    private LocalDate devStart;
    /** 实际交付日期：真实发布日期优先，缺失时取人工“已交付”的生效日期 */
    private LocalDate deliveredAt;
    /** 已指向发布版本但没有有效发布记录；需补录历史证据，不自动推断交付 */
    private Boolean deliveryEvidenceMissing;

    /** 当前生效人工判定（非表字段）：donePending/delivered；null 表示没有 */
    private String manualDeliveryStage;
    private LocalDate manualDeliveryEffectiveOn;
    private String manualDeliveryReason;
    private String manualDeliveryJudgedBy;
    private LocalDateTime manualDeliveryJudgedAt;
    /** 当前用户是否可维护人工判定（非表字段）：空间主、管理员或项目负责人 */
    private Boolean canJudgeDelivery;

    /** 搜索命中字段（非表字段）：title/description/source 的逗号分隔组合 */
    private String matchFields;

    /** 当前查看者是否已关注（非表字段，列表按 demand_watch 批量计算；null 表示未取） */
    private Boolean watching;
}

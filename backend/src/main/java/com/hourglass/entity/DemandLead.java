package com.hourglass.entity;

import com.hourglass.dto.LeadRef;
import com.hourglass.dto.LeadSimilarView;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/** 业务线索：需求池前的轻量收件层，待梳理后转需求 / 关联需求 / 合并 / 不采纳。 */
@Data
public class DemandLead {

    private String id;
    private String workspaceId;
    /** 空间内线索序号，展示为 XS-001（number_seq kind = lead） */
    private Integer leadNo;
    private String title;
    private String description;
    private String scene;
    /** 销售 / 客服 / 实施 / 内部 */
    private String sourceType;
    private String sourceName;
    private String customer;
    /** 提交人账号ID（匿名提交为空，审批通过后按邮箱回填） */
    private String submitterUserId;
    private String submitterName;
    private String submitterEmail;
    private String submitterRole;
    /** triage 待梳理 / converted 已转需求 / merged 已合并 / rejected 不采纳 */
    private String status;
    private String linkedDemandId;
    private String mergedIntoId;
    private String rejectReason;
    private String rejectNote;
    private String createdBy;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    /** 展示编号 XS-001（非表字段） */
    private String leadCode;
    /** 状态中文（非表字段） */
    private String statusLabel;
    /** 转出或关联的需求摘要（非表字段，按当前查看者可见范围回填） */
    private LeadRef linkedDemand;
    /** 合并目标线索摘要（非表字段） */
    private LeadRef mergedInto;
    /** 查重提示（非表字段，仅待梳理线索回填） */
    private List<LeadSimilarView> similar;
}

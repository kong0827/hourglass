package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * 项目风险 / 问题登记。
 *
 * <p>轻量闭环：只记录描述、概率 / 影响、负责人、应对与复盘日期，不评分、不走审批流，
 * 也不等同于工作项；可从逾期 / 阻塞 / 停滞信号一键转入。</p>
 */
@Data
public class ProjectRisk {

    private String id;
    private String workspaceId;
    /** 所属项目（requirement.id）；必填 */
    private String reqId;
    private String versionId;
    private String demandId;
    /** 关联或来源工作项 */
    private String taskId;
    private String title;
    private String description;
    /** low / medium / high */
    private String probability;
    /** low / medium / high */
    private String impact;
    private String ownerUserId;
    /** 应对措施 */
    private String response;
    /** 复盘日期 */
    private LocalDate reviewDate;
    /** open / monitoring / closed */
    private String status;
    private String closeNote;
    /** manual / overdue / blocked / stagnant */
    private String source;
    private String createdBy;
    private LocalDateTime closedAt;
    private Long revision;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
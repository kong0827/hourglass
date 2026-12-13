package com.hourglass.entity;

import com.hourglass.dto.VersionCoverageView;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

@Data
public class ProjectVersion {

    private String id;
    private String workspaceId;
    private String reqId;
    private String name;
    private String description;
    /** planned/active/released/closed/canceled */
    private String status;
    private LocalDate startDate;
    private LocalDate targetDate;
    private LocalDateTime releasedAt;
    /** 关闭或取消的时间 */
    private LocalDateTime endedAt;
    /** 关闭或取消原因 */
    private String endReason;
    /** 开始开发时的承诺基线快照时间；历史版本可能为空 */
    private LocalDateTime commitmentAt;
    private Long revision = 0L;
    private Boolean canManageReleasePlan;
    private Boolean canPublish;
    /** 内容只读：已有成功的生产部署 / 重部署（正式交付）；测试环境部署与回滚不锁定。非持久化字段 */
    private Boolean contentLocked;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    private Integer taskCount;
    private Integer doneCount;
    private Integer progressPct;
    private List<Task> tasks;
    /** 覆盖项目与逐项目就绪事实；未显式声明时回落到只覆盖 reqId。按查看者过滤。 */
    private List<VersionCoverageView> coverageProjects;
    /** 查看者是否可见全部覆盖项目：发布计划 / 记录 / 交付说明按「全部可见」放开，非持久化字段。 */
    private Boolean releaseScopeVisible;
    /** 当前查看者是否已关注该版本（非持久化字段，列表批量回填）。 */
    private Boolean watching;
}

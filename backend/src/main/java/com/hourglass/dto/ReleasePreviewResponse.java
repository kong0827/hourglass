package com.hourglass.dto;

import com.hourglass.entity.Task;
import lombok.Data;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

@Data
public class ReleasePreviewResponse {
    private String versionId;
    private String planId;
    private java.time.OffsetDateTime occurredAt;
    private String environment;
    private List<String> targetKeys;
    private String coverage;
    private List<String> actualTaskIds;
    private List<String> plannedTaskIds;
    /** 本次实际发布的覆盖项目；coverageProjects 为版本全部覆盖项目的就绪事实。 */
    private List<String> releaseProjectIds;
    private List<VersionCoverageView> coverageProjects = new ArrayList<VersionCoverageView>();
    /** 部分发布（实际项目少于覆盖范围）时为 true，前端展示「部分发布」。 */
    private boolean partialRelease;
    private boolean requiresDeviationReason;
    private Long planRevision;
    private String scopeToken;
    private LocalDate publishedOn;
    private boolean canPublish;
    private List<Task> candidates = new ArrayList<Task>();
    private List<ExcludedTask> excluded = new ArrayList<ExcludedTask>();
    private List<String> warnings = new ArrayList<String>();
    /** 非阻断提示：需要记录人确认事实，但不强制填写原因，也不影响 canPublish */
    private List<String> notices = new ArrayList<String>();
    /** 发布检查（只读）：阻断项会让 canPublish=false，除非填写未按计划发布的原因 */
    private ReleaseCheckResponse testCheck;

    @Data
    public static class ExcludedTask {
        private Task task;
        private String reason;

        public ExcludedTask(Task task, String reason) {
            this.task = task;
            this.reason = reason;
        }
    }
}

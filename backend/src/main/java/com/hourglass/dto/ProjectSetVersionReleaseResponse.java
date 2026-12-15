package com.hourglass.dto;

import com.hourglass.entity.ProjectSet;
import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 项目集「版本与发布」聚合视图（方案 A）：
 * 版本仍归各子项目，本视图只做集内可见版本与跨项目发布计划的只读汇总。
 */
@Data
public class ProjectSetVersionReleaseResponse {

    private ProjectSet projectSet;
    private List<ProjectRef> projects = new ArrayList<ProjectRef>();
    private List<CrossProjectVersionRow> versions = new ArrayList<CrossProjectVersionRow>();
    private List<ReleasePlanRow> releasePlans = new ArrayList<ReleasePlanRow>();
    /* 版本 / 发布计划两个列表独立分页；summary 始终按全量口径统计 */
    private int versionTotal;
    private int versionOffset;
    private int versionLimit;
    private boolean versionHasMore;
    private int planTotal;
    private int planOffset;
    private int planLimit;
    private boolean planHasMore;
    private Summary summary = new Summary();

    /** 集内可见项目：容器项目保留用于展示拆分前的历史版本，不计入项目数。 */
    @Data
    public static class ProjectRef {
        private String id;
        private String name;
        private Boolean container;
        private Integer versionCount;
    }

    /** 计数只由聚合后的行派生，避免前端自行再算一套口径。 */
    @Data
    public static class Summary {
        private Integer projectCount;
        private Integer versionCount;
        private Integer activeVersionCount;
        private Integer pendingVersionCount;
        private Integer planCount;
    }
}

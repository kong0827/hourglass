package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/**
 * 旧版前端备份文件结构（hourglass-backup.json），导入导出沿用同一格式
 */
@Data
public class BackupData {
    public static final int FORMAT_VERSION = 14;

    private Integer v;
    private String exportedAt;
    private List<BackupTask> tasks;
    private List<BackupReq> reqs;
    /** 看板列定义（跨空间导入时保证自定义列可用） */
    private List<BackupColumn> columns;
    /** 任务评论（v4 起纳入；旧备份没有该字段时导入会清空评论，前端会明确提示） */
    private List<BackupComment> comments;
    /** 需求文档（v6 起纳入；跨空间导入会重建并重映射项目/任务引用） */
    private List<BackupReqDoc> reqDocs;
    /** 分支池（v6 起纳入；不含分支操作时间线） */
    private List<BackupBranch> branches;
    /** 甘特图依赖（v5 起纳入；旧备份没有该字段时导入会清空依赖） */
    private List<BackupDependency> deps;
    /** 甘特图基线（v5 起纳入） */
    private List<BackupBaseline> baseline;
    /** 基线快照时间 */
    private String baselineAt;
    /** 项目版本（v8 起纳入；旧备份没有该字段时保留空间现有版本） */
    private List<BackupVersion> versions;
    /** 需求池（v8 起纳入；旧备份没有该字段时保留空间现有需求池） */
    private List<BackupDemand> demands;
    /** 需求池 ↔ 需求文档关联（v9；旧备份没有该字段时保留现状） */
    private List<BackupDemandDocLink> demandDocLinks;
    /** 测试用例（v10；旧备份没有该字段时保留现有用例） */
    private List<BackupTestCase> testCases;
    /** 测试用例执行流水（v10；依赖 testCases 的 ID 映射） */
    private List<BackupTestCaseRun> testCaseRuns;
    /** 用例验证的工作项（v14；旧备份没有该字段时按需求级覆盖，不强行补链） */
    private List<BackupCaseTask> caseTasks;
    /** 需求文档评论（v10；旧备份没有该字段时保留现有评论） */
    private List<BackupDocComment> docComments;
    /** 需求池评论（v16；旧备份没有该字段时保留现有评论） */
    private List<BackupDemandComment> demandComments;
    /** 用例评论（v17；旧备份没有该字段时随用例一起保留/清理） */
    private List<BackupCaseComment> caseComments;
    /** 文档模板（v15；旧备份没有该字段时保留现有模板） */
    private List<BackupDocTemplate> docTemplates;
    /** 模块字典（v11 起纳入；任务/需求按 ID 关联，导入时补齐缺失模块。旧备份没有该字段时，
        模块 ID 找不到的条目回落到空间第一个模块） */
    private List<BackupCategory> categories;

    @Data
    public static class BackupDependency {
        private String from;
        private String to;
        /** FS/SS/FF/SF */
        private String type;
        private Integer lag;
    }

    @Data
    public static class BackupBaseline {
        private String taskId;
        private String start;
        private String due;
    }

    @Data
    public static class BackupColumn {
        private String id;
        private String name;
        private String color;
        private String processingRule;
    }

    @Data
    public static class BackupTask {
        private String id;
        private String title;
        private String desc;
        private String pri;
        private String owner;
        /** 模块ID（category.id；v10 及更早的备份这里是模块名，导入时回落到默认模块） */
        private String cat;
        private String col;
        /** 开始日期（v3 备份没有该字段，导入时为空不影响兼容） */
        private String start;
        private String due;
        private Integer progress;
        private String note;
        private String reqId;
        /** 关联需求文档 / 分支 / 预估工时：任务数据的完整往返（v4 起） */
        private String reqDocId;
        private String branchId;
        private Integer estimateMinutes;
        /** 测试预估（分钟）：只服务测试身份负载；旧备份没有该字段 */
        private Integer testEstimateMinutes;
        private Boolean blocked;
        private String blockedReason;
        private String ownerUserId;
        private String remindTarget;
        private String completedAt;
        /** 终态「已取消」（v13 起）：原因码 / 取消前所在列 / 取消时间；旧备份没有该组字段 */
        private String cancelReason;
        private String cancelFrom;
        private String canceledAt;
        /** 测试负责人账号与显示名快照 */
        private String testOwnerUserId;
        private String testOwner;
        /** 首次提测时间（总周期基线） */
        private String testRequestedAt;
        /** 本轮提测时间：恢复后看板等待与预警按它计算（旧备份没有该字段） */
        private String testRoundRequestedAt;
        /** 测试窗口：进入测试中 / 离开测试中的时间（旧备份为日期） */
        private String testStartedAt;
        private String testFinishedAt;
        private List<BackupSubtask> subtasks;
        private List<String> tags;
        private String recurType;
        /** 循环任务派生的下一次任务ID（恢复后重复完成时不重复生成） */
        private String recurNextId;
        private String remindAt;
        private Boolean remindSent;
        private List<BackupTimeLog> timeLogs;
        private String createdAt;
        /** 非空表示这条任务在回收站；导入时按原时间恢复（过期则由每日清理任务处理） */
        private String deletedAt;
        /** 里程碑（v5 起；旧备份没有该字段按普通任务处理） */
        private Boolean isMilestone;
        /** 工作项类型 task/story/bug/epic（v8 起；旧备份按 task 处理） */
        private String itemType;
        /** Epic 归属（v8 起；导入时按任务 ID 映射回指） */
        private String epicId;
        /** 关联需求池需求（v8 起；导入时按需求 ID 映射回指） */
        private String demandId;
        /** 规划版本数组；不携带正式发布事实或发布徽标。 */
        private List<String> versionIds;
        /** 缺陷严重度 blocker/critical/major/minor（v9 起） */
        private String severity;
        /** 发现环境（v9 起） */
        private String environment;
        /** 复现步骤（v9 起） */
        private String reproduceSteps;
        /** 发现版本ID（v9 起） */
        private String foundVersionId;
        /** 回归状态 pending/passed/failed（v9 起） */
        private String regressionStatus;
        /** 项目内工作项编号 WI-001 的数字部分；旧备份没有该字段时按目标项目顺延取号 */
        private Integer itemNo;
    }

    @Data
    public static class BackupTimeLog {
        private String userId;
        private String startedAt;
        private Integer minutes;
        /** timer=计时器；manual=手工补记。旧备份缺该字段，导入时按计时器处理 */
        private String origin;
        /** 手工补记备注 */
        private String note;
    }

    @Data
    public static class BackupSubtask {
        private String title;
        private Boolean done;
    }

    @Data
    public static class BackupReq {
        private String id;
        private String name;
        private String desc;
        private String status;
        private String createdAt;
        /** 首版上线日（v8 起；阶段统计的归组锚点） */
        private String firstReleasedAt;
        /** 发布检查策略（v14 起；旧备份缺省按 standard） */
        private String releaseCheckPolicy;
        /** 所属项目集（v17 起；项目集本身不随备份迁移，目标空间没有同 ID 集时导入为未分组） */
        private String setId;
        /** 用例评审开关（v18 起；旧备份缺省按 0 关闭） */
        private Integer caseReviewEnabled;
    }

    @Data
    public static class BackupVersion {
        private String id;
        private String reqId;
        private String name;
        private String desc;
        /** planned/active/released/closed/canceled */
        private String status;
        private String startDate;
        private String targetDate;
        private String releasedAt;
        private String endedAt;
        private String endReason;
        /** 承诺基线快照时间；旧备份没有该字段时版本视为未快照 */
        private String commitmentAt;
        /** 开发启动时冻结的工作项与预估，导入时按任务 ID 映射回指 */
        private List<BackupCommitment> commitment;
        /** 集级版本覆盖项目（含归属项目）；旧备份没有该字段时只覆盖 reqId */
        private List<String> projectIds;
        private String createdAt;
        private String updatedAt;
    }

    @Data
    public static class BackupCommitment {
        private String taskId;
        private String taskTitle;
        private Integer estimateMinutes;
    }

    @Data
    public static class BackupCategory {
        private String id;
        /** 所属项目ID（requirement.id）；模块清单挂在项目下 */
        private String projectId;
        private String name;
        private String color;
        private Integer sortOrder;
    }

    @Data
    public static class BackupDemand {
        private String id;
        private String reqId;
        private String title;
        private String desc;
        private String source;
        /** 业务提出日期（只到日）；旧备份没有该字段时保持为空，不回填 */
        private String proposedDate;
        private String itemKind;
        /** 模块ID（category.id；空=未指定） */
        private String categoryId;
        private String priority;
        private String status;
        private String closeReason;
        private String closeStage;
        private String expectDate;
        /** 需求层计划日期；旧备份缺字段时保持为空，不从任务或版本日期推导 */
        private String plannedStart;
        private String plannedEnd;
        private String acceptText;
        private String versionId;
        /** 历史目标版本名快照（sql/106：版本留在容器后清 version_id 时保留）；旧备份没有该字段 */
        private String versionName;
        private String reviewNote;
        private Integer wsjfBusiness;
        private Integer wsjfUrgency;
        private Integer wsjfRisk;
        private Integer wsjfEffort;
        private String createdBy;
        private String createdAt;
        private String updatedAt;
        /** 项目内需求编号 DM-001 的数字部分；旧备份没有该字段时顺延取号 */
        private Integer demandNo;
    }

    @Data
    public static class BackupDemandDocLink {
        private String demandId;
        private String docId;
        private String createdBy;
    }

    @Data
    public static class BackupTestCase {
        private String id;
        private String reqId;
        private String title;
        private String precondition;
        private String testData;
        /** 步骤 JSON 原文 */
        private String steps;
        private String latestStatus;
        private String latestNote;
        private String latestBy;
        private String latestByUserId;
        private String latestAt;
        private String latestBugTaskId;
        private String createdAt;
        private String updatedAt;
        /** 项目内用例编号 TC-001 的数字部分；旧备份没有该字段时顺延取号 */
        private Integer caseNo;
        /** 用例类型 / 适用阶段（v17；旧备份没有该字段时按未设置恢复） */
        private String caseType;
        private String stage;
        /** 用例标签 JSON 数组文本（v17） */
        private String tags;
        /** 主需求（v14；旧备份没有该字段时导入不关联需求） */
        private String demandId;
        /** 用例评审（v18；旧备份缺省按 none 恢复） */
        private String reviewStatus;
        private String reviewNote;
        private String reviewRequestedBy;
        private String reviewRequestedAt;
        private String reviewedBy;
        private String reviewedByUserId;
        private String reviewedAt;
    }

    @Data
    public static class BackupCaseTask {
        private String caseId;
        private String taskId;
        private String createdBy;
        private String createdAt;
    }

    @Data
    public static class BackupTestCaseRun {
        private String id;
        private String caseId;
        private String status;
        private String note;
        private String bugTaskId;
        private String executedBy;
        private String executedByUserId;
        private String createdAt;
    }

    @Data
    public static class BackupDocComment {
        private String id;
        private String docId;
        private String userId;
        private String content;
        private String quoteText;
        /** 引用片段在阅读正文中的字符区间（旧备份无此字段） */
        private Integer quoteStart;
        private Integer quoteEnd;
        private String createdAt;
        /** v15：回复/解决/@/转工作项 */
        private String parentId;
        private String resolvedAt;
        private String resolvedBy;
        private String mentions;
        private String taskId;
    }

    @Data
    public static class BackupDemandComment {
        private String id;
        private String demandId;
        private String userId;
        private String content;
        private String parentId;
        private String resolvedAt;
        private String resolvedBy;
        private String mentions;
        private String taskId;
        private String createdAt;
    }

    @Data
    public static class BackupCaseComment {
        private String caseId;
        private String authorId;
        private String authorName;
        private String content;
        private String createdAt;
    }

    @Data
    public static class BackupDocTemplate {
        private String id;
        private String name;
        private String docType;
        private String format;
        private String content;
        private String createdBy;
        private String createdAt;
        private String updatedAt;
    }

    @Data
    public static class BackupComment {
        private String taskId;
        private String authorId;
        private String authorName;
        private String content;
        private String createdAt;
        /** 最近一次编辑时间；旧备份缺省为空，导入后仍按未编辑展示 */
        private String editedAt;
    }

    @Data
    public static class BackupReqDoc {
        private String id;
        private String reqId;
        /** 上级文档（v7 起；导入时按旧 id 映射到新 id） */
        private String parentId;
        private String title;
        /** 文档分类；旧备份缺省归入其他 */
        private String docType;
        /** html=已清洗 HTML；markdown=Markdown 原文 */
        private String content;
        private String format;
        private String status;
        /** 发布时间（空=草稿）；旧备份没有该字段，导入时按已发布回填（同 sql/42 迁移口径） */
        private String publishedAt;
        /** 可见范围（team/members/personal）；旧备份缺省 team，保持升级前行为 */
        private String visibility;
        /** 指定可见成员账号 ID（visibility=members 时随备份迁移） */
        private List<String> memberIds;
        private String owner;
        private String ownerUserId;
        private Integer sortOrder;
        private String createdAt;
        private String updatedAt;
    }

    @Data
    public static class BackupBranch {
        private String id;
        private String reqId;
        private String name;
        private String status;
        private String owner;
        private String ownerUserId;
        private String targetBranch;
        private String note;
        private String devAt;
        private String testAt;
        private String mergeAt;
        private String releasedAt;
        private Integer sortOrder;
        private String createdAt;
        private String updatedAt;
    }

    @Data
    public static class ImportResult {
        private int tasks;
        private int reqs;
        private int comments;
        /** v6：重建的需求文档数 */
        private int reqDocs;
        /** v6：重建的分支数 */
        private int branches;
        /** v8：重建的项目版本数 */
        private int versions;
        /** v8：重建的需求池条目数 */
        private int demands;
        /** v10：重建的测试用例数 */
        private int testCases;
        /** v10：重建的文档评论数 */
        private int docComments;
        /** v16：重建的需求池评论数 */
        private int demandComments;
        /** v17：重建的用例评论数 */
        private int caseComments;
        /** v14：重建的用例↔工作项关联数 */
        private int caseTaskLinks;
        /** v14：因用例或工作项未映射而跳过的关联数（导入不中断，但要在结果里如实报告） */
        private int skippedCaseTaskLinks;
    }
}

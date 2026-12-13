package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

@Data
public class Workspace {

    private String id;
    private String name;
    /** personal/shared */
    private String type;
    private String notifyWebhook;
    private String ownerId;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    /* ---- 2026-10-16 评估报告改造新增（O-1：渠道从全局环境变量下沉到空间级） ---- */
    /** webhook / serverchan / pushplus；空=跟随全局 NOTIFY_TYPE */
    private String notifyChannel;
    /** 空间推送开关：null=跟随全局，true=开，false=关 */
    private Boolean notifyEnabled;
    /** 站内通知开关：null=启用（默认），false=只停站内汇总/提醒，不影响外部推送 */
    private Boolean notifyInAppEnabled;
    /** Server酱 SendKey / PushPlus token；空=用全局 */
    private String notifyToken;
    /** 上次推送尝试时间（设置页「是否真正生效」的依据） */
    private LocalDateTime notifyLastAt;
    /** success / failed:原因 */
    private String notifyLastStatus;
    /** 可维护发布计划与发布记录的身份，逗号分隔：owner,admin,project_owner,project_write */
    private String releaseAccessScope;

    /** 可人工标记工作项发布状态的身份，逗号分隔：owner,admin,project_owner,project_write */
    private String publicationAccessScope;

    /** 可把缺陷（item_type=bug）移到已完成的身份，逗号分隔：owner,admin,project_test */
    private String bugCloseAccessScope;

    /** 关联治理周扫开关；NULL 按开启处理 */
    private Boolean govScanEnabled;
    /** 下次周扫时间；NULL=尚未排期 */
    private LocalDateTime govScanNextAt;
    private LocalDateTime govScanLastAt;
    /** 上次周扫三类缺口计数（JSON） */
    private String govScanLastCounts;

    /** 全空间文档页签显示与名称（JSON；NULL=全部显示并用默认名） */
    private String docTabsJson;

    /** 非表字段：当前用户在该空间的角色 owner/member */
    private String myRole;
    /** 非表字段：成员数 */
    private Integer memberCount;
    /** 非表字段：当前用户的项目级范围 projectId → read/none；无记录即默认可见可写 */
    private java.util.Map<String, String> projectAccess;
    /** 非表字段：档位能力（tier → capability 数组），空表即内置默认 */
    private java.util.Map<String, java.util.List<String>> accessPolicy;
}

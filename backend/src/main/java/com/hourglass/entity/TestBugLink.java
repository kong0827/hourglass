package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 导入缺陷 ↔ 测试用例 / 测试计划 追溯关联（sql/196）。
 * 只记录「这个缺陷是从哪条用例/哪份计划导入的」，不伪造执行流水；
 * 用例或计划删除时由外键级联清理，缺陷工作项彻底删除时由 TaskCascade 清理。
 */
@Data
public class TestBugLink {

    private String id;
    private String workspaceId;
    private String reqId;
    private String bugTaskId;
    private String caseId;
    private String planId;
    private String createdByUserId;
    private LocalDateTime createdAt;
}

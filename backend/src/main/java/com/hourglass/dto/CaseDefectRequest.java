package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Pattern;
import javax.validation.constraints.Size;

/** 执行失败的用例转出缺陷：严重度必填，其余复用缺陷字段口径 */
@Data
public class CaseDefectRequest {

    @NotBlank(message = "必须指定要转缺陷的执行记录")
    @Size(max = 64, message = "执行记录不合法")
    private String runId;

    @NotBlank(message = "缺陷必须选择严重度")
    @Pattern(regexp = "^(blocker|critical|major|minor)$", message = "严重度不合法")
    private String severity;

    /** 缺陷标题：留空时服务端用「用例标题 · 失败步骤/环境」生成，避免同一用例多次失败后标题相同 */
    @Size(max = 60, message = "缺陷标题最多 60 字")
    private String title;

    @Size(max = 120, message = "发现环境最多 120 字")
    private String environment;

    /** 发现版本（构建/版本关联）：必须是该用例所属项目的版本；空=未关联 */
    @Size(max = 64, message = "发现版本不合法")
    private String foundVersionId;

    /** 转缺陷补充说明：追加到缺陷描述 */
    @Size(max = 500, message = "补充说明最多 500 字")
    private String note;

    /** 是否把最近一轮失败证据复制到缺陷附件；空视为 true */
    private Boolean carryEvidence;

    /** 负责人账号ID：空=保持待领取（不指定）；必须可见该项目且非空间查看者 */
    @Size(max = 64, message = "负责人不合法")
    private String ownerUserId;
}

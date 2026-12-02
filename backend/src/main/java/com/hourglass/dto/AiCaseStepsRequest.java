package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 按用例标题生成执行步骤：只依据标题与前置条件，不编造系统能力 */
@Data
public class AiCaseStepsRequest {

    @NotBlank(message = "请选择所属项目")
    @Size(max = 32, message = "所属项目ID不合法")
    private String projectId;

    @NotBlank(message = "先填写用例标题")
    @Size(max = 100, message = "用例标题不能超过 100 字")
    private String title;

    @Size(max = 1000, message = "前置条件不能超过 1000 字")
    private String precondition;

    /** 已有步骤的纯文本，用于避免重复；可为空 */
    @Size(max = 2000, message = "已有步骤不能超过 2000 字")
    private String existing;

    /** 期望条数，服务端另有上限 */
    private Integer count;
}

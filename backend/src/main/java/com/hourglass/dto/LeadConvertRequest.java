package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Pattern;
import javax.validation.constraints.Size;

/**
 * 线索转需求 / 关联已有需求：
 * demandId 非空时关联已有需求；否则按 reqId 新建一条待评审需求（title/description 可预填，缺省取线索内容）。
 */
@Data
public class LeadConvertRequest {

    /** 关联已有需求ID（可选） */
    @Size(max = 32, message = "需求ID不合法")
    private String demandId;

    /** 新建需求时的所属项目ID */
    @Size(max = 32, message = "所属项目ID不合法")
    private String reqId;

    @Size(max = 120, message = "需求标题不能超过 120 字")
    private String title;

    @Size(max = 20000, message = "需求描述不能超过 20000 字")
    private String description;

    @Size(max = 16, message = "需求类型不合法")
    private String itemKind;

    @Size(max = 32, message = "分类ID不合法")
    private String categoryId;

    @Pattern(regexp = "P0|P1|P2|P3", message = "优先级不合法")
    private String priority;

    @Size(max = 2000, message = "验收标准不能超过 2000 字")
    private String acceptText;

    /** 是否回告提交人，默认 true */
    private Boolean notify;
}

package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 按测试用例起草关联需求：把用例标题、前置条件与步骤转成需求表单字段草稿，只回给表单，不落库。 */
@Data
public class AiDemandFromCaseRequest {

    /** 所属项目：用于服务端写权限校验与分类匹配 */
    @NotBlank(message = "请选择所属项目")
    @Size(max = 32, message = "所属项目ID不合法")
    private String projectId;

    @NotBlank(message = "先填写测试用例标题")
    @Size(max = 200, message = "测试用例标题不能超过 200 字")
    private String title;

    @Size(max = 2000, message = "前置条件不能超过 2000 字")
    private String precondition;

    @Size(max = 4000, message = "执行步骤不能超过 4000 字")
    private String steps;

    /** 用户在关联需求搜索框里输入但没搜到的词，作为补充线索，不强制写进草稿 */
    @Size(max = 500, message = "补充说明不能超过 500 字")
    private String hint;
}

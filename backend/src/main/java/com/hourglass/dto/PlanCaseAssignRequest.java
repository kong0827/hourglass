package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotEmpty;
import javax.validation.constraints.Size;
import java.util.List;

/** 计划内用例分派：assigneeUserId 为空表示取消分派 */
@Data
public class PlanCaseAssignRequest {

    @NotEmpty(message = "请先勾选用例")
    @Size(max = 200, message = "单次最多分派 200 条用例")
    private List<String> caseIds;

    /** 预分配执行人账号ID；空 = 取消分派 */
    private String assigneeUserId;
}

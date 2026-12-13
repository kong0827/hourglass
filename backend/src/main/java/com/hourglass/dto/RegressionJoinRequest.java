package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotEmpty;
import java.util.List;

/** 把智能推荐勾选的用例加入当前测试计划。 */
@Data
public class RegressionJoinRequest {

    @NotEmpty(message = "请选择要加入计划的用例")
    private List<String> caseIds;
}

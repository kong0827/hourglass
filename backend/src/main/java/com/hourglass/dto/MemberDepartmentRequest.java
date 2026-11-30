package com.hourglass.dto;

import lombok.Data;

/** 保存成员部门；空值表示清除标注。 */
@Data
public class MemberDepartmentRequest {

    private String department;
}

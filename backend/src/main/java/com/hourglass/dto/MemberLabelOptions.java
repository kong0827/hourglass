package com.hourglass.dto;

import lombok.Data;
import java.util.List;

@Data
public class MemberLabelOptions {
    private List<String> roleTitles;
    private List<String> companyNames;
    /** 部门没有独立字典表：由本空间成员现有部门去重得出，仅用于输入联想 */
    private List<String> departmentNames;
}

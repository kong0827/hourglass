package com.hourglass.dto;

import lombok.Data;
import java.util.List;

@Data
public class MemberLabelOptions {
    private List<String> roleTitles;
    private List<String> companyNames;
    /** 部门候选字典（kind=department）与本空间成员现有部门去重合并；仅用于输入联想 */
    private List<String> departmentNames;
}

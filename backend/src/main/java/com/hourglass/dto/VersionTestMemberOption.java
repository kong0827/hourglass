package com.hourglass.dto;

import lombok.Data;

/** 发起提测时的通知候选人：该项目可见成员 + 是否具备测试权限。 */
@Data
public class VersionTestMemberOption {

    private String userId;
    private String userName;
    /** 公司 / 部门 / 岗位仅用于展示候选人的组织归属，不参与通知与权限判断 */
    private String companyName;
    private String department;
    private String jobTitle;
    private String role;
    private Boolean canTest;
    /** 当前操作者本人：名单上标注「你」 */
    private Boolean isSelf;
}

package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Pattern;

/** 只改文档可见范围：不携带正文，避免整篇保存覆盖并发编辑 */
@Data
public class ReqDocVisibilityRequest {

    @NotBlank(message = "请选择文档可见范围")
    @Pattern(regexp = "^(team|members|personal)$", message = "文档可见范围不合法")
    private String visibility;

    /** 编辑权限：editable / readonly / partial；省略保持原值（存量按 editable） */
    @Pattern(regexp = "^(editable|readonly|partial)$", message = "文档编辑权限不合法")
    private String editMode;

    /** editMode=partial 时的可编辑成员（1–50 人）；其他档位忽略并清空 */
    private java.util.List<String> editMemberIds;

    /** visibility=members 时必填 1–50 人；其他档位忽略 */
    private java.util.List<String> memberIds;

    /** 指定成员角色（userId -> view/comment/edit）；省略按 edit */
    private java.util.Map<String, String> memberRoles;
}

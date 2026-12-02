package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 版本说明改写：只依据版本名称与当前说明，不编造交付内容 */
@Data
public class AiVersionDescRequest {

    @NotBlank(message = "请选择所属项目")
    @Size(max = 32, message = "所属项目ID不合法")
    private String projectId;

    @NotBlank(message = "先填写版本名称")
    @Size(max = 40, message = "版本名称不能超过 40 字")
    private String name;

    /** polish / shorten / expand；默认 polish */
    @Size(max = 16, message = "操作类型不合法")
    private String action;

    @Size(max = 2000, message = "版本说明不能超过 2000 字")
    private String current;
}

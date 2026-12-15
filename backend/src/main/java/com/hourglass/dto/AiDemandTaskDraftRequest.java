package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotEmpty;
import javax.validation.constraints.Size;
import java.util.ArrayList;
import java.util.List;

/** 需求缺口候选勾选后生成批量新建工作项草稿 */
@Data
public class AiDemandTaskDraftRequest {

    @NotEmpty(message = "请选择要新建工作项的需求")
    @Size(max = 20, message = "单次最多为 20 条需求新建工作项")
    private List<String> demandIds = new ArrayList<String>();

    /** 可选：统一指定的负责人（账号 ID 或姓名/登录名） */
    @Size(max = 40, message = "负责人关键词过长")
    private String ownerUserId;
}

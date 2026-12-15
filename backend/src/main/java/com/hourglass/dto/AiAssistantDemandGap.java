package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 需求缺口只读查询返回的候选行：前端勾选后可为缺工作项的需求批量新建工作项 */
@Data
public class AiAssistantDemandGap {

    private String demandId;
    private String title;
    private String reqId;
    private String projectName;
    private String priority;
    private String status;
    private String statusName;
    private List<String> gaps = new ArrayList<String>();
    private int taskCount;
    private int caseCount;
    private String plannedStart;
    private String plannedEnd;
    private String expectDate;
    private String href;
    /** 当前用户能否为这条需求新建工作项（缺工作项 + 项目可写 + 未关闭/未完成/未取消/未拒绝） */
    private boolean canCreateTask;
    private String disabledReason;
}

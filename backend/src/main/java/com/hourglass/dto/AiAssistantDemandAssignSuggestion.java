package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 需求适配推荐只读查询返回的需求行：每条需求给出最合适的候选成员与依据 */
@Data
public class AiAssistantDemandAssignSuggestion {

    private String demandId;
    private String title;
    private String reqId;
    private String projectName;
    private String priority;
    private String status;
    private String statusName;
    private String plannedStart;
    private String plannedEnd;
    private String expectDate;
    private String href;
    private int taskCount;
    private List<AiAssistantDemandAssignCandidate> candidates = new ArrayList<AiAssistantDemandAssignCandidate>();
}

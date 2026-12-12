package com.hourglass.dto;

import lombok.Data;

/** 成员下钻的一行：工作项明细或一条工时记录。 */
@Data
public class ReviewTeamMemberItem {
    private String id;
    /** task / hour */
    private String kind;
    /** 工时行指向的工作项；工作项行为空 */
    private String taskId;
    private String type;
    private String typeLabel;
    private String title;
    private String projectName;
    private String at;
    private String meta;
    private String extra;
    private int minutes;
    private String tone;
}

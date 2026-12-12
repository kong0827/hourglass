package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 成员下钻：本期完成 / 当前在手 / 风险与阻塞 / 工时，四类分页。 */
@Data
public class ReviewTeamMemberPage {

    private String userId;
    private String name;
    private String roleTitle;
    private String projects;
    /** done / open / risk / hours */
    private String tab;
    private String period;
    private int periodOffset;
    private String weekStart;
    private String weekEnd;
    private String label;
    private String prevLabel;
    private String rangeLabel;
    private int offset;
    private int limit;
    private int total;
    private boolean hasMore;

    /** 本期完成；当前在手 / 风险是快照 */
    private int done;
    private int open;
    private int risk;
    private int overdue;
    private int blocked;
    private int minutes;
    /** 上一周期同口径，用于抽屉里的环比 */
    private int prevDone;
    private int prevMinutes;

    private List<ReviewTeamMemberItem> items = new ArrayList<ReviewTeamMemberItem>();
}

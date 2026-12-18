package com.hourglass.dto;

import lombok.Data;

/** 线索池顶部计数：各状态数量 + 我的线索 + 今日新增 + 待审批注册申请 */
@Data
public class LeadSummary {

    private int triage;
    private int converted;
    private int merged;
    private int rejected;
    private int all;
    private int mine;
    private int today;
    /** 仅空间主/管理员返回，其余为 0 */
    private int pendingRegistrations;
}

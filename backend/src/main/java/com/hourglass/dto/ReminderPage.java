package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 我的提醒分页：当前页条目 + 满足条件的总数，供前端「加载更多 / 共 N 条」使用。 */
@Data
public class ReminderPage {

    private List<ReminderView> items = new ArrayList<ReminderView>();

    private long total;
}

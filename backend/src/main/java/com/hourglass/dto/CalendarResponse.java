package com.hourglass.dto;

import com.hourglass.entity.Task;
import lombok.Data;

import java.util.ArrayList;
import java.util.List;

@Data
public class CalendarResponse {

    private int year;
    private int month;
    /** 截止日期落在该月内的任务（含已完成） */
    private List<Task> tasks = new ArrayList<Task>();
    /** 本次实际返回的任务条数（受 limit 上限约束） */
    private int total;
    /** 是否因超出条数上限被截断 */
    private boolean truncated;
    /** 单月最多返回条数 */
    private int limit;
}

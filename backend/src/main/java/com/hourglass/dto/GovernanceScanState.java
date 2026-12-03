package com.hourglass.dto;

import lombok.Data;

import java.util.LinkedHashMap;
import java.util.Map;

/** 关联治理周扫状态：开关、下一次 / 上次时间与上次计数（计数仅管理者可见）。 */
@Data
public class GovernanceScanState {

    private boolean enabled = true;
    /** 下次执行时间（yyyy-MM-dd HH:mm）；空=尚未排期 */
    private String nextRunAt;
    private String lastRunAt;
    private Map<String, Integer> lastCounts = new LinkedHashMap<String, Integer>();
    /** 当前用户是否可修改周扫开关（空间主 / 管理员） */
    private boolean canManage;
}

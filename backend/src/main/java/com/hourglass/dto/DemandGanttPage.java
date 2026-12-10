package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 需求池甘特分页：total 为当前筛选下的总数（与 offset/limit 无关） */
@Data
public class DemandGanttPage {

    private int total;
    private int offset;
    private int limit;
    private List<DemandGanttItem> items = new ArrayList<DemandGanttItem>();
    private boolean hasMore;
    /** 各状态条数（review/pass/plan/done/closed）+ all，忽略 status 条件 */
    private Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
    /** 筛选项计数（优先级/类型/分类/提出人），与列表模式同一口径 */
    private Map<String, Map<String, Integer>> facets = new LinkedHashMap<String, Map<String, Integer>>();
}

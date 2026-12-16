package com.hourglass.dto;

import com.hourglass.entity.Demand;
import lombok.Data;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 需求池分页结果：total 为当前筛选下的总数（与 offset/limit 无关） */
@Data
public class DemandPage {

    private int total;
    private int offset;
    private int limit;
    private List<Demand> items = new ArrayList<Demand>();
    private boolean hasMore;
    /** 各状态条数（review/pass/plan/done/closed）+ all，忽略 status 条件，保留交付阶段条件 */
    private Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
    /** 交付阶段条数（waiting/active/donePending/delivered）+ all，忽略阶段条件本身，保留状态与其他筛选 */
    private Map<String, Integer> stageCounts = new LinkedHashMap<String, Integer>();
    /** 筛选项计数（优先级/类型/分类/提出人），保留项目与搜索、忽略其余筛选 */
    private Map<String, Map<String, Integer>> facets = new LinkedHashMap<String, Map<String, Integer>>();
    /** 项目维度计数（搜索页右栏“项目”），与当前搜索/状态/优先级条件同口径 */
    private Map<String, Integer> reqCounts = new LinkedHashMap<String, Integer>();
    /** 服务端查询耗时（毫秒），用于把“万级搜索可感知”展示给用户 */
    private long took;
}

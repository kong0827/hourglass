package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 关联治理清单：三类缺口计数 + 当前页签的行。
 * 计数与行共用同一可见口径（成员被设为 none 的项目不出现）。
 */
@Data
public class GovernanceOverview {

    /** task_unlinked / demand_no_task / demand_no_doc */
    private Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
    private List<GovernanceRow> rows = new ArrayList<GovernanceRow>();
    /** 当前类型与项目下出现过的负责人；供负责人筛选下拉，忽略状态不影响选项 */
    private List<OwnerCount> owners = new ArrayList<OwnerCount>();
    /** 当前筛选下的总行数（含已忽略时计入已忽略行） */
    private int total;
    private int page = 1;
    private int pageSize;

    @Data
    public static class OwnerCount {
        private String userId;
        private String name;
    }

    @Data
    public static class GovernanceRow {
        private String id;
        private String title;
        /** 需求编号；工作项行是关联需求号（本清单里通常为空） */
        private String demandNo;
        private String itemType;
        /** 工作项行是看板列名，需求行是需求主状态 */
        private String status;
        private String projectId;
        private String projectName;
        private String owner;
        private String ownerUserId;
        private String updatedAt;
        private boolean ignored;
    }
}

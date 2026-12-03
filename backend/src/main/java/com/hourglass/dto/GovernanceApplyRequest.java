package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 批量归因写入：每项独立校验，失败不影响其他项；一次最多 50 项 */
@Data
public class GovernanceApplyRequest {

    private List<Item> items = new ArrayList<Item>();

    @Data
    public static class Item {
        private String taskId;
        /** 目标需求；空表示只改负责人（当前界面不会发出这种组合，保留给后续入口） */
        private String demandId;
        /** 推荐负责人；空表示不调整负责人 */
        private String ownerUserId;
        /** 显示名快照，写入 task.owner；缺省时服务端按账号解析 */
        private String ownerName;
    }
}

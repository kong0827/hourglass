package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 文档陈旧检测结果：规则比较文档更新时间与关联需求 / 工作项的时间戳，不调用模型。
 *
 * <p>signature 用于「忽略本次」：同一份变更集再次拉取时签名不变，前端据此隐藏提示条；
 * 出现新变更后签名变化，提示条重新出现。
 */
@Data
public class AiDocStalenessResponse {

    private String docId;
    private boolean stale;
    private String summary = "";
    /** 变更集签名（MD5），前端本机按文档记录已忽略的签名 */
    private String signature;
    /** 文档最后更新时间；比较基准 */
    private String baseUpdatedAt;
    private Counts counts = new Counts();
    private List<Item> items = new ArrayList<Item>();

    @Data
    public static class Counts {
        private int demands;
        private int tasksAdded;
        private int tasksUpdated;
        private int tasksRemoved;
    }

    @Data
    public static class Item {
        /** demand_linked / demand_updated / task_added / task_updated / task_removed */
        private String kind;
        private String id;
        private String title;
        private String detail;
        private String at;
    }
}

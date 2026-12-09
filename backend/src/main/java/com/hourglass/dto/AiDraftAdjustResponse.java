package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 自然语言调整的补丁结果：只回变化的部分，前端合并到现有草稿上并用标记提示。
 *
 * <p>fields 的键在服务端按 kind 白名单过滤并做长度/枚举兜底，
 * 前端只需按字段名回填，不用再猜模型给了什么。
 */
@Data
public class AiDraftAdjustResponse {

    /** 一句话说明这次改了什么（用户要求没做到时会在这里说明） */
    private String reply = "";

    /** 只含有变化的草稿；没有变化时为空数组 */
    private List<Change> changes = new ArrayList<Change>();

    private AiUsage usage;

    @Data
    public static class Change {
        /** 对应请求 items[].index */
        private Integer index;
        /** true = 用户要求删掉这条草稿（前端显示为待删除并允许撤销） */
        private Boolean remove;
        /** 新增草稿（用户要求补充时才有；没有 index，由前端分配临时下标） */
        private Map<String, Object> add;
        /** 只含要修改的字段，顺序与请求无关 */
        private Map<String, Object> fields = new LinkedHashMap<String, Object>();
    }
}

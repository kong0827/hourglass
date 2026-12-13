package com.hourglass.dto;

import lombok.Data;

/** 需求回收站查询：只查已软删除的记录，默认按删除时间倒序。 */
@Data
public class DemandRecycleQuery {

    private String workspaceId;
    /** 标题 / 编号 / 删除原因 */
    private String q;
    private String reqId;
    private String deletedByUserId;
    /** 仅看最近 N 天删除；null/0 表示全部 */
    private Integer days;
    private int offset;
    private int limit = 20;

    /** 搜索词里的需求编号（DM-001 / dm1 / 纯数字）；不是编号形态返回 null。 */
    public Integer getItemNo() {
        return com.hourglass.common.Nos.parseDemand(q);
    }
}

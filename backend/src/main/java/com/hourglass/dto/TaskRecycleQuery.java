package com.hourglass.dto;

import com.hourglass.common.Nos;
import lombok.Data;

/** 工作项回收站查询：只查已软删除的记录，默认按删除时间倒序。 */
@Data
public class TaskRecycleQuery {

    private String workspaceId;
    /** 标题 / 编号 / 删除原因 / 删除人 */
    private String q;
    private String reqId;
    private String deletedByUserId;
    /** 仅看最近 N 天删除；null/0 表示全部 */
    private Integer days;
    private int offset;
    private int limit = 20;

    /** 搜索词里的工作项编号（WI-001 / wi1 / 纯数字）；不是编号形态返回 null。 */
    public Integer getItemNo() {
        return Nos.parseWorkItem(q);
    }
}

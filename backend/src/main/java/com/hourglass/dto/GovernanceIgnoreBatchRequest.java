package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 批量忽略 / 恢复：逐项校验，失败不影响其他项；一次最多 500 项 */
@Data
public class GovernanceIgnoreBatchRequest {

    private String kind;
    private List<String> targetIds = new ArrayList<String>();
    private boolean ignored;
    /** 原因只做留痕，不参与判定；恢复时忽略 */
    private String reason;
}

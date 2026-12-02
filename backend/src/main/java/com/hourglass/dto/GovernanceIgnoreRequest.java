package com.hourglass.dto;

import lombok.Data;

/** 清单项忽略 / 恢复提示；原因只做留痕，不参与判定 */
@Data
public class GovernanceIgnoreRequest {

    private String kind;
    private String targetId;
    private boolean ignored;
    private String reason;
}

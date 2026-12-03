package com.hourglass.dto;

import lombok.Data;

/** 关联治理周扫开关请求；enabled 必须显式给出，避免漏传时误改。 */
@Data
public class GovernanceScanToggleRequest {
    private Boolean enabled;
}

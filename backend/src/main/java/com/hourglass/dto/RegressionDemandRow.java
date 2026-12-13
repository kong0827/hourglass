package com.hourglass.dto;

import lombok.Data;

/** 智能回归推荐中的「覆盖缺口」：版本需求还没有任何用例。 */
@Data
public class RegressionDemandRow {

    private String demandId;
    private Integer demandNo;
    private String title;
    private String itemKind;
    private String priority;
    private String ownerName;
    private String createdAt;
}

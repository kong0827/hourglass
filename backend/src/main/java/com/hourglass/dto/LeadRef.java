package com.hourglass.dto;

import lombok.Data;

/** 线索/需求摘要引用：抽屉里互相跳转与列表回填用 */
@Data
public class LeadRef {

    /** demand | lead */
    private String kind;
    private String id;
    private String code;
    private String title;
    private String status;
    private String statusLabel;
    /** 需求所属项目ID（仅需求） */
    private String reqId;
}

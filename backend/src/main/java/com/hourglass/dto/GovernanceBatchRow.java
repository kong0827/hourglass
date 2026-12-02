package com.hourglass.dto;

import lombok.Data;

/** 治理批次读取行（撤销用） */
@Data
public class GovernanceBatchRow {

    private String id;
    private String batchNo;
    private String userId;
    private int itemCount;
    private String createdAt;
    private String undoneAt;

    private String targetType;
    private String targetId;
    private String field;
    private String beforeValue;
    private String beforeLabel;
    private String afterValue;
    private String afterLabel;
    private String title;
}

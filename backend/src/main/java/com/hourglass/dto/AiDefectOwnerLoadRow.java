package com.hourglass.dto;

import lombok.Data;

/** 负责人当前负载：未完成且未取消的工作项数 */
@Data
public class AiDefectOwnerLoadRow {

    private String userId;
    private Integer openCount;
}

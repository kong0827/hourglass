package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 看板列内手动排序：同一主状态下、按界面顺序提交的需求 ID。 */
@Data
public class DemandReorderRequest {

    private String status;
    private List<String> ids = new ArrayList<String>();
}

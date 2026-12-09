package com.hourglass.dto;

import lombok.Data;

@Data
public class WorkspaceOptionRequest {
    /** doc_type / case_type / case_stage / severity / demand_kind */
    private String kind;
    /** 候选值，最长 12 字 */
    private String name;
}

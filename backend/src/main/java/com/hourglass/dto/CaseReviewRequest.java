package com.hourglass.dto;

import lombok.Data;

/** 用例评审判定：action=approve / reject；reject 时 note 必填（驳回原因） */
@Data
public class CaseReviewRequest {
    private String action;
    private String note;
}

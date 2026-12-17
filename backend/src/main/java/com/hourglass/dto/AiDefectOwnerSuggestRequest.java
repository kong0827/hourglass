package com.hourglass.dto;

import lombok.Data;

/**
 * 负责人建议请求：转缺陷弹窗传用例 ID（caseId），待领取缺陷详情传缺陷 ID（taskId）。
 * 二者至少给一个；title 可选，用于弹窗里尚未保存的标题参与相似缺陷匹配。
 */
@Data
public class AiDefectOwnerSuggestRequest {

    private String caseId;
    private String taskId;
    private String title;
}

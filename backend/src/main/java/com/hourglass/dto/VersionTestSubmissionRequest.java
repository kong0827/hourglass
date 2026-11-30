package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 发起版本提测：本轮范围、通知对象、渠道与附言。 */
@Data
public class VersionTestSubmissionRequest {

    private List<String> taskIds;
    private List<String> userIds;
    private String note;
    /** 渠道开关；null 按开启处理，全关时仅留痕不发送 */
    private Boolean inApp;
    private Boolean email;
    private Boolean wecom;
}

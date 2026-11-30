package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/** 提测单视图：主表 + 收件人表，接收进度实时算出。 */
@Data
public class VersionTestSubmissionView {

    private String id;
    private String versionId;
    private String reqId;
    private String submissionNo;
    private Integer roundNo;
    private String note;
    private String channels;
    private Integer scopeCount;
    private List<String> scopeTaskIds = new ArrayList<String>();
    private String createdByUserId;
    private String createdByName;
    private LocalDateTime createdAt;
    private List<VersionTestRecipientView> recipients = new ArrayList<VersionTestRecipientView>();
    private int recipientCount;
    private int receivedCount;
    /** 当前查看人是否本单收件人且已接收（非收件人为 null） */
    private Boolean currentUserReceived;
}

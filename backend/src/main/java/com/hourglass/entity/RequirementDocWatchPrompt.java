package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 文档关注提示状态：每人每篇一条，控制参与后「关注这篇文档？」提示的频率与不再提示。 */
@Data
public class RequirementDocWatchPrompt {
    private String docId;
    private String userId;
    private String workspaceId;
    /** 1=永不再主动提示（选过「不再提示」或取消过关注） */
    private Boolean neverPrompt;
    private LocalDateTime snoozeUntil;
    /** 由库内 NOW() 比较得出：暂停期未过 */
    private Boolean snoozeActive;
    private Integer promptCount;
}

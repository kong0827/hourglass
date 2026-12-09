package com.hourglass.dto;

import lombok.Data;

/** 可选收件人：不可选的成员一并返回，前端就地说明原因，避免用户反复试错。 */
@Data
public class ReminderCandidateView {

    private String userId;
    private String name;
    private boolean disabled;
    private String reason;
    private boolean me;

    public ReminderCandidateView() {
    }

    public ReminderCandidateView(String userId, String name, boolean disabled, String reason, boolean me) {
        this.userId = userId;
        this.name = name;
        this.disabled = disabled;
        this.reason = reason;
        this.me = me;
    }
}

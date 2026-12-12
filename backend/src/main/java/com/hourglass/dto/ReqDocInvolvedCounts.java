package com.hourglass.dto;

import lombok.Data;

/** 「我参与的」三个筛选档的条数，随列表一次返回，避免切换筛选再发请求 */
@Data
public class ReqDocInvolvedCounts {

    private int allCount;
    private int unresolvedCount;
    private int mentionedCount;
    private int unresolvedMentionedCount;
}

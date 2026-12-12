package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 「我参与的」分页结果：items 按文档最近活动倒序，同文档的讨论相邻 */
@Data
public class ReqDocInvolvedPage {

    private int total;
    private int offset;
    private int limit;
    private boolean hasMore;
    private int allCount;
    private int unresolvedCount;
    private int mentionedCount;
    private List<ReqDocInvolvedView> items;
}

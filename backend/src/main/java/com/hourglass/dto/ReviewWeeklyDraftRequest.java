package com.hourglass.dto;

import lombok.Data;

/** 团队周回顾草稿的保存入参；weekOffset 与页面当前所选周一致。 */
@Data
public class ReviewWeeklyDraftRequest {

    /** 0 = 本周，-1 = 上周，以此类推；不传按上周（与团队周回顾默认一致） */
    private Integer weekOffset;

    /** 项目维度；空表示全空间周回顾 */
    private String reqId;

    private String summary;
    private String nextFocus;
}

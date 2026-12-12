package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 统计矩阵某一子项的就地展开明细：分页回传，总数单独给。 */
@Data
public class ReviewTeamDetailPage {
    private String key;
    private int total;
    private int offset;
    private int limit;
    private boolean hasMore;
    private List<ReviewTeamResponse.DetailItem> items = new ArrayList<ReviewTeamResponse.DetailItem>();
}

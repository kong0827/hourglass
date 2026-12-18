package com.hourglass.dto;

import lombok.Data;

/** 线索查重提示：字面相似的已有需求或其它待梳理线索 */
@Data
public class LeadSimilarView {

    /** demand | lead */
    private String kind;
    private String id;
    private String code;
    private String title;
    private String state;
    private String stateLabel;
    /** 提示说明，如「相似度 62%」 */
    private String note;
}

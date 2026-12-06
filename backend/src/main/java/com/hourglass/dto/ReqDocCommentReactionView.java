package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 单个 emoji 的回应摘要 */
@Data
public class ReqDocCommentReactionView {

    private String emoji;
    private int count;
    /** 当前查看者是否已回应 */
    private boolean mine;
    /** 回应人显示名，按回应顺序 */
    private List<String> userNames;
}

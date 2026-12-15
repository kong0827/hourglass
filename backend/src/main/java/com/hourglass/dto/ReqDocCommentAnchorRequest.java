package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 批注锚点回写：正文编辑后由编辑者把仍然匹配的评论引用区间更新为最新位置 */
@Data
public class ReqDocCommentAnchorRequest {

    private List<Anchor> anchors;

    @Data
    public static class Anchor {
        private String id;
        private Integer quoteStart;
        private Integer quoteEnd;
    }
}

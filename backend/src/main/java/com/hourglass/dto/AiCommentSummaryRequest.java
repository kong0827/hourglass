package com.hourglass.dto;

/**
 * 评论总结的可选补充要求：只在本次生成时拼进提示词，调整整理方式与详略，不落库。
 */
public class AiCommentSummaryRequest {

    /** 用户对本次总结的要求，如「结论更短」「待办按负责人分组」；留空即原样重跑 */
    private String instruction;

    public String getInstruction() {
        return instruction;
    }

    public void setInstruction(String instruction) {
        this.instruction = instruction;
    }
}

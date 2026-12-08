package com.hourglass.dto;

/**
 * 文档摘要的可选补充要求：只在本次生成时拼进提示词，调整整理方式与详略，不落库。
 */
public class AiDocSummaryRequest {

    /** 用户对本次摘要的要求，如「结论更短」「按章节组织要点」；留空即原样重跑 */
    private String instruction;

    public String getInstruction() {
        return instruction;
    }

    public void setInstruction(String instruction) {
        this.instruction = instruction;
    }
}

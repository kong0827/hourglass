package com.hourglass.dto;

import lombok.Data;

import java.util.LinkedHashMap;
import java.util.Map;

/** 生成 / 重生成需求文档草稿：locked 为人工编辑并锁定的段，键见 AiPrdResponse.Section#getKey */
@Data
public class AiPrdRequest {

    private Map<String, String> locked = new LinkedHashMap<String, String>();

    /** 本次重生成的补充要求：只影响未锁定章节的写法与重点，不落库；留空即原样重跑 */
    private String instruction;
}

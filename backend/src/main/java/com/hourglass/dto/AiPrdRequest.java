package com.hourglass.dto;

import lombok.Data;

import java.util.LinkedHashMap;
import java.util.Map;

/** 生成 / 重生成需求文档草稿：locked 为人工编辑并锁定的段，键见 AiPrdResponse.Section#getKey */
@Data
public class AiPrdRequest {

    private Map<String, String> locked = new LinkedHashMap<String, String>();
}

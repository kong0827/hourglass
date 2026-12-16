package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 文档侧推荐：按文档标题与摘要推荐可关联的需求 / 工作项，只读、不写库 */
@Data
public class DocLinkSuggestResponse {

    private List<RelevanceSuggestResponse.Item> demands = new ArrayList<RelevanceSuggestResponse.Item>();
    private List<RelevanceSuggestResponse.Item> tasks = new ArrayList<RelevanceSuggestResponse.Item>();
}

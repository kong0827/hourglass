package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 归因建议请求：一次最多 20 个工作项，超出由服务端拒绝，避免一次吃掉大量模型额度 */
@Data
public class GovernanceSuggestRequest {

    private List<String> taskIds = new ArrayList<String>();
}

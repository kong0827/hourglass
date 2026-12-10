package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 缺陷改派建议请求：一次最多 20 个工作项，超出由服务端拒绝 */
@Data
public class AiDefectAssignRequest {

    private List<String> taskIds = new ArrayList<String>();
}

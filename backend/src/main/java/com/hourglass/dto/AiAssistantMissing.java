package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 服务端盘点出的缺失字段；options 为空表示需要用户自由输入 */
@Data
public class AiAssistantMissing {

    private String field;
    private String label;
    /** 服务端给出的补充建议，例如「大多按「一般」登记」 */
    private String hint;
    private List<AiAssistantOption> options = new ArrayList<AiAssistantOption>();
}

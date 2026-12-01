package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 计划里的一步：沿用单步草稿的字段与选项，缺字段同样由服务端盘点 */
@Data
public class AiAssistantPlanStep {

    /** 从 0 开始的步骤序号；依赖只能引用比它小的序号 */
    private int index;
    /** create_task | create_demand | demand_action | move_task | update_task | update_demand | add_subtask | add_dependency | add_comment | log_time | query */
    private String action;
    /** 卡片上一句话说明，由服务端按解析后的标题生成 */
    private String label;
    private AiAssistantDraft draft;
    private List<AiAssistantMissing> missing = new ArrayList<AiAssistantMissing>();
}

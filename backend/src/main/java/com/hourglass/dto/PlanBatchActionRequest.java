package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Size;
import java.util.List;

/** 计划/计划内用例的批量动作：逐项校验，允许部分成功。 */
@Data
public class PlanBatchActionRequest {

    @Size(max = 100, message = "一次最多处理 100 个计划")
    private List<String> ids;

    /** 批量关联版本：空字符串表示解除关联 */
    @Size(max = 32)
    private String versionId;

    /** 批量状态：draft/running/done */
    private String status;

    /** 从已完成回退时必须填写原因 */
    @Size(max = 200, message = "回退原因最多 200 字")
    private String reason;

    /** 详情页批量操作：计划内用例 ID */
    @Size(max = 500, message = "一次最多处理 500 条用例")
    private List<String> caseIds;

    /** 批量标记发布必测 */
    private Boolean required;
}
